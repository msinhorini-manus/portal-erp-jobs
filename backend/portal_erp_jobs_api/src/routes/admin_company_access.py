"""Regional administrative invitations. No migrations, no structural-owner writes."""
from datetime import datetime
import re
import secrets

from flask import Blueprint, jsonify, request
from sqlalchemy.orm import joinedload

from src.config import db
from src.models import AdminPermission, CompanyUser, User, CompanyStatus
from src.models.company_team import CompanyInvitation, CompanyInvitationStatus
from src.regional_context import get_current_site
from src.routes.admin import admin_required, _current_admin, _site_company, _audit_admin
from src.routes.admin_access import _safe_operation
from src.routes.company_team import ROLES, INVITATION_TTL, _token_hash, _audit, _send_invitation
from src.services.regional_urls import trusted_regional_base_url

admin_company_access_bp = Blueprint('admin_company_access', __name__, url_prefix='/api/admin/companies')


@admin_company_access_bp.after_app_request
def company_access_no_store(response):
    # Also covers regional-context/router/JWT failures and wrong methods.
    path = request.path
    if path.startswith('/api/admin/companies/') and any(part in path.split('/') for part in ('access', 'invitations')):
        response.headers['Cache-Control'] = 'no-store'
    return response


def _company(company_id):
    row = _site_company(company_id)
    if not row:
        return None, (jsonify({'error': 'Empresa não encontrada neste site'}), 404)
    if row[1].status != CompanyStatus.APPROVED:
        return None, (jsonify({'error': 'Empresa ainda não está aprovada neste site'}), 403)
    return row, None


def _payload(invitation):
    data = invitation.to_dict()
    if data['status'] == CompanyInvitationStatus.PENDING and invitation.expires_at <= datetime.utcnow():
        data['status'] = CompanyInvitationStatus.EXPIRED
    for key in ('expires_at', 'created_at'):
        if data[key]:
            data[key] += 'Z'
    return data


def _event(company_id, action, invitation):
    admin = _current_admin()
    details = {'invitation_id': invitation.id, 'role': invitation.role, 'delivery': 'manual', 'admin_id': admin.id}
    _audit(company_id, get_current_site().id, admin.user_id, action, details=details)
    _audit_admin('company.' + action, 'company', company_id, details=details)


def _existing_email_error(email):
    user = User.query.filter(db.func.lower(User.email) == email).first()
    if user and user.user_type != 'company':
        return jsonify({'error': 'Este e-mail não pode ser convidado para uma equipe empresarial'}), 409
    if user and CompanyUser.query.filter_by(user_id=user.id, is_active=True).first():
        return jsonify({'error': 'Este e-mail já pertence a uma equipe empresarial ativa'}), 409
    return None


def _deliver(invitation, company, action, status):
    site = get_current_site()
    if not trusted_regional_base_url(site):
        db.session.rollback()
        return jsonify({'error': 'Base regional segura de convite indisponível'}), 503
    raw_token = secrets.token_urlsafe(32)
    invitation.token_hash = _token_hash(raw_token)
    invitation.expires_at = datetime.utcnow() + INVITATION_TTL
    invitation.invited_by_user_id = _current_admin().user_id  # Admin has its own FK User.
    invitation.status = CompanyInvitationStatus.PENDING
    invitation.updated_at = datetime.utcnow()
    db.session.add(invitation)
    db.session.flush()
    delivery, url = _send_invitation(invitation, raw_token, company.company_name, site, manual_only=True)
    _event(company.id, action, invitation)
    db.session.commit()
    return jsonify({'invitation': _payload(invitation), 'delivery': delivery, 'invitation_url': url}), status


@admin_company_access_bp.route('/<int:company_id>/access', methods=['GET'])
@admin_required(permission=AdminPermission.MANAGE_COMPANY_ACCESS)
@_safe_operation
def company_access(company_id):
    row, error = _company(company_id)
    if error:
        return error
    members = CompanyUser.query.options(joinedload(CompanyUser.user)).filter_by(company_id=company_id).order_by(CompanyUser.id).all()
    invitations = CompanyInvitation.query.filter_by(company_id=company_id, site_id=get_current_site().id).order_by(CompanyInvitation.id.desc()).all()
    return jsonify({
        'members': [{'id': m.id, 'name': m.name, 'email': m.user.email, 'position': m.position,
                     'role': m.role, 'is_active': bool(m.is_active), 'invitation_accepted': bool(m.invitation_accepted)} for m in members],
        'invitations': [_payload(i) for i in invitations],
        'site': {'timezone': get_current_site().timezone, 'locale': get_current_site().default_locale},
    }), 200


