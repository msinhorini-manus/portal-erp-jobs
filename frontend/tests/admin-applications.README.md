# Admin Candidaturas — frontend readonly

Implementação no laboratório `/home/ubuntu/jobs-importer-exec-20261125/frontend`, em 25/11/2026. Sem alteração de backend, rede real, produção, envio de mensagens, instalação de dependências ou commit.

## Arquivos desta entrega

- `src/pages/admin/AdminApplicationsContent.jsx`: novo módulo de consulta.
- `src/App.jsx`: import e rota `/admin/candidaturas` dentro da proteção administrativa existente.
- `src/components/admin/AdminSidebar.jsx`: item traduzido exibido somente com `can_view_applications === true` da API de capabilities; reaproveita a consulta existente.
- `src/locales/pt-BR.json`, `en-US.json`, `es-ES.json`: somente adição do namespace `adminApplications` nesta entrega, preservando mudanças já presentes no laboratório.
- `tests/admin-applications.test.mjs`: 15 testes node offline sobre o JSX real transformado com Vite existente.
- Este documento de validação e limites.

O laboratório já continha alterações de outros trabalhos em App/sidebar/locales e demais arquivos. Elas foram preservadas. Não foram editados AdminLayout, AdminEmailsContent, AdminJobsContent, outros módulos ou o backend.

## Comportamento

A capability é verificada pela API antes de consultar candidaturas. A ausência da chave, `false` ou uma string não liberam a interface. A API permanece responsável por autorização, isolamento regional, aplicação dos filtros e contagens.

Todas as consultas usam `appFetch` e o runtime regional, com GET explícito, `cache: 'no-store'`, token administrativo existente e AbortController. Capabilities, lista e detalhe descartam respostas tardias também após a leitura do JSON. A lista aceita busca por candidato/vaga/empresa, situação e intervalo de datas. Busca, situação e datas só são aplicadas no submit; aplicar ou limpar reiniciam a página. Alterar 25/50/100 itens também reinicia a página. Empresa/vaga são atendidas por `q`, sem dropdowns ou IDs expostos como filtros.

O resumo usa `total` e `status_counts` recebidos, sem recontar apenas os itens da página. A explicação deixa claro que as contagens consideram todos os filtros, inclusive situação. As datas são exibidas via Intl.DateTimeFormat com locale e timezone fornecidos pelo site; nenhuma inferência pelo timezone do navegador. O status `accepted` é **Aprovada / Approved / Aprobada**, sem equivaler a contratação.

A lista alterna tabela desktop e cards em telas menores. O detalhe usa Radix Dialog já instalado, com título, descrição, fechamento traduzido, Escape e contenção de foco fornecidos pela biblioteca. O callback restaura o foco ao botão de origem; se removido do DOM, ao cabeçalho. Exibe somente nomes, títulos, status, datas e perfil responsável no histórico. Não há write, export, download, currículo, contato, HTML não escapado nem dependência em e-mails/outbox.

## Validação executada

```bash
node --test tests/admin-applications.test.mjs
# 15/15 passaram

node --test tests/*.test.mjs
# 81/81 passaram (incluindo os 15 novos)

node_modules/.bin/eslint src/pages/admin/AdminApplicationsContent.jsx \
  src/components/admin/AdminSidebar.jsx src/App.jsx
# exit 0, sem erros ou avisos

npm run build -- --outDir /tmp/admin-applications-final-build-20261125
# exit 0; dist compartilhado foi preservado

git diff --check -- src/App.jsx src/components/admin/AdminSidebar.jsx \
  src/locales/en-US.json src/locales/es-ES.json src/locales/pt-BR.json
# exit 0

npm run lint
# exit 1: 24 erros e 21 avisos em arquivos fora do escopo desta implementação
```

O build avisou sobre Browserslist desatualizado e bundles acima de 500 kB. Nenhuma dependência foi atualizada. A suíte completa também emitiu aviso de tipagem ESM em arquivo existente do diretório `next`; nenhum arquivo de Next foi alterado.

Os testes verificam permissionamento estrito, GET regional sem body, submit/reset/paginação, totais da API, datas e virada de dia em três regiões, PT/EN/ES, escaping, ausência de campos extras sensíveis, loading/empty/erros seguros/retry, cancelamento e race guard, contrato de detalhe, abertura/fechamento controlados e callback de retorno do foco, sidebar independente de e-mails e rota protegida.

## Limites e próximos gates

1. Os testes usam fetch sintético e hooks isolados. **Não foi realizada homologação em navegador real** de Escape, Tab/Shift+Tab, foco DOM ou rendering responsivo. Esses comportamentos devem passar pelo gate de navegador offline antes de uma publicação.
2. A lista é responsiva dentro do componente, mas **o shell AdminLayout existente mantém sidebar fixa e padding amplo nas rotas fora de Importações**. Por restrição de escopo, não foi alterado; a página completa em celulares pode exigir ajuste pontual no layout, com autorização separada.
3. Não foi testada integração real com o backend novo. O frontend espera `site: {code, timezone, locale}` na lista, `items/status_counts/total/page/pages/per_page` e um item direto com `updated_at/history` no detalhe. Datas sem `Z` ou metadados inválidos não são interpretados usando o timezone local.
4. O texto dos filtros considera intervalo de datas inclusivo no timezone do site. Essa semântica precisa ser confirmada pelo backend no teste integrado.
5. O endpoint de capabilities e os GETs de candidaturas devem aplicar autorização no servidor. Ocultar o item não é controle de segurança. O frontend apresenta erros por código/status sem mostrar a mensagem bruta da API; 401 mantém o fluxo de expiração já existente em `appFetch`.
6. Nenhum deploy, serviço persistente ou commit foi criado. O build foi apenas um artefato local descartável fora do dist compartilhado.
