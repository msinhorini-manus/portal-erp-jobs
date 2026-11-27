"""Regional candidate profile, discovery and privacy routes."""
from pathlib import Path
from urllib.parse import unquote, urlsplit

from flask import Blueprint, current_app, jsonify, request, send_file
from flask_jwt_extended import get_jwt_identity, jwt_required

from src.config import db
from src.models.application import Application
from src.models.candidate import Candidate, CandidateSite, CandidateSkill
from src.models.education import Education
from src.models.experience import Experience
from src.models.job import Job, Skill
from src.regional_access import get_candidate_access, get_company_access
from src.regional_context import get_current_site
from src.services.jobs import optional_int_arg, pagination_args, text_contains

candidates_bp = Blueprint("candidates", __name__, url_prefix="/api/candidates")


def _company_applications(candidate_id, company_id, site_id):
    return (Application.query.join(Job, Application.job_id == Job.id).filter(
        Application.candidate_id == candidate_id,
        Application.site_id == site_id,
        Job.site_id == site_id,
        Job.company_id == company_id,
    ).order_by(Application.applied_at.desc(), Application.id.desc()))


def _resume_file(candidate):
    """Resolve only existing local files under uploads; never fetch remote URLs."""
    raw = candidate.resume_url
    if not raw or not isinstance(raw, str):
        return None
    try:
        url = urlsplit(raw)
        if url.scheme or url.netloc or url.query or url.fragment:
            return None
        decoded = unquote(url.path)
        if "\x00" in decoded or "\\" in decoded or ".." in Path(decoded).parts:
            return None
        root = Path(current_app.config.get("CANDIDATE_RESUME_UPLOAD_DIR") or
                    Path(current_app.instance_path) / "uploads").resolve()
        if decoded.startswith("/uploads/"):
            path = root / decoded[len("/uploads/"):]
        elif decoded.startswith("uploads/"):
            path = root / decoded[len("uploads/"):]
        else:
            path = root / decoded
        path = path.resolve()
        if not path.is_relative_to(root) or not path.is_file():
            return None
        # Supported existing curriculum documents; attachment, never inline.
        if path.suffix.lower() not in {".pdf", ".doc", ".docx"}:
            return None
        return path
    except (OSError, ValueError):
        return None


def _optional_bool_arg(name):
    raw = request.args.get(name)
    if raw in (None, ""):
        return None, None
    normalized = raw.strip().lower()
    if normalized in {"true", "1"}:
        return True, None
    if normalized in {"false", "0"}:
        return False, None
    return None, (jsonify({"error": f"{name} deve ser booleano"}), 400)


def _public_candidate_query(site):
    return (
        db.session.query(Candidate, CandidateSite)
        .join(CandidateSite, CandidateSite.candidate_id == Candidate.id)
        .filter(
            CandidateSite.site_id == site.id,
            CandidateSite.is_active.is_(True),
            CandidateSite.is_discoverable.is_(True),
        )
    )


def _public_profile(candidate, membership, *, include_resume=False):
    payload = candidate.to_public_dict(membership)
    if include_resume:
        payload["experiences"] = [item.to_dict() for item in candidate.experiences]
        payload["educations"] = [item.to_dict() for item in candidate.educations]
        payload["skills"] = [item.to_dict() for item in candidate.skills]
        payload["certifications"] = [item.to_dict() for item in candidate.certifications]
        payload["projects"] = [item.to_dict() for item in candidate.projects]
        payload["languages"] = [item.to_dict() for item in candidate.languages]
    return payload


@candidates_bp.route("/profile", methods=["GET"])
@jwt_required()
def get_my_profile():
    """Return the candidate's private profile for the current site."""
    try:
        candidate, membership, error, status = get_candidate_access()
        if error:
            return error, status
        payload = candidate.to_dict(include_details=True, site_membership=membership)
        payload["email"] = candidate.user.email
        payload["site_membership"] = membership.to_dict()
        return jsonify(payload), 200
    except Exception:
        return jsonify({"error": "Não foi possível carregar o perfil"}), 500


@candidates_bp.route("/profile", methods=["POST", "PUT"])
@jwt_required()
def create_or_update_profile():
    """Update global resume fields and site-local search preferences."""
    try:
        candidate, membership, error, status = get_candidate_access()
        if error:
            return error, status
        data = request.get_json() or {}

        global_fields = {
            "first_name": "first_name",
            "last_name": "last_name",
            "phone": "phone",
            "photo_url": "photo_url",
            "city": "city",
            "state": "state",
            "current_title": "current_title",
            "professional_summary": "professional_summary",
            "years_experience": "years_experience",
            "linkedin_url": "linkedin_url",
            "github_url": "github_url",
            "portfolio_url": "portfolio_url",
        }
        regional_fields = {
            "expected_salary": "expected_salary",
            "salary_currency": "salary_currency",
            "is_actively_looking": "is_actively_looking",
            "available_immediately": "available_immediately",
            "curriculo_publico": "is_discoverable",
            "is_discoverable": "is_discoverable",
        }
        for source, target in global_fields.items():
            if source in data:
                setattr(candidate, target, data[source])
        for source, target in regional_fields.items():
            if source in data:
                setattr(membership, target, data[source])

        db.session.commit()
        return jsonify({
            "message": "Perfil atualizado com sucesso",
            "candidate": candidate.to_dict(include_details=True, site_membership=membership),
        }), 200
    except Exception:
        db.session.rollback()
        return jsonify({"error": "Não foi possível atualizar o perfil"}), 500


