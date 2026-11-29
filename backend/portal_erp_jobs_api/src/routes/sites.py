"""Public regional context and protected site administration routes."""
from __future__ import annotations

from datetime import datetime

from flask import Blueprint, g, jsonify, request
from sqlalchemy.exc import IntegrityError

from src.config import db
from src.models.job import Job
from src.models.site import Site, SiteDomain, SiteLocale
from src.regional_context import get_current_site
from src.routes.admin import _audit_admin, platform_admin_required

sites_bp = Blueprint("sites", __name__)


@sites_bp.route("/api/context", methods=["GET"])
def get_context():
    site = get_current_site()
    return jsonify({"site": site.to_dict(), "locale": site.default_locale}), 200


@sites_bp.route("/api/sites", methods=["GET"])
def get_active_sites():
    sites = Site.query.filter_by(is_active=True).order_by(Site.name).all()
    return jsonify({"sites": [site.to_dict() for site in sites]}), 200


@sites_bp.route("/api/admin/sites", methods=["GET"])
@platform_admin_required
def admin_list_sites():
    sites = Site.query.order_by(Site.name).all()
    return jsonify({"sites": [site.to_dict(include_configuration=True) for site in sites]}), 200


def _add_domain(site: Site, payload: dict) -> None:
    site.domains.append(
        SiteDomain(
            hostname=payload.get("hostname", ""),
            url_prefix=payload.get("url_prefix", ""),
            is_primary=bool(payload.get("is_primary", False)),
            is_active=bool(payload.get("is_active", True)),
        )
    )


def _add_locale(site: Site, payload: dict) -> None:
    site.locales.append(
        SiteLocale(
            locale=payload.get("locale", ""),
            is_default=bool(payload.get("is_default", False)),
            is_active=bool(payload.get("is_active", True)),
        )
    )


@sites_bp.route("/api/admin/sites", methods=["POST"])
@platform_admin_required
def admin_create_site():
    data = request.get_json(silent=True) or {}
    required = ("code", "name", "country_code", "default_locale", "currency_code", "timezone")
    if any(not data.get(field) for field in required):
        return jsonify({"error": "Missing required regional site fields"}), 400

    try:
        site = Site(
            code=data["code"],
            name=data["name"],
            country_code=data["country_code"],
            default_locale=data["default_locale"],
            currency_code=data["currency_code"],
            timezone=data["timezone"],
            canonical_origin=data.get("canonical_origin"),
            is_active=False,
        )
        for domain in data.get("domains", []):
            _add_domain(site, domain)
        locale_payloads = data.get("locales") or [
            {"locale": data["default_locale"], "is_default": True, "is_active": True}
        ]
        for locale in locale_payloads:
            _add_locale(site, locale)
        db.session.add(site)
        db.session.flush()
        if data.get("is_active"):
            site.set_active(True)
        _audit_admin("site.created", "site", site.id, details={"code": site.code})
        db.session.commit()
        return jsonify({"site": site.to_dict(include_configuration=True)}), 201
    except ValueError as exc:
        db.session.rollback()
        return jsonify({"error": str(exc)}), 400
    except IntegrityError:
        db.session.rollback()
        return jsonify({"error": "Regional site, hostname or locale already exists"}), 409


@sites_bp.route("/api/admin/sites/<string:code>", methods=["GET"])
@platform_admin_required
def admin_get_site(code: str):
    site = Site.query.filter_by(code=code.upper()).first_or_404()
    return jsonify({"site": site.to_dict(include_configuration=True)}), 200


