"""
Admin model for Portal ERP Jobs
"""
from datetime import datetime
from src.config import db

class AdminRole:
    """Admin role constants"""
    SUPER_ADMIN = 'super_admin'  # Full access, can manage other admins
    ADMIN = 'admin'  # Full access to content management
    MODERATOR = 'moderator'  # Limited access, can moderate content

class AdminPermission:
    """Admin permission constants"""
    # User Management
    MANAGE_ADMINS = 'manage_admins'
    MANAGE_USERS = 'manage_users'
    MANAGE_CANDIDATES = 'manage_candidates'
    MANAGE_COMPANIES = 'manage_companies'
    APPROVE_COMPANIES = 'approve_companies'
    MANAGE_COMPANY_ACCESS = 'manage_company_access'
    VIEW_ACCOUNTS_AS = 'view_accounts_as'

    # Content Management
    MANAGE_JOBS = 'manage_jobs'
    MANAGE_TAGS = 'manage_tags'
    MANAGE_AREAS = 'manage_areas'
    MANAGE_LEVELS = 'manage_levels'
    MANAGE_MODALITIES = 'manage_modalities'
    MANAGE_TECHNOLOGIES = 'manage_technologies'
    MANAGE_SOFTWARES = 'manage_softwares'

    # Reports & Analytics
    VIEW_REPORTS = 'view_reports'
    VIEW_APPLICATIONS = 'view_applications'
    EXPORT_DATA = 'export_data'
    MANAGE_EMAILS = 'manage_emails'  # view the Central (templates, rules, history)
    EDIT_EMAIL_TEMPLATES = 'edit_email_templates'
    PUBLISH_EMAIL_TEMPLATES = 'publish_email_templates'
    ACTIVATE_EMAIL_RULES = 'activate_email_rules'

# Default permissions by role
DEFAULT_PERMISSIONS = {
    AdminRole.SUPER_ADMIN: {
        AdminPermission.MANAGE_ADMINS: True,
        AdminPermission.MANAGE_COMPANY_ACCESS: True,
        AdminPermission.VIEW_ACCOUNTS_AS: True,
        AdminPermission.MANAGE_USERS: True,
        AdminPermission.MANAGE_CANDIDATES: True,
        AdminPermission.MANAGE_COMPANIES: True,
        AdminPermission.APPROVE_COMPANIES: True,
        AdminPermission.MANAGE_JOBS: True,
        AdminPermission.MANAGE_TAGS: True,
        AdminPermission.MANAGE_AREAS: True,
        AdminPermission.MANAGE_LEVELS: True,
        AdminPermission.MANAGE_MODALITIES: True,
        AdminPermission.MANAGE_TECHNOLOGIES: True,
        AdminPermission.MANAGE_SOFTWARES: True,
        AdminPermission.VIEW_REPORTS: True,
        AdminPermission.VIEW_APPLICATIONS: True,
        AdminPermission.EXPORT_DATA: True,
        AdminPermission.MANAGE_EMAILS: True,
    },
    AdminRole.ADMIN: {
        AdminPermission.MANAGE_ADMINS: False,
        AdminPermission.MANAGE_COMPANY_ACCESS: False,
        AdminPermission.VIEW_ACCOUNTS_AS: False,
        AdminPermission.MANAGE_USERS: True,
        AdminPermission.MANAGE_CANDIDATES: True,
        AdminPermission.MANAGE_COMPANIES: True,
        AdminPermission.APPROVE_COMPANIES: True,
        AdminPermission.MANAGE_JOBS: True,
        AdminPermission.MANAGE_TAGS: True,
        AdminPermission.MANAGE_AREAS: True,
        AdminPermission.MANAGE_LEVELS: True,
        AdminPermission.MANAGE_MODALITIES: True,
        AdminPermission.MANAGE_TECHNOLOGIES: True,
        AdminPermission.MANAGE_SOFTWARES: True,
        AdminPermission.VIEW_REPORTS: True,
        AdminPermission.VIEW_APPLICATIONS: False,
        AdminPermission.EXPORT_DATA: False,
    },
    AdminRole.MODERATOR: {
        AdminPermission.MANAGE_ADMINS: False,
        AdminPermission.MANAGE_COMPANY_ACCESS: False,
        AdminPermission.VIEW_ACCOUNTS_AS: False,
        AdminPermission.MANAGE_USERS: False,
        AdminPermission.MANAGE_CANDIDATES: True,
        AdminPermission.MANAGE_COMPANIES: False,
        AdminPermission.APPROVE_COMPANIES: False,
        AdminPermission.MANAGE_JOBS: True,
        AdminPermission.MANAGE_TAGS: False,
        AdminPermission.MANAGE_AREAS: False,
        AdminPermission.MANAGE_LEVELS: False,
        AdminPermission.MANAGE_MODALITIES: False,
        AdminPermission.MANAGE_TECHNOLOGIES: False,
        AdminPermission.MANAGE_SOFTWARES: False,
        AdminPermission.VIEW_REPORTS: True,
        AdminPermission.VIEW_APPLICATIONS: False,
        AdminPermission.EXPORT_DATA: False,
    }
}

class Admin(db.Model):
    """Admin model"""
    __tablename__ = 'admins'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id'), unique=True, nullable=False)
    name = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(50), default=AdminRole.ADMIN)
    permissions = db.Column(db.JSON, default=lambda: DEFAULT_PERMISSIONS[AdminRole.ADMIN])
    is_platform_admin = db.Column(db.Boolean, nullable=False, default=False)

    # Profile
    avatar_url = db.Column(db.String(500), nullable=True)
    phone = db.Column(db.String(20), nullable=True)

    # Activity tracking
    last_activity = db.Column(db.DateTime, nullable=True)

    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    created_by = db.Column(db.Integer, db.ForeignKey('admins.id'), nullable=True)

    # Relationship
    user = db.relationship('User', backref='admin', uselist=False)
    site_assignments = db.relationship(
        'AdminSite',
        back_populates='admin',
        cascade='all, delete-orphan',
        lazy='selectin',
    )

    def has_permission(self, permission):
        """Check if admin has a specific permission"""
        if self.role == AdminRole.SUPER_ADMIN:
            return True
        configured = self.permissions or {}
        if permission in configured:
            return bool(configured[permission])
        return bool(DEFAULT_PERMISSIONS.get(self.role, {}).get(permission, False))

    def has_site_access(self, site_id):
        """Return whether this administrator is explicitly active on a site."""
        return any(
            assignment.site_id == site_id and assignment.is_active
            for assignment in self.site_assignments
        )

    def set_role(self, role):
        """Set role and update permissions to defaults"""
        self.role = role
        self.permissions = dict(DEFAULT_PERMISSIONS.get(role, DEFAULT_PERMISSIONS[AdminRole.MODERATOR]))

    def update_permission(self, permission, value):
        """Update a specific permission"""
        permissions = dict(self.permissions or {})
        permissions[permission] = bool(value)
        self.permissions = permissions

    def __repr__(self):
        return f'<Admin {self.name}>'

    def to_dict(self, include_permissions=False):
        """Convert to dictionary"""
        data = {
            'id': self.id,
            'user_id': self.user_id,
            'name': self.name,
            'role': self.role,
            'is_platform_admin': self.is_platform_admin,
            'avatar_url': self.avatar_url,
            'phone': self.phone,
            'last_activity': self.last_activity.isoformat() if self.last_activity else None,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None
        }

        if include_permissions:
            data['permissions'] = self.permissions
            data['sites'] = [assignment.to_dict() for assignment in self.site_assignments]

        return data
