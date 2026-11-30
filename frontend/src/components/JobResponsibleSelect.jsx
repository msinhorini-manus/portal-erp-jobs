import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * Select the team member who receives the new-application notice for a job.
 * `load` returns [{id, name, role, email_masked}] already scoped to the company and site by the API.
 */
export default function JobResponsibleSelect({ load, value, onChange, disabled = false, id = 'job-responsible' }) {
  const { t } = useTranslation()
  const [items, setItems] = useState([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setFailed(false)
    Promise.resolve(load()).then(list => { if (active) setItems(Array.isArray(list) ? list : []) }).catch(() => { if (active) { setItems([]); setFailed(true) } })
    return () => { active = false }
  }, [load])
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">{t('jobResponsible.responsible')}</label>
      <select
        id={id}
        disabled={disabled}
        value={value ?? ''}
        onChange={event => onChange(event.target.value === '' ? null : Number(event.target.value))}
        aria-describedby={`${id}-help`}
        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 disabled:bg-gray-100"
      >
        <option value="">{t('jobResponsible.responsibleNone')}</option>
        {items.map(item => (
          <option key={item.id} value={item.id}>{(item.name || item.email_masked)} ({item.role}) · {item.email_masked}</option>
        ))}
      </select>
      <p id={`${id}-help`} className="mt-1 text-xs text-gray-500">{failed ? t('adminEmails.loadError') : t('jobResponsible.responsibleHelp')}</p>
    </div>
  )
}