@candidates_bp.route("/search", methods=["GET"])
@jwt_required()
def search_candidates():
    """Search opt-in candidates as an approved company in the current site."""
    try:
        site = get_current_site()
        _, _, _, error, status = get_company_access(
            require_approved=True,
            permission="view_candidates",
        )
        if error:
            return error, status

        query_text = request.args.get("q", "").strip()
        city = request.args.get("city", "").strip()
        state = request.args.get("state", "").strip()
        technology = request.args.get("tech", "").strip()
        min_salary, min_salary_error = optional_int_arg("min_salary")
        max_salary, max_salary_error = optional_int_arg("max_salary")
        min_experience, min_experience_error = optional_int_arg("min_experience")
        available_immediately, availability_error = _optional_bool_arg("available_immediately")
        page, per_page, pagination_error = pagination_args()
        numeric_error = next((error for error in (
            min_salary_error,
            max_salary_error,
            min_experience_error,
            availability_error,
            pagination_error,
        ) if error), None)
        if numeric_error:
            return numeric_error
        if min_salary is not None and max_salary is not None and min_salary > max_salary:
            return jsonify({"error": "Faixa salarial inválida"}), 400

        query = _public_candidate_query(site).filter(CandidateSite.is_actively_looking.is_(True))
        if query_text:
            query = query.filter(db.or_(
                text_contains(Candidate.first_name, query_text),
                text_contains(Candidate.last_name, query_text),
                text_contains(Candidate.current_title, query_text),
            ))
        if city:
            query = query.filter(text_contains(Candidate.city, city))
        if state:
            query = query.filter(text_contains(Candidate.state, state))
        if technology:
            query = query.filter(
                Candidate.skills.any(
                    CandidateSkill.skill.has(text_contains(Skill.name, technology))
                )
            )
        if min_salary is not None:
            query = query.filter(CandidateSite.expected_salary >= min_salary)
        if max_salary is not None:
            query = query.filter(CandidateSite.expected_salary <= max_salary)
        if min_experience is not None:
            query = query.filter(Candidate.years_experience >= min_experience)
        if available_immediately is not None:
            query = query.filter(CandidateSite.available_immediately.is_(available_immediately))

        pagination = query.order_by(Candidate.updated_at.desc()).paginate(
            page=page,
            per_page=per_page,
            error_out=False,
        )
        return jsonify({
            "candidates": [
                _public_profile(candidate, membership)
                for candidate, membership in pagination.items
            ],
            "total": pagination.total,
            "pages": pagination.pages,
            "current_page": page,
            "per_page": per_page,
        }), 200
    except Exception:
        return jsonify({"error": "Não foi possível pesquisar candidatos"}), 500


@candidates_bp.route("/<int:candidate_id>", methods=["GET"])
@jwt_required()
def get_candidate_by_id(candidate_id):
    """Return a candidate to an approved company when discoverable or already applied."""
    try:
        site = get_current_site()
        company, _, _, error, status = get_company_access(
            require_approved=True,
            permission="view_candidates",
        )
        if error:
            return error, status

        result = (
            db.session.query(Candidate, CandidateSite)
            .join(CandidateSite, CandidateSite.candidate_id == Candidate.id)
            .filter(
                Candidate.id == candidate_id,
                CandidateSite.site_id == site.id,
                CandidateSite.is_active.is_(True),
            )
            .first()
        )
        if not result:
            return jsonify({"error": "Candidato não encontrado"}), 404
        candidate, membership = result

        applications = _company_applications(candidate.id, company.id, site.id).all()
        has_application = bool(applications)
        if not membership.is_discoverable and not has_application:
            return jsonify({"error": "Este perfil é privado"}), 403

        if has_application:
            payload = candidate.to_dict(include_details=True, site_membership=membership)
            payload.pop("resume_url", None)
            for field in ("certifications", "projects", "languages"):
                payload[field] = [item.to_dict() for item in getattr(candidate, field)]
            payload["email"] = candidate.user.email
            payload["access_level"] = "applicant"
            payload["has_resume_file"] = _resume_file(candidate) is not None
            payload["company_applications"] = [{
                "id": item.id, "job_id": item.job_id, "job_title": item.job.title,
                "status": item.status,
                "applied_at": item.applied_at.isoformat() if item.applied_at else None,
            } for item in applications]
            return jsonify(payload), 200
        payload = _public_profile(candidate, membership, include_resume=True)
        payload["access_level"] = "discovery"
        return jsonify(payload), 200
    except Exception:
        return jsonify({"error": "Não foi possível carregar o candidato"}), 500


