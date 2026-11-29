"""Stage 2 importer execution: pending jobs for existing approved companies only.

Rules (approved 25/11/2026):
- never creates/updates companies, logos, users, invitations or e-mails;
- a company must match exactly one live BR membership by valid CNPJ and/or
  public slug (both must agree when both are present) and be approved;
- each job needs a valid external key (fonte + id_fonte, or one recognized Gupy
  URL); keys already imported in this site are skipped, never duplicated;
- jobs are written inactive with status 'pending'; area and technologies stay
  blank; publishing remains a separate Admin action that enforces the quota;
- one transaction per batch: any failure rolls back everything.
"""
from __future__ import annotations

import hashlib
from datetime import datetime

from sqlalchemy import select

from src.config import db
from src.models.company import Company, CompanySite, CompanyStatus
from src.models.import_batch import ImportBatch, ImportJobSource
from src.models.job import Job
from src.models.site import Site
from src.services.import_preview import (
    _recognized_source, build_preview, identity_snapshot, normalized, numeric_cnpj, valid_cnpj, tax_key, valid_tax_id,
)
from src.services.import_preview_files import reject
from src.services.jobs import CONTRACT_TYPES, WORK_MODALITIES, apply_job_fields, archive_job, validate_job_payload

SENIORITY = {'junior', 'pleno', 'senior', 'tech_lead', 'manager', 'intern'}
SOURCE_RE = r'[a-z0-9_-]{1,40}'
SOURCE_ID_RE = r'[a-zA-Z0-9._:-]{1,128}'
REASONS = {
    'ready': 'Será criada como vaga pendente.',
    'company_not_found': 'Empresa não encontrada no Brasil por CNPJ; nenhuma empresa é criada.',
    'company_identity_conflict': 'CNPJ e slug apontam para empresas diferentes.',
    'company_not_approved': 'Empresa existe, mas não está aprovada no Brasil.',
    'company_identity_missing': 'Informe o CNPJ da empresa já cadastrada (o slug, se enviado, deve coincidir).',
    'preview_error': 'A prévia apontou erro nesta vaga.',
    'missing_source_key': 'Informe fonte e id_fonte (ou link Gupy) para evitar duplicatas.',
    'already_imported': 'Já importada anteriormente (mesma fonte e id_fonte).',
    'duplicate_in_batch': 'Repetida no próprio arquivo; só a primeira será criada.',
    'invalid_job': 'Campos da vaga não passaram na validação do Jobs.',
}


def _first(row, *names):
    for name in names:
        value = row.get(name)
        if value not in (None, ''):
            return value
    return None


def _companies_in_order(source):
    """Same order as build_preview: explicit companies, then catalog groups."""
    companies = list(source['companies'])
    groups = {}
    for row in source['catalog']:
        name = row.get('empresa') or ''
        key = normalized(name)
        if key not in groups:
            groups[key] = {'nome_fantasia': name, 'vagas': []}
        groups[key]['vagas'].append(row)
    companies.extend(groups.values())
    return companies


def _external_key(row, description):
    import re
    source_name = _first(row, 'fonte', 'source')
    source_id = _first(row, 'id_fonte', 'source_id')
    if source_name or source_id:
        if (isinstance(source_name, str) and re.fullmatch(SOURCE_RE, source_name)
                and isinstance(source_id, str) and re.fullmatch(SOURCE_ID_RE, source_id)):
            return (source_name, source_id)
        return None
    recognized = _recognized_source(row, description if isinstance(description, str) else '')
    return next(iter(recognized)) if len(recognized) == 1 else None


