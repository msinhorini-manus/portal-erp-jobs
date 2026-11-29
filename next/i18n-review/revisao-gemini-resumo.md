# Revisão linguística — Gemini 3.1 Pro

Data UTC: 2026-11-29T19:35:01+00:00. Modelo: `gemini-3.1-pro-preview`.

Segunda revisão automatizada dos rascunhos GPT-5, não revisão humana nativa. Fonte `pt-BR.ts` preservada. As mensagens legais foram revisadas apenas linguisticamente; isto não valida sua adequação jurídica. Nenhum commit, push, build Next ou acesso a servidores faz parte desta revisão.

## Totais por idioma

| Idioma | Revisadas | OK pelo Gemini | Alteradas | Sugestões não aplicadas |
|---|---:|---:|---:|---:|
| pt-PT | 825 | 732 | 84 | 9 |
| es | 825 | 710 | 100 | 15 |
| en | 825 | 807 | 15 | 3 |

### Alterações por categoria

| Categoria | pt-PT | es | en |
|---|---:|---:|---:|
| Tradução incorreta | 9 | 8 | 6 |
| Falta de naturalidade | 40 | 43 | 3 |
| Registro inadequado | 7 | 26 | 0 |
| Brasileirismo em pt-PT | 8 | 0 | 0 |
| Regionalismo não neutro em espanhol | 0 | 0 | 0 |
| Inconsistência terminológica | 20 | 23 | 6 |
| Problema de placeholder | 0 | 0 | 0 |
| Truncamento | 0 | 0 | 0 |

## 20 exemplos representativos — antes → depois

### 1. `footer.searchJobs` (pt-PT)

**Antes:** Procurar empregos

**Depois:** Procurar ofertas

**Motivo (Falta de naturalidade):** Preferência por 'ofertas' em vez de 'empregos' no contexto de recrutamento em Portugal.

### 2. `footer.areas` (es)

**Antes:** Áreas de actuación

**Depois:** Áreas de especialización

**Motivo (Falta de naturalidade):** En español, 'áreas de actuación' pode soar a artes cênicas; 'áreas de especialización' é o termo correto para o âmbito profissional.

### 3. `footer.membersProgram` (en)

**Antes:** Members Program

**Depois:** Membership Program

**Motivo (Inconsistência terminológica):** Padronização com a tradução de 'Programa de Membros' definida anteriormente como 'Membership Program'.

### 4. `jobs.meta` (en)

**Antes:** Find job openings in the software and ERP sector. Filters by area, technology, modality, level, and salary.

**Depois:** Find job openings in the software and ERP sector. Filters by area, technology, work arrangement, level, and salary.

**Motivo (Falta de naturalidade):** Em inglês, 'modality' não é usado para regime de trabalho; o termo correto e idiomático é 'work arrangement'.

### 5. `level.pleno` (es)

**Antes:** Pleno

**Depois:** Intermedio

**Motivo (Tradução incorreta):** Em espanhol, o nível de senioridade equivalente a 'pleno' é 'Intermedio'. 'Pleno' não é usado com esse sentido.

### 6. `home.co.text` (es)

**Antes:** Publicar vacantes, fortalecer su marca empleadora y encontrar profesionales que conocen el mercado de software.

**Depois:** Publique vacantes, fortalezca su marca empleadora y encuentre profesionales que conocen el mercado de software.

**Motivo (Registro inadequado):** Mistura de infinitivo com pronome 'su' (usted); o uso do imperativo formal é o correto.

### 7. `areas.jobs` (pt-PT)

**Antes:** {n} empregos

**Depois:** {n} ofertas

**Motivo (Inconsistência terminológica):** Padronização do termo 'vagas' como 'ofertas' em pt-PT.

### 8. `companies.state` (pt-PT)

**Antes:** Estado (UF)

**Depois:** Estado

**Motivo (Brasileirismo em pt-PT):** A sigla UF (Unidade Federativa) é exclusiva do Brasil.

### 9. `contact.meta` (en)

**Antes:** Jobs by Portal ERP contact channels for companies, professionals, and privacy.

**Depois:** Portal ERP Jobs contact channels for companies, professionals, and privacy.

**Motivo (Tradução incorreta):** A marca deve ser mantida exatamente como no original (Portal ERP Jobs).

