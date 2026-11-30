"""Lightweight, read-only public inventory used only by the Next sitemap.

Two plain SELECTs (no ORM entities, no N+1) with a short per-site in-memory cache.
Visibility rules mirror the public listings: active jobs of approved companies in
the current site; approved company presences with a reserved public slug.
"""
import threading
import time

from flask import Blueprint, jsonify
from sqlalchemy import and_, or_, select

from src.config import db
from src.job_slugs import HIDDEN_COMPANY_SLUG, public_company_slug, public_slug
from src.models.company import Company, CompanySite, CompanyStatus, company_slug_reservations
from src.models.job import Job
from src.models.site import Site
from src.models.user import User
from src.regional_context import get_current_site
from src.services.jobs import ACTIVE_JOB_STATUSES

sitemap_inventory_bp = Blueprint("sitemap_inventory", __name__, url_prefix="/api/sitemap-inventory")

CACHE_TTL_SECONDS = 600
_cache = {}
_lock = threading.Lock()


def _iso(value):
    return value.isoformat() if value else None


def _build(site):
    now = db.func.current_timestamp()
    job_rows = db.session.execute(
        select(
            Job.id, Job.title, Job.is_company_hidden, Job.public_company_slug, Job.public_title_slug,
            Job.created_at, Job.updated_at, CompanySite.display_name, Company.company_name,
        )
        .join(CompanySite, and_(CompanySite.company_id == Job.company_id, CompanySite.site_id == Job.site_id))
        .join(Company, Company.id == Job.company_id)
        .where(
            Job.site_id == site.id,
            Job.is_active.is_(True),
            Job.status.in_(ACTIVE_JOB_STATUSES),
            CompanySite.status == CompanyStatus.APPROVED,
            or_(Job.expires_at.is_(None), Job.expires_at > now),
        )
        .order_by(Job.id)
    ).all()
    jobs = []
    for row in job_rows:
        regional_name = row.display_name if row.display_name and row.display_name.strip() else None
        company_name = regional_name or row.company_name
        jobs.append({
            "id": row.id,
            "public_company_slug": HIDDEN_COMPANY_SLUG if row.is_company_hidden else (
                row.public_company_slug or public_company_slug(regional_name, company_name)
            ),
            "public_title_slug": row.public_title_slug or public_slug(row.title, "vaga"),
            "is_company_hidden": bool(row.is_company_hidden),
            "updated_at": _iso(row.updated_at or row.created_at),
        })
    company_rows = db.session.execute(
        select(Company.id, CompanySite.public_profile_slug, CompanySite.updated_at, CompanySite.created_at)
        .join(CompanySite, CompanySite.company_id == Company.id)
        .join(User, User.id == Company.user_id)
        .join(
            company_slug_reservations,
            and_(
                company_slug_reservations.c.country_code == site.country_code,
                company_slug_reservations.c.slug == CompanySite.public_profile_slug,
                company_slug_reservations.c.company_id == Company.id,
            ),
        )
        .where(
            CompanySite.site_id == site.id,
            CompanySite.status == CompanyStatus.APPROVED,
            User.is_active.is_(True),
            CompanySite.public_profile_slug.is_not(None),
        )
        .order_by(Company.id)
    ).all()
    companies = [{
        "id": row.id, "public_profile_slug": row.public_profile_slug,
        "updated_at": _iso(row.updated_at or row.created_at),
    } for row in company_rows]
    return {"site_code": site.code, "site_id": site.id, "jobs": jobs, "companies": companies,
            "total_jobs": len(jobs), "total_companies": len(companies)}


@sitemap_inventory_bp.route("", methods=["GET"])
@sitemap_inventory_bp.route("/", methods=["GET"])
def sitemap_inventory():
    site = get_current_site()
    now = time.monotonic()
    with _lock:
        hit = _cache.get(site.id)
        if hit and now - hit[0] < CACHE_TTL_SECONDS:
            payload = hit[1]
        else:
            payload = None
    if payload is None:
        payload = _build(site)
        with _lock:
            _cache[site.id] = (time.monotonic(), payload)
    response = jsonify(payload)
    response.headers["Cache-Control"] = "no-store"
    return response
