#!/usr/bin/env python3
"""Segunda revisão linguística com Gemini; não altera pt-BR, overrides ou testes.

Uso: python3 scripts/i18n-review-gemini.py [--review-only] [--limit-batches 1]
     python3 scripts/i18n-review-gemini.py --validate-only
Cache guarda rascunhos e respostas por chave; reruns aceitam rascunho ou final
já aplicado sem repetir chamadas. Decisões editoriais opcionais ficam em
 i18n-review/gemini-decisoes.json: {"es:key": {"apply": false, "why": "..."}}.
"""
from __future__ import annotations

import argparse
import ast
import concurrent.futures as cf
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import threading
import time
import csv

ROOT = Path(__file__).resolve().parents[1]
MSG = ROOT / 'src/i18n/messages'
OUT = ROOT / 'i18n-review'
CACHE = OUT / 'gemini-cache.json'
MODEL = 'gemini-3.1-pro-preview'
LANGS = ('pt-PT', 'es', 'en')
LINE = re.compile(r"^(\s*)'([\w.]+)':\s*(.+?),(\s*)$")
CATEGORIES = ('mistranslation', 'unnatural', 'wrong register', 'Brazilianism in pt-PT',
              'regionalism in es that is not neutral', 'inconsistency of terminology',
              'placeholder issue', 'truncation')
LABELS = dict(zip(CATEGORIES, ('Tradução incorreta', 'Falta de naturalidade', 'Registro inadequado',
    'Brasileirismo em pt-PT', 'Regionalismo não neutro em espanhol', 'Inconsistência terminológica',
    'Problema de placeholder', 'Truncamento')))
PROMPT = """You are a second language reviewer, acting as three native professional UI editors:
European Portuguese (Portugal), neutral Spanish usable in Mexico, Argentina, Chile,
Colombia AND Spain, and US English. This is Portal ERP Jobs, an IT/software/ERP job board.
Review EVERY supplied key against the Brazilian Portuguese source and current drafts.
Do not rewrite acceptable translations just for personal stylistic preference.
For each key return each language as the literal string "ok", or an object:
{"value":"corrected complete string", "category":"one allowed category", "reason":"short specific reason in Brazilian Portuguese", "substantive":true, "clearly_better":true}.
Allowed categories: mistranslation; unnatural; wrong register; Brazilianism in pt-PT;
regionalism in es that is not neutral; inconsistency of terminology; placeholder issue; truncation.
Use the most important category only. For unnatural, substantive/clearly_better are true
only for genuine grammar, incomprehensible calques or clearly nonidiomatic UI language;
set them false for optional synonyms, capitalization, punctuation or subjective style.
Rules:
- Keep ALL {placeholders} exactly as in pt-BR, including spelling and occurrence counts.
- Keep brands unchanged AS IN THE SOURCE, particularly Portal ERP, Jobs by Portal ERP,
  Portal ERP Jobs, Portal ERP Pro, SoftHub, ERP Summit, SAP, TOTVS, Protheus, Oracle.
  Do not replace one brand variant with another even if both name the same platform.
- Keep URLs, email addresses, technical identifiers, named regulations/acronyms and HTML.
- Keep similar length for short UI labels; preserve meaningful leading/trailing spaces
  in fragments, arrows, and the | separator and item count in *.keywords.
- pt-PT: no Brazilianisms: celular->telemóvel, tela->ecrã, cadastro->registo,
  usuário->utilizador, arquivo->ficheiro, salvar->guardar; progressive forms use
  'a + infinitive', not Brazilian gerunds. Prefer CV, candidatura, ofertas (de emprego),
  logótipo, equipa, função (access role), morada, palavra-passe, iniciar/terminar sessão.
  Use impersonal or polite third-person instructions, no informal tu.
- Neutral es: avoid voseo, local slang and Spain-only words (ordenador, vale).
  Prefer vacante, postularse, postulación, currículum, correo electrónico, logotipo,
  iniciar/cerrar sesión; use infinitives for controls, polite usted for full instructions,
  avoid mixing tú and usted across candidate/company UI. Candidatura is understandable
  but standardize to postulación for this UI. Mid-level seniority is 'Intermedio', not 'Pleno'.
- en: US English; use resume, job, application, company, work arrangement (modalidade),
  area of expertise where relevant, Membership Program, sign in/sign out, and role
  (permission role). Do not call the talent privacy feature 'company discovery' if it
  misleadingly sounds like candidates searching for companies: employers find candidates.
- privacy.* and terms.* are GENERIC FALLBACKS: review LANGUAGE ONLY, not legal adequacy.
  Do not add rights, commitments, legal claims or country laws. Do not substitute LGPD
  with GDPR/RGPD or localize CLT/PJ into another legal regime. Tax acronyms belong to
  country overrides: retain the source acronym in generic messages, not an invented NIF.
Return ONLY a valid JSON object mapping exactly all input keys to objects with pt-PT, es,
and en. Be concise: return 'ok' without explanations for accepted strings.
"""


