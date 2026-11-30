"""
Job model for Portal ERP Jobs
"""
from datetime import datetime
from sqlalchemy import event, select
from src.config import db
from src.job_slugs import HIDDEN_COMPANY_SLUG, public_company_slug, public_slug

class Job(db.Model):
    """Job posting model"""
    __tablename__ = 'jobs'
    __table_args__ = (
        db.UniqueConstraint('id', 'site_id', name='uq_jobs_id_site'),
        db.CheckConstraint(
            "status IN ('active','approved','pending','rejected','closed','inactive','archived')",
            name='ck_jobs_status',
        ),
        db.ForeignKeyConstraint(
            ['company_id', 'site_id'],
            ['company_sites.company_id', 'company_sites.site_id'],
            name='fk_jobs_company_site',
            ondelete='RESTRICT',
        ),
    )

    id = db.Column(db.Integer, primary_key=True)
    company_id = db.Column(db.Integer, db.ForeignKey('companies.id'), nullable=False)
    site_id = db.Column(
        db.Integer,
        db.ForeignKey('sites.id', ondelete='RESTRICT'),
        nullable=False,
        index=True,
    )

    # Job Info
    title = db.Column(db.String(100), nullable=False)
    # Nullable for code-only rollback: legacy writers may still insert jobs.
    # New ORM inserts snapshot these once; edits never regenerate them.
    public_company_slug = db.Column(db.String(140), nullable=True)
    public_title_slug = db.Column(db.String(140), nullable=True)
    description = db.Column(db.Text, nullable=False)
    requirements = db.Column(db.Text)
    responsibilities = db.Column(db.Text)
    benefits = db.Column(db.Text)  # Benefícios oferecidos

    # Job Details - area_id é a chave estrangeira para job_areas
    area_id = db.Column(db.Integer, db.ForeignKey('job_areas.id'), nullable=True)
    area = db.Column(db.String(100))  # Mantido para compatibilidade (texto legado)
    seniority_level = db.Column(db.String(20))  # junior, pleno, senior, tech_lead, etc
    work_modality = db.Column(db.String(20))  # remote, hybrid, onsite
    contract_type = db.Column(db.String(20))  # clt, pj, freelance, internship

    # Salary
    min_salary = db.Column(db.Float)
    max_salary = db.Column(db.Float)
    salary_currency = db.Column(db.String(10), default='BRL')

    # Location
    city = db.Column(db.String(50))
    state = db.Column(db.String(50))
    country = db.Column(db.String(50), default='Brasil')

    # Status
    is_active = db.Column(db.Boolean, default=True)
    status = db.Column(db.String(20), nullable=False, default='active')
    is_featured = db.Column(db.Boolean, nullable=False, default=False)
    responsible_company_user_id = db.Column(
        db.Integer, db.ForeignKey('company_users.id', ondelete='SET NULL'), nullable=True)
    is_company_hidden = db.Column(db.Boolean, default=False)

    # Dates
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    expires_at = db.Column(db.DateTime)

    # Relationships
    skills = db.relationship('JobSkill', backref='job', cascade='all, delete-orphan')
    applications = db.relationship(
        'Application',
        backref='job',
        cascade='all, delete-orphan',
        foreign_keys='Application.job_id',
    )
    job_area = db.relationship('JobArea', backref='jobs')
    site = db.relationship('Site', back_populates='jobs')

    def public_identity_dict(self):
        """Safe shared URL identity; legacy null fallback is read-only."""
        membership = next(
            (item for item in self.company.site_memberships if item.site_id == self.site_id),
            None,
        ) if self.company else None
        regional_name = membership.display_name if membership else None
        company_name = (
            regional_name if regional_name and regional_name.strip()
            else self.company.company_name if self.company else None
        )
        return {
            'site_code': self.site.code if self.site else None,
            'is_company_hidden': bool(self.is_company_hidden),
            'company_name': None if self.is_company_hidden else company_name,
            'company_profile_slug': (
                self.company.public_profile_slug_for(membership, expected_site_id=self.site_id)
                if self.company and not self.is_company_hidden else None
            ),
            # Confidentiality is authoritative even after a public->hidden edit.
            'public_company_slug': HIDDEN_COMPANY_SLUG if self.is_company_hidden else (
                self.public_company_slug or public_company_slug(regional_name, company_name)
            ),
            'public_title_slug': self.public_title_slug or public_slug(self.title, 'vaga'),
        }

    def to_dict(self, include_details=False):
        """Convert to dictionary"""
        # Contar candidaturas
        applications_count = len(self.applications) if self.applications else 0

        # Formatar skills como array de strings
        skills_array = []
        if self.skills:
            skills_array = [skill.skill.name for skill in self.skills if skill.skill]

        # Formatar localização
        location = ''
        if self.city and self.state:
            location = f"{self.city}, {self.state}"
        elif self.city:
            location = self.city
        elif self.work_modality == 'remote':
            location = 'Remoto'

        # Formatar salário
        salary = ''
        currency_symbol = {'BRL': 'R$', 'MXN': 'MX$', 'USD': '$', 'EUR': '€'}.get(
            self.salary_currency,
            self.salary_currency or '',
        )
        if self.min_salary and self.max_salary:
            salary = f"{currency_symbol} {int(self.min_salary):,} - {currency_symbol} {int(self.max_salary):,}".replace(',', '.')
        elif self.min_salary:
            salary = f"{currency_symbol} {int(self.min_salary):,}+".replace(',', '.')
        else:
            salary = 'A combinar'

        # Obter nome da área (prioriza job_area vinculada, senão usa campo texto legado)
        area_name = None
        area_info = None
        if self.job_area:
            area_name = self.job_area.name
            area_info = {
                'id': self.job_area.id,
                'name': self.job_area.name,
                'icon': self.job_area.icon,
                'color': self.job_area.color
            }
        elif self.area:
            area_name = self.area

        public_identity = self.public_identity_dict()
        membership = next(
            (item for item in self.company.site_memberships if item.site_id == self.site_id),
            None,
        ) if self.company else None
        data = {
            'id': self.id,
            'company_id': self.company_id,
            **public_identity,
            # Reuse the resolved identity and loaded regional membership.
            # Match the public company DTO without an extra eligibility query.
            'company_is_member': bool(
                public_identity['company_profile_slug'] and membership and membership.is_member
            ),
            'company_logo_url': (
                membership.logo_url if membership.logo_url is not None else self.company.logo_url
            ) if public_identity['company_profile_slug'] else None,
            'title': self.title,
            'area': area_name,
            'area_id': self.area_id,
            'area_info': area_info,
            'seniority_level': self.seniority_level,
            'work_modality': self.work_modality,
            'contract_type': self.contract_type,
            'min_salary': self.min_salary,
            'max_salary': self.max_salary,
            'salary': salary,
            'salary_currency': self.salary_currency,
            'city': self.city,
            'state': self.state,
            'country': self.country,
            'location': location,
            'is_active': self.is_active,
            'status': self.status,
            'is_featured': self.is_featured,
            'is_company_hidden': self.is_company_hidden,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None,
            'expires_at': self.expires_at.isoformat() if self.expires_at else None,
            'applications_count': applications_count,
            'skills': skills_array,
            # Alias kept for the legacy SPA/Next consumers.
            'technologies': skills_array,
            'skill_ids': [item.skill_id for item in self.skills],
        }

        if include_details:
            data['description'] = self.description
            data['requirements'] = self.requirements
            data['responsibilities'] = self.responsibilities
            data['benefits'] = self.benefits
            data['expires_at'] = self.expires_at.isoformat() if self.expires_at else None
            data['skills_detailed'] = [skill.to_dict() for skill in self.skills]
            data['company'] = (
                self.company.to_public_dict(membership)
                if self.company and membership and not self.is_company_hidden
                else None
            )
            data['company_name'] = data['company']['company_name'] if data['company'] else None

        return data


