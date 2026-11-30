import { appFetch } from '@/lib/regional-runtime.js'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import JobResponsibleSelect from '@/components/JobResponsibleSelect.jsx'
import { Briefcase, Search, Eye, Building2, MapPin, Calendar, ToggleLeft, ToggleRight, X, Users, Plus, Edit2, Trash2, Save, DollarSign, Clock } from 'lucide-react'
import toast, { Toaster } from 'react-hot-toast'

const STATUS_FILTERS = ['pending', 'active', 'inactive', 'archived', 'all']
const PAGE_SIZES = [10, 25, 50, 100]

export default function AdminJobsContent() {
  const { t } = useTranslation()
  const [jobs, setJobs] = useState([])
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [statusFilter, setStatusFilter] = useState('pending')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [pageInfo, setPageInfo] = useState({ total: 0, pages: 1 })
  const [statusCounts, setStatusCounts] = useState({})
  const requestSeq = useRef(0)
  const [companies, setCompanies] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedJob, setSelectedJob] = useState(null)
  const [showModal, setShowModal] = useState(false)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [editData, setEditData] = useState({})
  const [createData, setCreateData] = useState({
    title: '',
    company_id: '',
    description: '',
    requirements: '',
    benefits: '',
    city: '',
    state: '',
    modality: '',
    contract_type: '',
    experience_level: '',
    salary_min: '',
    salary_max: '',
    salary_visible: true
  })

  const loadJobs = useCallback(async () => {
    const seq = ++requestSeq.current
    try {
      const token = localStorage.getItem('authToken')
      const params = new URLSearchParams({ page: String(page), per_page: String(perPage), status: statusFilter })
      if (debouncedSearch) params.set('q', debouncedSearch)
      const response = await appFetch(`/api/admin/jobs?${params.toString()}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (seq !== requestSeq.current) return
      if (response.ok) {
        const data = await response.json()
        const pages = Math.max(1, data.pages || 1)
        if (page > pages) {
          setPage(pages)
          return
        }
        setJobs(data.jobs || [])
        setPageInfo({ total: data.total || 0, pages })
        setStatusCounts(data.status_counts || {})
      } else {
        toast.error(t('adminJobsList.loadError'))
      }
    } catch (error) {
      if (seq !== requestSeq.current) return
      console.error('Erro:', error)
      toast.error(t('adminJobsList.loadError'))
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [page, perPage, statusFilter, debouncedSearch, t])

  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim())
      setPage(1)
    }, 350)
    return () => clearTimeout(id)
  }, [searchTerm])

  useEffect(() => {
    loadJobs()
  }, [loadJobs])

  useEffect(() => {
    loadCompanies()
  }, [])

  const loadCompanies = async () => {
    try {
      const token = localStorage.getItem('authToken')
      const response = await appFetch('/api/admin/companies', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      })
      if (response.ok) {
        const data = await response.json()
        setCompanies(data.companies || [])
      }
    } catch (error) {
      console.error('Erro ao carregar empresas:', error)
    }
  }

  const createJob = async () => {
    if (!createData.title || !createData.company_id) {
      toast.error('Título e empresa são obrigatórios')
      return
    }

    try {
      const token = localStorage.getItem('authToken')
      const response = await appFetch('/api/admin/jobs', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(createData)
      })

      if (response.ok) {
        toast.success('Vaga criada com sucesso')
        setShowCreateModal(false)
        setCreateData({
          title: '',
          company_id: '',
          description: '',
          requirements: '',
          benefits: '',
          city: '',
          state: '',
          modality: '',
          contract_type: '',
          experience_level: '',
          salary_min: '',
          salary_max: '',
          salary_visible: true
        })
        loadJobs()
      } else {
        const error = await response.json()
        toast.error(error.error || 'Erro ao criar vaga')
      }
    } catch (error) {
      console.error('Erro:', error)
      toast.error('Erro ao conectar com o servidor')
    }
  }

  const deleteJob = async (jobId) => {
    if (!confirm('Tem certeza que deseja excluir esta vaga? Esta ação não pode ser desfeita.')) {
      return
    }

    try {
      const token = localStorage.getItem('authToken')
      const response = await appFetch(`/api/admin/jobs/${jobId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      })

      if (response.ok) {
        toast.success('Vaga excluída com sucesso')
        loadJobs()
      } else {
        const error = await response.json()
        toast.error(error.error || 'Erro ao excluir vaga')
      }
    } catch (error) {
      console.error('Erro:', error)
      toast.error('Erro ao conectar com o servidor')
    }
  }

  const toggleJobStatus = async (jobId, currentStatus) => {
    try {
      const token = localStorage.getItem('authToken')
      const response = await appFetch(`/api/admin/jobs/${jobId}/toggle-status`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ is_active: !currentStatus })
      })

      if (response.ok) {
        toast.success(currentStatus ? 'Vaga desativada' : 'Vaga ativada')
        loadJobs()
      } else {
        const err = await response.json().catch(() => ({}))
        toast.error(err.error || 'Erro ao atualizar status')
      }
    } catch (error) {
      console.error('Erro:', error)
      toast.error('Erro ao conectar com o servidor')
    }
  }

  const viewJobDetails = async (jobId) => {
    try {
      const token = localStorage.getItem('authToken')
      const response = await appFetch(`/api/admin/jobs/${jobId}`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      })
      if (response.ok) {
        const data = await response.json()
        setSelectedJob(data)
        setEditData({
          title: data.title || '',
          description: data.description || '',
          requirements: data.requirements || '',
          benefits: data.benefits || '',
          city: data.city || '',
          state: data.state || '',
          modality: data.modality || '',
          contract_type: data.contract_type || '',
          experience_level: data.experience_level || '',
          salary_min: data.salary_min || '',
          salary_max: data.salary_max || '',
          salary_visible: data.salary_visible !== false,
          responsible_company_user_id: data.responsible_company_user_id ?? null
        })
        setShowModal(true)
        setEditMode(false)
      }
    } catch (error) {
      console.error('Erro:', error)
      toast.error('Erro ao carregar detalhes')
    }
  }

  const loadResponsibles = useCallback(async () => {
    if (!selectedJob?.company_id) return []
    const response = await appFetch(`/api/admin/emails/companies/${selectedJob.company_id}/responsibles`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` }, cache: 'no-store',
    })
    if (!response.ok) throw new Error('responsibles')
    return (await response.json()).items || []
  }, [selectedJob?.company_id])
  const saveJobSettings = async () => {
    try {
      const token = localStorage.getItem('authToken')
      const response = await appFetch(`/api/admin/jobs/${selectedJob.id}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(editData)
      })

      if (response.ok) {
        toast.success('Vaga atualizada com sucesso')
        setEditMode(false)
        loadJobs()
        setSelectedJob({
          ...selectedJob,
          ...editData
        })
      } else {
        toast.error('Erro ao salvar alterações')
      }
    } catch (error) {
      console.error('Erro:', error)
      toast.error('Erro ao conectar com o servidor')
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-500 mx-auto mb-4"></div>
          <p className="text-gray-600">{t('adminJobsList.loading')}</p>
        </div>
      </div>
    )
  }

  return (
    <>
      <Toaster position="top-right" />

      {/* Header */}
      <div className="mb-8 flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 mb-2">{t('adminJobsList.title')}</h1>
          <p className="text-gray-600">{t('adminJobsList.totalLine', { total: statusCounts.all ?? pageInfo.total })}</p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="flex items-center gap-2 px-4 py-2 bg-[#F7941D] text-white rounded-lg hover:bg-orange-600 transition-colors"
        >
          <Plus className="w-5 h-5" />
          Nova Vaga
        </button>
      </div>

      {/* Search */}
      <div className="bg-white rounded-lg shadow-md p-4 mb-6">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
          <input
            type="text"
            placeholder={t('adminJobsList.search')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
          />
        </div>
      </div>

      {/* Status filter */}
      <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label={t('adminJobsList.statusLabel')}>
        {STATUS_FILTERS.map((key) => (
          <button
            key={key}
            role="tab"
            aria-selected={statusFilter === key}
            onClick={() => { setStatusFilter(key); setPage(1) }}
            className={`px-4 py-2 rounded-full text-sm font-medium border transition-colors ${
              statusFilter === key
                ? 'bg-[#F7941D] text-white border-[#F7941D]'
                : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
            }`}
          >
            {t(`adminJobsList.${key}`)}
            {key === 'all' && statusCounts.all != null ? ` (${statusCounts.all})` : ''}
            {key === 'pending' && statusCounts.pending != null ? ` (${statusCounts.pending})` : ''}
            {key === 'archived' && statusCounts.archived != null ? ` (${statusCounts.archived})` : ''}
          </button>
        ))}
      </div>

      {/* Jobs Table */}
      <div className="bg-white rounded-lg shadow-md overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-4 text-left text-xs font-semibold text-gray-600 uppercase">Vaga</th>
              <th className="px-6 py-4 text-left text-xs font-semibold text-gray-600 uppercase">Empresa</th>
              <th className="px-6 py-4 text-left text-xs font-semibold text-gray-600 uppercase">Localização</th>
              <th className="px-6 py-4 text-left text-xs font-semibold text-gray-600 uppercase">Candidaturas</th>
              <th className="px-6 py-4 text-left text-xs font-semibold text-gray-600 uppercase">Status</th>
              <th className="px-6 py-4 text-left text-xs font-semibold text-gray-600 uppercase">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {jobs.length === 0 ? (
              <tr>
                <td colSpan="6" className="px-6 py-12 text-center text-gray-500">
                  <Briefcase className="w-12 h-12 mx-auto mb-4 text-gray-300" />
                  <p>{t('adminJobsList.none')}</p>
                </td>
              </tr>
            ) : (
              jobs.map((job) => (
                <tr key={job.id} className="hover:bg-gray-50">
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="w-10 h-10 bg-orange-100 rounded-full flex items-center justify-center">
                        <Briefcase className="w-5 h-5 text-orange-600" />
                      </div>
                      <div>
                        <p className="font-medium text-gray-900">{job.title}</p>
                        <p className="text-sm text-gray-500">{job.modality || 'Não informado'}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2 text-sm text-gray-600">
                      <Building2 className="w-4 h-4" />
                      {job.company_name || 'Empresa não informada'}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    {job.city && job.state ? (
                      <div className="flex items-center gap-2 text-sm text-gray-600">
                        <MapPin className="w-4 h-4" />
                        {job.city}, {job.state}
                      </div>
                    ) : job.modality ? (
                      <span className="text-sm text-gray-600">{job.modality}</span>
                    ) : (
                      <span className="text-gray-400">-</span>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    <span className="px-3 py-1 bg-blue-100 text-blue-800 rounded-full text-sm font-medium">
                      {job.applications_count || 0} candidaturas
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <button
                      onClick={() => toggleJobStatus(job.id, job.is_active)}
                      title={job.is_active ? t('adminJobsList.deactivate') : t('adminJobsList.activate')}
                      className={`flex items-center gap-2 px-3 py-1 rounded-full text-sm font-medium transition-colors ${
                        job.is_active
                          ? 'bg-green-100 text-green-800 hover:bg-green-200'
                          : 'bg-red-100 text-red-800 hover:bg-red-200'
                      }`}
                    >
                      {job.is_active ? (
                        <>
                          <ToggleRight className="w-4 h-4" />
                          {t('adminJobsList.active')}
                        </>
                      ) : (
                        <>
                          <ToggleLeft className="w-4 h-4" />
                          {job.status === 'pending' ? t('adminJobsList.pending') : job.status === 'archived' ? t('adminJobsList.archived') : t('adminJobsList.inactive')}
                        </>
                      )}
                    </button>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => viewJobDetails(job.id)}
                        className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                        title="Ver/Editar"
                      >
                        <Edit2 className="w-5 h-5" />
                      </button>
                      <button
                        onClick={() => deleteJob(job.id)}
                        className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        title="Excluir"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <nav className="flex flex-wrap items-center justify-between gap-3 mt-4" aria-label="pagination">
        <p className="text-sm text-gray-600">
          {pageInfo.total === 0
            ? t('adminJobsList.none')
            : t('adminJobsList.range', { from: (page - 1) * perPage + 1, to: Math.min(page * perPage, pageInfo.total), total: pageInfo.total })}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm text-gray-600 flex items-center gap-2">
            {t('adminJobsList.perPage')}
            <select
              value={perPage}
              onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1) }}
              className="border border-gray-300 rounded-lg px-2 py-1"
            >
              {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:opacity-40 hover:bg-gray-50"
          >
            {t('adminJobsList.prev')}
          </button>
          <span className="text-sm text-gray-700">{t('adminJobsList.page', { page, pages: pageInfo.pages })}</span>
          <button
            onClick={() => setPage((p) => Math.min(pageInfo.pages, p + 1))}
            disabled={page >= pageInfo.pages}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:opacity-40 hover:bg-gray-50"
          >
            {t('adminJobsList.next')}
          </button>
        </div>
      </nav>

      {/* Modal de Criar Vaga */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-3xl w-full min-w-0 max-h-[90vh] overflow-y-auto break-words">
            <div className="p-6 border-b flex justify-between items-center">
              <h2 className="text-xl font-bold text-gray-900">Nova Vaga</h2>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-2 hover:bg-gray-100 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Título da Vaga *</label>
                  <input
                    type="text"
                    value={createData.title}
                    onChange={(e) => setCreateData({...createData, title: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    placeholder="Ex: Desenvolvedor Full Stack Sênior"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Empresa *</label>
                  <select
                    value={createData.company_id}
                    onChange={(e) => setCreateData({...createData, company_id: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                  >
                    <option value="">Selecione uma empresa...</option>
                    {companies.map(company => (
                      <option key={company.id} value={company.id}>{company.company_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Modalidade</label>
                  <select
                    value={createData.modality}
                    onChange={(e) => setCreateData({...createData, modality: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                  >
                    <option value="">Selecione...</option>
                    <option value="Presencial">Presencial</option>
                    <option value="Remoto">Remoto</option>
                    <option value="Híbrido">Híbrido</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Tipo de Contrato</label>
                  <select
                    value={createData.contract_type}
                    onChange={(e) => setCreateData({...createData, contract_type: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                  >
                    <option value="">Selecione...</option>
                    <option value="CLT">CLT</option>
                    <option value="PJ">PJ</option>
                    <option value="Estágio">Estágio</option>
                    <option value="Freelancer">Freelancer</option>
                    <option value="Temporário">Temporário</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Nível de Experiência</label>
                  <select
                    value={createData.experience_level}
                    onChange={(e) => setCreateData({...createData, experience_level: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                  >
                    <option value="">Selecione...</option>
                    <option value="Estágio">Estágio</option>
                    <option value="Júnior">Júnior</option>
                    <option value="Pleno">Pleno</option>
                    <option value="Sênior">Sênior</option>
                    <option value="Especialista">Especialista</option>
                    <option value="Gerente">Gerente</option>
                    <option value="Diretor">Diretor</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Cidade</label>
                  <input
                    type="text"
                    value={createData.city}
                    onChange={(e) => setCreateData({...createData, city: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    placeholder="São Paulo"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Estado</label>
                  <select
                    value={createData.state}
                    onChange={(e) => setCreateData({...createData, state: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                  >
                    <option value="">Selecione...</option>
                    <option value="AC">Acre</option>
                    <option value="AL">Alagoas</option>
                    <option value="AP">Amapá</option>
                    <option value="AM">Amazonas</option>
                    <option value="BA">Bahia</option>
                    <option value="CE">Ceará</option>
                    <option value="DF">Distrito Federal</option>
                    <option value="ES">Espírito Santo</option>
                    <option value="GO">Goiás</option>
                    <option value="MA">Maranhão</option>
                    <option value="MT">Mato Grosso</option>
                    <option value="MS">Mato Grosso do Sul</option>
                    <option value="MG">Minas Gerais</option>
                    <option value="PA">Pará</option>
                    <option value="PB">Paraíba</option>
                    <option value="PR">Paraná</option>
                    <option value="PE">Pernambuco</option>
                    <option value="PI">Piauí</option>
                    <option value="RJ">Rio de Janeiro</option>
                    <option value="RN">Rio Grande do Norte</option>
                    <option value="RS">Rio Grande do Sul</option>
                    <option value="RO">Rondônia</option>
                    <option value="RR">Roraima</option>
                    <option value="SC">Santa Catarina</option>
                    <option value="SP">São Paulo</option>
                    <option value="SE">Sergipe</option>
                    <option value="TO">Tocantins</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Salário Mínimo (R$)</label>
                  <input
                    type="number"
                    value={createData.salary_min}
                    onChange={(e) => setCreateData({...createData, salary_min: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    placeholder="5000"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Salário Máximo (R$)</label>
                  <input
                    type="number"
                    value={createData.salary_max}
                    onChange={(e) => setCreateData({...createData, salary_max: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    placeholder="10000"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={createData.salary_visible}
                      onChange={(e) => setCreateData({...createData, salary_visible: e.target.checked})}
                      className="rounded border-gray-300 text-orange-500 focus:ring-orange-500"
                    />
                    <span className="text-sm text-gray-700">Exibir salário na vaga</span>
                  </label>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Descrição da Vaga</label>
                  <textarea
                    value={createData.description}
                    onChange={(e) => setCreateData({...createData, description: e.target.value})}
                    rows={4}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    placeholder="Descreva as responsabilidades e atividades da vaga..."
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Requisitos</label>
                  <textarea
                    value={createData.requirements}
                    onChange={(e) => setCreateData({...createData, requirements: e.target.value})}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    placeholder="Liste os requisitos necessários para a vaga..."
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Benefícios</label>
                  <textarea
                    value={createData.benefits}
                    onChange={(e) => setCreateData({...createData, benefits: e.target.value})}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    placeholder="Liste os benefícios oferecidos..."
                  />
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-3 pt-4 border-t">
                <button
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={createJob}
                  className="px-4 py-2 bg-[#F7941D] text-white rounded-lg hover:bg-orange-600 transition-colors"
                >
                  Criar Vaga
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Detalhes/Editar */}
      {showModal && selectedJob && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-3xl w-full min-w-0 max-h-[90vh] overflow-y-auto break-words">
            <div className="p-6 border-b flex justify-between items-center">
              <h2 className="text-xl font-bold text-gray-900">
                {editMode ? 'Editar Vaga' : 'Detalhes da Vaga'}
              </h2>
              <button
                onClick={() => setShowModal(false)}
                className="p-2 hover:bg-gray-100 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-6">
              {editMode ? (
                /* Modo de Edição */
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <JobResponsibleSelect
                      id="admin-job-responsible"
                      load={loadResponsibles}
                      value={editData.responsible_company_user_id}
                      onChange={value => setEditData({ ...editData, responsible_company_user_id: value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Título da Vaga</label>
                    <input
                      type="text"
                      value={editData.title}
                      onChange={(e) => setEditData({...editData, title: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Modalidade</label>
                    <select
                      value={editData.modality}
                      onChange={(e) => setEditData({...editData, modality: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    >
                      <option value="">Selecione...</option>
                      <option value="Presencial">Presencial</option>
                      <option value="Remoto">Remoto</option>
                      <option value="Híbrido">Híbrido</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Tipo de Contrato</label>
                    <select
                      value={editData.contract_type}
                      onChange={(e) => setEditData({...editData, contract_type: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    >
                      <option value="">Selecione...</option>
                      <option value="CLT">CLT</option>
                      <option value="PJ">PJ</option>
                      <option value="Estágio">Estágio</option>
                      <option value="Freelancer">Freelancer</option>
                      <option value="Temporário">Temporário</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Nível</label>
                    <select
                      value={editData.experience_level}
                      onChange={(e) => setEditData({...editData, experience_level: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    >
                      <option value="">Selecione...</option>
                      <option value="Estágio">Estágio</option>
                      <option value="Júnior">Júnior</option>
                      <option value="Pleno">Pleno</option>
                      <option value="Sênior">Sênior</option>
                      <option value="Especialista">Especialista</option>
                      <option value="Gerente">Gerente</option>
                      <option value="Diretor">Diretor</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Cidade</label>
                    <input
                      type="text"
                      value={editData.city}
                      onChange={(e) => setEditData({...editData, city: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Estado</label>
                    <select
                      value={editData.state}
                      onChange={(e) => setEditData({...editData, state: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    >
                      <option value="">Selecione...</option>
                      <option value="AC">Acre</option>
                      <option value="AL">Alagoas</option>
                      <option value="AP">Amapá</option>
                      <option value="AM">Amazonas</option>
                      <option value="BA">Bahia</option>
                      <option value="CE">Ceará</option>
                      <option value="DF">Distrito Federal</option>
                      <option value="ES">Espírito Santo</option>
                      <option value="GO">Goiás</option>
                      <option value="MA">Maranhão</option>
                      <option value="MT">Mato Grosso</option>
                      <option value="MS">Mato Grosso do Sul</option>
                      <option value="MG">Minas Gerais</option>
                      <option value="PA">Pará</option>
                      <option value="PB">Paraíba</option>
                      <option value="PR">Paraná</option>
                      <option value="PE">Pernambuco</option>
                      <option value="PI">Piauí</option>
                      <option value="RJ">Rio de Janeiro</option>
                      <option value="RN">Rio Grande do Norte</option>
                      <option value="RS">Rio Grande do Sul</option>
                      <option value="RO">Rondônia</option>
                      <option value="RR">Roraima</option>
                      <option value="SC">Santa Catarina</option>
                      <option value="SP">São Paulo</option>
                      <option value="SE">Sergipe</option>
                      <option value="TO">Tocantins</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Salário Mínimo (R$)</label>
                    <input
                      type="number"
                      value={editData.salary_min}
                      onChange={(e) => setEditData({...editData, salary_min: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Salário Máximo (R$)</label>
                    <input
                      type="number"
                      value={editData.salary_max}
                      onChange={(e) => setEditData({...editData, salary_max: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={editData.salary_visible}
                        onChange={(e) => setEditData({...editData, salary_visible: e.target.checked})}
                        className="rounded border-gray-300 text-orange-500 focus:ring-orange-500"
                      />
                      <span className="text-sm text-gray-700">Exibir salário na vaga</span>
                    </label>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Descrição</label>
                    <textarea
                      value={editData.description}
                      onChange={(e) => setEditData({...editData, description: e.target.value})}
                      rows={4}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Requisitos</label>
                    <textarea
                      value={editData.requirements}
                      onChange={(e) => setEditData({...editData, requirements: e.target.value})}
                      rows={3}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Benefícios</label>
                    <textarea
                      value={editData.benefits}
                      onChange={(e) => setEditData({...editData, benefits: e.target.value})}
                      rows={3}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    />
                  </div>
                </div>
              ) : (
                /* Modo de Visualização */
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label className="text-sm font-medium text-gray-500">Título</label>
                      <p className="text-gray-900 text-lg font-semibold">{selectedJob.title}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-gray-500">Empresa</label>
                      <p className="text-gray-900">{selectedJob.company_name || '-'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-gray-500">Modalidade</label>
                      <p className="text-gray-900">{selectedJob.modality || '-'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-gray-500">Localização</label>
                      <p className="text-gray-900">
                        {selectedJob.city && selectedJob.state
                          ? `${selectedJob.city}, ${selectedJob.state}`
                          : '-'}
                      </p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-gray-500">Tipo de Contrato</label>
                      <p className="text-gray-900">{selectedJob.contract_type || '-'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-gray-500">Nível</label>
                      <p className="text-gray-900">{selectedJob.experience_level || '-'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-gray-500">Salário</label>
                      <p className="text-gray-900">
                        {selectedJob.salary_min && selectedJob.salary_max
                          ? `R$ ${selectedJob.salary_min.toLocaleString()} - R$ ${selectedJob.salary_max.toLocaleString()}`
                          : selectedJob.salary_min
                            ? `A partir de R$ ${selectedJob.salary_min.toLocaleString()}`
                            : '-'}
                      </p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-gray-500">Status</label>
                      <p className={`font-medium ${selectedJob.is_active ? 'text-green-600' : 'text-red-600'}`}>
                        {selectedJob.is_active ? 'Ativa' : 'Inativa'}
                      </p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-gray-500">Candidaturas</label>
                      <p className="text-gray-900">{selectedJob.applications_count || 0}</p>
                    </div>
                  </div>
                  {selectedJob.description && (
                    <div>
                      <label className="text-sm font-medium text-gray-500">Descrição</label>
                      <p className="text-gray-900 mt-1 whitespace-pre-line">{selectedJob.description}</p>
                    </div>
                  )}
                  {selectedJob.requirements && (
                    <div>
                      <label className="text-sm font-medium text-gray-500">Requisitos</label>
                      <p className="text-gray-900 mt-1 whitespace-pre-line">{selectedJob.requirements}</p>
                    </div>
                  )}
                  {selectedJob.benefits && (
                    <div>
                      <label className="text-sm font-medium text-gray-500">Benefícios</label>
                      <p className="text-gray-900 mt-1 whitespace-pre-line">{selectedJob.benefits}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Botões de Ação */}
              <div className="flex flex-wrap justify-end gap-3 pt-4 border-t">
                {editMode ? (
                  <>
                    <button
                      onClick={() => setEditMode(false)}
                      className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={saveJobSettings}
                      className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
                    >
                      <Save className="w-4 h-4" />
                      Salvar
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => setShowModal(false)}
                      className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                    >
                      Fechar
                    </button>
                    <button
                      onClick={() => setEditMode(true)}
                      className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                    >
                      <Edit2 className="w-4 h-4" />
                      Editar
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
