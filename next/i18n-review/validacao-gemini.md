# Validação da revisão Gemini

Executada em 29/11/2026 na worktree `/home/ubuntu/jobs-qa-multipais-20261129`, sem build Next, commit, push ou acesso a servidores.

| Verificação | Resultado |
|---|---|
| Chaves dos quatro dicionários | 825 por arquivo; conjuntos exatamente idênticos |
| Placeholders por chave vs. pt-BR | Nomes e número de ocorrências idênticos |
| Valores finais | Não vazios |
| Substituições TypeScript | Linhas exatas, contagem obrigatória 1; estrutura preservada |
| CSV vs. cache | 825 registros; 84/100/15 colunas revisadas preenchidas em pt-PT/es/en |
| Cache e rerun | 825 chaves em cache; rerun sem novas chamadas |
| Testes unitários do script | 13 aprovados |
| `git diff --check` no escopo da revisão | Aprovado |
| TypeScript | Exit code 0, sem erros |
| Vitest | Exit code 0; 51 arquivos e 1.551 testes aprovados |
| Assertivas de tradução alteradas em testes | Nenhuma |

## Comandos

```bash
python3 scripts/i18n-review-gemini.py --validate-only
python3 scripts/i18n-review-gemini-tests.py
npx tsc --noEmit --tsBuildInfoFile i18n-review/tsconfig.tsbuildinfo
npx vitest run --config /tmp/vt.config.ts 2>&1 \
  | tee i18n-review/vitest-gemini.log \
  | grep -E "FAIL|Tests |Test Files" | grep -v JOBS_REGIONAL
git diff --check -- src/i18n/messages/{pt-PT,es,en}.ts i18n-review/traducoes-revisao.csv
```

O parâmetro adicional `--tsBuildInfoFile` apenas direcionou o cache incremental do comando `tsc --noEmit` para o diretório autorizado; não alterou opções de verificação nem gerou JavaScript. A configuração temporária Vitest já existia e não foi alterada. Logs completos: `tsc-gemini.log`, `vitest-gemini.log`, `gemini-script-tests.log` e `test-status.txt` neste diretório.

## Revisão linguística

Modelo efetivamente utilizado: `gemini-3.1-pro-preview`, por autorização do proprietário. Foram 825 chaves × 3 idiomas = 2.475 avaliações, com 199 correções aplicadas e 27 propostas rejeitadas. Respostas aceitas ficam integralmente em `gemini-cache.json`; motivos e vetos constam do CSV, do resumo e de `gemini-decisoes.json`.

Os lotes começaram com 40 chaves e concorrência 4. O proxy rejeitou o parâmetro opcional `thinking` apesar de anunciá-lo no catálogo; ele foi removido. Respostas truncadas foram recuperadas mediante divisão automática dos lotes, sem trocar o modelo nem usar `max_completion_tokens`. Houve 55 chamadas com respostas completas persistidas. Algumas chamadas adicionais falharam/truncaram antes da recuperação; não são contabilizadas como revisões completas no cache.

Esta é segunda revisão automatizada, não homologação de tradutor humano. Mensagens jurídicas são fallbacks genéricos; não foi avaliada sua adequação jurídica por país. `pt-BR.ts` e `overrides.ts` não foram editados por este trabalho.