### 10. `contact.privacyTitle` (pt-PT)

**Antes:** Privacidade e RGPD

**Depois:** Privacidade e LGPD

**Motivo (Tradução incorreta):** A instrução proíbe explicitamente substituir LGPD por RGPD.

### 11. `about.proBody` (pt-PT)

**Antes:** Encontrar ofertas adequadas à sua experiência, manter um CV estruturado e fazer avançar a sua carreira com acesso ao conteúdo e à comunidade do Portal ERP Pro.

**Depois:** Encontre ofertas adequadas à sua experiência, mantenha um CV estruturado e avance na sua carreira com acesso ao conteúdo e à comunidade do Portal ERP Pro.

**Motivo (Registro inadequado):** O original usa o imperativo, que é o tom correto e mais persuasivo para textos de marketing e apresentação, em vez do infinitivo.

### 12. `auth.email` (es)

**Antes:** Email

**Depois:** Correo electrónico

**Motivo (Inconsistência terminológica):** A regra de estilo para espanhol neutro prefere 'correo electrónico' em vez de 'email'.

### 13. `search.aria` (pt-PT)

**Antes:** Procurar empregos

**Depois:** Procurar ofertas

**Motivo (Falta de naturalidade):** A instrução pede para preferir 'ofertas (de emprego)' em vez de 'empregos' ou 'vagas'.

### 14. `search.heroButton` (pt-PT)

**Antes:** Procurar empregos

**Depois:** Procurar ofertas

**Motivo (Falta de naturalidade):** A instrução pede para preferir 'ofertas (de emprego)' em vez de 'empregos'.

### 15. `search.empty` (pt-PT)

**Antes:** Nenhum emprego encontrado com os filtros selecionados.

**Depois:** Nenhuma oferta encontrada com os filtros selecionados.

**Motivo (Falta de naturalidade):** A instrução pede para preferir 'ofertas (de emprego)' em vez de 'empregos'.

### 16. `home.areas.title` (es)

**Antes:** Explorar por área de actuación

**Depois:** Explorar por área de especialización

**Motivo (Falta de naturalidade):** 'Área de actuación' é um decalque do português; 'área de especialización' é o termo mais natural em espanhol.

### 17. `home.pro.title` (pt-PT)

**Antes:** Construir uma carreira com contexto.

**Depois:** Construa uma carreira com contexto.

**Motivo (Falta de naturalidade):** O original usa o imperativo para maior impacto na mensagem de marketing.

### 18. `home.pro.title` (es)

**Antes:** Construir una carrera con contexto.

**Depois:** Construya una carrera con contexto.

**Motivo (Falta de naturalidade):** El original usa el imperativo para mayor impacto en el mensaje de marketing.

### 19. `home.co.title` (pt-PT)

**Antes:** Recrutar onde o setor se conecta.

**Depois:** Contrate onde o setor se conecta.

**Motivo (Falta de naturalidade):** O original usa o imperativo como chamada à ação direta.

### 20. `home.co.title` (es)

**Antes:** Contratar donde el sector se conecta.

**Depois:** Contrate donde el sector se conecta.

**Motivo (Falta de naturalidade):** El original usa el imperativo como llamado a la acción directo.

## Discordâncias do Gemini não aplicadas

As propostas abaixo não foram aplicadas; o rascunho permaneceu no arquivo final.

