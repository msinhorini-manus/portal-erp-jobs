import React from 'react'
import { createRoot } from 'react-dom/client'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import AdminEmailsContent from '../src/pages/admin/AdminEmailsContent.jsx'
import { setRegionalRuntime } from '../src/lib/regional-runtime.js'
import pt from '../src/locales/pt-BR.json'
import en from '../src/locales/en-US.json'
import es from '../src/locales/es-ES.json'

setRegionalRuntime({ prefix: '/br', basename: '', site: { code: 'BR' }, admin: true })
localStorage.setItem('authToken', 'isolated-email-editor-fixture-token')
localStorage.setItem('userType', 'admin')
i18n.use(initReactI18next).init({
  resources: { 'pt-BR': { translation: pt }, 'en-US': { translation: en }, 'es-ES': { translation: es } },
  lng: window.__fixtureLanguage || 'pt-BR', fallbackLng: 'pt-BR', interpolation: { escapeValue: false },
}).then(() => createRoot(document.getElementById('root')).render(<AdminEmailsContent />))
