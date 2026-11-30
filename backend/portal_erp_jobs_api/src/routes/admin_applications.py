"""Read-only, minimum-data administrative applications API.

All queries require the application, job, candidate presence and company
presence to belong to the server-resolved site. Status counts use all list
filters EXCEPT status, so the summary remains useful while switching states.
No resume/contact data, history reasons, outbox or write operations are used.
"""
from datetime import date, datetime, time, timezone
from functools import wraps
import re
from zoneinfo import ZoneInfo

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import and_, func, or_

from src.config import db
from src.models import AdminPermission, Candidate, CandidateSite, Company, CompanySite, Job
from src.models.application import Application, ApplicationStatus, ApplicationStatusEvent
from src.regional_context import get_current_site
from src.routes.admin import admin_required
from src.services.jobs import text_contains


admin_applications_bp = Blueprint('admin_applications', __name__, url_prefix='/api/admin/applications')
FILTERS = frozenset({'page', 'per_page', 'q', 'status', 'company_id', 'job_id', 'date_from', 'date_to'})
MAX_INTEGER = 2147483647
MAX_SEARCH_LENGTH = 255


@admin_applications_bp.after_app_request
def applications_no_store(response):
    # App-level hook also covers router 404/405 and regional-context/JWT errors.
    path = request.path
    if path == '/api/admin/applications' or path.startswith('/api/admin/applications/'):
        response.headers['Cache-Control'] = 'no-store'
    return response


