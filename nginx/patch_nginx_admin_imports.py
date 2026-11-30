#!/usr/bin/env python3
"""Patch local/release only. Does not connect to production or reload Nginx."""
import argparse
from pathlib import Path

COUNTRIES = 'br|mx|ar|co|cl|pe|ec|es|pt|us|ca|au'
OLD_LOCATION = f'    location ~ "^/(?<jobs_import_cc>{COUNTRIES})/api/admin/importacoes/preview$" {{'
NEW_LOCATION = f'    location ~ "^/(?<jobs_import_cc>{COUNTRIES})/api/admin/importacoes/(?<jobs_import_step>preview|plan|confirm)$" {{'
OLD_PROXY = '        proxy_pass http://127.0.0.1:5000/api/admin/importacoes/preview$is_args$args;'
NEW_PROXY = '        proxy_pass http://127.0.0.1:5000/api/admin/importacoes/$jobs_import_step$is_args$args;'
ANCHOR = '    # JOBS_RESUME_COUNTRY_ROUTES_BEGIN\n'
ADMIN_BLOCK = f'''    # JOBS_REGIONAL_ADMIN_SHELL_BEGIN
    # Explicit Admin shell only; API still requires an authorized country-bound session.
    # No public regional fallback and no activation of any country.
    location ~ "^/({COUNTRIES})/admin(?:/.*)?$" {{
        try_files /index.html =404;
        add_header X-Robots-Tag "noindex, nofollow" always;
        add_header Cache-Control "no-store" always;
    }}
    # JOBS_REGIONAL_ADMIN_SHELL_END
'''


def patch(source):
    legacy = source.find('    server_name jobs.portalerp.com.br;')
    if legacy < 0:
        raise ValueError('Host legado ausente; configuração inesperada.')
    before_legacy, legacy_tail = source[:legacy], source[legacy:]
    if NEW_LOCATION in before_legacy:
        if before_legacy.count(NEW_LOCATION) != 1 or before_legacy.count(NEW_PROXY) != 1 or ADMIN_BLOCK not in before_legacy:
            raise ValueError('Patch parcial ou inesperado; não sobrescrever.')
        return source
    for fragment in (OLD_LOCATION, OLD_PROXY, ANCHOR):
        if before_legacy.count(fragment) != 1:
            raise ValueError(f'Âncora não única/ausente: {fragment}')
    if 'JOBS_REGIONAL_ADMIN_SHELL_' in before_legacy or 'jobs_import_step' in before_legacy:
        raise ValueError('Configuração parcialmente alterada; abortar.')
    result = before_legacy.replace(OLD_LOCATION, NEW_LOCATION).replace(OLD_PROXY, NEW_PROXY).replace(ANCHOR, ADMIN_BLOCK + ANCHOR)
    return result + legacy_tail


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    if args.apply and args.output:
        parser.error('Escolha --output ou --apply.')
    source = args.source.read_text()
    result = patch(source)
    if args.apply:
        args.source.write_text(result)
    elif args.output:
        args.output.write_text(result)
    else:
        print(result, end='')


if __name__ == '__main__':
    main()
