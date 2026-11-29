import { appFetch, getRegionalRuntime, readCandidateCsrf } from '@/lib/regional-runtime.js'
import { useState, useRef, useEffect, useMemo } from 'react'
import { Save, Download, Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import jsPDF from 'jspdf'
import html2canvas from 'html2canvas'
import { resumeAPI } from '../services/api'
import i18n from '../i18n'

// Stable API enum values are separate from localized display labels.
const PROFICIENCY_KEYS = ['basic', 'intermediate', 'advanced', 'expert', 'fluent', 'native']
const proficiencyValue = (key) => i18n.getFixedT('pt-BR')(`resume.proficiency.${key}`)
const PROFICIENCY_LABELS = Object.fromEntries(PROFICIENCY_KEYS.slice(0, 4).map((key, index) => [index + 1, proficiencyValue(key)]))
const PROFICIENCY_MAPPING = Object.fromEntries(Object.entries(PROFICIENCY_LABELS).map(([number, label]) => [label, Number(number)]))

export const getResumeLocale = (locale = 'pt-BR') => {
  if (locale === 'pt-PT') return 'pt-PT'
  if (locale === 'es-CO') return 'es-CO'
  if (locale.startsWith('es-') || locale === 'es') return 'es-ES'
  if (locale.startsWith('en-') || locale === 'en') return 'en-US'
  return 'pt-BR'
}

export const formatResumeMonth = (value, locale) => {
  // Brazil historically displayed ISO months; keep that output byte-identical.
  if (!value || locale === 'pt-BR' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return value
  return new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${value}-01T00:00:00Z`))
}

const emptyResume = (defaultCountry) => ({
  personal: {
    fullName: '',
    email: '',
    phone: '',
    city: '',
    state: '',
    country: defaultCountry,
    linkedin: '',
    github: '',
    portfolio: '',
  },
  summary: '',
  experiences: [],
  education: [],
  skills: [],
  certifications: [],
  projects: [],
  languages: [],
})

const monthFromApi = (value) => value ? value.slice(0, 7) : ''
const dateFromMonth = (value) => value ? `${value}-01` : null
const temporaryId = () => `new-${crypto.randomUUID()}`
const persistedId = (item) => typeof item.backendId === 'number' ? item.backendId : null



function normalizeResume(data, email = '', defaultCountry) {
  const candidate = data?.candidate || {}
  return {
    personal: {
      fullName: `${candidate.first_name || ''} ${candidate.last_name || ''}`.trim(),
      email,
      phone: candidate.phone || '',
      city: candidate.city || '',
      state: candidate.state || '',
      country: candidate.country || defaultCountry,
      linkedin: candidate.linkedin_url || '',
      github: candidate.github_url || '',
      portfolio: candidate.portfolio_url || '',
    },
    summary: candidate.professional_summary || '',
    experiences: (data?.experiences || []).map(item => ({
      id: `experience-${item.id}`,
      backendId: item.id,
      title: item.job_title || '',
      company: item.company_name || '',
      location: item.city || '',
      state: item.state || '',
      country: item.country || defaultCountry,
      startDate: monthFromApi(item.start_date),
      endDate: monthFromApi(item.end_date),
      current: item.is_current_job === true,
      description: item.description || '',
    })),
    education: (data?.educations || []).map(item => ({
      id: `education-${item.id}`,
      backendId: item.id,
      degree: item.degree_name || '',
      institution: item.institution_name || '',
      field: item.major || '',
      startDate: monthFromApi(item.start_date),
      endDate: monthFromApi(item.completion_date),
      grade: item.grade || '',
    })),
    skills: (data?.skills || []).map(item => ({
      id: `skill-${item.id}`,
      backendId: item.id,
      name: item.skill_name || '',
      level: PROFICIENCY_LABELS[item.proficiency_level] || proficiencyValue('intermediate'),
    })),
    certifications: (data?.certifications || []).map(item => ({
      id: `certification-${item.id}`,
      backendId: item.id,
      name: item.name || '',
      issuer: item.issuing_organization || '',
      date: monthFromApi(item.issue_date),
      expirationDate: monthFromApi(item.expiration_date),
      credentialId: item.credential_id || '',
      url: item.credential_url || '',
      description: item.description || '',
    })),
    projects: (data?.projects || []).map(item => ({
      id: `project-${item.id}`,
      backendId: item.id,
      name: item.name || '',
      description: item.description || '',
      role: item.role || '',
      technologies: item.technologies || '',
      startDate: monthFromApi(item.start_date),
      endDate: monthFromApi(item.end_date),
      current: item.is_current === true,
      url: item.project_url || '',
      repositoryUrl: item.repository_url || '',
    })),
    languages: (data?.languages || []).map(item => ({
      id: `language-${item.id}`,
      backendId: item.id,
      name: item.name || '',
      level: item.proficiency || proficiencyValue('intermediate'),
      canRead: item.can_read === true,
      canWrite: item.can_write === true,
      canSpeak: item.can_speak === true,
      canListen: item.can_listen === true,
    })),
  }
}

const experienceDTO = (item, defaultCountry) => ({
  job_title: item.title,
  company_name: item.company,
  city: item.location || '',
  state: item.state || '',
  country: item.country || defaultCountry,
  start_date: dateFromMonth(item.startDate),
  end_date: item.current ? null : dateFromMonth(item.endDate),
  is_current_job: item.current === true,
  description: item.description || '',
})

const educationDTO = (item) => ({
  degree_name: item.degree,
  institution_name: item.institution,
  major: item.field,
  start_date: dateFromMonth(item.startDate),
  completion_date: dateFromMonth(item.endDate),
  grade: item.grade || '',
})

const skillDTO = (item) => ({
  name: item.name,
  proficiency_level: PROFICIENCY_MAPPING[item.level] || 2,
})

const certificationDTO = (item) => ({
  name: item.name,
  issuing_organization: item.issuer,
  issue_date: dateFromMonth(item.date),
  expiration_date: dateFromMonth(item.expirationDate),
  credential_id: item.credentialId || '',
  credential_url: item.url || '',
  description: item.description || '',
})

const projectDTO = (item) => ({
  name: item.name,
  description: item.description,
  role: item.role || '',
  technologies: item.technologies || '',
  start_date: dateFromMonth(item.startDate),
  end_date: item.current ? null : dateFromMonth(item.endDate),
  is_current: item.current === true,
  project_url: item.url || '',
  repository_url: item.repositoryUrl || '',
})

const languageDTO = (item) => ({
  name: item.name,
  proficiency: item.level,
  can_read: item.canRead !== false,
  can_write: item.canWrite !== false,
  can_speak: item.canSpeak !== false,
  can_listen: item.canListen !== false,
})

export default function ResumeBuilderPage() {
  const site = getRegionalRuntime().site
  const siteLocale = site?.locale || 'pt-BR'
  const mappedLocale = getResumeLocale(siteLocale)
  // Fixed translation never changes the global SPA/Admin language or detector cache.
  const t = useMemo(() => i18n.getFixedT(mappedLocale), [mappedLocale])
  const errorMessage = (error, key, values) => {
    if (error.resumeMessageKey) return t(error.resumeMessageKey)
    // Preserve legacy Brazil API messages, but never leak them into other locales.
    return mappedLocale === 'pt-BR' && error.message ? error.message : t(key, values)
  }
  const countryCode = (site?.country_code || site?.code || 'BR').toUpperCase()
  const defaultCountry = t(`resume.countries.${countryCode}`, { defaultValue: t('resume.countries.BR') })
  const translatedProficiency = (value) => {
    const key = PROFICIENCY_KEYS.find(key => proficiencyValue(key) === value)
    return key ? t(`resume.proficiency.${key}`) : value
  }
  const [showPreview, setShowPreview] = useState(true)
  const [activeSection, setActiveSection] = useState('personal')
  const [loading, setLoading] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [curriculoPublico, setCurriculoPublico] = useState(false)
  const [resume, setResume] = useState(() => emptyResume(defaultCountry))
  const resumePreviewRef = useRef(null)

  const reconcileResume = async () => {
    const [data, sessionResponse] = await Promise.all([
      resumeAPI.get(),
      appFetch('/bff/auth/me', { credentials: 'same-origin', cache: 'no-store' }),
    ])
    const session = sessionResponse.ok ? await sessionResponse.json() : {}
    setResume(normalizeResume(data, session.email || '', defaultCountry))
  }

  useEffect(() => {
    const load = async () => {
      try {
        const [data, sessionResponse, privacyResponse] = await Promise.all([
          resumeAPI.get(),
          appFetch('/bff/auth/me', { credentials: 'same-origin', cache: 'no-store' }),
          appFetch('/bff/candidate/privacy', { credentials: 'same-origin', cache: 'no-store' }),
        ])
        const session = sessionResponse.ok ? await sessionResponse.json() : {}
        const privacy = privacyResponse.ok ? await privacyResponse.json() : {}
        setResume(normalizeResume(data, session.email || '', defaultCountry))
        setCurriculoPublico(privacy.curriculo_publico === true)
      } catch {
        setSaveMessage(t('resume.messages.loadError'))
      }
    }
    load()
  }, [t, defaultCountry])

  const togglePrivacy = async () => {
    const newStatus = !curriculoPublico
    try {
      const response = await appFetch('/bff/candidate/privacy', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': readCandidateCsrf(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({ curriculo_publico: newStatus }),
      })
      const responseData = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(mappedLocale === 'pt-BR' && responseData.error || t('resume.messages.privacyError'))
      setCurriculoPublico(responseData.curriculo_publico === true)
      setSaveMessage(newStatus ? t('resume.messages.nowPublic') : t('resume.messages.nowPrivate'))
    } catch (error) {
      setSaveMessage(errorMessage(error, 'resume.messages.privacyError'))
    }
  }

  const sections = [
    { id: 'personal', name: t('resume.sections.personal'), icon: '👤' },
    { id: 'summary', name: t('resume.sections.summary'), icon: '📝' },
    { id: 'experiences', name: t('resume.sections.experiences'), icon: '💼' },
    { id: 'education', name: t('resume.sections.education'), icon: '🎓' },
    { id: 'skills', name: t('resume.sections.skills'), icon: '💻' },
    { id: 'certifications', name: t('resume.sections.certifications'), icon: '🏆' },
    { id: 'projects', name: t('resume.sections.projects'), icon: '🚀' },
    { id: 'languages', name: t('resume.sections.languages'), icon: '🌍' },
  ]

  const updatePersonal = (field, value) => {
    setResume(previous => ({ ...previous, personal: { ...previous.personal, [field]: value } }))
  }
  const updateSummary = (value) => setResume(previous => ({ ...previous, summary: value }))

  const appendItem = (collection, item) => {
    setResume(previous => ({ ...previous, [collection]: [...previous[collection], item] }))
  }
  const updateItem = (collection, id, field, value) => {
    setResume(previous => ({
      ...previous,
      [collection]: previous[collection].map(item => item.id === id ? { ...item, [field]: value } : item),
    }))
  }
  const removeLocalItem = (collection, id) => {
    setResume(previous => ({ ...previous, [collection]: previous[collection].filter(item => item.id !== id) }))
  }
  const removePersistedItem = async (collection, item, apiDelete, label) => {
    if (!window.confirm(t('resume.messages.deleteConfirm', { label }))) return
    try {
      setLoading(true)
      const backendId = persistedId(item)
      if (backendId !== null) await apiDelete(backendId)
      removeLocalItem(collection, item.id)
      setSaveMessage(t('resume.messages.deleted', { label }))
    } catch (error) {
      setSaveMessage(errorMessage(error, 'resume.messages.deleteError', { label }))
    } finally {
      setLoading(false)
    }
  }

  const addExperience = () => appendItem('experiences', {
    id: temporaryId(), title: '', company: '', location: '', state: '', country: defaultCountry,
    startDate: '', endDate: '', current: false, description: '',
  })
  const updateExperience = (id, field, value) => updateItem('experiences', id, field, value)
  const removeExperience = (id) => {
    const item = resume.experiences.find(candidate => candidate.id === id)
    if (item) removePersistedItem('experiences', item, resumeAPI.deleteExperience, t('resume.delete.experience'))
  }

  const addEducation = () => appendItem('education', {
    id: temporaryId(), degree: '', institution: '', field: '', startDate: '', endDate: '', grade: '',
  })
  const updateEducation = (id, field, value) => updateItem('education', id, field, value)
  const removeEducation = (id) => {
    const item = resume.education.find(candidate => candidate.id === id)
    if (item) removePersistedItem('education', item, resumeAPI.deleteEducation, t('resume.delete.education'))
  }

  const addSkill = () => appendItem('skills', { id: temporaryId(), name: '', level: proficiencyValue('intermediate') })
  const updateSkill = (id, field, value) => updateItem('skills', id, field, value)
  const removeSkill = (id) => {
    const item = resume.skills.find(candidate => candidate.id === id)
    if (item) removePersistedItem('skills', item, resumeAPI.removeSkill, t('resume.delete.skill'))
  }

  const addCertification = () => appendItem('certifications', {
    id: temporaryId(), name: '', issuer: '', date: '', expirationDate: '', credentialId: '', url: '', description: '',
  })
  const updateCertification = (id, field, value) => updateItem('certifications', id, field, value)
  const removeCertification = (id) => {
    const item = resume.certifications.find(candidate => candidate.id === id)
    if (item) removePersistedItem('certifications', item, resumeAPI.removeCertification, t('resume.delete.certification'))
  }

  const addProject = () => appendItem('projects', {
    id: temporaryId(), name: '', description: '', role: '', technologies: '', startDate: '', endDate: '',
    current: false, url: '', repositoryUrl: '',
  })
  const updateProject = (id, field, value) => updateItem('projects', id, field, value)
  const removeProject = (id) => {
    const item = resume.projects.find(candidate => candidate.id === id)
    if (item) removePersistedItem('projects', item, resumeAPI.removeProject, t('resume.delete.project'))
  }

  const addLanguage = () => appendItem('languages', {
    id: temporaryId(), name: '', level: proficiencyValue('intermediate'), canRead: true, canWrite: true, canSpeak: true, canListen: true,
  })
  const updateLanguage = (id, field, value) => updateItem('languages', id, field, value)
  const removeLanguage = (id) => {
    const item = resume.languages.find(candidate => candidate.id === id)
    if (item) removePersistedItem('languages', item, resumeAPI.removeLanguage, t('resume.delete.language'))
  }

  const saveCollection = async (collection, items, create, update, dto, responseKey) => {
    for (const item of items) {
      const backendId = persistedId(item)
      if (backendId === null) {
        const response = await create(dto(item))
        const createdId = response?.[responseKey]?.id
        if (typeof createdId !== 'number') throw Object.assign(new Error(t('resume.errors.createdId')), { resumeMessageKey: 'resume.errors.createdId' })
        item.backendId = createdId
        setResume(previous => ({
          ...previous,
          [collection]: previous[collection].map(current => (
            current.id === item.id ? { ...current, backendId: createdId } : current
          )),
        }))
      } else {
        await update(backendId, dto(item))
      }
    }
  }

  const handleSave = async () => {
    try {
      setLoading(true)
      setSaveMessage('')
      const normalizedName = resume.personal.fullName.trim().split(/\s+/)
      if (normalizedName.length < 2) throw Object.assign(new Error(t('resume.errors.fullName')), { resumeMessageKey: 'resume.errors.fullName' })
      const [firstName, ...lastNameParts] = normalizedName
      await resumeAPI.update({
        first_name: firstName,
        last_name: lastNameParts.join(' '),
        phone: resume.personal.phone,
        city: resume.personal.city,
        state: resume.personal.state,
        country: resume.personal.country,
        linkedin_url: resume.personal.linkedin,
        github_url: resume.personal.github,
        portfolio_url: resume.personal.portfolio,
        professional_summary: resume.summary,
      })
      await saveCollection('experiences', resume.experiences, resumeAPI.addExperience, resumeAPI.updateExperience, (item) => experienceDTO(item, defaultCountry), 'experience')
      await saveCollection('education', resume.education, resumeAPI.addEducation, resumeAPI.updateEducation, educationDTO, 'education')
      await saveCollection('skills', resume.skills, resumeAPI.addSkill, resumeAPI.updateSkill, skillDTO, 'skill')
      await saveCollection('certifications', resume.certifications, resumeAPI.addCertification, resumeAPI.updateCertification, certificationDTO, 'certification')
      await saveCollection('projects', resume.projects, resumeAPI.addProject, resumeAPI.updateProject, projectDTO, 'project')
      await saveCollection('languages', resume.languages, resumeAPI.addLanguage, resumeAPI.updateLanguage, languageDTO, 'language')
      await reconcileResume()
      setSaveMessage(t('resume.messages.saved'))
    } catch (error) {
      setSaveMessage(errorMessage(error, 'resume.messages.saveError'))
    } finally {
      setLoading(false)
    }
  }

  const handleExportPDF = () => {
    const input = resumePreviewRef.current;
    if (input) {
      html2canvas(input, { scale: 2 })
        .then((canvas) => {
          const imgData = canvas.toDataURL('image/png');
          const pdf = new jsPDF('p', 'mm', 'a4');
          const pdfWidth = pdf.internal.pageSize.getWidth();
          const pdfHeight = pdf.internal.pageSize.getHeight();
          const canvasWidth = canvas.width;
          const canvasHeight = canvas.height;
          const ratio = canvasWidth / canvasHeight;
          const width = pdfWidth;
          const height = width / ratio;

          if (height > pdfHeight) {
            pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
            pdf.addPage();
            pdf.addImage(imgData, 'PNG', 0, -pdfHeight, pdfWidth, pdfHeight);
          } else {
            pdf.addImage(imgData, 'PNG', 0, 0, width, height);
          }

          pdf.save(t('resume.pdf.filename'));
        });
    }
  };

  return (
    <div lang={siteLocale} className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-blue-700">{t('resume.brand')}</p>
              <h1 className="text-2xl font-bold text-[#0F2530]">{t('resume.title')}</h1>
              <p className="text-sm text-gray-600 mt-1">{t('resume.subtitle')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => setShowPreview(!showPreview)}
                className="flex items-center gap-2 px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors"
              >
                {showPreview ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {showPreview ? t('resume.actions.hidePreview') : t('resume.actions.showPreview')}
              </button>
              <button
                onClick={handleExportPDF}
                className="flex items-center gap-2 px-4 py-2 text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors"
              >
                <Download className="w-4 h-4" />
                {t('resume.actions.exportPdf')}
              </button>

              {/* Toggle de Privacidade */}
              <div className="flex items-center gap-2 px-4 py-2 bg-gray-50 rounded-lg border border-gray-200">
                <span className="text-sm text-gray-700 font-medium">
                  {curriculoPublico ? t('resume.privacy.public') : t('resume.privacy.private')}
                </span>
                <button
                  onClick={togglePrivacy}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    curriculoPublico ? 'bg-green-600' : 'bg-gray-300'
                  }`}
                  title={curriculoPublico ? t('resume.privacy.makePrivate') : t('resume.privacy.makePublic')}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      curriculoPublico ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <button
                onClick={handleSave}
                disabled={loading}
                className="flex items-center gap-2 px-4 py-2 text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors disabled:cursor-wait disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                {loading ? t('resume.actions.saving') : t('resume.actions.save')}
              </button>
            </div>
          </div>
        </div>
      </header>

      {saveMessage && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-green-800">
            {saveMessage}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid grid-cols-12 gap-6">
          {/* Editor Panel */}
          <div className={showPreview ? 'col-span-7' : 'col-span-12'}>
            <div className="bg-white rounded-lg shadow-sm border border-gray-200">
              {/* Section Tabs */}
              <div className="border-b border-gray-200 px-6 py-4">
                <div className="flex flex-wrap gap-2">
                  {sections.map(section => (
                    <button
                      key={section.id}
                      onClick={() => setActiveSection(section.id)}
                      className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-colors ${
                        activeSection === section.id
                          ? 'bg-[#FF6B35] text-white'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      <span>{section.icon}</span>
                      <span className="text-sm font-medium">{section.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Section Content */}
              <div className="p-6">
                {/* Dados Pessoais */}
                {activeSection === 'personal' && (
                  <div className="space-y-4">
                    <h2 className="text-xl font-bold text-gray-900 mb-4">{t('resume.sections.personal')}</h2>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="col-span-2">
                        <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.fullName')}</label>
                        <input
                          type="text"
                          value={resume.personal.fullName}
                          onChange={(e) => updatePersonal('fullName', e.target.value)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#FF6B35] focus:border-transparent"
                          placeholder={t('resume.placeholders.fullName')}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.email')}</label>
                        <input
                          type="email"
                          value={resume.personal.email}
                          readOnly
                          aria-describedby="email-help"
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#FF6B35] focus:border-transparent"
                          placeholder={t('resume.placeholders.email')}
                        />
                        <p id="email-help" className="mt-1 text-xs text-gray-500">{t('resume.help.email')}</p>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.phone')}</label>
                        <input
                          type="tel"
                          value={resume.personal.phone}
                          onChange={(e) => updatePersonal('phone', e.target.value)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#FF6B35] focus:border-transparent"
                          placeholder={t('resume.placeholders.phone')}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.city')}</label>
                        <input
                          type="text"
                          value={resume.personal.city}
                          onChange={(e) => updatePersonal('city', e.target.value)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#FF6B35] focus:border-transparent"
                          placeholder={t('resume.placeholders.city')}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.state')}</label>
                        <input
                          type="text"
                          value={resume.personal.state}
                          onChange={(e) => updatePersonal('state', e.target.value)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#FF6B35] focus:border-transparent"
                          placeholder={t('resume.placeholders.state')}
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.linkedin')}</label>
                        <input
                          type="url"
                          value={resume.personal.linkedin}
                          onChange={(e) => updatePersonal('linkedin', e.target.value)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#FF6B35] focus:border-transparent"
                          placeholder={t('resume.placeholders.linkedin')}
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.github')}</label>
                        <input
                          type="url"
                          value={resume.personal.github}
                          onChange={(e) => updatePersonal('github', e.target.value)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#FF6B35] focus:border-transparent"
                          placeholder={t('resume.placeholders.github')}
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.portfolio')}</label>
                        <input
                          type="url"
                          value={resume.personal.portfolio}
                          onChange={(e) => updatePersonal('portfolio', e.target.value)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#FF6B35] focus:border-transparent"
                          placeholder={t('resume.placeholders.portfolio')}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Resumo Profissional */}
                {activeSection === 'summary' && (
                  <div>
                    <h2 className="text-xl font-bold text-gray-900 mb-4">{t('resume.sections.summary')}</h2>
                    <textarea
                      value={resume.summary}
                      onChange={(e) => updateSummary(e.target.value)}
                      maxLength={1500}
                      rows="6"
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#FF6B35] focus:border-transparent"
                      placeholder={t('resume.placeholders.summary')}
                    />
                    <p className="text-xs text-gray-500 mt-2">{t('resume.help.summaryCount', { count: resume.summary.length })}</p>
                  </div>
                )}

                {/* Experiências */}
                {activeSection === 'experiences' && (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-xl font-bold text-gray-900">{t('resume.headings.experiences')}</h2>
                      <button
                        onClick={addExperience}
                        className="flex items-center gap-2 px-4 py-2 text-white bg-[#FF6B35] rounded-lg hover:bg-opacity-90 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        {t('resume.add.experience')}
                      </button>
                    </div>
                    {resume.experiences.length > 0 ? (
                      <div className="space-y-6">
                        {resume.experiences.map((exp, index) => (
                          <div key={exp.id} className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                            <div className="flex items-center justify-between mb-2">
                              <h3 className="font-bold text-lg">{t('resume.items.experience', { number: index + 1 })}</h3>
                              <button onClick={() => removeExperience(exp.id)} className="text-red-500 hover:text-red-700">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.jobTitle')}</label>
                                <input
                                  type="text"
                                  value={exp.title}
                                  onChange={(e) => updateExperience(exp.id, 'title', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                  placeholder={t('resume.placeholders.jobTitle')}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.company')}</label>
                                <input
                                  type="text"
                                  value={exp.company}
                                  onChange={(e) => updateExperience(exp.id, 'company', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                  placeholder={t('resume.placeholders.company')}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.startDate')}</label>
                                <input
                                  type="month"
                                  value={exp.startDate}
                                  onChange={(e) => updateExperience(exp.id, 'startDate', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.endDate')}</label>
                                <input
                                  type="month"
                                  value={exp.endDate}
                                  onChange={(e) => updateExperience(exp.id, 'endDate', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                  disabled={exp.current}
                                />
                              </div>
                              <div className="col-span-2 flex items-center">
                                <input
                                  type="checkbox"
                                  checked={exp.current}
                                  onChange={(e) => updateExperience(exp.id, 'current', e.target.checked)}
                                  className="h-4 w-4 text-[#FF6B35] border-gray-300 rounded"
                                />
                                <label className="ml-2 block text-sm text-gray-900">{t('resume.fields.currentJob')}</label>
                              </div>
                              <div className="col-span-2">
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.description')}</label>
                                <textarea
                                  value={exp.description}
                                  onChange={(e) => updateExperience(exp.id, 'description', e.target.value)}
                                  rows="4"
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                  placeholder={t('resume.placeholders.experienceDescription')}
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-12 border-2 border-dashed border-gray-300 rounded-lg">
                        <p className="text-gray-500">{t('resume.empty.experiences')}</p>
                        <button
                          onClick={addExperience}
                          className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] rounded-lg"
                        >
                          {t('resume.add.firstExperience')}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Formação */}
                {activeSection === 'education' && (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-xl font-bold text-gray-900">{t('resume.headings.education')}</h2>
                      <button
                        onClick={addEducation}
                        className="flex items-center gap-2 px-4 py-2 text-white bg-[#FF6B35] rounded-lg hover:bg-opacity-90 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        {t('resume.add.education')}
                      </button>
                    </div>
                    {resume.education.length > 0 ? (
                      <div className="space-y-6">
                        {resume.education.map((edu, index) => (
                          <div key={edu.id} className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                            <div className="flex items-center justify-between mb-2">
                              <h3 className="font-bold text-lg">{t('resume.items.education', { number: index + 1 })}</h3>
                              <button onClick={() => removeEducation(edu.id)} className="text-red-500 hover:text-red-700">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.degree')}</label>
                                <input
                                  type="text"
                                  value={edu.degree}
                                  onChange={(e) => updateEducation(edu.id, 'degree', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                  placeholder={t('resume.placeholders.degree')}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.institution')}</label>
                                <input
                                  type="text"
                                  value={edu.institution}
                                  onChange={(e) => updateEducation(edu.id, 'institution', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                  placeholder={t('resume.placeholders.institution')}
                                />
                              </div>
                              <div className="col-span-2">
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.studyField')}</label>
                                <input
                                  type="text"
                                  value={edu.field}
                                  onChange={(e) => updateEducation(edu.id, 'field', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                  placeholder={t('resume.placeholders.studyField')}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.startDate')}</label>
                                <input
                                  type="month"
                                  value={edu.startDate}
                                  onChange={(e) => updateEducation(edu.id, 'startDate', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.endDate')}</label>
                                <input
                                  type="month"
                                  value={edu.endDate}
                                  onChange={(e) => updateEducation(edu.id, 'endDate', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-12 border-2 border-dashed border-gray-300 rounded-lg">
                        <p className="text-gray-500">{t('resume.empty.education')}</p>
                        <button
                          onClick={addEducation}
                          className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] rounded-lg"
                        >
                          {t('resume.add.firstEducation')}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Tecnologias */}
                {activeSection === 'skills' && (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-xl font-bold text-gray-900">{t('resume.headings.skills')}</h2>
                      <button
                        onClick={addSkill}
                        className="flex items-center gap-2 px-4 py-2 text-white bg-[#FF6B35] rounded-lg hover:bg-opacity-90 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        {t('resume.add.skill')}
                      </button>
                    </div>
                    {resume.skills.length > 0 ? (
                      <div className="space-y-6">
                        {resume.skills.map((skill, index) => (
                          <div key={skill.id} className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                            <div className="flex items-center justify-between mb-2">
                              <h3 className="font-bold text-lg">{t('resume.items.skill', { number: index + 1 })}</h3>
                              <button onClick={() => removeSkill(skill.id)} className="text-red-500 hover:text-red-700">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.name')}</label>
                                <input
                                  type="text"
                                  value={skill.name}
                                  onChange={(e) => updateSkill(skill.id, 'name', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                  placeholder={t('resume.placeholders.skill')}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">{t('resume.fields.level')}</label>
                                <select
                                  value={skill.level}
                                  onChange={(e) => updateSkill(skill.id, 'level', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                >
                                  <option value={proficiencyValue('basic')}>{t('resume.proficiency.basic')}</option>
                                  <option value={proficiencyValue('intermediate')}>{t('resume.proficiency.intermediate')}</option>
                                  <option value={proficiencyValue('advanced')}>{t('resume.proficiency.advanced')}</option>
                                  <option value={proficiencyValue('expert')}>{t('resume.proficiency.expert')}</option>
                                </select>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-12 border-2 border-dashed border-gray-300 rounded-lg">
                        <p className="text-gray-500">{t('resume.empty.skills')}</p>
                        <button
                          onClick={addSkill}
                          className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] rounded-lg"
                        >
                          {t('resume.add.firstSkill')}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Certificações */}
                {activeSection === 'certifications' && (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-xl font-bold text-gray-900">{t('resume.sections.certifications')}</h2>
                      <button
                        onClick={addCertification}
                        className="flex items-center gap-2 px-4 py-2 text-white bg-[#FF6B35] rounded-lg hover:bg-opacity-90 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        {t('resume.add.certification')}
                      </button>
                    </div>
                    {resume.certifications.length > 0 ? (
                      <div className="space-y-6">
                        {resume.certifications.map((cert, index) => (
                          <div key={cert.id} className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                            <div className="flex items-center justify-between mb-4">
                              <h3 className="text-lg font-semibold text-gray-900">{t('resume.items.certification', { number: index + 1 })}</h3>
                              <button
                                onClick={() => removeCertification(cert.id)}
                                className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="space-y-4">
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t('resume.fields.certificationName')}</label>
                                <input
                                  type="text"
                                  value={cert.name}
                                  onChange={(e) => updateCertification(cert.id, 'name', e.target.value)}
                                  placeholder={t('resume.placeholders.certification')}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t('resume.fields.issuer')}</label>
                                <input
                                  type="text"
                                  value={cert.issuer}
                                  onChange={(e) => updateCertification(cert.id, 'issuer', e.target.value)}
                                  placeholder={t('resume.placeholders.issuer')}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t('resume.fields.issueDate')}</label>
                                <input
                                  type="month"
                                  value={cert.date}
                                  onChange={(e) => updateCertification(cert.id, 'date', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t('resume.fields.credentialUrl')}</label>
                                <input
                                  type="url"
                                  value={cert.url}
                                  onChange={(e) => updateCertification(cert.id, 'url', e.target.value)}
                                  placeholder={t('resume.placeholders.url')}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-12 border-2 border-dashed border-gray-300 rounded-lg">
                        <p className="text-gray-500">{t('resume.empty.certifications')}</p>
                        <button
                          onClick={addCertification}
                          className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] rounded-lg"
                        >
                          {t('resume.add.firstCertification')}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Projetos */}
                {activeSection === 'projects' && (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-xl font-bold text-gray-900">{t('resume.sections.projects')}</h2>
                      <button
                        onClick={addProject}
                        className="flex items-center gap-2 px-4 py-2 text-white bg-[#FF6B35] rounded-lg hover:bg-opacity-90 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        {t('resume.add.project')}
                      </button>
                    </div>
                    {resume.projects.length > 0 ? (
                      <div className="space-y-6">
                        {resume.projects.map((project, index) => (
                          <div key={project.id} className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                            <div className="flex items-center justify-between mb-4">
                              <h3 className="text-lg font-semibold text-gray-900">{t('resume.items.project', { number: index + 1 })}</h3>
                              <button
                                onClick={() => removeProject(project.id)}
                                className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="space-y-4">
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t('resume.fields.projectName')}</label>
                                <input
                                  type="text"
                                  value={project.name}
                                  onChange={(e) => updateProject(project.id, 'name', e.target.value)}
                                  placeholder={t('resume.placeholders.project')}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t('resume.fields.requiredDescription')}</label>
                                <textarea
                                  value={project.description}
                                  onChange={(e) => updateProject(project.id, 'description', e.target.value)}
                                  placeholder={t('resume.placeholders.projectDescription')}
                                  rows={4}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t('resume.fields.technologies')}</label>
                                <input
                                  type="text"
                                  value={project.technologies}
                                  onChange={(e) => updateProject(project.id, 'technologies', e.target.value)}
                                  placeholder={t('resume.placeholders.technologies')}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t('resume.fields.projectUrl')}</label>
                                <input
                                  type="url"
                                  value={project.url}
                                  onChange={(e) => updateProject(project.id, 'url', e.target.value)}
                                  placeholder={t('resume.placeholders.url')}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-12 border-2 border-dashed border-gray-300 rounded-lg">
                        <p className="text-gray-500">{t('resume.empty.projects')}</p>
                        <button
                          onClick={addProject}
                          className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] rounded-lg"
                        >
                          {t('resume.add.firstProject')}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Idiomas */}
                {activeSection === 'languages' && (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-xl font-bold text-gray-900">{t('resume.sections.languages')}</h2>
                      <button
                        onClick={addLanguage}
                        className="flex items-center gap-2 px-4 py-2 text-white bg-[#FF6B35] rounded-lg hover:bg-opacity-90 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        {t('resume.add.language')}
                      </button>
                    </div>
                    {resume.languages.length > 0 ? (
                      <div className="space-y-6">
                        {resume.languages.map((language, index) => (
                          <div key={language.id} className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                            <div className="flex items-center justify-between mb-4">
                              <h3 className="text-lg font-semibold text-gray-900">{t('resume.items.language', { number: index + 1 })}</h3>
                              <button
                                onClick={() => removeLanguage(language.id)}
                                className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="space-y-4">
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t('resume.fields.language')}</label>
                                <input
                                  type="text"
                                  value={language.name}
                                  onChange={(e) => updateLanguage(language.id, 'name', e.target.value)}
                                  placeholder={t('resume.placeholders.language')}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t('resume.fields.proficiency')}</label>
                                <select
                                  value={language.level}
                                  onChange={(e) => updateLanguage(language.id, 'level', e.target.value)}
                                  className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                                >
                                  <option value={proficiencyValue('basic')}>{t('resume.proficiency.basic')}</option>
                                  <option value={proficiencyValue('intermediate')}>{t('resume.proficiency.intermediate')}</option>
                                  <option value={proficiencyValue('advanced')}>{t('resume.proficiency.advanced')}</option>
                                  <option value={proficiencyValue('fluent')}>{t('resume.proficiency.fluent')}</option>
                                  <option value={proficiencyValue('native')}>{t('resume.proficiency.native')}</option>
                                </select>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-12 border-2 border-dashed border-gray-300 rounded-lg">
                        <p className="text-gray-500">{t('resume.empty.languages')}</p>
                        <button
                          onClick={addLanguage}
                          className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] rounded-lg"
                        >
                          {t('resume.add.firstLanguage')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Preview Panel */}
          {showPreview && (
            <div className="col-span-5">
              <div className="sticky top-28">
                <div ref={resumePreviewRef} className="bg-white rounded-lg shadow-lg p-8 border border-gray-200">
                  {/* Preview Header */}
                  <div className="text-center mb-6">
                    <h1 className="text-3xl font-bold text-gray-900">{resume.personal.fullName || t('resume.preview.name')}</h1>
                    <div className="flex justify-center items-center gap-4 mt-2 text-sm text-gray-600">
                      <span>{resume.personal.email || t('resume.preview.email')}</span>
                      {resume.personal.phone && <span>•</span>}
                      <span>{resume.personal.phone}</span>
                    </div>
                    <div className="text-sm text-gray-600 mt-1">
                      {resume.personal.city && resume.personal.state ? `${resume.personal.city}, ${resume.personal.state}` : t('resume.preview.location')}
                    </div>
                    <div className="flex justify-center gap-4 mt-3">
                      {resume.personal.linkedin && <a href={resume.personal.linkedin} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">{t('resume.fields.linkedin')}</a>}
                      {resume.personal.github && <a href={resume.personal.github} target="_blank" rel="noreferrer" className="text-gray-800 hover:underline">{t('resume.fields.github')}</a>}
                      {resume.personal.portfolio && <a href={resume.personal.portfolio} target="_blank" rel="noreferrer" className="text-purple-600 hover:underline">{t('resume.fields.portfolio')}</a>}
                    </div>
                  </div>

                  {/* Preview Summary */}
                  {resume.summary && (
                    <div className="mb-6">
                      <h2 className="text-xl font-bold border-b-2 border-[#FF6B35] pb-1 mb-2">{t('resume.sections.summary')}</h2>
                      <p className="text-gray-700 text-sm">{resume.summary}</p>
                    </div>
                  )}

                  {/* Preview Experience */}
                  {resume.experiences.length > 0 && (
                    <div className="mb-6">
                      <h2 className="text-xl font-bold border-b-2 border-[#FF6B35] pb-1 mb-2">{t('resume.headings.experiencePreview')}</h2>
                      {resume.experiences.map(exp => (
                        <div key={exp.id} className="mb-4">
                          <h3 className="text-lg font-bold">{exp.title || t('resume.preview.jobTitle')}</h3>
                          <p className="font-semibold text-gray-700">{exp.company || t('resume.preview.company')}</p>
                          <p className="text-xs text-gray-500">{formatResumeMonth(exp.startDate, siteLocale)} - {exp.current ? t('resume.preview.current') : formatResumeMonth(exp.endDate, siteLocale)}</p>
                          <p className="text-sm text-gray-600 mt-1 whitespace-pre-wrap">{exp.description}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Preview Education */}
                  {resume.education.length > 0 && (
                    <div className="mb-6">
                      <h2 className="text-xl font-bold border-b-2 border-[#FF6B35] pb-1 mb-2">{t('resume.headings.education')}</h2>
                      {resume.education.map(edu => (
                        <div key={edu.id} className="mb-4">
                          <h3 className="text-lg font-bold">{edu.degree || t('resume.preview.degree')}</h3>
                          <p className="font-semibold text-gray-700">{edu.institution || t('resume.preview.institution')}</p>
                          {edu.field && <p className="text-sm text-gray-600">{edu.field}</p>}
                          <p className="text-xs text-gray-500">{formatResumeMonth(edu.startDate, siteLocale)} - {formatResumeMonth(edu.endDate, siteLocale)}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Preview Skills */}
                  {resume.skills.length > 0 && (
                    <div className="mb-6">
                      <h2 className="text-xl font-bold border-b-2 border-[#FF6B35] pb-1 mb-2">{t('resume.sections.skills')}</h2>
                      <div className="flex flex-wrap gap-2">
                        {resume.skills.map(skill => (
                          <span key={skill.id} className="bg-gray-200 text-gray-800 text-xs font-semibold mr-2 px-2.5 py-0.5 rounded-full">
                            {skill.name} - {translatedProficiency(skill.level)}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Preview Certifications */}
                  {resume.certifications.length > 0 && (
                    <div className="mb-6">
                      <h2 className="text-xl font-bold border-b-2 border-[#FF6B35] pb-1 mb-2">{t('resume.sections.certifications')}</h2>
                      {resume.certifications.map(cert => (
                        <div key={cert.id} className="mb-4">
                          <h3 className="text-lg font-bold">{cert.name || t('resume.preview.certification')}</h3>
                          {cert.issuer && <p className="font-semibold text-gray-700">{cert.issuer}</p>}
                          {cert.date && <p className="text-xs text-gray-500">{formatResumeMonth(cert.date, siteLocale)}</p>}
                          {cert.url && (
                            <a href={cert.url} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline">
                              {t('resume.preview.viewCredential')}
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Preview Projects */}
                  {resume.projects.length > 0 && (
                    <div className="mb-6">
                      <h2 className="text-xl font-bold border-b-2 border-[#FF6B35] pb-1 mb-2">{t('resume.sections.projects')}</h2>
                      {resume.projects.map(project => (
                        <div key={project.id} className="mb-4">
                          <h3 className="text-lg font-bold">{project.name || t('resume.preview.project')}</h3>
                          {project.description && <p className="text-sm text-gray-600 mt-1">{project.description}</p>}
                          {project.technologies && (
                            <p className="text-xs text-gray-500 mt-1">
                              <span className="font-semibold">{t('resume.preview.technologies')}</span> {project.technologies}
                            </p>
                          )}
                          {project.url && (
                            <a href={project.url} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline">
                              {t('resume.preview.viewProject')}
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Preview Languages */}
                  {resume.languages.length > 0 && (
                    <div className="mb-6">
                      <h2 className="text-xl font-bold border-b-2 border-[#FF6B35] pb-1 mb-2">{t('resume.sections.languages')}</h2>
                      <div className="space-y-2">
                        {resume.languages.map(language => (
                          <div key={language.id} className="flex justify-between items-center">
                            <span className="font-semibold">{language.name || t('resume.preview.language')}</span>
                            <span className="text-sm text-gray-600">{translatedProficiency(language.level)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