@admin_company_access_bp.route('/<int:company_id>/invitations', methods=['POST'])
@admin_required(permission=AdminPermission.MANAGE_COMPANY_ACCESS)
@_safe_operation
def create_invitation(company_id):
    row, error = _company(company_id)
    if error:
        return error
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'O corpo da requisição deve ser um objeto JSON'}), 400
    values = {}
    for key, limit in (('name', 255), ('email', 255), ('position', 100), ('role', 50)):
        value = data.get(key, 'owner' if key == 'role' else '')
        if key == 'position' and value is None:
            value = ''
        if not isinstance(value, str) or len(value) > limit or any(ord(c) < 32 or ord(c) == 127 for c in value):
            return jsonify({'error': 'Campos inválidos ou acima do limite permitido'}), 400
        values[key] = value.strip()
    values['email'] = values['email'].lower()
    values['role'] = values['role'].lower()
    if not values['name'] or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', values['email']) or values['email'].endswith('@sem-login.jobs.invalid'):
        return jsonify({'error': 'Nome e e-mail válidos são obrigatórios; contas técnicas não podem ser convidadas'}), 400
    if values['role'] not in ROLES:
        return jsonify({'error': 'Papel inválido'}), 400
    error = _existing_email_error(values['email'])
    if error:
        return error
    pending = CompanyInvitation.query.filter_by(company_id=company_id, site_id=get_current_site().id,
                                               email=values['email'], status=CompanyInvitationStatus.PENDING).first()
    if pending and pending.expires_at > datetime.utcnow():
        return jsonify({'error': 'Já existe convite pendente para este e-mail; use reenviar'}), 409
    if pending:
        pending.status = CompanyInvitationStatus.EXPIRED
    invitation = CompanyInvitation(company_id=company_id, site_id=get_current_site().id,
                                   name=values['name'], email=values['email'], role=values['role'], position=values['position'] or None)
    return _deliver(invitation, row[0], 'invitation.created', 201)


def _invitation(company_id, invitation_id):
    row, error = _company(company_id)
    if error:
        return None, None, error
    invitation = CompanyInvitation.query.filter_by(id=invitation_id, company_id=company_id, site_id=get_current_site().id).with_for_update().first()
    if not invitation or invitation.status not in (CompanyInvitationStatus.PENDING, CompanyInvitationStatus.EXPIRED):
        return None, None, (jsonify({'error': 'Convite pendente não encontrado'}), 404)
    return row[0], invitation, None


@admin_company_access_bp.route('/<int:company_id>/invitations/<int:invitation_id>/resend', methods=['POST'])
@admin_required(permission=AdminPermission.MANAGE_COMPANY_ACCESS)
@_safe_operation
def resend_invitation(company_id, invitation_id):
    company, invitation, error = _invitation(company_id, invitation_id)
    if error:
        return error
    error = _existing_email_error(invitation.email)
    if error:
        return error
    return _deliver(invitation, company, 'invitation.resent', 200)


@admin_company_access_bp.route('/<int:company_id>/invitations/<int:invitation_id>', methods=['DELETE'])
@admin_required(permission=AdminPermission.MANAGE_COMPANY_ACCESS)
@_safe_operation
def cancel_invitation(company_id, invitation_id):
    _, invitation, error = _invitation(company_id, invitation_id)
    if error:
        return error
    if invitation.status != CompanyInvitationStatus.PENDING:
        return jsonify({'error': 'Convite pendente não encontrado'}), 404
    invitation.status = CompanyInvitationStatus.CANCELLED
    invitation.token_hash = _token_hash(secrets.token_urlsafe(32))
    _event(company_id, 'invitation.cancelled', invitation)
    db.session.commit()
    return jsonify({'message': 'Convite cancelado'}), 200
