export type CompanyJob = {
  id: number
  title: string
  description?: string
  requirements?: string
  responsibilities?: string
  benefits?: string
  area?: string
  area_id?: number | null
  seniority_level?: string
  work_modality?: string
  contract_type?: string
  min_salary?: number | null
  max_salary?: number | null
  salary?: string
  salary_currency?: string
  city?: string
  state?: string
  country?: string
  location?: string
  is_active: boolean
  status?: string
  is_featured?: boolean
  applications_count?: number
  created_at?: string
  updated_at?: string
  skills?: string[]
  skill_ids?: number[]
  skills_detailed?: Array<{ skill_id: number; skill_name?: string; is_required?: boolean; proficiency_level?: number }>
}

export type CompanyApplication = {
  id: number
  job_id: number
  candidate_id: number
  status: string
  applied_at?: string
  updated_at?: string
  candidate?: CompanyCandidate
  job?: { id: number; title: string; city?: string; state?: string; work_modality?: string }
}

export type CompanyCandidate = {
  id: number
  full_name?: string
  first_name?: string
  last_name?: string
  email?: string
  phone?: string
  city?: string
  state?: string
  current_title?: string
  professional_summary?: string
  years_experience?: number
  photo_url?: string
  linkedin_url?: string
  github_url?: string
  portfolio_url?: string
  expected_salary?: number
  salary_currency?: string
  access_level?: 'applicant' | 'discovery'
  has_resume_file?: boolean
  company_applications?: CandidateCompanyApplication[]
  experiences?: CandidateExperience[]
  educations?: CandidateEducation[]
  skills?: Array<string | { name?: string; skill_name?: string }>
  certifications?: CandidateCertification[]
  projects?: CandidateProject[]
  languages?: Array<{ id?: number; name: string; proficiency?: string }>
}

export type CandidateCompanyApplication = { id: number; job_id: number; job_title: string; status: string; applied_at?: string | null }
type ResumeItem = { id?: number; description?: string | null }
export type CandidateExperience = ResumeItem & { job_title: string; company_name: string; city?: string; state?: string; country?: string; start_date?: string | null; end_date?: string | null; is_current_job?: boolean }
export type CandidateEducation = ResumeItem & { degree_name: string; major: string; institution_name: string; start_date?: string | null; completion_date?: string | null; grade?: string }
export type CandidateCertification = ResumeItem & { name: string; issuing_organization: string; issue_date?: string | null; expiration_date?: string | null; credential_id?: string; credential_url?: string }
export type CandidateProject = ResumeItem & { name: string; role?: string; technologies?: string; start_date?: string | null; end_date?: string | null; is_current?: boolean; project_url?: string; repository_url?: string }

export type Paginated<T> = { total: number; pages: number; current_page: number; per_page: number } & T
