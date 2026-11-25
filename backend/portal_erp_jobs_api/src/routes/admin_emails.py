"""Admin > E-mails: templates (immutable versions), rules and history. Always scoped to the current site."""
from flask import Blueprint, jsonify, request
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError, OperationalError
from src.config import db
from src.models.admin import AdminPermission
from src.models.company import CompanySite
from src.models.company_user import CompanyUser
from src.models.email_events import EmailOutbox, EmailRule, EmailTemplate, EmailTemplateVersion
from src.models.job import Job
from src.regional_context import get_current_site
from src.routes.admin import _audit_admin, _current_admin, admin_required
from src.services import email_events as ev

admin_emails_bp = Blueprint('admin_emails', __name__, url_prefix='/api/admin/emails')
PERM = AdminPermission.MANAGE_EMAILS  # view
PERM_EDIT = AdminPermission.EDIT_EMAIL_TEMPLATES
PERM_PUBLISH = AdminPermission.PUBLISH_EMAIL_TEMPLATES
PERM_RULES = AdminPermission.ACTIVATE_EMAIL_RULES


def _event_or_404(event_key):
    return event_key if event_key in ev.EVENTS else None


def _template_payload(template):
    # Header revision and version bodies must be read in ONE snapshot, not separate SELECTs
    # that could pair a new revision with old text and incorrectly authorize overwriting it.
    rows = db.session.query(EmailTemplate, EmailTemplateVersion).outerjoin(
        EmailTemplateVersion,
        (EmailTemplateVersion.template_id == EmailTemplate.id) &
        EmailTemplateVersion.status.in_(('draft', 'published')),
    ).filter(EmailTemplate.id == template.id).order_by(EmailTemplateVersion.version_no.desc()).populate_existing().all()
    template = rows[0][0]
    draft = next((version for _, version in rows if version and version.status == 'draft'), None)
    published = next((version for _, version in rows if version and version.status == 'published'), None)
    return {'id': template.id, 'event_key': template.event_key, 'locale': template.locale, 'name': template.name,
            'is_active': template.is_active, 'revision': template.revision,
            'draft': draft.to_dict() if draft else None, 'published': published.to_dict() if published else None}


def _expected_revision(data):
    """0 means absent; all mutations require an explicit nonnegative integer."""
    value = data.get('expected_revision') if isinstance(data, dict) else None
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        return None
    return value


def _invalid_revision():
    return jsonify({'error': 'expected_revision é obrigatório e deve ser inteiro não negativo',
                    'code': 'invalid_revision'}), 400


def _claim_template_revision(template, expected):
    """Acquire the write lock by CAS, before reading/changing any version; hold until commit.

    A SELECT comparison (or a CAS on draft.id) cannot serialize two saves of the same
    draft. Every editor mutation, including active/publish/archive, uses this one row.
    """
    claimed = EmailTemplate.query.filter_by(id=template.id, site_id=template.site_id, revision=expected).update(
        {EmailTemplate.revision: EmailTemplate.revision + 1}, synchronize_session=False)
    if claimed == 1:
        db.session.expire_all()
    return claimed == 1


def _revision_conflict(site_id, event_key, locale):
    # Discard this transaction/snapshot, not the user's local text; return the current server state.
    db.session.rollback()
    template = EmailTemplate.query.filter_by(site_id=site_id, event_key=event_key, locale=locale).first()
    return jsonify({'error': 'O template mudou. Compare ou recarregue explicitamente antes de continuar.',
                    'code': 'revision_conflict', 'template': _template_payload(template) if template else None}), 409


def _is_concurrent_write_error(error):
    # SQLite cannot promote an obsolete read snapshot to a writer; treat BUSY/LOCKED as conflict.
    # Other operational errors must remain errors, not be hidden as editorial conflicts.
    code = getattr(error.orig, 'sqlite_errorcode', None)
    return code is not None and (code & 0xff) in (5, 6)


@admin_emails_bp.route('/catalog', methods=['GET'])
@admin_required(permission=PERM)
def catalog():
    site = get_current_site()
    admin = _current_admin()
    rules = {r.event_key: r.is_enabled for r in EmailRule.query.filter_by(site_id=site.id)}
    return jsonify({'site': site.code, 'default_locale': site.default_locale, 'locales': list(ev.LOCALES),
                    'master_switch': ev.enabled(), 'site_allowed': ev.site_allowed(site),
                    'capabilities': {'edit': admin.has_permission(PERM_EDIT), 'publish': admin.has_permission(PERM_PUBLISH),
                                     'rules': admin.has_permission(PERM_RULES)},
                    'events': [{'event_key': k, 'variables': list(v['variables']), 'samples': v['samples'],
                                'rule_enabled': bool(rules.get(k)), 'defaults': ev.DEFAULT_TEXTS.get(k, {})} for k, v in ev.EVENTS.items()]})


