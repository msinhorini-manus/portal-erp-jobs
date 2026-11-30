"""Additive tables and columns for event-driven e-mails (Package 1: application.created).

Revision ID: 20261125_14
Revises: 20261125_13
Adds email_templates, email_template_versions, email_rules, email_outbox, plus two
nullable columns: jobs.responsible_company_user_id and company_sites.application_contact_email.
Templates start at revision 1 for template-wide CAS; 0 denotes an absent template in the API.
This unpublished migration remains additive; existing data is not rebuilt or removed on upgrade.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261125_14"
down_revision = "20261125_13"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "email_templates",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("site_id", sa.Integer, sa.ForeignKey("sites.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("event_key", sa.String(80), nullable=False),
        sa.Column("locale", sa.String(10), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default="1"),
        sa.Column("revision", sa.Integer, nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.UniqueConstraint("site_id", "event_key", "locale", name="uq_email_templates_identity"),
    )
    op.create_index("ix_email_templates_site_id", "email_templates", ["site_id"])
    op.create_table(
        "email_template_versions",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("template_id", sa.Integer, sa.ForeignKey("email_templates.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("version_no", sa.Integer, nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("subject", sa.String(200), nullable=False),
        sa.Column("html_body", sa.Text, nullable=False),
        sa.Column("text_body", sa.Text, nullable=False),
        sa.Column("author_admin_id", sa.Integer, sa.ForeignKey("admins.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("published_at", sa.DateTime, nullable=True),
        sa.UniqueConstraint("template_id", "version_no", name="uq_email_template_versions_no"),
        sa.CheckConstraint("status IN ('draft','published','archived')", name="ck_email_template_versions_status"),
    )
    op.create_index("ix_email_template_versions_template_id", "email_template_versions", ["template_id"])
    op.create_table(
        "email_rules",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("site_id", sa.Integer, sa.ForeignKey("sites.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("event_key", sa.String(80), nullable=False),
        sa.Column("is_enabled", sa.Boolean, nullable=False, server_default="0"),
        sa.Column("updated_by_admin_id", sa.Integer, sa.ForeignKey("admins.id", ondelete="SET NULL"), nullable=True),
        sa.Column("updated_at", sa.DateTime, nullable=False),
        sa.UniqueConstraint("site_id", "event_key", name="uq_email_rules_site_event"),
    )
    op.create_table(
        "email_outbox",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("site_id", sa.Integer, sa.ForeignKey("sites.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("event_key", sa.String(80), nullable=False),
        sa.Column("idempotency_key", sa.String(160), nullable=False, unique=True),
        sa.Column("application_id", sa.Integer, sa.ForeignKey("applications.id", ondelete="SET NULL"), nullable=True),
        sa.Column("started_at", sa.DateTime, nullable=True),
        sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
        sa.Column("template_version_id", sa.Integer, sa.ForeignKey("email_template_versions.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("company_id", sa.Integer, sa.ForeignKey("companies.id", ondelete="SET NULL"), nullable=True),
        sa.Column("recipient_user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("recipient_masked", sa.String(160), nullable=True),
        sa.Column("is_test", sa.Boolean, nullable=False, server_default="0"),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("detail", sa.String(200), nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("updated_at", sa.DateTime, nullable=False),
        sa.CheckConstraint(
            "status IN ('pending','processing','accepted','failed','unknown','no_recipient','no_template','skipped')",
            name="ck_email_outbox_status",
        ),
    )
    op.create_index("ix_email_outbox_site_created", "email_outbox", ["site_id", "created_at"])
    inspector = sa.inspect(op.get_bind())
    # Plain ADD COLUMN (no table rebuild): SQLite accepts a nullable column with an inline FK, so the
    # `jobs` and `company_sites` tables, their indexes and triggers are not recreated.
    if "responsible_company_user_id" not in {c["name"] for c in inspector.get_columns("jobs")}:
        if op.get_bind().dialect.name == "sqlite":
            # Raw ADD COLUMN with an inline FK: SQLite supports it and does not rebuild `jobs`.
            op.execute("ALTER TABLE jobs ADD COLUMN responsible_company_user_id INTEGER "
                       "REFERENCES company_users(id) ON DELETE SET NULL")
        else:
            op.add_column("jobs", sa.Column("responsible_company_user_id", sa.Integer, nullable=True))
            op.create_foreign_key("fk_jobs_responsible_company_user", "jobs", "company_users",
                                  ["responsible_company_user_id"], ["id"], ondelete="SET NULL")
    if "application_contact_email" not in {c["name"] for c in inspector.get_columns("company_sites")}:
        op.add_column("company_sites", sa.Column("application_contact_email", sa.String(255), nullable=True))


def downgrade():
    # NOT a rollback path for code: this deletes templates, versions, rules and the delivery history.
    # Roll back the code only and leave the schema in place. Only the four new tables are dropped here;
    # the two nullable columns
    # (jobs.responsible_company_user_id, company_sites.application_contact_email) are kept because
    # SQLite would have to rebuild company_sites, which system triggers depend on. They are inert
    # without the application code. Rolling back the code never requires touching the database.
    op.drop_table("email_outbox")
    op.drop_table("email_rules")
    op.drop_table("email_template_versions")
    op.drop_table("email_templates")
