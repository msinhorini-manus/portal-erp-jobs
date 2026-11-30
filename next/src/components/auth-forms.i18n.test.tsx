import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
vi.stubGlobal('React', React)
vi.mock('@/components/RegionalLink', () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement('a', { href }, children) }))
vi.mock('@/components/layout/BrandLockup', () => ({ BrandLockup: () => null }))
vi.mock('@/lib/regional-navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/lib/candidate-client', () => ({ authPath: (p: string) => p, candidateFetch: vi.fn(), clearLegacyCandidateSession: vi.fn(), safeReturnPath: (v: string) => v || '/candidato/dashboard' }))
vi.mock('@/lib/company-client', () => ({ companyAuthPath: (p: string) => p, companyFetch: vi.fn(), clearLegacyCompanySession: vi.fn(), safeCompanyReturnPath: (v: string) => v || '/empresa/dashboard' }))
vi.mock('@/components/company/CompanyLogoUpload', () => ({ CompanyLogoUpload: () => null }))
import { I18nProvider } from '@/i18n/client'
import { messagesFor, getT } from '@/i18n'
import { CandidateLoginForm } from '@/components/candidate/CandidateLoginForm'
import { CandidateRegisterForm } from '@/components/candidate/CandidateRegisterForm'
import { ForgotPasswordForm } from '@/components/candidate/ForgotPasswordForm'
import { ResetPasswordForm } from '@/components/candidate/ResetPasswordForm'
import { CompanyLoginForm } from '@/components/company/CompanyLoginForm'
import { CompanyForgotPassword } from '@/components/company/CompanyForgotPassword'
import { CompanyRegisterForm } from '@/components/company/CompanyRegisterForm'
const sites = [{ country_code: 'BR', locale: 'pt-BR' }, { country_code: 'MX', locale: 'es' }, { country_code: 'US', locale: 'en' }, { country_code: 'PT', locale: 'pt-PT' }]
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/'/g, '&#x27;')
const ptBR = getT(sites[0])
const forms: Array<[string, () => React.ReactElement, string[]]> = [
  ['candidate login', () => <CandidateLoginForm />, ['auth.candidate.loginTitle', 'auth.password', 'auth.forgot', 'auth.noAccount']],
  ['candidate register', () => <CandidateRegisterForm />, ['auth.candidate.registerTitle', 'auth.candidate.name', 'auth.passwordRule', 'auth.acceptTermsPre', 'auth.privacyLink']],
  ['candidate forgot', () => <ForgotPasswordForm />, ['auth.forgotTitle', 'auth.forgotDesc', 'auth.forgotSend']],
  ['reset (valid token)', () => <ResetPasswordForm token="abc" />, ['auth.reset.title', 'auth.reset.newPassword', 'auth.reset.update']],
  ['company login', () => <CompanyLoginForm />, ['auth.company.loginTitle', 'auth.company.email', 'auth.company.registerLink']],
  ['company forgot', () => <CompanyForgotPassword />, ['auth.company.forgotTitle', 'auth.forgotSend', 'auth.backToLogin']],
  ['company register', () => <CompanyRegisterForm />, ['auth.company.registerTitle', 'auth.company.tradeName', 'auth.company.size.small', 'auth.company.regionNote', 'auth.company.submit', 'auth.company.taxLabel']],
]
describe.each(sites)('auth forms in %o', site => {
  const t = getT(site)
  it.each(forms)('%s is translated', (_n, render, keys) => {
    const html = renderToStaticMarkup(<I18nProvider messages={messagesFor(site)} country={site.country_code} locale={site.locale}>{render()}</I18nProvider>)
    for (const key of keys) {
      expect(html).toContain(esc(t(key as any)))
      if (site.country_code !== 'BR' && t(key as any) !== ptBR(key as any)) expect(html).not.toContain(esc(ptBR(key as any)))
    }
  })
})
describe('Brazil is unchanged', () => {
  it('keeps the original Portuguese strings', () => {
    const html = renderToStaticMarkup(<CandidateLoginForm />)
    for (const text of ['Acesso do candidato', 'Entre com sua conta vinculada ao site regional atual.', 'Esqueci minha senha', 'Ainda não possui conta?', 'O mercado de tecnologia trabalha aqui']) expect(html).toContain(text)
    const company = renderToStaticMarkup(<CompanyRegisterForm />)
    for (const text of ['Cadastre sua empresa', 'Nome fantasia', 'Razão social', 'CNPJ / identificação fiscal (opcional)', '1–50 pessoas', 'Criar conta empresarial']) expect(company).toContain(text)
  })
})
