"""Minimum-projection regional Admin previews; never impersonate an account."""
from datetime import datetime, timezone
from urllib.parse import urlsplit

from flask import Blueprint, abort, jsonify, request
from sqlalchemy import func

from src.config import db
from src.models import AdminPermission, Application, Company, CompanySite, CompanyUser, Job
from src.models.candidate import CandidateSkill
from src.models.company_team import CompanyInvitation, CompanyInvitationStatus
from src.models.job import Skill
from src.models.experience import Experience
from src.models.education import Education
from src.models.certification import Certification
from src.models.project import Project
from src.models.language import Language
from src.regional_context import get_current_site
from src.routes.admin import admin_required, _audit_admin, _site_company, _site_candidate
from src.routes.admin_access import _safe_operation
from src.services.jobs import JOB_STATUSES, pagination_args
from src.models.application import ApplicationStatus

admin_view_as_bp = Blueprint('admin_view_as', __name__, url_prefix='/api/admin')


@admin_view_as_bp.before_request
def view_as_get_only():
    # Flask implicitly registers HEAD for GET; this contract deliberately permits GET only.
    if request.method != 'GET':
        abort(405)


@admin_view_as_bp.after_app_request
def view_as_no_store(response):
    # Includes JWT, regional context, malformed IDs and method/router errors.
    parts = request.path.rstrip('/').split('/')
    if len(parts) >= 5 and parts[:3] == ['', 'api', 'admin'] and parts[3] in ('companies', 'candidates') and parts[-1] == 'view':
        response.headers['Cache-Control'] = 'no-store'
    return response


def _date(value):
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc).isoformat().replace('+00:00', 'Z') if value.tzinfo is None else value.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')


def _url(value):
    if not value or not isinstance(value, str):
        return None
    try:
        parsed = urlsplit(value)
        if parsed.scheme.lower() not in ('http', 'https') or not parsed.hostname or parsed.username or parsed.password:
            return None
        return value
    except ValueError:
        return None


def _masked_email(value):
    local, separator, domain = (value or '').rpartition('@')
    if not separator or not local or not domain:
        return None
    # Short prefixes must not reveal the whole local part.
    return local[:min(2, max(1, len(local) - 1))] + '***@' + domain


def _site_payload():
    site = get_current_site()
    return {'id': site.id, 'code': site.code, 'timezone': site.timezone, 'locale': site.default_locale}


def _pagination(pagination, page, per_page, items):
    return {'items': items, 'total': pagination.total, 'pages': pagination.pages,
            'current_page': page, 'per_page': per_page}


def _record_open(kind, target_id):
    # Existing table, metadata only. Failure prevents unaudited successful access.
    _audit_admin('admin_view_' + kind, kind, target_id, details={'read_only': True})
    db.session.commit()


@admin_view_as_bp.route('/companies/<int:company_id>/view', methods=['GET'], provide_automatic_options=False)
@admin_required(permission=AdminPermission.VIEW_ACCOUNTS_AS)
@_safe_operation
def view_company(company_id):
    row = _site_company(company_id)
    if not row:
        return jsonify({'error': 'Empresa não encontrada neste site'}), 404
    page, per_page, error = pagination_args()
    if error:
        return error
    company, membership = row
    site_id = get_current_site().id
    jobs = Job.query.filter_by(company_id=company_id, site_id=site_id)
    status_counts = {status: 0 for status in sorted(JOB_STATUSES)}
    status_counts.update(dict(jobs.with_entities(Job.status, func.count(Job.id)).group_by(Job.status).all()))
    pagination = jobs.order_by(Job.created_at.desc(), Job.id.desc()).paginate(page=page, per_page=per_page, error_out=False)
    ids = [job.id for job in pagination.items]
    application_counts = {}
    if ids:
        for job_id, status, count in db.session.query(Application.job_id, Application.status, func.count(Application.id)).filter(
            Application.site_id == site_id, Application.job_id.in_(ids)
        ).group_by(Application.job_id, Application.status).all():
            application_counts.setdefault(job_id, {})[status] = count
    total_applications = db.session.query(func.count(Application.id)).join(Job, Job.id == Application.job_id).filter(
        Job.company_id == company_id, Job.site_id == site_id, Application.site_id == site_id
    ).scalar()
    items = []
    for job in pagination.items:
        counts = {status: application_counts.get(job.id, {}).get(status, 0) for status in ApplicationStatus.ALL}
        items.append({'id': job.id, 'title': job.title, 'status': job.status,
                      'created_at': _date(job.created_at), 'updated_at': _date(job.updated_at), 'expires_at': _date(job.expires_at),
                      'applications_count': sum(counts.values()), 'application_status_counts': counts})
    members = CompanyUser.query.filter_by(company_id=company_id, is_active=True).order_by(CompanyUser.id).all()
    invitations = CompanyInvitation.query.filter(
        CompanyInvitation.company_id == company_id, CompanyInvitation.site_id == site_id,
        CompanyInvitation.status == CompanyInvitationStatus.PENDING, CompanyInvitation.expires_at > datetime.utcnow()
    ).order_by(CompanyInvitation.id.desc()).all()
    def regional(field):
        value = getattr(membership, field)
        return value if value is not None else getattr(company, field)
    data = {
        'company': {'id': company.id, 'name': membership.display_name or company.company_name,
                    'logo_url': _url(regional('logo_url')), 'description': regional('description'),
                    'city': regional('city'), 'state': regional('state'), 'website': _url(regional('website')),
                    'is_member': bool(membership.is_member), 'site_status': membership.status,
                    'approved_at': _date(membership.approved_at), 'max_active_jobs': membership.max_active_jobs},
        'summary': {'total_jobs': sum(status_counts.values()), 'job_status_counts': status_counts, 'total_applications': total_applications},
        'jobs': _pagination(pagination, page, per_page, items),
        'team': [{'id': m.id, 'name': m.name, 'position': m.position, 'role': m.role, 'invitation_accepted': bool(m.invitation_accepted)} for m in members],
        'pending_invitations': [{'id': i.id, 'name': i.name, 'email_masked': _masked_email(i.email), 'position': i.position,
                                 'role': i.role, 'created_at': _date(i.created_at), 'expires_at': _date(i.expires_at)} for i in invitations],
        'site': _site_payload(),
    }
    _record_open('company', company_id)
    return jsonify(data), 200