def _resolve_company(company, site_id):
    """Return (company_id, reason). Strict identity only; never by name."""
    cnpj_value = _first(company, 'cnpj_numeros', 'cnpj', 'tax_id', 'identificador_fiscal')
    slug = _first(company, 'slug', 'public_profile_slug')
    country = db.session.execute(select(Site.country_code).where(Site.id == site_id)).scalar_one()
    slug_only = country != 'BR' and slug and isinstance(slug, str) and (not cnpj_value or not any(
        tax_key(c or '', country) for c in db.session.execute(
            select(Company.cnpj).join(CompanySite, CompanySite.company_id == Company.id)
            .where(CompanySite.site_id == site_id, CompanySite.public_profile_slug == slug)).scalars()))
    if slug_only:
        # Tax id is optional outside Brazil: the (country, slug) identity is enough when the stored company has none.
        if not slug or not isinstance(slug, str):
            return None, 'company_identity_missing'
        rows = db.session.execute(
            select(CompanySite.company_id).where(
                CompanySite.site_id == site_id, CompanySite.public_profile_slug == slug)).all()
        if len(rows) != 1:
            return None, 'company_not_found'
        company_id = rows[0].company_id
        membership = CompanySite.query.filter_by(company_id=company_id, site_id=site_id).one_or_none()
        if not membership or membership.status != CompanyStatus.APPROVED:
            return company_id, 'company_not_approved'
        return company_id, None
    if not cnpj_value:
        # The preview engine treats slug-only identity as a reservation collision;
        # execution is at least as strict: CNPJ is required (slug must agree if sent).
        return None, 'company_identity_missing'
    by_cnpj = by_slug = None
    if cnpj_value:
        if not isinstance(cnpj_value, str) or not valid_tax_id(cnpj_value, country):
            return None, 'company_not_found'
        digits = tax_key(cnpj_value, country)
        rows = db.session.execute(
            select(Company.id, Company.cnpj).join(CompanySite, CompanySite.company_id == Company.id)
            .where(CompanySite.site_id == site_id)
        ).all()
        matches = {row.id for row in rows if tax_key(row.cnpj or '', country) == digits}
        if len(matches) != 1:
            return None, 'company_not_found'
        by_cnpj = next(iter(matches))
    if slug:
        if not isinstance(slug, str):
            return None, 'company_not_found'
        rows = db.session.execute(
            select(CompanySite.company_id).where(
                CompanySite.site_id == site_id, CompanySite.public_profile_slug == slug)
        ).all()
        if len(rows) != 1:
            return None, 'company_not_found'
        by_slug = rows[0].company_id
    if by_cnpj is not None and by_slug is not None and by_cnpj != by_slug:
        return None, 'company_identity_conflict'
    company_id = by_cnpj if by_cnpj is not None else by_slug
    membership = CompanySite.query.filter_by(company_id=company_id, site_id=site_id).one_or_none()
    if not membership or membership.status != CompanyStatus.APPROVED:
        return company_id, 'company_not_approved'
    return company_id, None


def _job_payload(row):
    payload = {
        'title': _first(row, 'titulo', 'title'),
        'description': _first(row, 'descricao', 'description'),
    }
    for output, names in (
        ('requirements', ('requisitos', 'requirements')),
        ('responsibilities', ('responsabilidades', 'responsibilities')),
        ('benefits', ('beneficios', 'benefits')),
        ('city', ('cidade', 'city')),
        ('state', ('uf', 'state')),
    ):
        value = _first(row, *names)
        if value is not None:
            payload[output] = value
    for output, names, allowed in (
        ('seniority_level', ('senioridade', 'seniority_level'), SENIORITY),
        ('work_modality', ('modalidade', 'work_modality'), WORK_MODALITIES),
        ('contract_type', ('contrato', 'contract_type'), CONTRACT_TYPES),
    ):
        value = _first(row, *names)
        if isinstance(value, str) and value in allowed:
            payload[output] = value  # unknown taxonomy stays blank, never inferred
    for name in ('min_salary', 'max_salary'):
        if row.get(name) is not None:
            payload[name] = row[name]
    return payload


def build_plan(data, format_name, site, *, parsed):
    """Pure decision for each job; no writes. Returns (preview, plan rows)."""
    preview = build_preview(data, format_name, identity_snapshot(site.id), parsed=parsed)
    items = iter(preview['items'])
    imported = {
        (row.source, row.source_id) for row in db.session.execute(
            select(ImportJobSource.source, ImportJobSource.source_id).where(ImportJobSource.site_id == site.id))
    }
    seen = set()
    plan = []
    for company in _companies_in_order(parsed):
        company_item = next(items)
        company_id, company_reason = _resolve_company(company, site.id)
        if company_reason is None and company_item['action'] == 'error':
            company_reason = 'preview_error'
        for row in company.get('vagas', []):
            item = next(items)
            description = _first(row, 'descricao', 'description')
            key = _external_key(row, description)
            reason = company_reason
            payload = None
            if reason is None and item['action'] == 'error':
                reason = 'preview_error'
            if reason is None and key is None:
                reason = 'missing_source_key'
            if reason is None and key in imported:
                reason = 'already_imported'
            if reason is None and key in seen:
                reason = 'duplicate_in_batch'
            if reason is None:
                try:
                    payload = validate_job_payload(_job_payload(row), admin=True)
                except ValueError:
                    reason = 'invalid_job'
            if reason is None:
                seen.add(key)
            plan.append({
                'line': item['line'], 'label': item['label'], 'outcome': 'create' if reason is None else 'skip',
                'reason': reason or 'ready', 'message': REASONS[reason or 'ready'],
                '_company_id': company_id, '_key': key, '_payload': payload,
            })
    return preview, plan