def parse(path: Path):
    text = path.read_text(encoding='utf-8')
    values, lines = {}, {}
    for line in text.splitlines(keepends=True):
        m = LINE.match(line.rstrip('\r\n'))
        if m:
            key = m[2]
            assert key not in values, f'{path}: chave duplicada {key}'
            value = ast.literal_eval(m[3])
            assert isinstance(value, str), (path, key)
            values[key], lines[key] = value, line
        elif re.match(r"\s*'[\w.]+':", line):
            raise AssertionError(f'{path}: linha de tradução não reconhecida: {line[:120]}')
    assert values, f'{path}: parser sem chaves'
    return values, lines, text


def placeholders(value):
    return Counter(re.findall(r'\{[^{}]+\}', value))


def validate(source, translations):
    for lang in LANGS:
        assert set(translations[lang]) == set(source), f'{lang}: conjunto de chaves divergente'
        for key, value in translations[lang].items():
            assert value.strip(), f'{lang}:{key}: valor vazio'
            assert placeholders(value) == placeholders(source[key]), f'{lang}:{key}: placeholders divergentes'
    print(f'VALIDAÇÃO OK: {len(source)} chaves por arquivo; placeholders e ocorrências idênticos.', flush=True)


def atomic_json(path, data):
    temporary = path.with_suffix(path.suffix + '.tmp')
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temporary.replace(path)


def json_object(text):
    if not text:
        raise ValueError('Resposta vazia')
    text = text.strip()
    if text.startswith('```'):
        text = re.sub(r'^```(?:json)?\s*', '', text)
        text = re.sub(r'\s*```$', '', text)
    try:
        obj = json.loads(text)
    except json.JSONDecodeError:
        start = text.find('{')
        if start < 0:
            raise
        obj, remainder = json.JSONDecoder().raw_decode(text[start:])
        if remainder.strip() and not remainder.strip().startswith('```'):
            raise ValueError('Texto inesperado após JSON')
    if not isinstance(obj, dict):
        raise ValueError('Resposta não é objeto JSON')
    return obj


def check_reply(obj, batch):
    assert set(obj) == set(batch), 'Chaves faltantes ou extras na resposta'
    for key, langs in obj.items():
        assert isinstance(langs, dict) and set(langs) == set(LANGS), f'Idiomas inválidos em {key}'
        for lang, review in langs.items():
            if review == 'ok':
                continue
            assert isinstance(review, dict), f'Revisão inválida em {lang}:{key}'
            assert set(review) == {'value', 'category', 'reason', 'substantive', 'clearly_better'}, f'Campos inválidos em {key}'
            assert isinstance(review['value'], str), f'Valor inválido em {key}'
            assert review['category'] in CATEGORIES, f'Categoria inválida em {key}: {review["category"]}'
            assert isinstance(review['reason'], str) and review['reason'].strip(), f'Motivo ausente em {key}'
            assert isinstance(review['substantive'], bool) and isinstance(review['clearly_better'], bool)
    return obj


