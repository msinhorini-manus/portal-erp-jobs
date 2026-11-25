# Admin candidaturas — contrato READ ONLY

Implementado exclusivamente no laboratório `/home/ubuntu/jobs-importer-exec-20261125/backend/portal_erp_jobs_api`. Não publicado em produção. Sem migration, dependências novas, commit, alteração de frontend, workers ou envios. O módulo não consulta nem depende da outbox.

## Autorização e isolamento

Ambos os GETs usam `admin_required(permission=AdminPermission.VIEW_APPLICATIONS)`, reaproveitando JWT, sessão regional persistida, conta administrativa ativa e atribuição `AdminSite` ativa ao site resolvido pelo servidor.

Nova constante: `AdminPermission.VIEW_APPLICATIONS = 'view_applications'`. Default `true` apenas para `super_admin`; `admin` e `moderator` recebem `false`. `has_permission()` conserva o bypass já existente para super admin. Outros administradores podem receber a permissão explicitamente pelo mecanismo existente. Permissões legadas sem a nova chave negam acesso aos papéis inferiores. Não há concessão automática pela flag `is_platform_admin`.

`GET /api/admin/access-capabilities` acrescenta `can_view_applications: boolean`, derivado da mesma permissão. As capabilities anteriores permanecem intactas.

A consulta exige simultaneamente `Application.site_id`, `Job.site_id`, vínculo `CandidateSite` e vínculo `CompanySite` no site atual. Candidaturas de outro site ou sem esses vínculos retornam 404 no detalhe e não entram na lista/resumo. Não se exige que os vínculos empresariais/candidatos estejam atualmente ativos: o módulo pode consultar o histórico regional sem sintetizar ou alterar vínculos.

## GET `/api/admin/applications`

### Parâmetros

| Parâmetro | Contrato |
|---|---|
| `page` | Inteiro positivo, default 1. |
| `per_page` | Inteiro positivo, default 25; valores acima de 100 são limitados a 100. |
| `q` | Substring literal, case/accent-insensitive pelo helper existente `text_contains`; `%`, `_` e `\` escapados. Busca nome completo do candidato, título da vaga e nome regional da empresa. Máximo 255 caracteres, sem controles; espaços externos removidos; vazio equivale a não filtrar. |
| `status` | Exatamente `applied`, `reviewing`, `interview`, `accepted`, `rejected` ou `withdrawn`. Omitir para todos. Não aceita aliases `pending`/`approved`, `all`, string vazia ou maiúsculas. |
| `company_id` | ID global da empresa, inteiro positivo opcional. |
| `job_id` | ID da vaga, inteiro positivo opcional. |
| `date_from` | Data válida exata `YYYY-MM-DD`, inclusive desde 00:00:00 no timezone do site. |
| `date_to` | Data válida exata `YYYY-MM-DD`, inclusive até 23:59:59.999999 no timezone do site. |

Inteiros aceitos usam dígitos ASCII, de 1 a 2147483647. Parâmetros desconhecidos e repetidos são rejeitados. Um campo opcional deve ser omitido em vez de enviado vazio, exceto `q`. IDs inexistentes/estrangeiros válidos produzem conjunto vazio, não erro. Datas invertidas e limites que não possam ser representados após conversão de timezone são inválidos.

Os limites locais são convertidos separadamente para UTC; não há pressuposto de dias com 24 horas. O armazenamento existente `DateTime` é interpretado como UTC naive. `date_from` e `date_to` podem ser usados isoladamente.

### Ordenação, paginação e resumo

Ordem estável: `applied_at DESC, id DESC`. `total` e `pages` correspondem a todos os filtros, incluindo `status`. Página além do fim retorna `items: []`, mantendo total/pages reais. Conjunto vazio usa `pages: 0`.

**`status_counts` aplica todos os filtros EXCETO `status`.** Isso permite alternar estados mantendo o resumo do mesmo conjunto pesquisado por nome, vaga, empresa e datas. Sempre contém exatamente as seis chaves abaixo, incluindo zero. Não contém chave `all`; a soma das seis contagens representa o conjunto antes do filtro por status.

### Schema exato — HTTP 200

```ts
type ApplicationStatus =
  | 'applied' | 'reviewing' | 'interview'
  | 'accepted' | 'rejected' | 'withdrawn';

type ApplicationItem = {
  id: number;
  applied_at: string | null; // UTC ISO 8601 terminado em Z
  status: ApplicationStatus;
  candidate: { id: number; name: string };
  job: { id: number; title: string };
  company: { id: number; name: string };
};

