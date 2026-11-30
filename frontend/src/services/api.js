import { configuredApiBase } from '@/lib/regional-runtime.js'
import { appFetch, readCandidateCsrf } from '@/lib/regional-runtime.js'
/**
 * API Service for Portal ERP Jobs
 * Handles all HTTP requests to the backend
 */

const API_BASE_URL = configuredApiBase(import.meta.env.VITE_API_URL);
let legacyRefreshFlight = null;

function clearLegacyAuthStorage() {
  const userType = localStorage.getItem('userType');
  localStorage.removeItem('authToken');
  localStorage.removeItem('refreshToken');
  localStorage.removeItem('userType');
  localStorage.removeItem('userId');
  if (userType) localStorage.removeItem(`${userType}Data`);
}

async function refreshLegacySession() {
  const refreshToken = localStorage.getItem('refreshToken');
  const userType = localStorage.getItem('userType');
  if (!refreshToken || userType === 'candidate') return null;
  if (legacyRefreshFlight) return legacyRefreshFlight;

  legacyRefreshFlight = (async () => {
    const response = await appFetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${refreshToken}` },
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      clearLegacyAuthStorage();
      return null;
    }
    if (!response.ok || !data.access_token || !data.refresh_token) return null;
    localStorage.setItem('authToken', data.access_token);
    localStorage.setItem('refreshToken', data.refresh_token);
    return data.access_token;
  })().finally(() => {
    legacyRefreshFlight = null;
  });
  return legacyRefreshFlight;
}

/**
 * Generic fetch wrapper with error handling
 */
async function fetchAPI(endpoint, options = {}) {
  const url = `${API_BASE_URL}${endpoint}`;
  const { __retried = false, ...requestOptions } = options;

  const defaultOptions = {
    headers: {
      'Content-Type': 'application/json',
    },
  };

  // Add auth token if exists
  const token = localStorage.getItem('authToken');
  if (token) {
    defaultOptions.headers['Authorization'] = `Bearer ${token}`;
  }

  const config = {
    ...defaultOptions,
    ...requestOptions,
    headers: {
      ...defaultOptions.headers,
      ...requestOptions.headers,
    },
  };

  const response = await appFetch(url, config);

  if (response.status === 401 && !__retried && !endpoint.startsWith('/auth/') && localStorage.getItem('userType') !== 'admin') {
    const renewedAccess = await refreshLegacySession();
    if (renewedAccess) {
      return fetchAPI(endpoint, {
        ...requestOptions,
        __retried: true,
        headers: {
          ...requestOptions.headers,
          Authorization: `Bearer ${renewedAccess}`,
        },
      });
    }
  }

  // Handle non-JSON responses
  const contentType = response.headers.get('content-type');
  if (!contentType || !contentType.includes('application/json')) {
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return { success: true };
  }

  const data = await response.json();

  if (!response.ok) {
    const errorMessage = data.message || (typeof data.error === 'string' ? data.error : data.error?.message) || `HTTP error! status: ${response.status}`;
    const error = new Error(errorMessage);
    error.response = data; // Attach full response
    throw error;
  }

  return data;

}



/** Candidate-only bridge used while the resume builder remains in the SPA. */
async function fetchCandidateBFF(endpoint, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    headers['X-CSRF-Token'] = readCandidateCsrf();
  }
  const response = await appFetch(`/bff/candidate${endpoint}`, {
    ...options,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || data.message || 'Não foi possível concluir a operação.');
    error.status = response.status;
    throw error;
  }
  return data;
}

// ============================================
// AUTH ENDPOINTS
// ============================================

export const authAPI = {
  /**
   * Register a new company
   */
  registerCompany: async (companyData) => {
    return fetchAPI('/auth/register/company', {
      method: 'POST',
      body: JSON.stringify(companyData),
    });
  },

  /**
   * Login company user
   */
  loginCompany: async (credentials) => {
    return fetchAPI('/auth/login/company', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
  },

  /**
   * Register a new candidate
   */
  registerCandidate: async (candidateData) => {
    return fetchAPI('/auth/register/candidate', {
      method: 'POST',
      body: JSON.stringify(candidateData),
    });
  },

  /**
   * Login candidate
   */
  loginCandidate: async (credentials) => {
    return fetchAPI('/auth/login/candidate', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
  },

  /**
   * Login admin
   */
  loginAdmin: async (credentials) => {
    return fetchAPI('/auth/login/admin', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
  },

  /**
   * Login with Google
   */
  socialGoogle: async (token) => {
    return fetchAPI('/auth/social/google', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  },

  /**
   * Login with LinkedIn
   */
  socialLinkedIn: async (code, redirectUri) => {
    return fetchAPI('/auth/social/linkedin', {
      method: 'POST',
      body: JSON.stringify({ code, redirect_uri: redirectUri }),
    });
  },

  /**
   * Forgot password
   */
  forgotPassword: async (email) => {
    return fetchAPI('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  /**
   * Reset password
   */
  resetPassword: async (email, token, newPassword) => {
    return fetchAPI('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, token, new_password: newPassword }),
    });
  },

  /**
   * Change password
   */
  changePassword: async (currentPassword, newPassword) => {
    return fetchAPI('/auth/change-password', {
      method: 'PUT',
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    });
  },

  /**
   * Refresh token
   */
  refreshToken: async (refreshToken) => {
    return fetchAPI('/auth/refresh', {
      method: 'POST',
      __retried: true,
      headers: { Authorization: `Bearer ${refreshToken}` },
    });
  },

  /**
   * Get current user
   */
  me: async () => {
    return fetchAPI('/auth/me');
  },

  /**
   * Logout (clear token)
   */
  logout: async () => {
    const accessToken = localStorage.getItem('authToken');
    const refreshToken = localStorage.getItem('refreshToken');
    try {
      let response = accessToken
        ? await appFetch(`${API_BASE_URL}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        : null;
      if ((!response || !response.ok) && refreshToken) {
        response = await appFetch(`${API_BASE_URL}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${refreshToken}` },
        });
      }
    } finally {
      clearLegacyAuthStorage();
    }
  },
};