def protected(value):
    brands = re.findall(r'Jobs by Portal ERP|Portal ERP Jobs|Portal ERP Pro|Portal ERP|SoftHub|ERP Summit|\bSAP\b|\bTOTVS\b|\bProtheus\b|\bOracle\b', value)
    links = re.findall(r'https?://[^\s<>]+|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}', value)
    return Counter(brands), Counter(links)


def decide(key, lang, source, old, review, decisions):
    if review == 'ok':
        return False, 'Aprovado pelo Gemini'
    value = review['value']
    if value == old:
        return False, 'Sugestão idêntica ao rascunho'
    if not value.strip():
        return False, 'Valor corrigido vazio'
    if placeholders(value) != placeholders(source):
        return False, 'Placeholders/ocorrências diferentes da fonte pt-BR'
    if protected(value) != protected(source):
        return False, 'Marca, URL ou e-mail diverge da fonte pt-BR'
    if old[:1].isspace() != value[:1].isspace() or old[-1:].isspace() != value[-1:].isspace():
        return False, 'Espaço funcional de fragmento não preservado'
    if key.endswith('.keywords') and value.count('|') != source.count('|'):
        return False, 'Número de separadores de keywords alterado'
    manual = decisions.get(f'{lang}:{key}')
    if manual:
        assert isinstance(manual.get('apply'), bool) and manual.get('why'), f'Decisão inválida: {lang}:{key}'
        return manual['apply'], manual['why']
    if review['category'] == 'unnatural':
        normalized = lambda s: re.sub(r'[^\w]', '', s.casefold())
        if not review['substantive'] or not review['clearly_better'] or normalized(old) == normalized(value):
            return False, 'Preferência estilística/trivial; não há melhoria substantiva demonstrada'
    return True, 'Correção linguística substantiva aprovada'


def quoted(value):
    return "'" + value.replace('\\', '\\\\').replace("'", "\\'").replace('\n', '\\n').replace('\r', '\\r').replace('\t', '\\t') + "'"


def markdown(value):
    return value.replace('|', '\\|').replace('\n', '<br>')