@admin_emails_bp.route('/templates', methods=['GET'])
@admin_required(permission=PERM)
def list_templates():
    site = get_current_site()
    items = EmailTemplate.query.filter_by(site_id=site.id).order_by(EmailTemplate.event_key, EmailTemplate.locale).all()
    return jsonify({'templates': [_template_payload(t) for t in items]})


@admin_emails_bp.route('/templates/<event_key>/<locale>', methods=['PUT'])
@admin_required(permission=PERM_EDIT)
def save_draft(event_key, locale):
    """CAS the template before editing a draft; published/archived bodies are never changed."""
    site = get_current_site()
    if not _event_or_404(event_key) or locale not in ev.LOCALES:
        return jsonify({'error': 'Evento ou idioma inválido', 'code': 'invalid_identity'}), 400
    data = request.get_json(silent=True) or {}
    expected = _expected_revision(data)
    if expected is None:
        return _invalid_revision()
    subject, html, text = data.get('subject'), data.get('html_body'), data.get('text_body')
    problems = ev.validate_content(event_key, subject, html, text)
    if problems:
        return jsonify({'error': 'Conteúdo inválido', 'code': 'invalid_content', 'problems': problems}), 422
    template = EmailTemplate.query.filter_by(site_id=site.id, event_key=event_key, locale=locale).first()
    identity = (site.id, event_key, locale)  # Scalars survive a failed flush/expired ORM objects.
    admin = _current_admin()
    try:
        if not template:
            if expected != 0:
                return _revision_conflict(*identity)
            template = EmailTemplate(site_id=site.id, event_key=event_key, locale=locale,
                                     name=(data.get('name') or event_key)[:120], revision=1)
            db.session.add(template)
            # Unique identity serializes simultaneous creation; the loser rolls back to 409.
            db.session.flush()
        elif not _claim_template_revision(template, expected):
            return _revision_conflict(*identity)
        draft = template.draft()
        if draft:
            changed = EmailTemplateVersion.query.filter_by(id=draft.id, template_id=template.id, status='draft').update(
                {'subject': subject, 'html_body': html, 'text_body': text, 'author_admin_id': admin.id},
                synchronize_session=False)
            if changed != 1:
                return _revision_conflict(*identity)
            db.session.expire(draft)
        else:
            last = db.session.query(func.max(EmailTemplateVersion.version_no)).filter_by(template_id=template.id).scalar() or 0
            draft = EmailTemplateVersion(template_id=template.id, version_no=last + 1, status='draft', subject=subject,
                                         html_body=html, text_body=text, author_admin_id=admin.id)
            db.session.add(draft)
        db.session.flush()
        _audit_admin('email.template.draft_saved', 'email_template', template.id,
                     details={'event': event_key, 'locale': locale, 'revision': template.revision})
        # Capture the revision/content we actually wrote while holding CAS. A post-commit
        # reload could adopt a subsequent editor's revision and publish their text silently.
        payload = _template_payload(template)
        db.session.commit()
    except IntegrityError:
        return _revision_conflict(*identity)
    except OperationalError as error:
        if not _is_concurrent_write_error(error):
            raise
        return _revision_conflict(*identity)
    return jsonify({'template': payload}), 200


@admin_emails_bp.route('/templates/<int:template_id>/preview', methods=['POST'])
@admin_required(permission=PERM)
def preview(template_id):
    """Render with fictitious data. No e-mail is sent and no real data is loaded."""
    site = get_current_site()
    data = request.get_json(silent=True) or {}
    expected = _expected_revision(data)
    if not isinstance(data, dict) or ('expected_revision' in data and expected is None):
        return _invalid_revision()
    template = EmailTemplate.query.filter_by(id=template_id, site_id=site.id).first()
    if not template:
        return jsonify({'error': 'Template não encontrado'}), 404
    # Revision and content come from one SELECT snapshot; optional expected_revision prevents
    # previewing someone else's intervening edit after the editor's successful save.
    query = db.session.query(EmailTemplateVersion, EmailTemplate.revision).join(EmailTemplate).filter(
        EmailTemplate.id == template_id, EmailTemplate.site_id == site.id,
        EmailTemplateVersion.status.in_(('draft', 'published')))
    if expected is not None:
        query = query.filter(EmailTemplate.revision == expected)
    row = query.order_by(EmailTemplateVersion.version_no.desc()).first()
    if not row:
        if expected is not None:
            return _revision_conflict(site.id, template.event_key, template.locale)
        return jsonify({'error': 'Template não encontrado'}), 404
    version, revision = row
    subject, html, text = ev.render(version, ev.EVENTS[template.event_key]['samples'])
    return jsonify({'notice': 'preview_fictitious_no_email_sent', 'subject': subject, 'html': html, 'text': text,
                    'version_no': version.version_no, 'revision': revision})