@admin_view_as_bp.route('/candidates/<int:candidate_id>/view', methods=['GET'], provide_automatic_options=False)
@admin_required(permission=AdminPermission.VIEW_ACCOUNTS_AS)
@_safe_operation
def view_candidate(candidate_id):
    # Exactly the existing Admin -> Candidatos criterion, including inactive links.
    row = _site_candidate(candidate_id)
    if not row:
        return jsonify({'error': 'Candidato não encontrado neste site'}), 404
    page, per_page, error = pagination_args()
    if error:
        return error
    candidate, _ = row
    site_id = get_current_site().id
    technologies = [{'name': name, 'level': level} for name, level in db.session.query(Skill.name, CandidateSkill.proficiency_level).join(
        CandidateSkill, CandidateSkill.skill_id == Skill.id
    ).filter(CandidateSkill.candidate_id == candidate_id).order_by(Skill.name).all()]
    # Only existence is read from curriculum tables; no dossier contents serialized.
    has_resume = bool(candidate.resume_url or candidate.professional_summary or technologies)
    if not has_resume:
        has_resume = any(db.session.query(db.exists().where(model.candidate_id == candidate_id)).scalar()
                         for model in (Experience, Education, Certification, Project, Language))
    query = db.session.query(Application, Job, Company, CompanySite).join(
        Job, (Job.id == Application.job_id) & (Job.site_id == Application.site_id)
    ).join(Company, Company.id == Job.company_id).join(
        CompanySite, (CompanySite.company_id == Company.id) & (CompanySite.site_id == Application.site_id)
    ).filter(Application.candidate_id == candidate_id, Application.site_id == site_id)
    pagination = query.order_by(Application.applied_at.desc(), Application.id.desc()).paginate(page=page, per_page=per_page, error_out=False)
    items = [{'id': a.id, 'job': {'id': j.id, 'title': j.title},
              'company': {'id': c.id, 'name': cs.display_name or c.company_name},
              'status': a.status, 'applied_at': _date(a.applied_at)} for a, j, c, cs in pagination.items]
    data = {
        'candidate': {'id': candidate.id, 'name': f'{candidate.first_name} {candidate.last_name}'.strip(),
                      'email_masked': _masked_email(candidate.user.email if candidate.user else None),
                      'city': candidate.city, 'state': candidate.state, 'current_title': candidate.current_title,
                      'professional_summary': candidate.professional_summary,
                      # Not stored by current Candidate/CandidateSite schema; never infer.
                      'seniority_level': None, 'preferred_work_modality': None, 'technologies': technologies,
                      'professional_links': {label: _url(getattr(candidate, label + '_url')) for label in ('linkedin', 'github', 'portfolio')}},
        'resume_status': {'has_resume': has_resume, 'updated_at': _date(candidate.updated_at) if has_resume else None,
                          'updated_at_source': 'candidate_profile' if has_resume else None},
        'applications': _pagination(pagination, page, per_page, items),
        'site': _site_payload(),
    }
    _record_open('candidate', candidate_id)
    return jsonify(data), 200