@sites_bp.route("/api/admin/sites/<string:code>", methods=["PATCH"])
@platform_admin_required
def admin_update_site(code: str):
    site = Site.query.filter_by(code=code.upper()).first_or_404()
    data = request.get_json(silent=True) or {}

    try:
        for field in (
            "name",
            "country_code",
            "default_locale",
            "currency_code",
            "timezone",
            "canonical_origin",
        ):
            if field in data:
                setattr(site, field, data[field])

        if "domains" in data:
            site.domains.clear()
            # Delete old unique pairs/primary before inserting replacements.
            # The transaction is rolled back if any new configuration fails.
            db.session.flush()
            for domain in data["domains"]:
                _add_domain(site, domain)
        if "locales" in data:
            site.locales.clear()
            db.session.flush()
            for locale in data["locales"]:
                _add_locale(site, locale)

        db.session.flush()
        if "is_active" in data:
            site.set_active(data["is_active"])
        if site.is_active:
            valid, reason = site.can_activate()
            if not valid:
                raise ValueError(reason)
        site.updated_at = datetime.utcnow()
        _audit_admin("site.updated", "site", site.id, details={"code": site.code, "fields": sorted(data.keys())})
        db.session.commit()
        return jsonify({"site": site.to_dict(include_configuration=True)}), 200
    except ValueError as exc:
        db.session.rollback()
        return jsonify({"error": str(exc)}), 400
    except IntegrityError:
        db.session.rollback()
        return jsonify({"error": "Regional site, hostname or locale conflicts with an existing record"}), 409


@sites_bp.route("/api/admin/sites/<string:code>", methods=["DELETE"])
@platform_admin_required
def admin_delete_site(code: str):
    site = Site.query.filter_by(code=code.upper()).first_or_404()
    if site.is_active:
        return jsonify({"error": "Deactivate the regional site before deletion"}), 409
    if Job.query.filter_by(site_id=site.id).first():
        return jsonify({"error": "Regional site has jobs and cannot be deleted"}), 409
    _audit_admin("site.deleted", "site", site.id, details={"code": site.code})
    db.session.delete(site)
    db.session.commit()
    return "", 204


# ----------------------------------------------------------------------------
# Pre-launch mode (country prepared in the Admin, closed to the public)
# ----------------------------------------------------------------------------
from src.models.admin_scope import AdminSite  # noqa: E402
from src.models.company import CompanySite, CompanyStatus  # noqa: E402
from src.routes.admin import _current_admin, admin_required  # noqa: E402

SOURCE_SITE_CODE = "BR"  # the standard address reuses Brazil's host: jobs.portalerp.com/<cc>


@sites_bp.route("/api/admin/site-context", methods=["GET"])
@admin_required
def admin_site_context():
    """Current regional site for the Admin, including inactive (pre-launch) countries."""
    site = get_current_site()
    return jsonify({"site": site.to_dict(), "prelaunch": not site.is_active}), 200


def _standard_address(site: Site) -> tuple[str | None, str | None]:
    source = Site.query.filter_by(code=SOURCE_SITE_CODE).first()
    if source is None or not source.canonical_origin or not source.primary_domain:
        return None, None
    return source.canonical_origin, source.primary_domain.hostname


def _readiness(site: Site) -> dict:
    from urllib.parse import urlparse
    expected_prefix = f"/{site.country_code.lower()}"
    origin, host = _standard_address(site)
    primary = site.primary_domain
    ok_activate, reason = site.can_activate()
    admin = _current_admin()
    has_access = bool(admin and admin.has_site_access(site.id))
    approved = CompanySite.query.filter_by(site_id=site.id, status=CompanyStatus.APPROVED).count()
    jobs_total = Job.query.filter_by(site_id=site.id).count()
    jobs_active = Job.query.filter_by(site_id=site.id, is_active=True).count()
    checks = [
        {"key": "address", "label": "Endereço configurado (jobs.portalerp.com/" + site.country_code.lower() + ")",
         "ok": bool(primary and primary.url_prefix == expected_prefix and site.canonical_origin
                    and urlparse(site.canonical_origin).hostname == primary.hostname),
         "detail": (f"{site.canonical_origin}{primary.url_prefix}" if primary and site.canonical_origin else "Use 'Preparar'.")},
        {"key": "locale", "label": f"Idioma padrão ({site.default_locale})",
         "ok": any(l.is_active and l.is_default and l.locale == site.default_locale for l in site.locales), "detail": None},
        {"key": "currency", "label": f"Moeda ({site.currency_code})", "ok": bool(site.currency_code), "detail": None},
        {"key": "timezone", "label": f"Fuso horário ({site.timezone})", "ok": bool(site.timezone), "detail": None},
        {"key": "admin", "label": "Você tem acesso administrativo a este país", "ok": has_access, "detail": None},
        {"key": "companies", "label": "Empresas aprovadas no país", "ok": approved > 0, "detail": str(approved)},
        {"key": "jobs", "label": "Vagas cadastradas no país", "ok": jobs_total > 0,
         "detail": f"{jobs_total} no total, {jobs_active} ativas"},
        {"key": "technical", "label": "Validação técnica de ativação", "ok": ok_activate, "detail": reason},
    ]
    return {
        "site": site.to_dict(include_configuration=True),
        "checks": checks,
        # Companies/jobs are advisory: activation only requires the technical gate.
        "can_activate": ok_activate and not site.is_active,
        "counts": {"companies_approved": approved, "jobs_total": jobs_total, "jobs_active": jobs_active},
        "admin_has_access": has_access,
        "expected_origin": origin,
        "expected_host": host,
    }


