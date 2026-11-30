import { appFetch, ADMIN_EXPIRED_MESSAGE, getRegionalRuntime } from '@/lib/regional-runtime.js'
import { ADMIN_LOGIN_COUNTRIES, adminCountryPrefix } from '@/lib/admin-countries.js'
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

export default function AdminLoginPage() {
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [countryCode, setCountryCode] = useState(() => {
    const context = getRegionalRuntime();
    return context.basename && ADMIN_LOGIN_COUNTRIES.some(country => country.code === context.site?.code) ? context.site.code : 'BR';
  });
  const [error, setError] = useState(params.get('reason') === 'session-expired' ? ADMIN_EXPIRED_MESSAGE : '');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const countryName = ADMIN_LOGIN_COUNTRIES.find(country => country.code === countryCode)?.name || countryCode;
    try {
      const response = await appFetch(`${adminCountryPrefix(countryCode)}/api/auth/login/admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          password,
          user_type: 'admin'
        }),
      });

      const data = await response.json();

      if (response.ok) {
        // Check if user is actually an admin
        if (data.user_type !== 'admin') {
          setError(`${countryName}: Acesso negado. Apenas administradores podem acessar este painel.`);
          return;
        }

        // Store auth data
        localStorage.setItem('authToken', data.access_token);
        if (data.refresh_token) localStorage.setItem('refreshToken', data.refresh_token);
        else localStorage.removeItem('refreshToken');
        localStorage.setItem('userType', 'admin');
        localStorage.setItem('userId', data.user_id);
        localStorage.setItem('adminData', JSON.stringify({
          id: data.user_id,
          email: data.email,
          name: data.name || 'Admin',
          user_type: 'admin',
          site_code: data.site_code
        }));

        // Update auth context
        login({
          id: data.user_id,
          email: data.email,
          name: data.name || 'Admin'
        }, 'admin');

        // Full reload resolves the newly issued token's country before any Admin API call.
        window.location.assign('/admin');
      } else {
        const message = typeof data.error === 'string' ? data.error : data.error?.message || data.message || 'Email ou senha inválidos';
        setError(`${countryName}: ${message}`);
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
      setError(`${countryName}: Erro ao conectar com o servidor. Tente novamente.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center px-4">
      <div className="max-w-md w-full">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-orange-500 rounded-full mb-4">
            <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-white mb-2">
            PORTAL <span className="text-orange-500">ERP</span> JOBS
          </h1>
          <p className="text-gray-400">Painel de Administração</p>
        </div>

        {/* Login Form */}
        <div className="bg-white rounded-lg shadow-2xl p-8">
          <h2 className="text-2xl font-bold text-gray-900 mb-6 text-center">
            Acesso Administrativo
          </h2>

          {error && (
            <div role="alert" className="mb-4 p-4 bg-red-50 border border-red-200 text-red-800 rounded-lg flex items-center">
              <svg className="w-5 h-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293-1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
              </svg>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label htmlFor="admin-country" className="block text-sm font-medium text-gray-700 mb-2">País</label>
              <select id="admin-country" value={countryCode} disabled={loading} onChange={event => setCountryCode(event.target.value)} className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent">
                {ADMIN_LOGIN_COUNTRIES.map(country => <option key={country.code} value={country.code}>{country.name} ({country.code})</option>)}
              </select>
              <p className="mt-2 text-xs text-gray-600">Países em pré-lançamento exigem acesso autorizado de administrador da plataforma.</p>
            </div>
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-2">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                placeholder="admin@portalerpjobs.com"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-2">
                Senha
              </label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                placeholder="••••••••"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className={`w-full py-3 px-4 rounded-lg font-semibold text-white transition-colors ${
                loading
                  ? 'bg-orange-300 cursor-not-allowed'
                  : 'bg-orange-500 hover:bg-orange-600'
              }`}
            >
              {loading ? (
                <span className="flex items-center justify-center">
                  <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Entrando...
                </span>
              ) : (
                'Entrar'
              )}
            </button>
          </form>

          <div className="mt-6 text-center">
            <p className="text-sm text-gray-600">
              Acesso restrito a administradores autorizados
            </p>
          </div>
        </div>

        {/* Security Notice */}
        <div className="mt-6 text-center">
          <p className="text-xs text-gray-500">
            🔒 Conexão segura e criptografada
          </p>
        </div>
      </div>
    </div>
  );
}
