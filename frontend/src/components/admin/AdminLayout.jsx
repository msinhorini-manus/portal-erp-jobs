import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as Dialog from '@radix-ui/react-dialog'
import { useAuth } from '../../contexts/AuthContext'
import AdminSidebar from './AdminSidebar'
import { LogOut, Menu, X } from 'lucide-react'
import { getRegionalRuntime } from '@/lib/regional-runtime.js'
import { adminCountryName } from '@/lib/admin-countries.js'

/** Shared Admin shell: persistent desktop sidebar and accessible mobile drawer. */
export default function AdminLayout() {
  const { logout, user } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const site = getRegionalRuntime().site

  useEffect(() => { setMobileMenuOpen(false) }, [location.key])
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)')
    const closeOnDesktop = () => { if (desktop.matches) setMobileMenuOpen(false) }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  const handleLogout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      await logout()
      navigate('/admin/login')
    } catch {
      window.alert('Não foi possível encerrar a sessão. Tente novamente.')
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <Dialog.Root open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
      <div className="min-h-screen bg-gray-50">
        {/* Admin Navbar */}
        <header className="bg-[#1F3B47] text-white shadow-md sticky top-0 z-50">
          <div className="px-4 lg:px-6">
            <div className="flex min-h-16 flex-wrap items-center justify-between gap-2 py-2">
              <div className="flex min-w-0 items-center gap-3">
                <Dialog.Trigger asChild>
                  <button type="button" aria-label={t('adminShell.openMenu')} className="rounded-lg p-2 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white lg:hidden">
                    <Menu className="h-5 w-5" aria-hidden="true" />
                  </button>
                </Dialog.Trigger>
                <Link to="/admin" className="flex items-center gap-2 flex-shrink-0">
                  <div className="w-9 h-9 bg-[#F7941D] rounded-full flex items-center justify-center font-bold text-white text-sm">P</div>
                  <div className="hidden sm:block">
                    <div className="text-lg font-bold leading-tight">Portal <span className="text-[#F7941D]">ERP</span> Jobs</div>
                    <div className="text-xs text-gray-300">Painel Administrativo</div>
                  </div>
                </Link>
              </div>
              <div className="flex min-w-0 items-center gap-2 sm:gap-4">
                <span className="max-w-32 break-words rounded-full border border-white/30 bg-white/10 px-2 py-1 text-xs font-semibold sm:max-w-none" aria-label="País da sessão administrativa">{adminCountryName(site)} ({site?.code || '—'})</span>
                <button type="button" disabled={loggingOut} onClick={handleLogout} className="rounded-lg border border-white/30 px-2 py-2 text-xs font-medium hover:bg-white/10 disabled:opacity-50 sm:px-3 sm:text-sm">Trocar país</button>
                <div className="text-right hidden sm:block">
                  <div className="text-sm font-medium">Administrador</div>
                  <div className="text-xs text-gray-300">{user?.email || 'admin@portalerpjobs.com'}</div>
                </div>
                <button disabled={loggingOut} onClick={handleLogout} aria-label={t('adminShell.logout')} className="flex items-center gap-2 px-2 sm:px-4 py-2 bg-red-500 hover:bg-red-600 rounded-lg transition-colors text-sm font-medium disabled:opacity-50">
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Sair</span>
                </button>
              </div>
            </div>
          </div>
        </header>
        {site?.is_active === false && <div role="note" className="border-b border-amber-300 bg-amber-100 px-4 py-3 text-sm font-medium text-amber-950 lg:px-6">Pré-lançamento: este país está fechado ao público. Só administradores da plataforma veem estes dados.</div>}
        <div className="flex min-w-0">
          <div className="hidden lg:flex"><AdminSidebar /></div>
          <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8"><Outlet /></main>
        </div>
      </div>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-[61] w-64 max-w-[calc(100%-2rem)] overflow-y-auto bg-white shadow-xl focus:outline-none">
          <div className="flex items-center justify-between gap-2 border-b p-4">
            <Dialog.Title className="text-sm font-semibold">{t('adminShell.navigation')}</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" aria-label={t('adminShell.closeMenu')} className="rounded-lg p-2 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700"><X className="h-5 w-5" aria-hidden="true" /></button>
            </Dialog.Close>
          </div>
          <AdminSidebar responsive onNavigate={() => setMobileMenuOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