| Idioma / chave | Proposta Gemini | Motivo Gemini | Por que não foi aplicada |
|---|---|---|---|
| pt-PT / `nav.mobile` | Navegação móvel | Em interfaces, o padrão é 'Navegação móvel' em vez da tradução literal com 'telemóvel'. | Navegação em telemóvel é compreensível e adequada; trocar por móvel é preferência estilística, não erro. |
| pt-PT / `taxId.generic` | Identificação fiscal | Manter o termo genérico da fonte sem especificar 'Número de' (NIF), conforme as instruções para mensagens genéricas. | Número de identificação fiscal é expressão portuguesa genérica e não introduz a sigla NIF; não há inconsistência relevante nem adaptação legal. |
| pt-PT / `taxId.label` | {name} / identificação fiscal (opcional) | Manter o termo genérico da fonte sem especificar 'número de' (NIF), conforme as instruções para mensagens genéricas. | Número de identificação fiscal é expressão genérica válida; omitir número de é preferência estilística, não correção. |
| pt-PT / `search.placeholder.query` | Cargo, tecnologia ou empresa | A instrução pede para reservar 'função' para permissões de acesso (access role). Para vagas, usa-se 'cargo'. | Função também é termo profissional correto para cargo em Portugal; a regra de acesso não reserva a palavra exclusivamente a permissões. |
| en / `search.placeholder.query` | Job title, technology, or company | A instrução pede para reservar 'role' para permissões de acesso. Para o cargo da vaga, usa-se 'job title'. | Role é termo natural em inglês para uma função profissional. A preferência por job title é opcional e não há exclusividade técnica para a palavra role. |
| pt-PT / `filter.companyPlaceholder` | Introduza o nome da empresa | Uso do imperativo na terceira pessoa é preferível ao infinitivo para instruções diretas no placeholder. | O infinitivo é adequado como placeholder compacto; Introduzir versus Introduza é preferência estilística neste controle. |
| es / `contract.contractor` | Contratista | A chave refere-se ao profissional 'contractor' (prestador de serviços), não ao documento 'contrato'. | A fonte é Contrato, não prestador de serviços; a proposta foi inferida do nome da chave e muda o sentido da fonte brasileira. |
| en / `contract.contractor` | Contractor | A chave refere-se ao profissional 'contractor' (prestador de serviços), não ao documento 'contrato'. | A fonte é Contrato, não prestador de serviços; a proposta foi inferida do nome da chave e muda o sentido da fonte brasileira. |
| es / `areas.viewArrow` | Ver vacantes → | Ajuste de maiúsculas/minúsculas para seguir a norma do espanhol (sentence case). | Preferência estilística/trivial; não há melhoria substantiva demonstrada |
| es / `companies.site` | Sitio web | 'Sitio' isolado pode ser ambíguo; 'Sitio web' é o termo padrão para websites. | Preferência estilística/trivial; não há melhoria substantiva demonstrada |
| en / `about.lead` | Jobs by Portal ERP connects software companies and professionals specialized in ERP, technology, and digital transformation. The platform is built on the editorial authority and community established by Portal ERP. | 'Connects' é mais idiomático e natural do que 'brings closer together' para descrever o propósito de uma plataforma de empregos. | Brings ... closer together é construção idiomática correta; substituí-la por connects é preferência de concisão e não melhoria substantiva. |
| pt-PT / `salaries.unavailable` | O guia de salários ainda não está disponível para este país. | Padronização com 'guia de salários' usado no título. | Guia salarial e guia de salários são equivalentes naturais; variação não gera confusão nem altera o referente. |
| es / `terms.s1.body` | La plataforma conecta a profesionales y empresas del mercado de software y ERP. Ofrece perfiles profesionales, currículos, publicación y búsqueda de vacantes, postulaciones, gestión de procesos de selección y recursos relacionados con el ecosistema Portal ERP. | O termo 'currículos' deve estar no plural para concordar com o original e com 'perfiles profesionales'. | Currículum funciona como nome coletivo da funcionalidade e é a terminologia aprovada; mudar para currículos é preferência de número, não erro semântico. |
| es / `terms.s3.body` | Se prohíbe practicar discriminación ilícita, fraude, acoso, recolección automatizada no autorizada, explotación de vulnerabilidades, uso compartido indebido de datos, publicación de vacantes inexistentes o cualquier uso contrario a la ley y a la buena fe. | 'Uso compartido' é a tradução padrão e mais natural para 'compartilhamento' em interfaces. | Compartición é termo espanhol válido para compartilhamento de dados; uso compartido é sinônimo e não resolve erro concreto. |
| es / `form.uninformed` | No especificado | 'No especificado' é mais natural em espanhol para dados não preenchidos. | No informado é rótulo compreensível e adequado; No especificado é alternativa estilística, não correção substantiva. |
| es / `form.profile.site` | Sitio web: {site} | 'Sitio web' é a forma mais comum e clara em espanhol. | Sitio é inequívoco junto ao endereço do site da empresa; acrescentar web é esclarecimento opcional de rótulo, não erro. |
| pt-PT / `form.users.permission` | O seu papel permite usar a plataforma, mas apenas proprietários e administradores gerem membros. | O uso de 'O seu' é mais natural e direto em tratamento formal do que a perífrase 'O papel do utilizador'. | Preferência estilística/trivial; não há melhoria substantiva demonstrada |
| es / `panel.dashboard.card.pausedJobs` | Vacantes pausadas | 'Vacantes pausadas' soa mais natural e direto do que 'en pausa'. | Preferência estilística/trivial; não há melhoria substantiva demonstrada |
| es / `panel.dashboard.unknownDate` | Fecha no especificada | 'Informada' neste contexto é um decalque do português; 'no especificada' ou 'no indicada' é mais natural em espanhol. | Fecha no informada é compreensível e correta; a alternativa no especificada é preferência estilística. |
| es / `panel.dashboard.empty` | Ninguna vacante registrada. | Tradução mais direta e natural para 'Nenhuma vaga cadastrada'. | Preferência estilística/trivial; não há melhoria substantiva demonstrada |
| pt-PT / `jobpres.confidential` | Empresa Confidencial | Manter a capitalização da fonte para nomes próprios ou rótulos de destaque. | Preferência estilística/trivial; não há melhoria substantiva demonstrada |
| es / `jobpres.confidential` | Empresa Confidencial | Mantener la capitalización de la fuente para nombres propios o etiquetas destacadas. | Preferência estilística/trivial; não há melhoria substantiva demonstrada |
| pt-PT / `form.roleCode.owner` | owner | O termo 'owner' foi mantido em inglês no original, indicando que atua como um identificador técnico ou jargão corporativo que não deve ser traduzido. | O componente transforma códigos em rótulos de função para leitura humana. Proprietário é tradução válida; não é um identificador transmitido à API. |
| es / `form.roleCode.owner` | owner | El término 'owner' se mantuvo en inglés en el texto de origen, lo que indica que actúa como un identificador técnico o jerga corporativa que no debe traducirse. | O componente usa estas traduções como rótulos humanos de permissão. Propietario não é código de API e não deve voltar para owner. |
| es / `form.roleCode.admin` | admin | O termo original 'admin' parece ser um código de sistema, devendo ser mantido idêntico ao pt-BR. | Administrador é rótulo humano de função, não identificador técnico; trocar por admin perde clareza sem necessidade. |
| es / `form.roleCode.hr` | hr | O termo original 'hr' parece ser um código de sistema (já que não usaram 'rh' no pt-BR), devendo ser mantido idêntico. | RR. HH. é rótulo humano correto para recursos humanos; não é código de API e voltar para hr seria perda de tradução. |
| es / `form.roleCode.viewer` | viewer | O termo original 'viewer' parece ser um código de sistema, devendo ser mantido idêntico ao pt-BR. | Viewer é inglês não traduzido; o componente espera rótulo humano. Visor merece futura revisão para Solo lectura, mas a proposta recebida não melhora a tradução. |

