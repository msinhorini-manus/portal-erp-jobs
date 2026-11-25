"""Event-driven e-mail: template-wide CAS revisions, immutable published bodies, rules and outbox."""
from datetime import datetime
from src.config import db


class EmailTemplate(db.Model):
    __tablename__ = 'email_templates'
    __table_args__ = (db.UniqueConstraint('site_id', 'event_key', 'locale', name='uq_email_templates_identity'),)
    id = db.Column(db.Integer, primary_key=True)
    site_id = db.Column(db.Integer, db.ForeignKey('sites.id', ondelete='RESTRICT'), nullable=False, index=True)
    event_key = db.Column(db.String(80), nullable=False)
    locale = db.Column(db.String(10), nullable=False)
    name = db.Column(db.String(120), nullable=False)
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    revision = db.Column(db.Integer, nullable=False, default=1, server_default='1')
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    versions = db.relationship('EmailTemplateVersion', backref='template', lazy='dynamic',
                               order_by='EmailTemplateVersion.version_no')

    def published(self):
        return self.versions.filter_by(status='published').order_by(EmailTemplateVersion.version_no.desc()).first()

    def draft(self):
        return self.versions.filter_by(status='draft').order_by(EmailTemplateVersion.version_no.desc()).first()


class EmailTemplateVersion(db.Model):
    __tablename__ = 'email_template_versions'
    __table_args__ = (
        db.UniqueConstraint('template_id', 'version_no', name='uq_email_template_versions_no'),
        db.CheckConstraint("status IN ('draft','published','archived')", name='ck_email_template_versions_status'),
    )
    id = db.Column(db.Integer, primary_key=True)
    template_id = db.Column(db.Integer, db.ForeignKey('email_templates.id', ondelete='RESTRICT'), nullable=False, index=True)
    version_no = db.Column(db.Integer, nullable=False)
    status = db.Column(db.String(12), nullable=False, default='draft')
    subject = db.Column(db.String(200), nullable=False)
    html_body = db.Column(db.Text, nullable=False)
    text_body = db.Column(db.Text, nullable=False)
    author_admin_id = db.Column(db.Integer, db.ForeignKey('admins.id', ondelete='SET NULL'), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    published_at = db.Column(db.DateTime, nullable=True)

    def to_dict(self, with_body=True):
        data = {'id': self.id, 'version_no': self.version_no, 'status': self.status,
                'created_at': self.created_at.isoformat() + 'Z' if self.created_at else None,
                'published_at': self.published_at.isoformat() + 'Z' if self.published_at else None,
                'author_admin_id': self.author_admin_id}
        if with_body:
            data.update(subject=self.subject, html_body=self.html_body, text_body=self.text_body)
        return data


class EmailRule(db.Model):
    __tablename__ = 'email_rules'
    __table_args__ = (db.UniqueConstraint('site_id', 'event_key', name='uq_email_rules_site_event'),)
    id = db.Column(db.Integer, primary_key=True)
    site_id = db.Column(db.Integer, db.ForeignKey('sites.id', ondelete='RESTRICT'), nullable=False)
    event_key = db.Column(db.String(80), nullable=False)
    is_enabled = db.Column(db.Boolean, nullable=False, default=False)
    updated_by_admin_id = db.Column(db.Integer, db.ForeignKey('admins.id', ondelete='SET NULL'), nullable=True)
    updated_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)


class EmailOutbox(db.Model):
    __tablename__ = 'email_outbox'
    __table_args__ = (
        db.CheckConstraint(
            "status IN ('pending','processing','accepted','failed','unknown','no_recipient','no_template','skipped')",
            name='ck_email_outbox_status'),
        db.Index('ix_email_outbox_site_created', 'site_id', 'created_at'),
    )
    id = db.Column(db.Integer, primary_key=True)
    site_id = db.Column(db.Integer, db.ForeignKey('sites.id', ondelete='RESTRICT'), nullable=False)
    event_key = db.Column(db.String(80), nullable=False)
    idempotency_key = db.Column(db.String(160), nullable=False, unique=True)
    application_id = db.Column(db.Integer, db.ForeignKey('applications.id', ondelete='SET NULL'), nullable=True)
    started_at = db.Column(db.DateTime, nullable=True)
    attempts = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    template_version_id = db.Column(db.Integer, db.ForeignKey('email_template_versions.id', ondelete='RESTRICT'), nullable=True)
    company_id = db.Column(db.Integer, db.ForeignKey('companies.id', ondelete='SET NULL'), nullable=True)
    recipient_user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'), nullable=True)
    recipient_masked = db.Column(db.String(160), nullable=True)
    is_test = db.Column(db.Boolean, nullable=False, default=False)
    status = db.Column(db.String(20), nullable=False, default='pending')
    detail = db.Column(db.String(200), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    def to_dict(self):
        return {'id': self.id, 'event_key': self.event_key, 'status': self.status, 'detail': self.detail,
                'recipient': self.recipient_masked, 'is_test': self.is_test, 'company_id': self.company_id,
                'created_at': self.created_at.isoformat() + 'Z' if self.created_at else None}