@candidates_bp.route("/<int:candidate_id>/resume-file", methods=["GET"])
@jwt_required()
def download_candidate_resume(candidate_id):
    """Company applicant-only download, with existing company audit storage."""
    from src.routes.company_team import _audit

    try:
        site = get_current_site()
        company, _, _, error, status = get_company_access(
            require_approved=True, permission="view_candidates")
        if error:
            return error, status
        membership = CandidateSite.query.filter_by(
            candidate_id=candidate_id, site_id=site.id, is_active=True).first()
        if not membership:
            return jsonify({"error": "Candidato não encontrado"}), 404
        if _company_applications(candidate_id, company.id, site.id).first() is None:
            return jsonify({"error": "Download não autorizado"}), 403
        path = _resume_file(membership.candidate)
        if path is None:
            return jsonify({"error": "Arquivo de currículo não disponível"}), 404
        response = send_file(path, as_attachment=True,
                             download_name=f"curriculo-{candidate_id}{path.suffix.lower()}",
                             conditional=False, etag=False, max_age=0)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        _audit(company.id, site.id, int(get_jwt_identity()),
               "candidate_resume_downloaded", details={"candidate_id": candidate_id})
        db.session.commit()
        return response
    except Exception:
        db.session.rollback()
        current_app.logger.error("candidate_resume_download_failed", extra={"candidate_id": candidate_id})
        return jsonify({"error": "Não foi possível baixar o currículo"}), 500


@candidates_bp.route("/<int:candidate_id>/profile", methods=["GET"])
def get_candidate_public_profile(candidate_id):
    """Return an opt-in public resume without contact PII."""
    try:
        site = get_current_site()
        result = _public_candidate_query(site).filter(Candidate.id == candidate_id).first()
        if not result:
            return jsonify({"error": "Perfil não encontrado ou privado"}), 404
        candidate, membership = result
        return jsonify(_public_profile(candidate, membership, include_resume=True)), 200
    except Exception:
        return jsonify({"error": "Não foi possível carregar o perfil público"}), 500


@candidates_bp.route("/me/privacy", methods=["PATCH"])
@jwt_required()
def update_candidate_privacy():
    """Update discoverability only for the current regional site."""
    try:
        _, membership, error, status = get_candidate_access()
        if error:
            return error, status
        if not request.is_json:
            return jsonify({"error": "O corpo deve ser um objeto JSON"}), 400
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"error": "O corpo deve ser um objeto JSON"}), 400
        if "curriculo_publico" in data:
            value = data["curriculo_publico"]
        elif "is_discoverable" in data:
            value = data["is_discoverable"]
        else:
            return jsonify({"error": "Campo curriculo_publico é obrigatório"}), 400
        if type(value) is not bool:
            return jsonify({"error": "curriculo_publico deve ser booleano JSON"}), 422
        membership.is_discoverable = value
        db.session.commit()
        return jsonify({
            "message": "Configuração de privacidade atualizada com sucesso",
            "curriculo_publico": membership.is_discoverable,
            "is_discoverable": membership.is_discoverable,
        }), 200
    except Exception:
        db.session.rollback()
        return jsonify({"error": "Não foi possível atualizar a privacidade"}), 500


@candidates_bp.route("/public", methods=["GET"])
def get_public_candidates():
    """List public candidate projections for the current site only."""
    try:
        site = get_current_site()
        query_text = request.args.get("q", "").strip()
        city = request.args.get("city", "").strip()
        technology = request.args.get("tech", "").strip()
        page, per_page, pagination_error = pagination_args()
        if pagination_error:
            return pagination_error

        query = _public_candidate_query(site)
        if query_text:
            query = query.filter(db.or_(
                text_contains(Candidate.first_name, query_text),
                text_contains(Candidate.last_name, query_text),
                text_contains(Candidate.current_title, query_text),
            ))
        if city:
            query = query.filter(text_contains(Candidate.city, city))
        if technology:
            query = query.filter(
                Candidate.skills.any(
                    CandidateSkill.skill.has(text_contains(Skill.name, technology))
                )
            )

        pagination = query.order_by(Candidate.updated_at.desc()).paginate(
            page=page,
            per_page=per_page,
            error_out=False,
        )
        return jsonify({
            "candidates": [
                _public_profile(candidate, membership)
                for candidate, membership in pagination.items
            ],
            "total": pagination.total,
            "pages": pagination.pages,
            "current_page": page,
            "per_page": per_page,
        }), 200
    except Exception:
        return jsonify({"error": "Não foi possível listar candidatos públicos"}), 500


@candidates_bp.route("/me/privacy", methods=["GET"])
@jwt_required()
def get_candidate_privacy():
    """Return the privacy setting for this site only."""
    try:
        _, membership, error, status = get_candidate_access()
        if error:
            return error, status
        return jsonify({
            "curriculo_publico": membership.is_discoverable,
            "is_discoverable": membership.is_discoverable,
        }), 200
    except Exception:
        return jsonify({"error": "Não foi possível carregar a privacidade"}), 500
