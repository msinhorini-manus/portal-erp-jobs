#!/usr/bin/env python3
"""Gera rascunhos de tradução (GPT-5) a partir de src/i18n/messages/pt-BR.ts.
Escreve pt-PT.ts, es.ts, en.ts e a planilha de revisão nativa (CSV UTF-8).
Só traduz chaves ausentes ou, com --all, todas. Tudo gerado é PROVISÓRIO até revisão nativa."""
import ast, csv, json, os, re, sys, concurrent.futures as cf
from openai import OpenAI
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MSG = ROOT + '/src/i18n/messages'
MODEL = os.environ.get('I18N_MODEL', 'gpt-5')
LANGS = {
  'pt-PT': ('pt-PT.ts', 'ptPT', 'Portuguese from Portugal (pt-PT, European spelling and vocabulary: "currículo" is "CV", "candidatura", "emprego", use "tu/você" avoided in favour of impersonal or "o utilizador"; "utilizador", "ecrã", "telemóvel")'),
  'es': ('es.ts', 'es', 'neutral Latin American Spanish usable in Mexico, Argentina, Chile and Colombia (no voseo, no regional slang; use "usted"-neutral/imperative infinitive style; "currículum" or "CV", "vacante", "empleo")'),
  'en': ('en.ts', 'en', 'American English (en-US)'),
}
def load():
    out = {}
    for line in open(MSG + '/pt-BR.ts', encoding='utf8'):
        m = re.match(r"\s*'([\w.]+)':\s*(.+?),\s*$", line)
        if m: out[m.group(1)] = ast.literal_eval(m.group(2))
    return out
def existing(fname):
    p = MSG + '/' + fname
    out = {}
    if os.path.exists(p):
        for line in open(p, encoding='utf8'):
            m = re.match(r"\s*'([\w.]+)':\s*(.+?),\s*$", line)
            if m: out[m.group(1)] = ast.literal_eval(m.group(2))
    return out
def translate(client, src, desc, batch):
    sys_p = ("You translate UI strings of a B2B tech job board (Jobs by Portal ERP: ERP/software careers) from Brazilian Portuguese into " + desc + ". "
             "Rules: keep brand names (Portal ERP, Portal ERP Pro, SoftHub, ERP Summit, Jobs by Portal ERP, SAP, Protheus, Oracle) untouched; keep {placeholders} and punctuation/HTML exactly; "
             "keep the same tone (professional, concise); keys ending in .keywords use '|' as separator and must keep it; do not add explanations. "
             "Return ONLY a JSON object mapping each key to its translation.")
    r = client.chat.completions.create(model=MODEL, messages=[{'role': 'system', 'content': sys_p}, {'role': 'user', 'content': json.dumps(batch, ensure_ascii=False)}],
                                       response_format={'type': 'json_object'}, max_completion_tokens=4000, extra_body={'reasoning': {'effort': 'low'}})
    content = r.choices[0].message.content
    if not content: raise RuntimeError('resposta vazia: %s' % r.choices[0].finish_reason)
    d = json.loads(content)
    missing = [k for k in batch if k not in d or not isinstance(d[k], str) or not d[k].strip()]
    if missing: raise RuntimeError('faltaram chaves: %s' % missing[:5])
    for k, v in batch.items():
        for ph in re.findall(r'\{\w+\}', v):
            if ph not in d[k]: raise RuntimeError('placeholder perdido em %s' % k)
    return {k: d[k] for k in batch}
def esc(s): return "'" + s.replace('\\', '\\\\').replace("'", "\\'") + "'"
def main():
    allmode = '--all' in sys.argv
    src = load(); client = OpenAI()
    results = {}
    def job(code):
        fname, var, desc = LANGS[code]
        cur = {} if allmode else existing(fname)
        todo = {k: v for k, v in src.items() if k not in cur}
        done = dict(cur)
        keys = list(todo)
        for i in range(0, len(keys), 25):
            chunk = {k: todo[k] for k in keys[i:i + 25]}
            for attempt in range(3):
                try: done.update(translate(client, src, desc, chunk)); break
                except Exception as e:
                    if attempt == 2: raise
        return code, done
    with cf.ThreadPoolExecutor(3) as ex:
        for code, done in ex.map(job, LANGS): results[code] = done
    for code, done in results.items():
        fname, var, _ = LANGS[code]
        body = ''.join("  %s: %s,\n" % (esc(k), esc(done[k])) for k in src if k in done)
        open(MSG + '/' + fname, 'w', encoding='utf8').write(
            "// RASCUNHO gerado por GPT-5 — provisório até revisão nativa (%s).\nimport type { Messages } from './pt-BR'\nexport const %s: Partial<Messages> = {\n%s}\n" % (code, var, body))
    os.makedirs(ROOT + '/i18n-review', exist_ok=True)
    with open(ROOT + '/i18n-review/traducoes-revisao.csv', 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f); w.writerow(['chave', 'pt-BR (original)', 'pt-PT (rascunho)', 'es (rascunho)', 'en (rascunho)', 'pt-PT (revisado)', 'es (revisado)', 'en (revisado)', 'observação'])
        for k, v in src.items(): w.writerow([k, v, results['pt-PT'].get(k, ''), results['es'].get(k, ''), results['en'].get(k, ''), '', '', '', ''])
    print('ok', len(src), 'chaves')
main()