// ============================================
// COMPANY ENDPOINTS
// ============================================

export const companyAPI = {
  /**
   * Get company profile
   */
  getProfile: async (companyId) => {
    return fetchAPI(`/companies/${companyId}`);
  },

  /**
   * Update company profile
   */
  updateProfile: async (companyId, data) => {
    return fetchAPI(`/companies/${companyId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  /**
   * Get all companies
   */
  getAll: async (filters = {}) => {
    const queryParams = new URLSearchParams(filters).toString();
    return fetchAPI(`/companies${queryParams ? `?${queryParams}` : ''}`);
  },
};

// ============================================
// JOB ENDPOINTS
// ============================================

export const jobAPI = {
  /**
   * Create a new job posting
   */
  create: async (jobData) => {
    return fetchAPI('/jobs/', {
      method: 'POST',
      body: JSON.stringify(jobData),
    });
  },

  /**
   * Get all jobs
   */
  getAll: async (filters = {}) => {
    const queryParams = new URLSearchParams(filters).toString();
    return fetchAPI(`/jobs${queryParams ? `?${queryParams}` : ''}`);
  },

  /**
   * Get single job by ID
   */
  getById: async (jobId) => {
    return fetchAPI(`/jobs/${jobId}`);
  },
  getMine: async (jobId) => {
    return fetchAPI(`/jobs/my-jobs/${jobId}`);
  },
  responsibles: async () => {
    const data = await fetchAPI('/jobs/responsibles');
    return data.items || [];
  },

  /**
   * Update job
   */
  update: async (jobId, data) => {
    return fetchAPI(`/jobs/${jobId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  /**
   * Delete job
   */
  delete: async (jobId) => {
    return fetchAPI(`/jobs/${jobId}`, {
      method: 'DELETE',
    });
  },

  /**
   * Get jobs by company (authenticated)
   */
  getByCompany: async () => {
    return fetchAPI('/jobs/my-jobs');
  },

  /**
   * Toggle job status (active/paused)
   */
  toggleStatus: async (jobId) => {
    return fetchAPI(`/jobs/${jobId}/toggle-status`, {
      method: 'PATCH',
    });
  },
};

// ============================================
// CANDIDATE ENDPOINTS
// ============================================

export const candidateAPI = {
  /**
   * Get candidate profile
   */
  getProfile: async (candidateId) => {
    return fetchAPI(`/candidates/${candidateId}`);
  },

  /**
   * Update candidate profile
   */
  updateProfile: async (candidateId, data) => {
    return fetchAPI(`/candidates/${candidateId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  /**
   * Search candidates
   */
  search: async (filters = {}) => {
    const queryParams = new URLSearchParams(filters).toString();
    return fetchAPI(`/candidates${queryParams ? `?${queryParams}` : ''}`);
  },

  /**
   * Add experience
   */
  addExperience: async (candidateId, experienceData) => {
    return fetchAPI(`/candidates/${candidateId}/experiences`, {
      method: 'POST',
      body: JSON.stringify(experienceData),
    });
  },

  /**
   * Add education
   */
  addEducation: async (candidateId, educationData) => {
    return fetchAPI(`/candidates/${candidateId}/educations`, {
      method: 'POST',
      body: JSON.stringify(educationData),
    });
  },

  /**
   * Add skill
   */
  addSkill: async (candidateId, skillData) => {
    return fetchAPI(`/candidates/${candidateId}/skills`, {
      method: 'POST',
      body: JSON.stringify(skillData),
    });
  },
};

// ============================================
// APPLICATION ENDPOINTS
// ============================================

export const applicationAPI = {
  /**
   * Apply to a job
   */
  apply: async (applicationData) => {
    return fetchAPI('/applications/', {
      method: 'POST',
      body: JSON.stringify(applicationData),
    });
  },

  /**
   * Get my applications (candidate)
   */
  getMyApplications: async () => {
    return fetchAPI('/applications/my-applications');
  },

  /**
   * Get applications for a job
   */
  getByJob: async (jobId) => {
    return fetchAPI(`/applications?job_id=${jobId}`);
  },

  /**
   * Get applications by candidate
   */
  getByCandidate: async (candidateId) => {
    return fetchAPI(`/applications?candidate_id=${candidateId}`);
  },

  /**
   * Update application status
   */
  updateStatus: async (applicationId, status) => {
    return fetchAPI(`/applications/${applicationId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },
};

// ============================================
// ADMIN ENDPOINTS (usando localStorage por enquanto)
// ============================================

export const adminAPI = {
  /**
   * Get all items from a collection
   */
  getAll: (collection) => {
    const data = localStorage.getItem(collection);
    return data ? JSON.parse(data) : [];
  },

  /**
   * Create new item
   */
  create: (collection, item) => {
    const items = adminAPI.getAll(collection);
    const newItem = {
      ...item,
      id: Date.now(),
      createdAt: new Date().toISOString(),
    };
    items.push(newItem);
    localStorage.setItem(collection, JSON.stringify(items));
    return newItem;
  },

  /**
   * Update item
   */
  update: (collection, id, updates) => {
    const items = adminAPI.getAll(collection);
    const index = items.findIndex(item => item.id === id);
    if (index !== -1) {
      items[index] = { ...items[index], ...updates, updatedAt: new Date().toISOString() };
      localStorage.setItem(collection, JSON.stringify(items));
      return items[index];
    }
    return null;
  },

  /**
   * Delete item
   */
  delete: (collection, id) => {
    const items = adminAPI.getAll(collection);
    const filtered = items.filter(item => item.id !== id);
    localStorage.setItem(collection, JSON.stringify(filtered));
    return true;
  },
};

export default {
  auth: authAPI,
  company: companyAPI,
  job: jobAPI,
  candidate: candidateAPI,
  application: applicationAPI,
  admin: adminAPI,
};




// ==================== RESUME/CURRICULUM CRUD ====================

/**
 * Get complete resume
 */
export async function getCompleteResume() {
  return fetchCandidateBFF('/resume');
}

/**
 * Update complete resume
 */
export async function updateCompleteResume(resumeData) {
  return fetchCandidateBFF('/resume', {
    method: 'PUT',
    body: JSON.stringify(resumeData),
  });
}

// ==================== EXPERIENCES ====================

/**
 * Get all experiences
 */
export async function getExperiences() {
  return fetchCandidateBFF('/resume/experiences');
}

/**
 * Create new experience
 */
export async function createExperience(experienceData) {
  return fetchCandidateBFF('/resume/experiences', {
    method: 'POST',
    body: JSON.stringify(experienceData),
  });
}

/**
 * Update experience
 */
export async function updateExperience(experienceId, experienceData) {
  return fetchCandidateBFF(`/resume/experiences/${experienceId}`, {
    method: 'PUT',
    body: JSON.stringify(experienceData),
  });
}

/**
 * Delete experience
 */
export async function deleteExperience(experienceId) {
  return fetchCandidateBFF(`/resume/experiences/${experienceId}`, {
    method: 'DELETE',
  });
}

// ==================== EDUCATION ====================

/**
 * Get all educations
 */
export async function getEducations() {
  return fetchCandidateBFF('/resume/educations');
}

/**
 * Create new education
 */
export async function createEducation(educationData) {
  return fetchCandidateBFF('/resume/educations', {
    method: 'POST',
    body: JSON.stringify(educationData),
  });
}

/**
 * Update education
 */
export async function updateEducation(educationId, educationData) {
  return fetchCandidateBFF(`/resume/educations/${educationId}`, {
    method: 'PUT',
    body: JSON.stringify(educationData),
  });
}

/**
 * Delete education
 */
export async function deleteEducation(educationId) {
  return fetchCandidateBFF(`/resume/educations/${educationId}`, {
    method: 'DELETE',
  });
}

// ==================== SKILLS ====================

/**
 * Get all skills
 */
export async function getSkills() {
  return fetchCandidateBFF('/resume/skills');
}

/**
 * Add skill
 */
export async function addSkill(skillData) {
  return fetchCandidateBFF('/resume/skills', {
    method: 'POST',
    body: JSON.stringify(skillData),
  });
}

/**
 * Update skill
 */
export async function updateSkill(skillId, skillData) {
  return fetchCandidateBFF(`/resume/skills/${skillId}`, {
    method: 'PUT',
    body: JSON.stringify(skillData),
  });
}

/**
 * Remove skill
 */
export async function removeSkill(skillId) {
  return fetchCandidateBFF(`/resume/skills/${skillId}`, {
    method: 'DELETE',
  });
}

// ==================== CERTIFICATIONS ====================

/**
 * Get all certifications
 */
export async function getCertifications() {
  return fetchCandidateBFF('/resume/certifications');
}

/**
 * Add certification
 */
export async function addCertification(certData) {
  return fetchCandidateBFF('/resume/certifications', {
    method: 'POST',
    body: JSON.stringify(certData),
  });
}

/**
 * Update certification
 */
export async function updateCertification(certId, certData) {
  return fetchCandidateBFF(`/resume/certifications/${certId}`, {
    method: 'PUT',
    body: JSON.stringify(certData),
  });
}

/**
 * Remove certification
 */
export async function removeCertification(certId) {
  return fetchCandidateBFF(`/resume/certifications/${certId}`, {
    method: 'DELETE',
  });
}

// ==================== PROJECTS ====================

/**
 * Get all projects
 */
export async function getProjects() {
  return fetchCandidateBFF('/resume/projects');
}

/**
 * Add project
 */
export async function addProject(projectData) {
  return fetchCandidateBFF('/resume/projects', {
    method: 'POST',
    body: JSON.stringify(projectData),
  });
}

/**
 * Update project
 */
export async function updateProject(projectId, projectData) {
  return fetchCandidateBFF(`/resume/projects/${projectId}`, {
    method: 'PUT',
    body: JSON.stringify(projectData),
  });
}

/**
 * Remove project
 */
export async function removeProject(projectId) {
  return fetchCandidateBFF(`/resume/projects/${projectId}`, {
    method: 'DELETE',
  });
}

// ==================== LANGUAGES ====================

/**
 * Get all languages
 */
export async function getLanguages() {
  return fetchCandidateBFF('/resume/languages');
}

/**
 * Add language
 */
export async function addLanguage(langData) {
  return fetchCandidateBFF('/resume/languages', {
    method: 'POST',
    body: JSON.stringify(langData),
  });
}

/**
 * Update language
 */
export async function updateLanguage(langId, langData) {
  return fetchCandidateBFF(`/resume/languages/${langId}`, {
    method: 'PUT',
    body: JSON.stringify(langData),
  });
}

/**
 * Remove language
 */
export async function removeLanguage(langId) {
  return fetchCandidateBFF(`/resume/languages/${langId}`, {
    method: 'DELETE',
  });
}

// ==================== RESUME API OBJECT ====================
// ============================================
// CONFIG ENDPOINTS (Areas, Levels, Modalities, etc.)
// ============================================

export const configAPI = {
  /**
   * Get all job areas
   */
  getAreas: async () => {
    return fetchAPI('/config/areas');
  },

  /**
   * Get all experience levels
   */
  getLevels: async () => {
    return fetchAPI('/config/levels');
  },

  /**
   * Get all work modalities
   */
  getModalities: async () => {
    return fetchAPI('/config/modalities');
  },

  /**
   * Get all technologies
   */
  getTechnologies: async () => {
    return fetchAPI('/config/technologies');
  },

  /**
   * Get all softwares/ERPs
   */
  getSoftwares: async () => {
    return fetchAPI('/config/softwares');
  },

  /**
   * Get all tags
   */
  getTags: async () => {
    return fetchAPI('/config/tags');
  },

  /**
   * Create a new area
   */
  createArea: async (data) => {
    return fetchAPI('/config/areas', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /**
   * Update an area
   */
  updateArea: async (id, data) => {
    return fetchAPI(`/config/areas/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  /**
   * Delete an area
   */
  deleteArea: async (id) => {
    return fetchAPI(`/config/areas/${id}`, {
      method: 'DELETE',
    });
  },
};

export const resumeAPI = {
  get: getCompleteResume,
  update: updateCompleteResume,
  getExperiences,
  addExperience: createExperience,
  updateExperience,
  deleteExperience,
  getEducations,
  addEducation: createEducation,
  updateEducation,
  deleteEducation,
  getSkills,
  addSkill,
  updateSkill,
  removeSkill,
  getCertifications,
  addCertification,
  updateCertification,
  removeCertification,
  getProjects,
  addProject,
  updateProject,
  removeProject,
  getLanguages,
  addLanguage,
  updateLanguage,
  removeLanguage
};