def public_plan(plan):
    return [{k: v for k, v in row.items() if not k.startswith('_')} for row in plan]


def plan_summary(plan):
    return {
        'importable': sum(row['outcome'] == 'create' for row in plan),
        'skipped': sum(row['outcome'] == 'skip' for row in plan),
        'rows': public_plan(plan),
    }


def execute(data, format_name, site, admin, *, parsed, expected_preview_id, max_jobs, audit):
    preview, plan = build_plan(data, format_name, site, parsed=parsed)
    if preview['preview_id'] != expected_preview_id:
        reject('import_preview_mismatch', 409)
    creatable = [row for row in plan if row['outcome'] == 'create']
    if not creatable:
        reject('import_nothing_to_create', 422)
    if len(creatable) > max_jobs:
        reject('import_batch_too_large', 413)
    try:
        batch = ImportBatch(
            site_id=site.id, actor_admin_id=admin.id if admin else None,
            preview_id=preview['preview_id'], file_sha256=hashlib.sha256(data).hexdigest(),
            status='applied', created_count=len(creatable), skipped_count=len(plan) - len(creatable),
        )
        db.session.add(batch)
        db.session.flush()
        for row in creatable:
            values = dict(row['_payload'])
            job = Job(
                company_id=row['_company_id'], site_id=site.id,
                title=values.pop('title'), description=values.pop('description'),
                salary_currency=site.currency_code, is_company_hidden=False, country=site.name,
                is_active=False, status='pending',
            )
            db.session.add(job)
            db.session.flush()
            apply_job_fields(job, values)
            source, source_id = row['_key']
            db.session.add(ImportJobSource(site_id=site.id, batch_id=batch.id, job_id=job.id,
                                           source=source, source_id=source_id))
            row['job_id'] = job.id
            audit('job.created', 'job', job.id, details={'company_id': row['_company_id'], 'import_batch_id': batch.id})
        audit('import.batch_applied', 'import_batch', batch.id,
              details={'created': batch.created_count, 'skipped': batch.skipped_count})
        db.session.flush()
        result = {**batch.to_dict(), 'rows': [
            {**{k: v for k, v in row.items() if not k.startswith('_')}} for row in plan]}
        db.session.commit()
        return result
    except Exception:
        db.session.rollback()
        raise


def revert(batch_id, site, admin, *, audit):
    batch = ImportBatch.query.filter_by(id=batch_id, site_id=site.id).with_for_update().one_or_none()
    if not batch:
        reject('import_batch_not_found', 404)
    if batch.status != 'applied':
        reject('import_batch_already_reverted', 409)
    archived, kept = [], []
    try:
        for source in batch.sources.order_by(ImportJobSource.id):
            job = db.session.get(Job, source.job_id)
            if job is None:
                continue
            # Published jobs (Admin action) are kept; only still-pending imports are archived.
            if job.status == 'pending' and not job.is_active:
                archive_job(job)
                archived.append(job.id)
                audit('job.archived', 'job', job.id, details={'import_batch_id': batch.id})
            elif job.status != 'archived':
                kept.append(job.id)
        batch.status = 'reverted'
        batch.reverted_at = datetime.utcnow()
        batch.reverted_by_admin_id = admin.id if admin else None
        audit('import.batch_reverted', 'import_batch', batch.id,
              details={'archived': len(archived), 'kept_published': len(kept)})
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise
    return {**batch.to_dict(), 'archived': len(archived), 'kept_published': len(kept)}


def list_batches(site, limit=20):
    rows = ImportBatch.query.filter_by(site_id=site.id).order_by(ImportBatch.id.desc()).limit(limit).all()
    return [row.to_dict() for row in rows]
