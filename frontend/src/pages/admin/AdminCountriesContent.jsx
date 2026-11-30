import { useEffect, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { CheckCircle2, CircleX, Globe, Loader2, ShieldCheck } from 'lucide-react'
import { getRegionalRuntime } from '@/lib/regional-runtime.js'
import {
  adminCountryStatus, canActivateCountry, canDeactivateCountry,
  countryActivationMessage, createAdminCountriesClient, formatCountryActivationDate,
} from '@/lib/admin-countries.js'

const defaultClient = createAdminCountriesClient()
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50'

export default function AdminCountriesContent({ client = defaultClient }) {
  const [sites, setSites] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [forbidden, setForbidden] = useState(false)
  const [notice, setNotice] = useState('')
  const [checklists, setChecklists] = useState({})
  const [busy, setBusy] = useState('')
  const [confirmation, setConfirmation] = useState(null)
  const [version, setVersion] = useState(0)
  const lifecycle = useRef(null)
  const operationLock = useRef(false)
  const confirmationTrigger = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    setLoading(true)
    setError(null)
    setForbidden(false)
    setChecklists({})
    client.list({ signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setSites(data.sites || [])
    }).catch(err => {
      if (controller.signal.aborted || err.name === 'AbortError') return
      setError(err)
      if (err.status === 403) { setForbidden(true); setSites([]) }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => { controller.abort() }
  }, [client, version])

  async function perform(key, task) {
    const signal = lifecycle.current?.signal
    if (!signal || signal.aborted || operationLock.current || loading || forbidden) return
    operationLock.current = true
    setBusy(key)
    setError(null)
    setNotice('')
    try { await task(signal) } catch (err) {
      if (signal.aborted || err.name === 'AbortError') return
      setError(err)
      if (err.status === 403) { setForbidden(true); setSites([]); setConfirmation(null) }
    } finally {
      if (!signal.aborted) { operationLock.current = false; setBusy('') }
    }
  }

  async function loadChecklist(site, signal) {
    const data = await client.readiness(site.code, { signal })
    if (data.site?.code !== site.code) throw new Error('Checklist retornou um país diferente. Atualize a lista.')
    if (!signal.aborted) setChecklists(previous => ({ ...previous, [site.code]: data }))
  }

  async function refreshAfterChange(site, signal) {
    // A former checklist cannot authorize activation after a configuration/state change.
    if (!signal.aborted) setChecklists(previous => { const next = { ...previous }; delete next[site.code]; return next })
    const data = await client.list({ signal })
    if (!signal.aborted) setSites(data.sites || [])
    if (!signal.aborted) await loadChecklist(site, signal)
  }

  function prepare(site) {
    if (site.is_active === true) return
    return perform(`prepare:${site.code}`, async signal => {
      await client.prepare(site.code, { signal })
      if (signal.aborted) return
      setNotice(`${site.name} (${site.code}) preparado em pré-lançamento. O país continua fechado ao público; seu acesso administrativo foi concedido. Use “Trocar país” para entrar nele.`)
      await refreshAfterChange(site, signal)
    })
  }

  function openConfirmation(site, active, event) {
    if (busy || loading || forbidden || (active ? !canActivateCountry(site, checklists[site.code]) : !canDeactivateCountry(site))) return
    confirmationTrigger.current = event.currentTarget
    setConfirmation({ site, active })
  }

  function confirmChange() {
    if (!confirmation) return
    const { site, active } = confirmation
    if (active ? !canActivateCountry(site, checklists[site.code]) : !canDeactivateCountry(site)) return
    return perform(`activate:${site.code}`, async signal => {
      try { await client.setActive(site.code, active, { signal }) } catch (err) {
        if (!signal.aborted && err.status === 400) {
          setChecklists(previous => { const next = { ...previous }; delete next[site.code]; return next })
          setConfirmation(null)
        }
        throw err
      }
      if (signal.aborted) return
      setConfirmation(null)
      setNotice(`${site.name} (${site.code}) ${active ? 'ativado e visível ao público' : 'desativado e fechado ao público'}.`)
      // Re-bootstrap the shell when changing the current session country, so its badge/banner never stays stale.
      if (getRegionalRuntime().site?.code === site.code) {
        window.location.assign('/admin/paises')
        return
      }
      await refreshAfterChange(site, signal)
    })
  }

  return (
    <section className="min-w-0 space-y-6" aria-labelledby="countries-title" aria-busy={loading || Boolean(busy)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 id="countries-title" className="flex items-center gap-2 text-2xl font-bold text-gray-900 sm:text-3xl"><Globe aria-hidden="true" />Países</h1><p className="mt-2 text-sm text-gray-600">Prepare cada país com acesso administrativo antes de abrir o site ao público.</p></div>
        <button type="button" className={buttonClass} disabled={loading || Boolean(busy)} onClick={() => setVersion(value => value + 1)}>Atualizar lista</button>
      </div>
      <div role="note" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="flex items-start gap-2 font-semibold"><ShieldCheck size={20} className="shrink-0" aria-hidden="true" />Preparar não é ativar.</p>
        <p>A preparação configura o endereço padrão e concede seu acesso, mas mantém o país fechado ao público. Revise empresas, vagas e o checklist; a abertura exige uma confirmação separada.</p>
      </div>
      {loading && <p role="status" className="flex items-center gap-2 text-gray-700"><Loader2 size={20} className="animate-spin" aria-hidden="true" />Carregando países...</p>}
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">{error.status === 403 ? 'Somente administradores da plataforma.' : error.message}</p>}
      {notice && <p role="status" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">{notice}</p>}
      {!loading && !forbidden && !error && sites.length === 0 && <p className="rounded-xl border bg-white p-6 text-gray-600">Nenhum país cadastrado.</p>}
      {!loading && !forbidden && <div className="space-y-4">{sites.map(site => {
        const checklist = checklists[site.code]
        const status = adminCountryStatus(site)
        const activationAllowed = canActivateCountry(site, checklist)
        const disabled = Boolean(busy)
        const statusClass = status === 'Ativo' ? 'border-green-200 bg-green-50 text-green-900' : status === 'Pré-lançamento' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-gray-200 bg-gray-100 text-gray-700'
        return <article key={site.code} className="min-w-0 space-y-4 rounded-xl border bg-white p-4 shadow-sm sm:p-6" aria-labelledby={`country-${site.code}`}>
          <div className="flex flex-wrap items-start justify-between gap-3"><h2 id={`country-${site.code}`} className="text-lg font-bold text-gray-900">{site.name} <span className="font-normal text-gray-600">({site.code})</span></h2><span className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusClass}`}>{status}</span></div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Idioma', site.locale || 'Não informado'], ['Moeda', site.currency_code || 'Não informada'], ['Fuso', site.timezone || 'Não informado'],
              ['Ativado em', formatCountryActivationDate(site.activated_at, site.timezone)],
            ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-gray-500">{label}</dt><dd className="break-words font-medium text-gray-900">{value}</dd></div>)}
          </dl>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} disabled={disabled || site.is_active === true} onClick={() => prepare(site)}>{busy === `prepare:${site.code}` ? 'Preparando...' : 'Preparar (pré-lançamento)'}</button>
            <button type="button" className={buttonClass} disabled={disabled} onClick={() => perform(`checklist:${site.code}`, signal => loadChecklist(site, signal))}>{busy === `checklist:${site.code}` ? 'Carregando checklist...' : 'Ver checklist'}</button>
            <button type="button" className={`${buttonClass} border-green-700 text-green-800`} disabled={disabled || !activationAllowed} aria-describedby={!activationAllowed && site.is_active !== true ? `activate-help-${site.code}` : undefined} onClick={event => openConfirmation(site, true, event)}>Ativar país</button>
            <button type="button" className={`${buttonClass} border-red-300 text-red-800`} disabled={disabled || !canDeactivateCountry(site)} aria-describedby={site.code === 'BR' ? 'br-deactivation-help' : undefined} onClick={event => openConfirmation(site, false, event)}>Desativar</button>
          </div>
          {site.code === 'BR' && <p id="br-deactivation-help" className="text-xs font-medium text-gray-600">O Brasil não pode ser desativado por esta tela.</p>}
          {site.is_active !== true && !activationAllowed && <p id={`activate-help-${site.code}`} className="text-xs text-gray-600">{checklist ? 'A ativação está bloqueada pelo checklist do servidor. Resolva as pendências e consulte novamente.' : 'Consulte o checklist para habilitar a ativação, se o servidor confirmar que o país está pronto.'}</p>}
          {checklist && <section aria-labelledby={`checklist-${site.code}`} className="space-y-3 rounded-lg border bg-gray-50 p-4">
            <h3 id={`checklist-${site.code}`} className="font-semibold text-gray-900">Checklist — {site.name} ({site.code})</h3>
            <p className="text-sm text-gray-700">Seu acesso administrativo: <strong>{checklist.admin_has_access ? 'Sim' : 'Não — prepare o país para receber acesso'}</strong></p>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">{[
              ['Empresas aprovadas', checklist.counts?.companies_approved ?? 0], ['Vagas totais', checklist.counts?.jobs_total ?? 0], ['Vagas ativas', checklist.counts?.jobs_active ?? 0],
            ].map(([label, value]) => <div key={label}><dt className="text-gray-600">{label}</dt><dd className="text-xl font-bold text-gray-900">{value.toLocaleString('pt-BR')}</dd></div>)}</dl>
            <ul className="space-y-2">{(checklist.checks || []).map(check => <li key={check.key} className="flex items-start gap-2 text-sm">
              {check.ok ? <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-green-700" aria-hidden="true" /> : <CircleX size={18} className="mt-0.5 shrink-0 text-red-700" aria-hidden="true" />}
              <div className="min-w-0 break-words"><p><strong className={check.ok ? 'text-green-800' : 'text-red-800'}>{check.ok ? 'OK' : 'Não OK'}</strong> — {check.label}</p>{check.detail && <p className="mt-1 text-gray-600">{check.detail}</p>}</div>
            </li>)}</ul>
            <p className="text-sm font-semibold text-gray-700">{checklist.can_activate ? 'Servidor confirma: país pronto para ativação.' : 'Servidor confirma: país ainda não pode ser ativado.'}</p>
          </section>}
        </article>
      })}</div>}
      <Dialog.Root open={Boolean(confirmation)} onOpenChange={open => { if (!open && !busy) setConfirmation(null) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50" />
          <Dialog.Content onCloseAutoFocus={event => { event.preventDefault(); confirmationTrigger.current?.focus() }} onEscapeKeyDown={event => { if (busy) event.preventDefault() }} onPointerDownOutside={event => { if (busy) event.preventDefault() }} className="fixed left-1/2 top-1/2 z-[71] max-h-[90vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-xl bg-white p-4 shadow-xl focus:outline-none sm:p-6">
            <Dialog.Title className="text-xl font-bold text-gray-900">{confirmation?.active ? 'Confirmar ativação do país' : 'Confirmar desativação do país'}</Dialog.Title>
            <Dialog.Description className="break-words text-sm text-gray-700">{confirmation && (confirmation.active ? countryActivationMessage(confirmation.site) : `${confirmation.site.name} (${confirmation.site.code}): O país ficará fechado ao público. Administradores da plataforma com acesso continuarão trabalhando em pré-lançamento.`)}</Dialog.Description>
            {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">{error.message}</p>}
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => setConfirmation(null)}>Cancelar</button>
              <button type="button" className={`${buttonClass} border-[#F7941D] bg-[#F7941D] text-white hover:bg-orange-600`} disabled={Boolean(busy)} onClick={confirmChange}>{busy ? 'Processando...' : confirmation?.active ? 'Confirmar ativação' : 'Confirmar desativação'}</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}
