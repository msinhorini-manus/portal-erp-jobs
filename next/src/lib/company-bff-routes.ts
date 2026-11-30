import { allowedQuery, CompanyRoute } from './company-bff'

const JOB_QUERY = ['page', 'per_page', 'status'] as const
const APPLICATION_QUERY = ['page', 'per_page', 'status', 'job_id'] as const
const CANDIDATE_QUERY = ['page', 'per_page', 'q', 'city', 'state', 'tech', 'min_salary', 'max_salary', 'min_experience', 'available_immediately'] as const

export const COMPANY_ROUTES: CompanyRoute[] = [
  { pattern: /^profile$/, target: () => '/companies/', methods: ['GET', 'PUT'] },
  { pattern: /^profile\/logo$/, target: () => '/companies/logo', methods: ['POST', 'DELETE'] },
  { pattern: /^dashboard$/, target: () => '/stats/company', methods: ['GET'] },
  { pattern: /^catalog\/(areas|levels|modalities|skills)$/, target: match => `/config/${match[1]}`, methods: ['GET'] },
  { pattern: /^jobs$/, target: (_match, query) => `/jobs/my-jobs${allowedQuery(query, JOB_QUERY)}`, methods: ['GET', 'POST'], query: JOB_QUERY },
  { pattern: /^jobs\/(\d+)$/, target: match => `/jobs/${match[1]}`, methods: ['GET', 'PUT', 'DELETE'] },
  { pattern: /^jobs\/(\d+)\/toggle-status$/, target: match => `/jobs/${match[1]}/toggle-status`, methods: ['PATCH'] },
  { pattern: /^jobs\/(\d+)\/applications$/, target: (match, query) => `/jobs/${match[1]}/applications${allowedQuery(query, APPLICATION_QUERY)}`, methods: ['GET'], query: APPLICATION_QUERY },
  { pattern: /^applications$/, target: (_match, query) => `/applications/company${allowedQuery(query, APPLICATION_QUERY)}`, methods: ['GET'], query: APPLICATION_QUERY },
  { pattern: /^applications\/(\d+)$/, target: match => `/applications/${match[1]}`, methods: ['PUT'] },
  { pattern: /^candidates$/, target: (_match, query) => `/candidates/search${allowedQuery(query, CANDIDATE_QUERY)}`, methods: ['GET'], query: CANDIDATE_QUERY },
  { pattern: /^candidates\/(\d+)$/, target: match => `/candidates/${match[1]}`, methods: ['GET'] },
  { pattern: /^candidates\/(\d+)\/resume-file$/, target: match => `/candidates/${match[1]}/resume-file`, methods: ['GET'] },
  { pattern: /^team\/members$/, target: () => '/company-team/members', methods: ['GET'] },
  { pattern: /^team\/members\/(\d+)$/, target: match => `/company-team/members/${match[1]}`, methods: ['PATCH', 'DELETE'] },
  { pattern: /^team\/invitations$/, target: () => '/company-team/invitations', methods: ['POST'] },
  { pattern: /^team\/invitations\/(\d+)$/, target: match => `/company-team/invitations/${match[1]}`, methods: ['DELETE'] },
  { pattern: /^team\/invitations\/(\d+)\/resend$/, target: match => `/company-team/invitations/${match[1]}/resend`, methods: ['POST'] },
  { pattern: /^team\/audit$/, target: () => '/company-team/audit', methods: ['GET'] },
]