## Método e rastreabilidade

Lotes de até 40 chaves, três idiomas por lote, concorrência máxima 4. Respostas JSON validadas com retry e divisão de lote quando necessário. `gemini-cache.json` mantém fonte, rascunhos, respostas originais, uso de tokens e valores finais; reruns não repetem chaves já revisadas. Substituições exatas por linha, com contagem obrigatória 1, preservam a estrutura TypeScript. Barreiras: valores não vazios; placeholders e ocorrências idênticos; marcas/URLs/e-mails da fonte preservados; espaços funcionais e separadores de keywords preservados. Preferências estilísticas triviais não são aplicadas; decisões editoriais explícitas podem vetar ou aprovar propostas em `gemini-decisoes.json`.

## Validação técnica

- Conjuntos de chaves: 825 chaves, idênticos nos quatro arquivos.
- Placeholders e ocorrências: idênticos à fonte brasileira em todos os valores finais.
- TypeScript e Vitest: consultar o registro `validacao-gemini.md` gerado após os comandos.

### Última execução de testes registrada

- TypeScript: aprovado (exit code 0).
- Vitest: aprovado (exit code 0).
- Test Files  51 passed (51)
- Tests  1551 passed (1551)
- Testes isolados do script: 13 aprovados.
- Nenhuma assertiva de tradução em teste precisou ser alterada.