@admin_emails_bp.route('/templates/<int:template_id>/publish', methods=['POST'])
@admin_required(permission=PERM_PUBLISH)
def publish(template_id):
    site = get_current_site()
    data = request.get_json(silent=True) or {}
    expected = _expected_revision(data)
    if expected is None:
        return _invalid_revision()
    template = EmailTemplate.query.filter_by(id=template_id, site_id=site.id).first()
    if not template:
        return jsonify({'error': 'Template não encontrado'}), 404
    identity = (site.id, template.event_key, template.locale)
    try:
        if not _claim_template_revision(template, expected):
            return _revision_conflict(*identity)
        draft = template.draft()
        if not draft:
            db.session.rollback()
            return jsonify({'error': 'Nenhum rascunho para publicar'}), 404
        # version_id remains an optional additional identity assertion, never the concurrency token.
        if 'version_id' in data and (type(data['version_id']) is not int or data['version_id'] != draft.id):
            return _revision_conflict(*identity)
        problems = ev.validate_content(template.event_key, draft.subject, draft.html_body, draft.text_body)
        if problems:
            db.session.rollback()
            return jsonify({'error': 'Conteúdo inválido', 'code': 'invalid_content', 'problems': problems}), 422
        # Archive and publish are serialized by the same template CAS and committed together.
        EmailTemplateVersion.query.filter_by(template_id=template.id, status='published').update(
            {'status': 'archived'}, synchronize_session=False)
        changed = EmailTemplateVersion.query.filter_by(id=draft.id, template_id=template.id, status='draft').update(
            {'status': 'published', 'published_at': db.func.now()}, synchronize_session=False)
        if changed != 1:
            return _revision_conflict(*identity)
        _audit_admin('email.template.published', 'email_template', template.id,
                     details={'event': template.event_key, 'locale': template.locale,
                              'version': draft.version_no, 'revision': template.revision})
        payload = _template_payload(template)
        db.session.commit()
    except IntegrityError:
        return _revision_conflict(*identity)
    except OperationalError as error:
        if not _is_concurrent_write_error(error):
            raise
        return _revision_conflict(*identity)
    return jsonify({'template': payload}), 200


@admin_emails_bp.route('/templates/<int:template_id>/versions', methods=['GET'])
@admin_required(permission=PERM)
def versions(template_id):
    site = get_current_site()
    template = EmailTemplate.query.filter_by(id=template_id, site_id=site.id).first()
    if not template:
        return jsonify({'error': 'Template não encontrado'}), 404
    return jsonify({'versions': [v.to_dict() for v in template.versions.order_by(None).order_by(EmailTemplateVersion.version_no.desc())]})


@admin_emails_bp.route('/rules', methods=['GET'])
@admin_required(permission=PERM)
def list_rules():
    site = get_current_site()
    rules = {r.event_key: r for r in EmailRule.query.filter_by(site_id=site.id)}
    return jsonify({'master_switch': ev.enabled(), 'rules': [
        {'event_key': k, 'is_enabled': bool(rules.get(k) and rules[k].is_enabled)} for k in ev.EVENTS]})


@admin_emails_bp.route('/rules/<event_key>', methods=['PUT'])
@admin_required(permission=PERM_RULES)
def set_rule(event_key):
    site = get_current_site()
    if not _event_or_404(event_key):
        return jsonify({'error': 'Evento inválido'}), 400
    data = request.get_json(silent=True) or {}
    if not isinstance(data.get('is_enabled'), bool):
        return jsonify({'error': 'is_enabled deve ser booleano'}), 400
    if data['is_enabled']:
        if not ev.site_allowed(site):
            return jsonify({'error': 'Este país/idioma ainda não está liberado para envio', 'code': 'site_not_allowed'}), 409
        published = (EmailTemplate.query.filter_by(site_id=site.id, event_key=event_key, locale=site.default_locale,
                                                    is_active=True).first())
        if not published or not published.published():
            return jsonify({'error': 'Publique um template no idioma padrão do site antes de ligar a regra',
                            'code': 'no_published_template'}), 409
    rule = EmailRule.query.filter_by(site_id=site.id, event_key=event_key).first()
    if not rule:
        rule = EmailRule(site_id=site.id, event_key=event_key)
        db.session.add(rule)
    rule.is_enabled, rule.updated_by_admin_id = data['is_enabled'], _current_admin().id
    rule.updated_at = db.func.now()
    # Turning a rule off or on never releases a backlog: anything still queued is closed in the same transaction.
    ev.suppress_pending(site_id=site.id, event_key=event_key,
                        detail='rule_reconfigured' if data['is_enabled'] else 'rule_disabled')
    _audit_admin('email.rule.updated', 'email_rule', event_key, details={'enabled': data['is_enabled']})
    db.session.commit()
    return jsonify({'event_key': event_key, 'is_enabled': rule.is_enabled, 'master_switch': ev.enabled()}), 200


