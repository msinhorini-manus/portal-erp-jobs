#!/usr/bin/env python3
"""Insere chaves novas: uso `i18n-add-keys.py arquivo_com_K.py`.
O arquivo define K = {chave: (texto_pt_BR, texto_es_ou_None)}.
pt-BR é a fonte; es recebe só os textos já existentes (manuais). O resto vem de i18n-draft.py."""
import re, sys, runpy, fcntl
_lock = open('/tmp/i18n-keys.lock', 'w'); fcntl.flock(_lock, fcntl.LOCK_EX)
K = runpy.run_path(sys.argv[1])['K']
D = 'src/i18n/messages/'
def q(v): return "'" + v.replace('\\', '\\\\').replace("'", "\\'") + "'"
def add(fn, items, tail):
    s = open(D + fn).read()
    have = set(re.findall(r"^\s*'([^']+)':", s, re.M))
    new = [(k, v) for k, v in items if k not in have]
    if not new: return 0
    block = ''.join(f"  {q(k)}: {q(v)},\n" for k, v in new)
    i = s.rindex(tail)
    s = s[:i] + block + s[i:]
    open(D + fn, 'w').write(s)
    return len(new)
print('pt-BR', add('pt-BR.ts', [(k, v[0]) for k, v in K.items()], '} as const'))
print('es', add('es.ts', [(k, v[1]) for k, v in K.items() if v[1]], '}'))