@sites_bp.route("/api/admin/sites/<string:code>/readiness", methods=["GET"])
@platform_admin_required
def admin_site_readiness(code: str):
    site = Site.query.filter_by(code=code.upper()).first_or_404()
    return jsonify(_readiness(site)), 200


@sites_bp.route("/api/admin/sites/<string:code>/prepare", methods=["POST"])
@platform_admin_required
def admin_prepare_site(code: str):
    """Configure the standard address (same host as Brazil, prefix /<cc>), keep the
    country INACTIVE and grant the calling platform admin access. Idempotent; never
    activates, never deletes data, never touches other countries."""
    site = Site.query.filter_by(code=code.upper()).first_or_404()
    if site.code == SOURCE_SITE_CODE:
        return jsonify({"error": "O Brasil já está configurado."}), 400
    origin, host = _standard_address(site)
    if not origin or not host:
        return jsonify({"error": "Endereço padrão do Brasil indisponível."}), 409
    prefix = f"/{site.country_code.lower()}"
    try:
        conflict = SiteDomain.query.filter(SiteDomain.hostname == host, SiteDomain.url_prefix == prefix,
                                           SiteDomain.site_id != site.id).first()
        if conflict:
            return jsonify({"error": f"O endereço {host}{prefix} já pertence a outro país."}), 409
        changed = []
        domain = next((d for d in site.domains if d.hostname == host and d.url_prefix == prefix), None)
        if domain is None:
            for other in site.domains:
                if other.is_primary:
                    other.is_primary = False
            db.session.flush()
            site.domains.append(SiteDomain(hostname=host, url_prefix=prefix, is_primary=True, is_active=True))
            changed.append("domain")
        elif not (domain.is_primary and domain.is_active):
            for other in site.domains:
                if other is not domain and other.is_primary:
                    other.is_primary = False
            db.session.flush()
            domain.is_primary, domain.is_active = True, True
            changed.append("domain")
        if site.canonical_origin != origin:
            site.canonical_origin = origin
            changed.append("canonical_origin")
        if not any(l.locale == site.default_locale and l.is_default and l.is_active for l in site.locales):
            site.locales.append(SiteLocale(locale=site.default_locale, is_default=True, is_active=True))
            changed.append("locale")
        admin = _current_admin()
        assignment = AdminSite.query.filter_by(admin_id=admin.id, site_id=site.id).first()
        if assignment is None:
            db.session.add(AdminSite(admin_id=admin.id, site_id=site.id, is_active=True))
            changed.append("admin_access")
        elif not assignment.is_active:
            assignment.is_active = True
            changed.append("admin_access")
        db.session.flush()
        site.updated_at = datetime.utcnow()
        _audit_admin("site.prepared", "site", site.id, details={"code": site.code, "changed": changed})
        db.session.commit()
        return jsonify({"site": site.to_dict(include_configuration=True), "prepared": True,
                        "changed": changed, "is_active": site.is_active}), 200
    except ValueError as exc:
        db.session.rollback()
        return jsonify({"error": str(exc)}), 400
    except IntegrityError:
        db.session.rollback()
        return jsonify({"error": "Conflito de endereço ou idioma."}), 409