@admin_emails_bp.route('/history', methods=['GET'])
@admin_required(permission=PERM)
def history():
    site = get_current_site()
    page = max(1, request.args.get('page', 1, type=int) or 1)
    per_page = min(100, max(1, request.args.get('per_page', 25, type=int) or 25))
    query = EmailOutbox.query.filter_by(site_id=site.id)
    status = (request.args.get('status') or '').strip()
    if status:
        query = query.filter_by(status=status)
    pag = query.order_by(EmailOutbox.created_at.desc(), EmailOutbox.id.desc()).paginate(page=page, per_page=per_page, error_out=False)
    counts = dict(db.session.query(EmailOutbox.status, func.count()).filter_by(site_id=site.id).group_by(EmailOutbox.status).all())
    return jsonify({'items': [r.to_dict() for r in pag.items], 'total': pag.total, 'pages': pag.pages,
                    'page': pag.page, 'per_page': per_page, 'status_counts': counts})


@admin_emails_bp.route('/jobs-without-recipient', methods=['GET'])
@admin_required(permission=PERM)
def jobs_without_recipient():
    """Active jobs for which an application notice would have nobody to go to."""
    site = get_current_site()
    page = max(1, request.args.get('page', 1, type=int) or 1)
    per_page = min(100, max(1, request.args.get('per_page', 25, type=int) or 25))
    from src.models.company import Company
    rows, total = [], 0
    query = Job.query.filter_by(site_id=site.id, is_active=True, status='active').order_by(Job.id.desc())
    for job in query.yield_per(200):
        company = db.session.get(Company, job.company_id)
        membership = CompanySite.query.filter_by(company_id=company.id, site_id=site.id).first()
        _, address, _ = ev.resolve_recipient(job, company, membership)
        if address:
            continue
        total += 1
        if (page - 1) * per_page < total <= page * per_page:
            rows.append({'job_id': job.id, 'title': job.title, 'company_id': company.id,
                         'company_name': company.company_name})
    return jsonify({'items': rows, 'total': total, 'page': page, 'per_page': per_page})


@admin_emails_bp.route('/companies/<int:company_id>/responsibles', methods=['GET'])
@admin_required(permission=AdminPermission.MANAGE_JOBS)
def company_responsibles(company_id):
    """Eligible job responsibles of a company that is approved/registered in the current site."""
    site = get_current_site()
    if not CompanySite.query.filter_by(company_id=company_id, site_id=site.id).first():
        return jsonify({'error': 'Empresa não encontrada'}), 404
    return jsonify({'items': ev.eligible_responsibles(company_id)}), 200


@admin_emails_bp.route('/templates/<int:template_id>/active', methods=['PUT'])
@admin_required(permission=PERM_RULES)
def set_template_active(template_id):
    """Editorial inactivation shares the template CAS with saving/publishing."""
    site = get_current_site()
    data = request.get_json(silent=True) or {}
    expected = _expected_revision(data)
    if expected is None:
        return _invalid_revision()
    template = EmailTemplate.query.filter_by(id=template_id, site_id=site.id).first()
    if not template or not isinstance(data.get('is_active'), bool):
        return jsonify({'error': 'Template ou valor inválido'}), 400
    identity = (site.id, template.event_key, template.locale)
    try:
        if not _claim_template_revision(template, expected):
            return _revision_conflict(*identity)
        template.is_active = data['is_active']
        _audit_admin('email.template.active', 'email_template', template.id,
                     details={'active': data['is_active'], 'revision': template.revision})
        payload = _template_payload(template)
        db.session.commit()
    except OperationalError as error:
        if not _is_concurrent_write_error(error):
            raise
        return _revision_conflict(*identity)
    return jsonify({'template': payload}), 200
