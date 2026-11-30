"""Persisted import audit: one batch per confirmation and one source row per imported job.

Additive tables only. Existing tables, columns and public identities are untouched.
"""
from datetime import datetime

from src.config import db


class ImportBatch(db.Model):
    __tablename__ = 'import_batches'
    __table_args__ = (
        db.CheckConstraint("status IN ('applied','reverted')", name='ck_import_batches_status'),
    )
    id = db.Column(db.Integer, primary_key=True)
    site_id = db.Column(db.Integer, db.ForeignKey('sites.id', ondelete='RESTRICT'), nullable=False, index=True)
    actor_admin_id = db.Column(db.Integer, db.ForeignKey('admins.id', ondelete='SET NULL'), nullable=True)
    preview_id = db.Column(db.String(64), nullable=False)
    file_sha256 = db.Column(db.String(64), nullable=False, index=True)
    status = db.Column(db.String(20), nullable=False, default='applied')
    created_count = db.Column(db.Integer, nullable=False, default=0)
    skipped_count = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    reverted_at = db.Column(db.DateTime, nullable=True)
    reverted_by_admin_id = db.Column(db.Integer, db.ForeignKey('admins.id', ondelete='SET NULL'), nullable=True)
    sources = db.relationship('ImportJobSource', backref='batch', lazy='dynamic')

    def to_dict(self):
        return {
            'batch_id': self.id, 'preview_id': self.preview_id, 'status': self.status,
            'created': self.created_count, 'skipped': self.skipped_count,
            'created_at': self.created_at.isoformat() + 'Z' if self.created_at else None,
            'reverted_at': self.reverted_at.isoformat() + 'Z' if self.reverted_at else None,
        }


class ImportJobSource(db.Model):
    __tablename__ = 'import_job_sources'
    __table_args__ = (
        db.UniqueConstraint('site_id', 'source', 'source_id', name='uq_import_job_sources_site_source'),
    )
    id = db.Column(db.Integer, primary_key=True)
    site_id = db.Column(db.Integer, db.ForeignKey('sites.id', ondelete='RESTRICT'), nullable=False, index=True)
    batch_id = db.Column(db.Integer, db.ForeignKey('import_batches.id', ondelete='RESTRICT'), nullable=False, index=True)
    job_id = db.Column(db.Integer, db.ForeignKey('jobs.id', ondelete='RESTRICT'), nullable=False, index=True)
    source = db.Column(db.String(40), nullable=False)
    source_id = db.Column(db.String(128), nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