@event.listens_for(Job, 'before_insert')
def snapshot_public_job_slugs(mapper, connection, job):
    """Cover route/Admin/fixture ORM inserts using the transaction connection."""
    if not job.public_title_slug:
        job.public_title_slug = public_slug(job.title, 'vaga')
    if not job.public_company_slug:
        from src.models.company import Company, CompanySite
        company = Company.__table__
        membership = CompanySite.__table__
        row = connection.execute(
            select(company.c.company_name, membership.c.display_name)
            .select_from(company.outerjoin(membership, (
                (membership.c.company_id == company.c.id)
                & (membership.c.site_id == job.site_id)
            )))
            .where(company.c.id == job.company_id)
        ).first()
        job.public_company_slug = public_company_slug(
            row.display_name if row else None,
            row.company_name if row else None,
            hidden=bool(job.is_company_hidden),
        )


class JobSkill(db.Model):
    """Required skills for jobs"""
    __tablename__ = 'job_skills'

    id = db.Column(db.Integer, primary_key=True)
    job_id = db.Column(db.Integer, db.ForeignKey('jobs.id'), nullable=False)
    skill_id = db.Column(db.Integer, db.ForeignKey('skills.id'), nullable=False)
    is_required = db.Column(db.Boolean, default=False)
    proficiency_level = db.Column(db.Integer, default=3)  # 1-5

    def to_dict(self):
        return {
            'id': self.id,
            'skill_id': self.skill_id,
            'skill_name': self.skill.name if self.skill else None,
            'is_required': self.is_required,
            'proficiency_level': self.proficiency_level
        }


class Skill(db.Model):
    """Skills/Technologies catalog"""
    __tablename__ = 'skills'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(50), unique=True, nullable=False)
    category = db.Column(db.String(50))  # language, framework, tool, database, cloud, etc

    # Relationships
    candidate_skills = db.relationship('CandidateSkill', backref='skill')
    job_skills = db.relationship('JobSkill', backref='skill')

    def to_dict(self):
        return {
            'id': self.id,
            'name': self.name,
            'category': self.category
        }
