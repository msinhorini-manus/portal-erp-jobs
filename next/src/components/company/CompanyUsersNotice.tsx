'use client'

import { useT } from '@/i18n/client'

import { ShieldCheck, UsersRound } from 'lucide-react'

export function CompanyUsersNotice() {
  const t = useT()
  return <div className="mx-auto max-w-3xl"><div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm"><div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-orange-50"><UsersRound className="h-8 w-8 text-orange-600" /></div><h2 className="mt-5 text-2xl font-bold text-slate-950">{t('form.usersNotice.title')}</h2><p className="mx-auto mt-3 max-w-2xl leading-7 text-slate-600">{t('form.usersNotice.description')}</p><div className="mt-6 rounded-xl border border-blue-200 bg-blue-50 p-4 text-left text-sm leading-6 text-blue-900"><div className="flex items-center gap-2 font-bold"><ShieldCheck className="h-5 w-5" /> {t('form.usersNotice.required')}</div><p className="mt-1">{t('form.usersNotice.requirements')}</p></div></div></div>
}
