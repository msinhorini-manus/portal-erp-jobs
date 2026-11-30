import { dictionaryFor } from '@/i18n'

/** Display-only localization. API names, IDs, URLs and submitted values stay canonical. */
type Translation = { name: string; description: string }
type Entry = { description: string; es: Translation; en: Translation }
const AREAS: Record<string, Entry> = {
  'Administrativo & Financeiro': {
    description: 'Contratos, Licenças, Financeiro, Compras',
    es: { name: 'Administración y Finanzas', description: 'Contratos, licencias, finanzas, compras' },
    en: { name: 'Administration & Finance', description: 'Contracts, licensing, finance, procurement' },
  },
  'Blockchain & Web3': {
    description: 'Criptomoedas, Smart Contracts, DeFi',
    es: { name: 'Blockchain y Web3', description: 'Criptomonedas, contratos inteligentes, DeFi' },
    en: { name: 'Blockchain & Web3', description: 'Cryptocurrencies, smart contracts, DeFi' },
  },
  'Consultoria & ERP': {
    description: 'SAP, Oracle, Protheus',
    es: { name: 'Consultoría y ERP', description: 'SAP, Oracle, Protheus' },
    en: { name: 'Consulting & ERP', description: 'SAP, Oracle, Protheus' },
  },
  'Dados & Analytics': {
    description: 'Data Science, BI',
    es: { name: 'Datos y Analítica', description: 'Ciencia de datos, BI' },
    en: { name: 'Data & Analytics', description: 'Data Science, BI' },
  },
  Desenvolvimento: {
    description: 'Frontend, Backend, Full Stack',
    es: { name: 'Desarrollo', description: 'Frontend, Backend, Full Stack' },
    en: { name: 'Development', description: 'Frontend, Backend, Full Stack' },
  },
  'DevOps & Cloud': {
    description: 'AWS, Azure, Kubernetes',
    es: { name: 'DevOps y Cloud', description: 'AWS, Azure, Kubernetes' },
    en: { name: 'DevOps & Cloud', description: 'AWS, Azure, Kubernetes' },
  },
  'Gestão & Liderança': {
    description: 'Tech Lead, IT Manager',
    es: { name: 'Gestión y Liderazgo', description: 'Líder técnico, gerente de TI' },
    en: { name: 'Management & Leadership', description: 'Tech Lead, IT Manager' },
  },
  'Inteligência Artificial': {
    description: 'Machine Learning, Deep Learning, NLP',
    es: { name: 'Inteligencia Artificial', description: 'Aprendizaje automático, aprendizaje profundo, PLN' },
    en: { name: 'Artificial Intelligence', description: 'Machine Learning, Deep Learning, NLP' },
  },
  'IoT & Automação': {
    description: 'Industrial, Embedded Systems, Indústria 4.0',
    es: { name: 'IoT y Automatización', description: 'Industrial, sistemas embebidos, Industria 4.0' },
    en: { name: 'IoT & Automation', description: 'Industrial, embedded systems, Industry 4.0' },
  },
  'Marketing Digital': {
    description: 'Growth, SEO, Performance, Conteúdo',
    es: { name: 'Marketing Digital', description: 'Growth, SEO, rendimiento, contenido' },
    en: { name: 'Digital Marketing', description: 'Growth, SEO, performance, content' },
  },
  Mobile: {
    description: 'iOS, Android, React Native',
    es: { name: 'Desarrollo Móvil', description: 'iOS, Android, React Native' },
    en: { name: 'Mobile Development', description: 'iOS, Android, React Native' },
  },
  'Produto & Projetos': {
    description: 'Product Manager, Scrum Master, PMO',
    es: { name: 'Producto y Proyectos', description: 'Gerente de producto, Scrum Master, PMO' },
    en: { name: 'Product & Projects', description: 'Product Manager, Scrum Master, PMO' },
  },
  'QA & Testes': {
    description: 'QA, Testes Automatizados',
    es: { name: 'QA y Pruebas', description: 'QA, pruebas automatizadas' },
    en: { name: 'QA & Testing', description: 'QA, automated testing' },
  },
  'RH & Recrutamento Tech': {
    description: 'Tech Recruiter, People Analytics, DHO',
    es: { name: 'RR. HH. y Reclutamiento TI', description: 'Reclutamiento TI, People Analytics, desarrollo organizacional' },
    en: { name: 'HR & Tech Recruitment', description: 'Tech recruiting, People Analytics, organizational development' },
  },
  Segurança: {
    description: 'Cybersecurity, InfoSec',
    es: { name: 'Seguridad', description: 'Ciberseguridad, seguridad de la información' },
    en: { name: 'Security', description: 'Cybersecurity, InfoSec' },
  },
  'Suporte & Infraestrutura': {
    description: 'L1, L2, L3, SysAdmin',
    es: { name: 'Soporte e Infraestructura', description: 'L1, L2, L3, SysAdmin' },
    en: { name: 'Support & Infrastructure', description: 'L1, L2, L3, SysAdmin' },
  },
  'Treinamento & Implantação': {
    description: 'Consultoria Funcional, Key User, Change Management',
    es: { name: 'Capacitación e Implementación', description: 'Consultoría funcional, usuario clave, gestión del cambio' },
    en: { name: 'Training & Implementation', description: 'Functional consulting, key user, change management' },
  },
  'UX/UI Design': {
    description: 'Product Design, UX Research, Interface',
    es: { name: 'Diseño UX/UI', description: 'Diseño de producto, investigación UX, interfaz' },
    en: { name: 'UX/UI Design', description: 'Product design, UX research, interfaces' },
  },
  'Vendas & Pré-Vendas': {
    description: 'Sales Engineer, Account Manager, Inside Sales',
    es: { name: 'Ventas y Preventa', description: 'Ingeniero de ventas, gerente de cuentas, ventas internas' },
    en: { name: 'Sales & Presales', description: 'Sales Engineer, Account Manager, Inside Sales' },
  },
}

function normalized(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase()
}
const BY_NAME = new Map(Object.entries(AREAS).map(([name, entry]) => [normalized(name), entry]))

export function areaName(name: string | null | undefined, locale?: string): string {
  const language = dictionaryFor(locale)
  if (!name || (language !== 'es' && language !== 'en')) return name ?? ''
  return BY_NAME.get(normalized(name))?.[language].name ?? name
}

export function areaPresentation(area: { name: string; description?: string | null }, locale?: string) {
  const language = dictionaryFor(locale)
  const entry = BY_NAME.get(normalized(area.name))
  const knownDescription = entry && typeof area.description === 'string'
    && normalized(area.description) === normalized(entry.description)
  return {
    displayName: areaName(area.name, locale),
    // Never replace arbitrary CMS descriptions with canned catalog copy.
    displayDescription: entry && knownDescription && (language === 'es' || language === 'en')
      ? entry[language].description : area.description,
  }
}
