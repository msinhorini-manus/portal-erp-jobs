"""Event-driven e-mail (Package 1: application.created).

Flow: the notice is queued in the SAME transaction as the application (pending outbox row) ->
a processor claims it atomically (processing) -> everything is revalidated at send time (gate, site allowlist,
rule, approved company, template, recipient, trusted URL) -> one provider call -> final status.
Provider failures never undo an application; persistence failures roll back the entire transaction.
The request never waits for the provider. Processing is explicit, finite CLI work, not a request thread.
No retry after timeout/5xx/ambiguity (status 'unknown'). The recipient is never part of a template.
"""
import re
from datetime import datetime, timedelta
from html import escape
from html.parser import HTMLParser
from zoneinfo import ZoneInfo
from flask import current_app
from src.config import db
from src.models.company_user import CompanyUser
from src.models.email_events import EmailOutbox, EmailRule, EmailTemplate, EmailTemplateVersion
from src.models.user import User
from src.services import email as mail

APPLICATION_CREATED = 'application.created.company'
EVENTS = {
    APPLICATION_CREATED: {
        'variables': ('responsavel_nome', 'empresa_nome', 'vaga_titulo', 'data_candidatura', 'painel_url'),
        'samples': {'responsavel_nome': 'Ana Souza', 'empresa_nome': 'Empresa Exemplo', 'vaga_titulo': 'Analista de Sistemas',
                    'data_candidatura': '25/11/2026', 'painel_url': 'https://jobs.portalerp.com/br/empresa/dashboard'},
    },
}
# Suggested starting texts for the editor. Never stored or sent automatically: an admin must save and publish.
DEFAULT_TEXTS = {
    APPLICATION_CREATED: {
        'pt-BR': {
            'subject': 'Nova candidatura para {{vaga_titulo}}',
            'html_body': '<p>Olá, {{responsavel_nome}}.</p><p>A empresa {{empresa_nome}} recebeu uma nova candidatura para a vaga <strong>{{vaga_titulo}}</strong> em {{data_candidatura}}.</p><p><a href="{{painel_url}}">Ver candidaturas no painel</a></p><p>Portal ERP Jobs</p>',
            'text_body': 'Olá, {{responsavel_nome}}. A empresa {{empresa_nome}} recebeu uma nova candidatura para a vaga {{vaga_titulo}} em {{data_candidatura}}. Painel: {{painel_url}}. Portal ERP Jobs.',
        },
        'en-US': {
            'subject': 'New application for {{vaga_titulo}}',
            'html_body': '<p>Hello, {{responsavel_nome}}.</p><p>{{empresa_nome}} received a new application for <strong>{{vaga_titulo}}</strong> on {{data_candidatura}}.</p><p><a href="{{painel_url}}">View applications in your dashboard</a></p><p>Portal ERP Jobs</p>',
            'text_body': 'Hello, {{responsavel_nome}}. {{empresa_nome}} received a new application for {{vaga_titulo}} on {{data_candidatura}}. Dashboard: {{painel_url}}. Portal ERP Jobs.',
        },
        'es-ES': {
            'subject': 'Nueva candidatura para {{vaga_titulo}}',
            'html_body': '<p>Hola, {{responsavel_nome}}.</p><p>{{empresa_nome}} ha recibido una nueva candidatura para la vacante <strong>{{vaga_titulo}}</strong> el {{data_candidatura}}.</p><p><a href="{{painel_url}}">Ver candidaturas en el panel</a></p><p>Portal ERP Jobs</p>',
            'text_body': 'Hola, {{responsavel_nome}}. {{empresa_nome}} ha recibido una nueva candidatura para la vacante {{vaga_titulo}} el {{data_candidatura}}. Panel: {{painel_url}}. Portal ERP Jobs.',
        },
    },
}
DEFAULT_TEXTS[APPLICATION_CREATED]['es-MX'] = DEFAULT_TEXTS[APPLICATION_CREATED]['es-ES']
LOCALES = ('pt-BR', 'en-US', 'es-ES', 'es-MX')
PLACEHOLDER = re.compile(r'\{\{\s*([a-z_]+)\s*\}\}')
TECHNICAL_DOMAIN = '@sem-login.jobs.invalid'
ELIGIBLE_ROLES = ('owner', 'admin', 'hr')
MAILBOX = re.compile(
    r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$")
PENDING_MAX_AGE = timedelta(hours=24)   # a queued notice older than this is dropped, never sent late
PROCESSING_LEASE = timedelta(minutes=5)  # longer than the provider timeout; an abandoned attempt becomes 'unknown'
ALLOWED_TAGS = {'p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'a', 'h2', 'h3', 'span', 'div'}
VOID_TAGS = {'br'}
MAX_HTML = 20000
MAX_TEXT = 10000


def enabled():
    return current_app.config.get('EMAIL_EVENTS_ENABLED') is True


def _csv(name, default):
    raw = current_app.config.get(name)
    raw = default if raw is None else raw
    return {v.strip() for v in str(raw).split(',') if v.strip()}


def site_allowed(site):
    """Package 1 hard ceiling: configuration can restrict BR/pt-BR, never expand it."""
    return bool(site and site.is_active
                and site.code == 'BR' and site.default_locale == 'pt-BR'
                and site.code in _csv('EMAIL_EVENTS_ALLOWED_SITES', 'BR')
                and site.default_locale in _csv('EMAIL_EVENTS_ALLOWED_LOCALES', 'pt-BR'))


def valid_mailbox(value):
    """Exactly one plain mailbox: no names, lists, separators or angle brackets."""
    return (isinstance(value, str) and value == value.strip() and len(value) <= 254
            and bool(MAILBOX.fullmatch(value)) and not value.lower().endswith(TECHNICAL_DOMAIN))


class _HtmlChecker(HTMLParser):
    """Allowlist parser. In template mode a link must be exactly {{painel_url}}; rendered mode checks the real URL."""

    def __init__(self, expected_href):
        super().__init__(convert_charrefs=False)
        self.expected_href, self.problems, self.stack = expected_href, [], []

    def _bad(self, code):
        if code not in self.problems:
            self.problems.append(code)

    def handle_starttag(self, tag, attrs):
        if tag not in ALLOWED_TAGS:
            return self._bad('tag_not_allowed')
        if tag == 'a':
            names = [k for k, _ in attrs]
            if names != ['href'] or (attrs[0][1] or '').strip() != self.expected_href:
                self._bad('link_not_allowed')
        elif attrs:
            self._bad('attribute_not_allowed')
        if tag not in VOID_TAGS:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID_TAGS and self.stack and self.stack[-1] == tag:
            self.stack.pop()

    def handle_endtag(self, tag):
        if tag in VOID_TAGS:
            return
        if not self.stack or self.stack[-1] != tag:
            return self._bad('unbalanced')
        self.stack.pop()

    def handle_data(self, data):
        if '<' in data:
            self._bad('stray_markup')

    def handle_comment(self, data):
        self._bad('comment_not_allowed')

    def handle_decl(self, decl):
        self._bad('declaration_not_allowed')

    def handle_pi(self, data):
        self._bad('declaration_not_allowed')

    def unknown_decl(self, data):
        self._bad('declaration_not_allowed')


def check_html(html, expected_href):
    if not isinstance(html, str) or len(html) > MAX_HTML:
        return ['too_long']
    checker = _HtmlChecker(expected_href)
    try:
        checker.feed(html)
        checker.close()
    except Exception:
        return ['unparseable']
    if checker.stack:
        checker._bad('unbalanced')
    return checker.problems


def validate_content(event_key, subject, html, text):
    """Return a list of {field, code} problems; empty means valid."""
    allowed = set(EVENTS[event_key]['variables'])
    problems = []
    for field, value in (('subject', subject), ('html_body', html), ('text_body', text)):
        if not isinstance(value, str) or not value.strip():
            problems.append({'field': field, 'code': 'required'})
            continue
        if field == 'subject' and (len(value) > 200 or '\n' in value or '\r' in value):
            problems.append({'field': field, 'code': 'invalid_subject'})
        if field == 'text_body' and len(value) > MAX_TEXT:
            problems.append({'field': field, 'code': 'too_long'})
        if field == 'html_body':
            for code in check_html(value, '{{painel_url}}'):
                problems.append({'field': field, 'code': 'unsafe_html', 'reason': code})
        leftovers = PLACEHOLDER.sub('', value)
        if '{{' in leftovers or '}}' in leftovers:
            problems.append({'field': field, 'code': 'malformed_placeholder'})
        unknown = sorted({m for m in PLACEHOLDER.findall(value) if m not in allowed})
        if unknown:
            problems.append({'field': field, 'code': 'unknown_variable', 'variables': unknown})
    return problems


def render(version, values):
    """Escape per context; the provider never substitutes variables."""
    def sub(template, fn):
        return PLACEHOLDER.sub(lambda m: fn(str(values[m.group(1)])), template)
    subject = sub(version.subject, lambda v: v.replace('\r', ' ').replace('\n', ' '))
    html = sub(version.html_body, lambda v: escape(v, quote=True))
    text = sub(version.text_body, lambda v: v)
    return subject, html, text


def _valid_render(subject, html, text, href):
    """Validate every final body, including placeholders introduced by business data."""
    return bool(isinstance(subject, str) and subject.strip() and len(subject) <= 200
                and not any(ord(c) < 32 or ord(c) == 127 for c in subject)
                and isinstance(text, str) and text.strip() and len(text) <= MAX_TEXT
                and isinstance(html, str) and html.strip() and not check_html(html, href)
                and not any('{{' in value or '}}' in value for value in (subject, html, text)))


def format_date(moment, timezone, locale):
    """Convert a naive UTC moment to the site's timezone and format by locale."""
    try:
        zone = ZoneInfo(timezone)
    except Exception:
        zone = ZoneInfo('UTC')
    local = (moment or datetime.utcnow()).replace(tzinfo=ZoneInfo('UTC')).astimezone(zone)
    pattern = '%m/%d/%Y %I:%M %p' if str(locale).lower().startswith('en') else '%d/%m/%Y %H:%M'
    return local.strftime(pattern)


def _mask(address):
    local, _, domain = address.partition('@')
    return f"{local[:1]}***@{domain}" if domain else '***'


def _eligible_member(member, company_id, roles=ELIGIBLE_ROLES):
    """Same recruiting eligibility as regional_access: active account/link, accepted, can view candidates."""
    if not member or member.company_id != company_id or member.is_active is not True or member.invitation_accepted is not True:
        return None
    if member.role not in roles or not member.can_view_candidates():
        return None
    user = db.session.get(User, member.user_id)
    if not (user and user.is_active is True and user.user_type == 'company' and valid_mailbox(user.email)):
        return None
    return user


def resolve_recipient(job, company, company_site):
    """Return (member_or_None, address, reason). Order: job responsible -> site contact -> account owner.
    The account owner must be the single eligible owner and match Company.user_id; ambiguity is a blocker."""
    from src.models.company import CompanyStatus
    if not (job and company and job.company_id == company.id and company_site
            and company_site.company_id == company.id and company_site.site_id == job.site_id
            and company_site.status == CompanyStatus.APPROVED):
        return None, None, 'none'
    if job.responsible_company_user_id:
        member = db.session.get(CompanyUser, job.responsible_company_user_id)
        user = _eligible_member(member, company.id)
        if user:
            return member, user.email, 'job_responsible'
    contact = (company_site.application_contact_email if company_site else None) or ''
    if valid_mailbox(contact):
        return None, contact, 'company_contact'
    owners = []
    for member in CompanyUser.query.filter_by(company_id=company.id, role='owner').all():
        user = _eligible_member(member, company.id, roles=('owner',))
        if user:
            owners.append((member, user))
    if len(owners) == 1 and owners[0][1].id == company.user_id:
        member, user = owners[0]
        return member, user.email, 'account_owner'
    return None, None, 'none'


def _business_block(application, job, site):
    from src.models.application import ApplicationStatus
    from src.services.jobs import ACTIVE_JOB_STATUSES
    if not (application and job and site and application.site_id == site.id == job.site_id):
        return 'scope_mismatch'
    if application.status == ApplicationStatus.WITHDRAWN:
        return 'application_withdrawn'
    if not (job.is_active is True and job.status in ACTIVE_JOB_STATUSES):
        return 'job_inactive'
    if job.expires_at is not None and job.expires_at <= datetime.utcnow():
        return 'job_expired'
    return None


def _insert_outbox(values):
    """Conflict handling targets ONLY idempotency_key; all other DB errors propagate.

    No nested transaction/savepoint (SQLite legacy transaction mode can prematurely commit it).
    Flush all business writes first, then use the native targeted insert in that same transaction.
    """
    db.session.flush()
    dialect = db.session.get_bind().dialect.name
    if dialect == 'sqlite':
        from sqlalchemy.dialects.sqlite import insert
    elif dialect == 'postgresql':
        from sqlalchemy.dialects.postgresql import insert
    else:
        raise RuntimeError('Email outbox requires a supported targeted-conflict dialect')
    result = db.session.execute(insert(EmailOutbox).values(**values).on_conflict_do_nothing(
        index_elements=['idempotency_key']))
    if result.rowcount == 0:
        existing = EmailOutbox.query.filter_by(idempotency_key=values['idempotency_key']).one()
        if any(getattr(existing, field) != values[field]
               for field in ('application_id', 'site_id', 'company_id', 'event_key')):
            raise ValueError('Email outbox idempotency identity mismatch')
        return False
    return values['status'] == 'pending'


def enqueue_application_created(application):
    """Before the caller's commit: persist business/event atomically, never swallow DB errors.

    Off gates and missing resources are recorded as terminal outcomes, not future backlog.
    Published version is fixed here; republishing never substitutes a later version.
    Returns True only for a newly inserted pending notice. Does not commit or send.
    """
    from src.models.company import Company, CompanySite, CompanyStatus
    from src.models.job import Job
    from src.models.site import Site
    from src.services.regional_urls import trusted_regional_base_url
    db.session.flush()
    if application.id is None:
        raise ValueError('Application must be persisted before enqueue')
    site = db.session.get(Site, application.site_id)
    job = db.session.get(Job, application.job_id)
    detail = _business_block(application, job, site)
    status, version, member, address = 'skipped', None, None, None
    if not detail:
        if not enabled():
            detail = 'gate_disabled'
        elif not site_allowed(site):
            detail = 'site_not_allowed'
        else:
            rule = EmailRule.query.filter_by(site_id=site.id, event_key=APPLICATION_CREATED).first()
            if not rule or rule.is_enabled is not True:
                detail = 'rule_disabled'
            else:
                company = db.session.get(Company, job.company_id)
                company_site = CompanySite.query.filter_by(company_id=job.company_id, site_id=site.id).first()
                if not company or not company_site or company_site.status != CompanyStatus.APPROVED:
                    detail = 'company_not_approved'
                else:
                    template = EmailTemplate.query.filter_by(site_id=site.id, event_key=APPLICATION_CREATED,
                                                             locale=site.default_locale, is_active=True).first()
                    version = template.published() if template else None
                    if not version:
                        status, detail = 'no_template', None
                    else:
                        member, address, reason = resolve_recipient(job, company, company_site)
                        if not address:
                            status, detail = 'no_recipient', None
                        elif not trusted_regional_base_url(site):
                            detail = 'untrusted_origin'
                        elif validate_content(APPLICATION_CREATED, version.subject, version.html_body, version.text_body):
                            detail = 'invalid_template'
                        else:
                            status, detail = 'pending', reason
    return _insert_outbox({
        'site_id': application.site_id, 'event_key': APPLICATION_CREATED, 'application_id': application.id,
        'company_id': job.company_id if job else None, 'status': status, 'detail': detail,
        'idempotency_key': f'{APPLICATION_CREATED}:{application.id}',
        'template_version_id': version.id if version else None,
        'recipient_user_id': member.user_id if member else None,
        'recipient_masked': _mask(address) if address else None,
    })


def _finish(row_id, status, detail=None):
    EmailOutbox.query.filter_by(id=row_id, status='processing').update(
        {'status': status, 'detail': detail, 'updated_at': datetime.utcnow()}, synchronize_session=False)
    db.session.commit()


def suppress_pending(*, site_id=None, event_key=None, detail='rule_disabled'):
    """Transactional suppression hook for gate/rule changes. The caller owns the commit.

    Never touches processing/unknown/accepted rows and never schedules any delivery.
    """
    query = EmailOutbox.query.filter_by(status='pending', is_test=False)
    if site_id is not None:
        query = query.filter_by(site_id=site_id)
    if event_key is not None:
        query = query.filter_by(event_key=event_key)
    return query.update({'status': 'skipped', 'detail': detail, 'updated_at': datetime.utcnow()},
                        synchronize_session=False)


def _mark_unknown(row_id, detail):
    """After an attempt crash, do not risk a second provider submission.

    If even this independent DB write fails, the durable claim stays processing and lease recovery
    later moves it to unknown, never pending. Logs contain neither exception payload nor mailbox.
    """
    db.session.rollback()
    try:
        _finish(row_id, 'unknown', detail)
    except Exception:
        db.session.rollback()
        current_app.logger.error('email_events: unknown outcome persistence unavailable; claim retained id=%s', row_id)


def _deliver(row_id):
    """Revalidate everything at send time, then make exactly one provider call."""
    from src.models.application import Application
    from src.models.company import Company, CompanySite, CompanyStatus
    from src.models.job import Job
    from src.models.site import Site
    from src.services.regional_urls import trusted_regional_base_url
    row = db.session.get(EmailOutbox, row_id)
    if not row or row.status != 'processing':
        return
    if row.event_key != APPLICATION_CREATED or row.is_test:
        return _finish(row_id, 'skipped', 'event_not_integrated')
    application = db.session.get(Application, row.application_id) if row.application_id else None
    site = db.session.get(Site, row.site_id)
    job = db.session.get(Job, application.job_id) if application else None
    detail = _business_block(application, job, site)
    if detail:
        return _finish(row_id, 'skipped', detail)
    if row.company_id != job.company_id:
        return _finish(row_id, 'skipped', 'scope_mismatch')
    if not enabled():
        return _finish(row_id, 'skipped', 'gate_disabled')
    if not site_allowed(site):
        return _finish(row_id, 'skipped', 'site_not_allowed')
    rule = EmailRule.query.filter_by(site_id=site.id, event_key=APPLICATION_CREATED).first()
    if not rule or rule.is_enabled is not True:
        return _finish(row_id, 'skipped', 'rule_disabled')
    if rule.updated_at and row.created_at < rule.updated_at:
        return _finish(row_id, 'skipped', 'rule_reconfigured')
    company = db.session.get(Company, job.company_id)
    company_site = CompanySite.query.filter_by(company_id=job.company_id, site_id=site.id).first()
    if not company or not company_site or company_site.status != CompanyStatus.APPROVED:
        return _finish(row_id, 'skipped', 'company_not_approved')
    version = db.session.get(EmailTemplateVersion, row.template_version_id) if row.template_version_id else None
    template = db.session.get(EmailTemplate, version.template_id) if version else None
    # Archived published revisions remain valid pins; drafts/unpublished or cross-scope revisions do not.
    if not (version and template and template.is_active is True and template.site_id == site.id
            and template.event_key == row.event_key and template.locale == site.default_locale
            and version.status in ('published', 'archived') and version.published_at is not None):
        return _finish(row_id, 'no_template')
    if validate_content(row.event_key, version.subject, version.html_body, version.text_body):
        return _finish(row_id, 'skipped', 'invalid_template')
    member, address, reason = resolve_recipient(job, company, company_site)
    if not address:
        return _finish(row_id, 'no_recipient')
    base = trusted_regional_base_url(site)
    if not base:
        return _finish(row_id, 'skipped', 'untrusted_origin')
    painel = f'{base}/empresa/dashboard'
    values = {
        'responsavel_nome': (member.name if member and member.name else '') or company.company_name,
        'empresa_nome': company_site.display_name or company.company_name,
        'vaga_titulo': job.title,
        'data_candidatura': format_date(application.applied_at, site.timezone, site.default_locale),
        'painel_url': painel,
    }
    subject, html, text = render(version, values)
    if not _valid_render(subject, html, text, painel):
        return _finish(row_id, 'skipped', 'invalid_render')
    row.recipient_masked, row.detail = _mask(address), reason
    row.recipient_user_id = member.user_id if member else None
    # Durable claim and final recipient metadata MUST be committed before crossing the provider boundary.
    db.session.commit()
    try:
        mail.send_transactional_email(recipient=address, subject=subject, text=text, html=html)
        status, detail = 'accepted', reason
    except mail.EmailAcceptanceUnknown:
        status, detail = 'unknown', 'acceptance_unknown'
    except mail.EmailDeliveryUnavailable:
        status, detail = 'failed', 'delivery_unavailable'
    except Exception:
        status, detail = 'unknown', 'provider_unexpected'
    try:
        _finish(row_id, status, detail)
    except Exception:
        _mark_unknown(row_id, 'receipt_persistence_error')


def process_pending(limit=20):
    """Finite native processor. Terminal outcomes/abandoned attempts are never retried."""
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= 1000:
        raise ValueError('limit must be an integer between 1 and 1000')
    now = datetime.utcnow()
    EmailOutbox.query.filter(EmailOutbox.status == 'processing',
                            db.or_(EmailOutbox.started_at.is_(None), EmailOutbox.started_at < now - PROCESSING_LEASE)).update(
        {'status': 'unknown', 'detail': 'abandoned_attempt', 'updated_at': now}, synchronize_session=False)
    EmailOutbox.query.filter(EmailOutbox.status == 'pending', EmailOutbox.created_at < now - PENDING_MAX_AGE).update(
        {'status': 'skipped', 'detail': 'expired', 'updated_at': now}, synchronize_session=False)
    if not enabled():
        suppress_pending(detail='gate_disabled')
        db.session.commit()
        return 0
    db.session.commit()
    done = 0
    for (row_id,) in db.session.query(EmailOutbox.id).filter_by(status='pending', is_test=False).order_by(EmailOutbox.id).limit(limit).all():
        claimed = EmailOutbox.query.filter_by(id=row_id, status='pending').update(
            {'status': 'processing', 'started_at': datetime.utcnow(), 'updated_at': datetime.utcnow(),
             'attempts': EmailOutbox.attempts + 1},
            synchronize_session=False)
        db.session.commit()
        if claimed != 1:
            continue
        try:
            _deliver(row_id)
        except Exception:
            _mark_unknown(row_id, 'processor_unexpected')
        done += 1
    return done


def eligible_responsibles(company_id):
    """Active team members who may receive application notices for a company's jobs."""
    rows = CompanyUser.query.filter(CompanyUser.company_id == company_id).order_by(CompanyUser.id).all()
    out = []
    for member in rows:
        user = _eligible_member(member, company_id)
        if user:
            out.append({'id': member.id, 'name': member.name or '', 'role': member.role, 'email_masked': _mask(user.email)})
    return out


def apply_responsible(job, data):
    """Validate and set job.responsible_company_user_id from a request payload (only when the key is present)."""
    if 'responsible_company_user_id' not in data:
        return
    value = data.get('responsible_company_user_id')
    if value in (None, '', 0):
        job.responsible_company_user_id = None
        return
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError('Responsável inválido')
    if value not in {m['id'] for m in eligible_responsibles(job.company_id)}:
        raise ValueError('Responsável deve ser membro ativo da empresa (owner, admin ou hr) com e-mail real')
    job.responsible_company_user_id = value


def responsible_payload(job):
    member = db.session.get(CompanyUser, job.responsible_company_user_id) if job.responsible_company_user_id else None
    return {'responsible_company_user_id': member.id if member else None,
            'responsible_name': (member.name or '') if member else None}
