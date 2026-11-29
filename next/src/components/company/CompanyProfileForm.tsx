'use client'

import { useT, useCountry } from '@/i18n/client'
import { ptBR as sourceMessages } from '@/i18n/messages/pt-BR'

import { FormEvent, useEffect, useState } from 'react'
import { Building2, MapPin } from 'lucide-react'

import { companyAuthPath, companyFetch, companyPath, CompanyProfileResponse, type CompanySession, normalizeCompanyProfile } from '@/lib/company-client'
import { canManageCompanyLogo, removeCompanyLogo, uploadCompanyLogo } from '@/lib/company-logo'
import { CompanyLogoUpload } from './CompanyLogoUpload'
import { TAX_ID_MAX_LENGTH, taxIdInfo } from '@/i18n/tax-id'

const fields = ['company_name', 'cnpj', 'phone', 'website', 'sector', 'company_size', 'street_address', 'city', 'state', 'zip_code', 'description'] as const
type FormState = Record<(typeof fields)[number], string>
const empty = Object.fromEntries(fields.map(field => [field, ''])) as FormState

export function CompanyProfileForm({ taxIdLabel: suppliedTaxLabel, taxIdPlaceholder }: { taxIdLabel?: string; taxIdPlaceholder?: string } = {}) {
  const t = useT()
  const country = useCountry()
  const taxInfo = taxIdInfo(country)
  const taxLabel = suppliedTaxLabel || (country === 'BR' ? t('form.profile.taxLabel') : taxInfo ? t('form.profile.taxLabelNamed', { name: taxInfo.name }) : t('form.profile.taxLabelGeneric'))
  const roleLabels = { owner: t('form.roleCode.owner'), admin: t('form.roleCode.admin'), hr: t('form.roleCode.hr'), viewer: t('form.roleCode.viewer') }
  const statusLabels = { approved: t('form.companyStatus.approved'), pending: t('form.companyStatus.pending'), rejected: t('form.companyStatus.rejected'), suspended: t('form.companyStatus.suspended') }
  const [data, setData] = useState<CompanyProfileResponse | null>(null)
  const [form, setForm] = useState<FormState>(empty)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [session, setSession] = useState<CompanySession | null>(null)
  const [logo, setLogo] = useState<File | null>(null)
  const [logoBusy, setLogoBusy] = useState(false)
  const [logoError, setLogoError] = useState('')
  const [logoMessage, setLogoMessage] = useState('')

  async function load() {
    const payload = await companyFetch<Record<string, unknown>>(companyPath('profile'))
    const normalized = normalizeCompanyProfile(payload)
    setData(normalized)
    setForm(Object.fromEntries(fields.map(field => [field, String(normalized.company[field] || '')])) as FormState)
  }

  useEffect(() => {
    load().catch(reason => setError(reason instanceof Error ? reason.message : t('form.profile.loadFailed')))
    companyFetch<CompanySession>(companyAuthPath('me')).then(setSession).catch(() => setLogoError(t('form.profile.logoPermissionFailed')))
  }, [])

  const canEdit = data?.companyUser?.role === 'owner' || data?.companyUser?.role === 'admin'
  const canEditLogo = Boolean(session?.user_type === 'company' && session.permissions?.manage_company && canManageCompanyLogo(session.role, session.permissions))

  async function changeLogo(remove = false) {
    if (!canEditLogo || logoBusy || busy || (!remove && !logo)) return
    setLogoBusy(true)
    setLogoError('')
    setLogoMessage('')
    try {
      const result = remove ? await removeCompanyLogo() : await uploadCompanyLogo(logo!)
      // Preserve edits, membership and approval banners; do not reload/reset the field form.
      setData(current => current ? { ...current, company: { ...current.company, logo_url: result.logo_url || undefined } } : current)
      setLogo(null)
      setLogoMessage(remove ? t('form.profile.logoRemoved') : t('form.profile.logoUpdated'))
    } catch (reason) {
      // The media helper normalizes its failures before they reach this form.
      // Match those source strings against the source dictionary, not the active locale.
      const logoErrorKeys = ['form.logo.sessionExpired', 'form.logo.unauthorized', 'form.logo.tooLarge', 'form.logo.validationFailed', 'form.logo.operationFailed', 'form.logo.invalidType', 'form.logo.empty', 'form.profile.logoFailed'] as const
      const errorKey = reason instanceof Error ? logoErrorKeys.find(key => sourceMessages[key] === reason.message) : undefined
      setLogoError(errorKey ? t(errorKey) : reason instanceof Error ? reason.message : t('form.profile.logoFailed'))
    } finally { setLogoBusy(false) }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!canEdit || busy || logoBusy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await companyFetch(companyPath('profile'), { method: 'PUT', body: JSON.stringify(form) })
      await load()
      setMessage(t('form.profile.updated'))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('form.profile.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  if (!data && !error) return <p className="py-16 text-center text-slate-600">{t('form.profile.loading')}</p>

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-semibold text-orange-600">{t('form.profile.identity')}</p>
        <h2 className="text-3xl font-bold text-slate-950">{t('form.profile.title')}</h2>
        <p className="mt-1 text-slate-600">{t('form.profile.regionNote')}</p>
      </div>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}
      {message && <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-green-800">{message}</div>}
      {data && (
        <div className="grid gap-5 lg:grid-cols-[1fr_2fr]">
          <aside className="space-y-4">
            <div className="rounded-xl bg-[#0d2f3b] p-6 text-white">
              <Building2 className="h-10 w-10 text-orange-400" />
              <h3 className="mt-4 text-xl font-bold">{data.company.company_name}</h3>
              <p className="mt-1 text-sm text-slate-300">{data.company.sector || t('form.profile.sectorMissing')}</p>
              <span className="mt-5 inline-flex rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">{statusLabels[(data.membership?.status || data.company.status) as keyof typeof statusLabels] || t('form.uninformed')}</span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
              <div className="flex items-center gap-2 font-semibold text-slate-900"><MapPin className="h-4 w-4 text-orange-500" /> {t('form.profile.region')}</div>
              <p className="mt-2">{t('form.profile.site', { site: data.membership?.site_code || data.company.site_code || t('form.profile.current') })}</p>
              <p>{t('form.profile.jobLimit', { count: data.membership?.max_active_jobs ?? data.company.max_active_jobs ?? '—' })}</p>
              <p>{t('form.profile.role', { role: data.companyUser?.role ? roleLabels[data.companyUser.role as keyof typeof roleLabels] || t('form.notInformed') : t('form.notInformed') })}</p>
            </div>
            <CompanyLogoUpload name={data.company.company_name} currentUrl={data.company.logo_url} file={logo} canManage={canEditLogo} disabled={busy || logoBusy} onChange={file => { setLogo(file); setLogoMessage('') }} onValidation={setLogoError} onUpload={() => void changeLogo()} onRemove={() => void changeLogo(true)} />
            {logoError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{logoError}</p>}
            {logoMessage && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{logoMessage}</p>}
          </aside>
          <form onSubmit={save} className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="mb-2 text-xl font-bold">{t('form.profile.info')}</h3>
            {!canEdit && <p className="mb-5 rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-700">{t('form.profile.permissionNote')}</p>}
            <fieldset disabled={!canEdit || busy || logoBusy}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('form.profile.name')} name="company_name" value={form.company_name} set={setForm} required />
                <Field label={taxLabel} name="cnpj" value={form.cnpj} set={setForm} maxLength={TAX_ID_MAX_LENGTH} placeholder={taxIdPlaceholder ?? taxInfo?.placeholder} />
                <Field label={t('form.phone')} name="phone" value={form.phone} set={setForm} />
                <Field label={t('form.website')} name="website" value={form.website} set={setForm} type="url" />
                <Field label={t('form.profile.sector')} name="sector" value={form.sector} set={setForm} />
                <label className="text-sm font-medium text-slate-700">{t('form.profile.size')}<select className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 disabled:bg-slate-100" value={form.company_size} onChange={event => setForm(value => ({ ...value, company_size: event.target.value }))}><option value="">{t('form.select')}</option><option value="small">{t('form.profile.size.small')}</option><option value="medium">{t('form.profile.size.medium')}</option><option value="large">{t('form.profile.size.large')}</option><option value="enterprise">{t('form.profile.size.enterprise')}</option></select></label>
                <Field label={t('form.address')} name="street_address" value={form.street_address} set={setForm} wide />
                <Field label={t('form.city')} name="city" value={form.city} set={setForm} />
                <Field label={t('form.state')} name="state" value={form.state} set={setForm} />
                <Field label={t('form.postalCode')} name="zip_code" value={form.zip_code} set={setForm} />
                <label className="text-sm font-medium text-slate-700 sm:col-span-2">{t('form.description')}<textarea className="mt-1 min-h-32 w-full rounded-lg border border-slate-300 px-3 py-2.5 disabled:bg-slate-100" value={form.description} onChange={event => setForm(value => ({ ...value, description: event.target.value }))} /></label>
              </div>
              {canEdit && <button disabled={busy} className="mt-6 rounded-lg bg-[#003570] px-5 py-3 font-semibold text-white disabled:opacity-60">{busy ? t('form.saving') : t('form.profile.save')}</button>}
            </fieldset>
          </form>
        </div>
      )}
    </div>
  )
}

function Field({ label, name, value, set, type = 'text', wide = false, required = false, maxLength, placeholder }: { label: string; name: keyof FormState; value: string; set: React.Dispatch<React.SetStateAction<FormState>>; type?: string; wide?: boolean; required?: boolean; maxLength?: number; placeholder?: string }) {
  return <label className={`text-sm font-medium text-slate-700 ${wide ? 'sm:col-span-2' : ''}`}>{label}<input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 disabled:bg-slate-100" type={type} value={value} required={required} maxLength={maxLength} placeholder={placeholder} onChange={event => set(current => ({ ...current, [name]: event.target.value }))} /></label>
}