type ApplicationList = {
  items: ApplicationItem[];
  total: number;
  page: number;
  pages: number;
  per_page: number;
  status_counts: {
    applied: number;
    reviewing: number;
    interview: number;
    accepted: number;
    rejected: number;
    withdrawn: number;
  };
  site: { code: string; timezone: string; locale: string };
};
```

`candidate.name` junta e trimma `first_name + ' ' + last_name`. `company.id` é o ID de `Company`, não de `CompanySite`; `company.name` usa `CompanySite.display_name`, com fallback `Company.company_name` se null ou string vazia. A busca usa exatamente o mesmo nome resolvido, não o nome global quando há display name regional. `site.locale` é `Site.default_locale`, não um override do cliente.

## GET `/api/admin/applications/<id>`

Retorna diretamente o objeto abaixo; não há envelope `item` ou `application`.

```ts
type ApplicationDetail = ApplicationItem & {
  updated_at: string | null; // UTC ISO 8601 terminado em Z
  history: {
    id: number;
    from_status: ApplicationStatus | null;
    to_status: ApplicationStatus;
    actor_role: string;
    changed_at: string; // UTC ISO 8601 terminado em Z
  }[];
};
```

Histórico em `changed_at ASC, id ASC`; array vazio se não houver eventos. Preserva `from_status: null` no evento inicial. O detalhe resolve a candidatura regional antes de consultar o histórico.

Nenhum dos payloads contém e-mail, telefone, CV, URL de currículo, resumo/dossiê, IDs de usuário/ator, motivo/notas de histórico, tokens, responsáveis ou dados de outbox. Os timestamps podem conservar microssegundos. `applied_at`/`updated_at` são nullable no modelo existente; retornam null nesse caso.

## Erros e cache

Validação de filtros da listagem:

```json
{"code": "invalid_filter", "error": "Mensagem de validação"}
```

HTTP 400, incluindo datas invertidas. Os erros globais anteriores ao módulo, como tentativa de selecionar `site_id`, mantêm o contrato existente do contexto regional.

Detalhe inexistente/cross-site:

```json
{"error": "Candidatura não encontrada"}
```

HTTP 404. JWT/autorização mantêm os contratos existentes (401/403/422 conforme motivo). Falha inesperada de leitura retorna HTTP 500 genérico sem SQL, filtros ou conteúdo privado:

```json
{"error": "Não foi possível consultar as candidaturas"}
```

`Cache-Control: no-store` é aplicado a toda a família `/api/admin/applications`, inclusive sucessos, validação, JWT/RBAC, erros regionais anteriores à rota e 404/405 do roteador. `POST`, `PUT`, `PATCH` e `DELETE` não são registrados e retornam 405 em rotas válidas. `HEAD` e `OPTIONS` são automáticos do Flask, sem mutações.

## Consultas e ausência de escrita

A listagem executa três consultas de candidaturas: agregação dos seis estados, contagem total e seleção escalar paginada. Não há N+1, serialização geral dos modelos ou carregamento de dossiers privados. O número de consultas é constante entre páginas com 1 e 100 itens. O detalhe faz uma seleção escalar regional e uma consulta escalar de histórico. A autenticação/contexto regional fazem suas consultas existentes adicionais.

As operações são envolvidas em `db.session.no_autoflush`; não usam `add`, `flush`, `commit`, `update`, `delete`, criação de memberships, eventos de e-mail ou migrations. Testes observaram somente SELECTs durante GETs e confirmaram funcionamento mesmo com tabela `email_outbox` ausente no banco descartável.

## Testes e resultados locais — 25/11/2026

Cada suíte foi executada em processo separado pelo Python autorizado:

```bash
sudo /opt/jobs-importer-local-lab-20261121-active-160900/venv/bin/python3 \
  -m unittest discover -s tests -p test_admin_applications.py -v
```

| Suíte | Resultado |
|---|---:|
| `test_admin_applications.py` | 33 testes OK |
| `test_admin_access.py` | 40 testes OK |
| `test_admin_approval_access.py` | 9 testes OK |
| `test_admin_wave0.py` | 9 testes OK |
| `test_admin_jobs_list.py` | 6 testes OK |

As regressões também bloquearam `socket.socket.connect` explicitamente. A suíte nova tem fixtures próprios e temporários, não herda suites de e-mail. Foram usados SQLite descartável, famílias JWT persistidas e `Flask.test_client` com GETs reais. Cobertura inclui os seis estados, filtros combinados, `%`/`_`/backslash/injeção literal, timezone BR, datas inclusivas, dias de 23 e 25 horas em America/New_York, paginação sem sobreposição, ordenação estável, vínculos legados inconsistentes, RBAC/capability, sessões inválidas, payloads exatos, projeção SQL mínima, ausência de N+1, ausência de tabela outbox, métodos de escrita 405 e no-store em falhas antecipadas.

Warnings de `datetime.utcnow()` já existentes nos modelos/session family foram observados; não há falhas. Os dois logs ERROR genéricos no teste `test_read_failures_generic_no_query_or_secret_echo` são deliberados para comprovar resposta 500 segura.

Limite de homologação: testes locais SQLite; sem execução PostgreSQL, produção ou rede.

## Arquivos

Criados:

- `src/routes/admin_applications.py`
- `tests/test_admin_applications.py`
- `ADMIN_APPLICATIONS_API_CONTRACT.md`
- `test-results/admin-applications-20261125/` (logs locais)

Alterados pontualmente:

- `src/main.py` — import e registro do blueprint.
- `src/models/admin.py` — nova permissão e defaults.
- `src/routes/admin_access.py` — capability nova.
- `tests/test_admin_access.py` — capability esperada.

As alterações de e-mail já presentes no worktree antes desta implementação foram preservadas; não devem ser atribuídas a este módulo ao comparar contra o HEAD Git.
