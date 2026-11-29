#!/usr/bin/env python3
"""Testes isolados do revisor: não chama LLM nem altera traduções."""
import ast
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
path = Path(__file__).with_name('i18n-review-gemini.py')
spec = importlib.util.spec_from_file_location('i18n_review', path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def suggestion(value, category='mistranslation', substantive=True, clearly_better=True):
    return {'value': value, 'category': category, 'reason': 'Motivo de teste',
            'substantive': substantive, 'clearly_better': clearly_better}


class ReviewTests(unittest.TestCase):
    def decide(self, source, old, value, **kwargs):
        return module.decide('key', 'en', source, old, suggestion(value, **kwargs), {})

    def test_escaping_round_trip(self):
        value = "It's a \\path\nwith\ttabs and ç"
        self.assertEqual(ast.literal_eval(module.quoted(value)), value)

    def test_placeholder_names(self):
        self.assertFalse(self.decide('Página {page}', 'Page {page}', 'Page {pages}')[0])

    def test_placeholder_occurrences(self):
        self.assertFalse(self.decide('{n} / {n}', '{n} / {n}', '{n}')[0])

    def test_brand_variant_unchanged(self):
        self.assertFalse(self.decide('Portal ERP Jobs', 'Portal ERP Jobs', 'Jobs by Portal ERP')[0])

    def test_url_unchanged(self):
        self.assertFalse(self.decide('https://example.com', 'https://example.com', 'https://example.org')[0])

    def test_empty(self):
        self.assertFalse(self.decide('Salvar', 'Save', '')[0])

    def test_fragment_space(self):
        self.assertFalse(self.decide(' em ', ' in ', 'within')[0])

    def test_trivial_naturalness(self):
        self.assertFalse(self.decide('Vagas', 'Jobs', 'jobs', category='unnatural')[0])

    def test_optional_synonym(self):
        self.assertFalse(self.decide('Vagas', 'Jobs', 'Openings', category='unnatural', substantive=False)[0])

    def test_substantive_naturalness(self):
        self.assertTrue(self.decide('Papel', 'Paper', 'Role', category='unnatural')[0])

    def test_manual_veto(self):
        self.assertFalse(module.decide('key', 'en', 'Salvar', 'Save', suggestion('Store'),
            {'en:key': {'apply': False, 'why': 'Preferência pessoal'}})[0])

    def test_json_fence(self):
        self.assertEqual(module.json_object('```json\n{"k": "ok"}\n```'), {'k': 'ok'})

    def test_parse_and_duplicate_detection(self):
        with tempfile.TemporaryDirectory(dir=module.OUT) as directory:
            file = Path(directory) / 'test.ts'
            file.write_text("export const m = {\n  'key': 'It\\'s good',\n} as const\n")
            self.assertEqual(module.parse(file)[0], {'key': "It's good"})
            file.write_text("  'key': 'one',\n  'key': 'two',\n")
            with self.assertRaises(AssertionError):
                module.parse(file)


if __name__ == '__main__':
    unittest.main(verbosity=2)
