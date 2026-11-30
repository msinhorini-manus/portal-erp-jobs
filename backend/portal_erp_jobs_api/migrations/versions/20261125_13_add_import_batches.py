"""Additive import audit tables for Admin importer Stage 2.

Revision ID: 20261125_13
Revises: 20261111_12

Creates only import_batches and import_job_sources. No existing table, column,
index, slug, company or job is changed. Downgrade drops only these two tables;
jobs created by an import remain (they are ordinary pending jobs).
"""
from alembic import op
import sqlalchemy as sa

revision = "20261125_13"
down_revision = "20261111_12"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "import_batches",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("site_id", sa.Integer, sa.ForeignKey("sites.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("actor_admin_id", sa.Integer, sa.ForeignKey("admins.id", ondelete="SET NULL"), nullable=True),
        sa.Column("preview_id", sa.String(64), nullable=False),
        sa.Column("file_sha256", sa.String(64), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="applied"),
        sa.Column("created_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("skipped_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("reverted_at", sa.DateTime, nullable=True),
        sa.Column("reverted_by_admin_id", sa.Integer, sa.ForeignKey("admins.id", ondelete="SET NULL"), nullable=True),
        sa.CheckConstraint("status IN ('applied','reverted')", name="ck_import_batches_status"),
    )
    op.create_index("ix_import_batches_site_id", "import_batches", ["site_id"])
    op.create_index("ix_import_batches_file_sha256", "import_batches", ["file_sha256"])
    op.create_table(
        "import_job_sources",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("site_id", sa.Integer, sa.ForeignKey("sites.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("batch_id", sa.Integer, sa.ForeignKey("import_batches.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("job_id", sa.Integer, sa.ForeignKey("jobs.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("source", sa.String(40), nullable=False),
        sa.Column("source_id", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.UniqueConstraint("site_id", "source", "source_id", name="uq_import_job_sources_site_source"),
    )
    op.create_index("ix_import_job_sources_site_id", "import_job_sources", ["site_id"])
    op.create_index("ix_import_job_sources_batch_id", "import_job_sources", ["batch_id"])
    op.create_index("ix_import_job_sources_job_id", "import_job_sources", ["job_id"])


def downgrade():
    op.drop_table("import_job_sources")
    op.drop_table("import_batches")