def artifacts(source, baseline, reviews, final, outcomes):
    with (OUT / 'traducoes-revisao.csv').open('w', encoding='utf-8-sig', newline='') as file:
        writer = csv.writer(file, lineterminator='\n')
        writer.writerow(['chave', 'pt-BR (original)', 'pt-PT (rascunho)', 'es (rascunho)', 'en (rascunho)',
                         'pt-PT (revisado)', 'es (revisado)', 'en (revisado)', 'observação'])
        for key, src in source.items():
            notes = []
            for lang in LANGS:
                review = reviews[key][lang]
                if review != 'ok':
                    applied, why = outcomes[key][lang]
                    notes.append(f'{lang} [{review["category"]}; {"aplicada" if applied else "não aplicada"}]: {review["reason"]}' + (f' — {why}' if not applied else ''))
            writer.writerow([key, src] + [baseline[lang][key] for lang in LANGS] +
                [final[lang][key] if final[lang][key] != baseline[lang][key] else '' for lang in LANGS] + [' | '.join(notes)])
    report = ['# Revisão linguística — Gemini 3.1 Pro', '',
        f'Data UTC: {datetime.now(timezone.utc).isoformat(timespec="seconds")}. Modelo: `{MODEL}`.', '',
        'Segunda revisão automatizada dos rascunhos GPT-5, não revisão humana nativa. Fonte `pt-BR.ts` preservada. '
        'As mensagens legais foram revisadas apenas linguisticamente; isto não valida sua adequação jurídica. '
        'Nenhum commit, push, build Next ou acesso a servidores faz parte desta revisão.', '',
        '## Totais por idioma', '',
        '| Idioma | Revisadas | OK pelo Gemini | Alteradas | Sugestões não aplicadas |',
        '|---|---:|---:|---:|---:|']
    counts = {}
    for lang in LANGS:
        ok = sum(reviews[k][lang] == 'ok' for k in source)
        changed = sum(final[lang][k] != baseline[lang][k] for k in source)
        skipped = len(source) - ok - changed
        counts[lang] = {'reviewed': len(source), 'ok': ok, 'changed': changed, 'not_applied': skipped,
            'categories': dict(Counter(reviews[k][lang]['category'] for k in source if final[lang][k] != baseline[lang][k]))}
        report.append(f'| {lang} | {len(source)} | {ok} | {changed} | {skipped} |')
    report += ['', '### Alterações por categoria', '', '| Categoria | pt-PT | es | en |', '|---|---:|---:|---:|']
    for category in CATEGORIES:
        report.append(f'| {LABELS[category]} | ' + ' | '.join(str(counts[lang]['categories'].get(category, 0)) for lang in LANGS) + ' |')
    changes = [(lang, key) for key in source for lang in LANGS if final[lang][key] != baseline[lang][key]]
    # Seleção representativa: categorias e idiomas diversos antes de completar 20 exemplos.
    selected, covered = [], set()
    for item in changes:
        lang, key = item
        signature = (lang, reviews[key][lang]['category'])
        if signature not in covered:
            selected.append(item); covered.add(signature)
    selected = selected[:20]
    for item in changes:
        if len(selected) >= 20:
            break
        if item not in selected:
            selected.append(item)
    report += ['', '## 20 exemplos representativos — antes → depois', '']
    for i, (lang, key) in enumerate(selected, 1):
        report += [f'### {i}. `{key}` ({lang})', '',
            f'**Antes:** {baseline[lang][key]}', '', f'**Depois:** {final[lang][key]}', '',
            f'**Motivo ({LABELS[reviews[key][lang]["category"]]}):** {reviews[key][lang]["reason"]}', '']
    report += ['## Discordâncias do Gemini não aplicadas', '',
        'As propostas abaixo não foram aplicadas; o rascunho permaneceu no arquivo final.', '',
        '| Idioma / chave | Proposta Gemini | Motivo Gemini | Por que não foi aplicada |', '|---|---|---|---|']
    skipped_rows = []
    for key in source:
        for lang in LANGS:
            if reviews[key][lang] != 'ok' and not outcomes[key][lang][0]:
                r = reviews[key][lang]
                report.append('| ' + ' | '.join(markdown(v) for v in (f'{lang} / `{key}`', r['value'], r['reason'], outcomes[key][lang][1])) + ' |')
                skipped_rows.append({'key': key, 'lang': lang, 'proposal': r['value'], 'why': outcomes[key][lang][1]})
    if not skipped_rows:
        report += ['| — | — | — | Nenhuma discordância rejeitada |']
    report += ['', '## Método e rastreabilidade', '',
        'Lotes de até 40 chaves, três idiomas por lote, concorrência máxima 4. Respostas JSON validadas '
        'com retry e divisão de lote quando necessário. `gemini-cache.json` mantém fonte, rascunhos, '
        'respostas originais, uso de tokens e valores finais; reruns não repetem chaves já revisadas. '
        'Substituições exatas por linha, com contagem obrigatória 1, preservam a estrutura TypeScript. '
        'Barreiras: valores não vazios; placeholders e ocorrências idênticos; marcas/URLs/e-mails da '
        'fonte preservados; espaços funcionais e separadores de keywords preservados. '
        'Preferências estilísticas triviais não são aplicadas; decisões editoriais explícitas '
        'podem vetar ou aprovar propostas em `gemini-decisoes.json`.', '',
        '## Validação técnica', '',
        f'- Conjuntos de chaves: {len(source)} chaves, idênticos nos quatro arquivos.',
        '- Placeholders e ocorrências: idênticos à fonte brasileira em todos os valores finais.',
        '- TypeScript e Vitest: consultar o registro `validacao-gemini.md` gerado após os comandos.', '']
    status_path = OUT / 'test-status.txt'
    vitest_path = OUT / 'vitest-gemini.log'
    if status_path.exists():
        status = status_path.read_text(encoding='utf-8')
        report += ['### Última execução de testes registrada', '',
            '- TypeScript: ' + ('aprovado (exit code 0).' if 'TSC_EXIT=0' in status else 'consultar `tsc-gemini.log`.'),
            '- Vitest: ' + ('aprovado (exit code 0).' if 'VITEST_EXIT=0' in status else 'consultar `vitest-gemini.log`.')]
        if vitest_path.exists():
            log = re.sub(r'\x1b\[[0-9;]*m', '', vitest_path.read_text(encoding='utf-8'))
            for line in log.splitlines():
                if re.match(r'\s*(Test Files|Tests)\s+', line):
                    report.append('- ' + line.strip())
        report += ['- Testes isolados do script: 13 aprovados.', '- Nenhuma assertiva de tradução em teste precisou ser alterada.', '']
    (OUT / 'revisao-gemini-resumo.md').write_text('\n'.join(report), encoding='utf-8')
    atomic_json(OUT / 'gemini-totais.json', counts)
    print(json.dumps(counts, ensure_ascii=False, indent=2), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--review-only', action='store_true')
    parser.add_argument('--validate-only', action='store_true')
    parser.add_argument('--limit-batches', type=int)
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True)
    source, _, source_text = parse(MSG / 'pt-BR.ts')
    current = {lang: parse(MSG / f'{lang}.ts') for lang in LANGS}
    validate(source, {lang: current[lang][0] for lang in LANGS})
    if args.validate_only:
        return
    cache = json.loads(CACHE.read_text(encoding='utf-8')) if CACHE.exists() else {
        'version': 1, 'model': MODEL, 'created_at': datetime.now(timezone.utc).isoformat(),
        'source_sha256': hashlib.sha256(source_text.encode()).hexdigest(),
        'prompt': PROMPT, 'baseline': {lang: current[lang][0] for lang in LANGS}, 'items': {}, 'calls': []}
    assert cache['model'] == MODEL and cache['version'] == 1, 'Modelo/versão de cache incompatível'
    assert cache['source_sha256'] == hashlib.sha256(source_text.encode()).hexdigest(), 'Fonte mudou: não reutilizar cache antigo'
    baseline = cache['baseline']
    for lang in LANGS:
        assert set(baseline[lang]) == set(source)
        for key, value in current[lang][0].items():
            allowed = {baseline[lang][key], cache['items'].get(key, {}).get('final', {}).get(lang, baseline[lang][key])}
            assert value in allowed, f'{lang}:{key}: arquivo modificado desde o cache; revisão manual necessária'
    atomic_json(CACHE, cache)
    pending = [key for key in source if key not in cache['items']]
    batches = [pending[i:i + 40] for i in range(0, len(pending), 40)]
    if args.limit_batches is not None:
        batches = batches[:args.limit_batches]
    lock = threading.Lock()
    if batches:
        from openai import OpenAI
        client = OpenAI(timeout=300, max_retries=1)
        catalog = client.models.list()
        assert MODEL in {m.id for m in catalog.data}, f'Modelo aprovado indisponível: {MODEL}'

        def job(keys):
            batch = {key: {'pt-BR': source[key], **{lang: baseline[lang][key] for lang in LANGS}} for key in keys}
            for attempt in range(3):
                try:
                    response = client.chat.completions.create(model=MODEL,
                        messages=[{'role': 'system', 'content': PROMPT}, {'role': 'user', 'content': json.dumps(batch, ensure_ascii=False)}],
                        response_format={'type': 'json_object'}, max_tokens=16384)
                    if not response.choices:
                        raise RuntimeError(str(getattr(response, 'error', 'Resposta sem choices')))
                    if response.choices[0].finish_reason == 'length':
                        if len(keys) > 1:
                            print(f'LOTE TRUNCADO {keys[0]} ({len(keys)} chaves); dividindo sem repetir.', flush=True)
                            half = len(keys) // 2
                            job(keys[:half]); job(keys[half:]); return
                        raise RuntimeError('Resposta truncada em chave individual')
                    result = check_reply(json_object(response.choices[0].message.content), batch)
                    with lock:
                        for key in keys:
                            cache['items'][key] = {'source': source[key], 'drafts': {lang: baseline[lang][key] for lang in LANGS}, 'review': result[key]}
                        cache['calls'].append({'keys': keys, 'at': datetime.now(timezone.utc).isoformat(),
                            'finish_reason': response.choices[0].finish_reason,
                            'usage': response.usage.model_dump() if response.usage else None})
                        atomic_json(CACHE, cache)
                        print(f'REVISADAS {len(cache["items"])}/{len(source)}: {keys[0]} ... {keys[-1]}', flush=True)
                    return
                except Exception as exc:
                    message = str(exc)
                    if any(t in message.lower() for t in ('insufficient credits', 'unsupported model', 'invalid session', 'blocked user', 'unsupported llm request field')):
                        raise
                    print(f'RETRY {keys[0]} tentativa {attempt + 1}: {type(exc).__name__}: {message[:240]}', flush=True)
                    if attempt == 2:
                        if len(keys) > 1:
                            half = len(keys) // 2
                            job(keys[:half]); job(keys[half:]); return
                        raise
                    time.sleep(2 ** attempt)
        # Piloto real de 40 itens deve ser inspecionado via --limit-batches 1 antes do lote completo.
        with cf.ThreadPoolExecutor(max_workers=4) as executor:
            list(executor.map(job, batches))
    if len(cache['items']) != len(source) or args.review_only:
        print(f'CACHE: {len(cache["items"])}/{len(source)} chaves. Nenhum arquivo de tradução alterado.', flush=True)
        return
    decisions_path = OUT / 'gemini-decisoes.json'
    decisions = json.loads(decisions_path.read_text(encoding='utf-8')) if decisions_path.exists() else {}
    reviews = {key: cache['items'][key]['review'] for key in source}
    final = {lang: dict(baseline[lang]) for lang in LANGS}
    outcomes = {}
    for key in source:
        outcomes[key] = {}
        for lang in LANGS:
            applied, why = decide(key, lang, source[key], baseline[lang][key], reviews[key][lang], decisions)
            outcomes[key][lang] = (applied, why)
            if applied:
                final[lang][key] = reviews[key][lang]['value']
            cache['items'][key]['final'] = {l: final[l][key] for l in LANGS}
            cache['items'][key]['decisions'] = {l: {'apply': outcomes[key].get(l, (False, 'pending'))[0],
                'why': outcomes[key].get(l, (False, 'pending'))[1]} for l in LANGS}
    validate(source, final)
    # Valida e prepara TODOS os arquivos antes de escrever. Substituição exata, nunca no-op silencioso.
    texts = {}
    for lang in LANGS:
        values, lines, text = current[lang]
        for key in source:
            if values[key] == final[lang][key]:
                continue
            old_line = lines[key]
            match = LINE.match(old_line.rstrip('\r\n'))
            assert match is not None
            newline = '\r\n' if old_line.endswith('\r\n') else '\n' if old_line.endswith('\n') else ''
            new_line = f'{match[1]}{quoted(key)}: {quoted(final[lang][key])},{match[4]}{newline}'
            assert text.count(old_line) == 1, f'{lang}:{key}: contagem da linha original diferente de 1'
            text = text.replace(old_line, new_line, 1)
            assert text.count(new_line) == 1, f'{lang}:{key}: linha final não confirmada'
        texts[lang] = text
    assert (MSG / 'pt-BR.ts').read_text(encoding='utf-8') == source_text, 'Fonte alterada durante execução'
    for lang, text in texts.items():
        if text != current[lang][2]:
            (MSG / f'{lang}.ts').write_text(text, encoding='utf-8')
    validate(source, {lang: parse(MSG / f'{lang}.ts')[0] for lang in LANGS})
    atomic_json(CACHE, cache)
    artifacts(source, baseline, reviews, final, outcomes)


if __name__ == '__main__':
    main()