def _safe_read(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        try:
            with db.session.no_autoflush:
                return view(*args, **kwargs)
        except Exception:
            # Do not expose SQL, filters, candidate data or history reasons.
            current_app.logger.error('Administrative applications read failed')
            return jsonify({'error': 'Não foi possível consultar as candidaturas'}), 500
    return wrapper


def _invalid_filter(message):
    return jsonify({'code': 'invalid_filter', 'error': message}), 400


def _positive_integer(name, default=None):
    raw = request.args.get(name)
    if raw is None:
        return default
    if not re.fullmatch(r'[0-9]{1,10}', raw):
        raise ValueError(f'{name} deve ser um inteiro positivo')
    value = int(raw)
    if value < 1 or value > MAX_INTEGER:
        raise ValueError(f'{name} deve ser um inteiro positivo até {MAX_INTEGER}')
    return value


def _date_arg(name):
    raw = request.args.get(name)
    if raw is None:
        return None
    if not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', raw):
        raise ValueError(f'{name} deve usar YYYY-MM-DD')
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise ValueError(f'{name} deve ser uma data válida em YYYY-MM-DD') from None


def _filters(site):
    if set(request.args) - FILTERS:
        raise ValueError('Parâmetro de filtro desconhecido')
    if any(len(request.args.getlist(name)) != 1 for name in request.args):
        raise ValueError('Parâmetros de filtro não podem ser repetidos')
    page = _positive_integer('page', 1)
    per_page = min(_positive_integer('per_page', 25), 100)
    company_id = _positive_integer('company_id')
    job_id = _positive_integer('job_id')
    search = request.args.get('q', '').strip()
    if len(search) > MAX_SEARCH_LENGTH or any(ord(char) < 32 or ord(char) == 127 for char in search):
        raise ValueError('q deve ter até 255 caracteres e não conter caracteres de controle')
    status = request.args.get('status')
    if status is not None and status not in ApplicationStatus.ALL:
        raise ValueError('Status de candidatura inválido')
    date_from = _date_arg('date_from')
    date_to = _date_arg('date_to')
    if date_from and date_to and date_from > date_to:
        raise ValueError('date_from não pode ser posterior a date_to')
    lower = upper = None
    if date_from or date_to:
        local_zone = ZoneInfo(site.timezone)
        try:
            # DB DateTime columns are naive UTC. Convert each local boundary
            # separately (not a fixed 24h UTC interval), including DST changes.
            if date_from:
                lower = datetime.combine(date_from, time.min, local_zone).astimezone(timezone.utc).replace(tzinfo=None)
            if date_to:
                upper = datetime.combine(date_to, time.max, local_zone).astimezone(timezone.utc).replace(tzinfo=None)
        except (OverflowError, ValueError):
            raise ValueError('Limite de data fora do intervalo suportado') from None
    return page, per_page, search, status, company_id, job_id, lower, upper


def _candidate_name():
    return func.trim(func.coalesce(Candidate.first_name, '') + ' ' + func.coalesce(Candidate.last_name, ''))


def _company_name():
    return func.coalesce(func.nullif(CompanySite.display_name, ''), Company.company_name)


def _scoped_query(site):
    # Scalar projection avoids loading private dossiers or eager global site
    # memberships. One row per application; memberships are unique by site.
    return (
        db.session.query(
            Application.id.label('id'), Application.applied_at.label('applied_at'),
            Application.updated_at.label('updated_at'), Application.status.label('status'),
            Candidate.id.label('candidate_id'), _candidate_name().label('candidate_name'),
            Job.id.label('job_id'), Job.title.label('job_title'),
            Company.id.label('company_id'), _company_name().label('company_name'),
        )
        .select_from(Application)
        .join(Job, and_(Job.id == Application.job_id, Job.site_id == site.id))
        .join(Candidate, Candidate.id == Application.candidate_id)
        .join(CandidateSite, and_(CandidateSite.candidate_id == Candidate.id, CandidateSite.site_id == site.id))
        .join(Company, Company.id == Job.company_id)
        .join(CompanySite, and_(CompanySite.company_id == Company.id, CompanySite.site_id == site.id))
        .filter(Application.site_id == site.id)
    )


def _utc_iso(value):
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')


def _item(row):
    return {
        'id': row.id, 'applied_at': _utc_iso(row.applied_at), 'status': row.status,
        'candidate': {'id': row.candidate_id, 'name': row.candidate_name},
        'job': {'id': row.job_id, 'title': row.job_title},
        'company': {'id': row.company_id, 'name': row.company_name},
    }


@admin_applications_bp.route('', methods=['GET'])
@admin_required(permission=AdminPermission.VIEW_APPLICATIONS)
@_safe_read
def list_applications():
    site = get_current_site()
    try:
        page, per_page, search, status, company_id, job_id, lower, upper = _filters(site)
    except ValueError as exc:
        return _invalid_filter(str(exc))
    base = _scoped_query(site)
    if search:
        base = base.filter(or_(
            text_contains(_candidate_name(), search), text_contains(Job.title, search),
            text_contains(_company_name(), search),
        ))
    if company_id is not None:
        base = base.filter(Company.id == company_id)
    if job_id is not None:
        base = base.filter(Job.id == job_id)
    if lower is not None:
        base = base.filter(Application.applied_at >= lower)
    if upper is not None:
        base = base.filter(Application.applied_at <= upper)
    counts = dict.fromkeys(ApplicationStatus.ALL, 0)
    for key, count in base.with_entities(Application.status, func.count(Application.id)).group_by(Application.status).all():
        counts[key] = count
    query = base.filter(Application.status == status) if status is not None else base
    total = query.count()
    rows = query.order_by(Application.applied_at.desc(), Application.id.desc()).limit(per_page).offset((page - 1) * per_page).all()
    return jsonify({
        'items': [_item(row) for row in rows], 'total': total, 'page': page,
        'pages': (total + per_page - 1) // per_page, 'per_page': per_page,
        'status_counts': counts,
        'site': {'code': site.code, 'timezone': site.timezone, 'locale': site.default_locale},
    }), 200


@admin_applications_bp.route('/<int:application_id>', methods=['GET'])
@admin_required(permission=AdminPermission.VIEW_APPLICATIONS)
@_safe_read
def application_detail(application_id):
    row = _scoped_query(get_current_site()).filter(Application.id == application_id).first()
    if row is None:
        return jsonify({'error': 'Candidatura não encontrada'}), 404
    # Resolve the regional application first; never query unscoped history or
    # use the general to_dict() which exposes history reasons.
    events = (
        db.session.query(
            ApplicationStatusEvent.id, ApplicationStatusEvent.from_status,
            ApplicationStatusEvent.to_status, ApplicationStatusEvent.actor_role,
            ApplicationStatusEvent.changed_at,
        )
        .filter(ApplicationStatusEvent.application_id == row.id)
        .order_by(ApplicationStatusEvent.changed_at.asc(), ApplicationStatusEvent.id.asc())
        .all()
    )
    payload = _item(row)
    payload['updated_at'] = _utc_iso(row.updated_at)
    payload['history'] = [{
        'id': event.id, 'from_status': event.from_status, 'to_status': event.to_status,
        'actor_role': event.actor_role, 'changed_at': _utc_iso(event.changed_at),
    } for event in events]
    return jsonify(payload), 200
