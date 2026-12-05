"""Tests for scripts/ci/check-docs-index.py on synthetic directory trees."""
import sys
import tempfile
import unittest
from pathlib import Path

import importlib.util

SCRIPT = Path(__file__).resolve().parents[2] / 'scripts' / 'ci' / 'check-docs-index.py'
_spec = importlib.util.spec_from_file_location('check_docs_index', SCRIPT)
docs_index = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(docs_index)


class DocsIndexTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / 'docs').mkdir(parents=True)
        (self.root / 'plans').mkdir(parents=True)
        self.docs = docs_index
        self._orig_root = self.docs.ROOT
        self._orig_index = self.docs.INDEX
        self.docs.ROOT = self.root
        self.docs.INDEX = self.root / 'docs' / 'README.md'

    def tearDown(self):
        self.docs.ROOT = self._orig_root
        self.docs.INDEX = self._orig_index
        self.temp.cleanup()

    def write_index(self, text):
        (self.root / 'docs' / 'README.md').write_text(text)

    def test_simple_links_resolve(self):
        (self.root / 'docs' / 'a.md').write_text('# a')
        (self.root / 'plans' / 'b.md').write_text('# b')
        self.write_index('[a](a.md) and [b](../plans/b.md)')
        self.assertEqual(self.docs.main(), 0)

    def test_missing_file_link_reported_broken(self):
        self.write_index('[x](nonexistent.md)')
        self.assertEqual(self.docs.main(), 1)

    def test_escaping_link_reported_broken_without_traceback(self):
        self.write_index('[x](../../outside.md)')
        self.assertEqual(self.docs.main(), 1)  # no IndexError, graceful drift report

    def test_link_title_parsed(self):
        (self.root / 'docs' / 'a.md').write_text('# a')
        self.write_index('[a](a.md "A title")')
        self.assertEqual(self.docs.main(), 0)

    def test_query_string_parsed(self):
        (self.root / 'docs' / 'a.md').write_text('# a')
        self.write_index('[a](a.md?x=1#section)')
        self.assertEqual(self.docs.main(), 0)

    def test_percent_encoded_target_parsed(self):
        (self.root / 'docs' / 'my file.md').write_text('# x')
        self.write_index('[a](my%20file.md)')
        self.assertEqual(self.docs.main(), 0)

    def test_root_absolute_target_parsed(self):
        (self.root / 'docs' / 'a.md').write_text('# a')
        self.write_index('[a](/docs/a.md)')
        self.assertEqual(self.docs.main(), 0)

    def test_reference_style_definition_parsed(self):
        (self.root / 'docs' / 'a.md').write_text('# a')
        self.write_index('[a][ref]\n\n[ref]: a.md "Title"')
        self.assertEqual(self.docs.main(), 0)

    def test_fenced_code_links_ignored(self):
        # Only a link inside a fenced block: nothing real linked, no broken added.
        self.write_index('```\n[x](nonexistent.md)\n```\n\nNo real links here.')
        linked, broken = self.docs.linked_files()
        self.assertEqual(broken, set())
        self.assertEqual(linked, set())

    def test_fenced_only_link_does_not_count_as_link(self):
        (self.root / 'docs' / 'a.md').write_text('# a')
        self.write_index('```\n[x](nonexistent.md)\n```\n\nNo real links here.')
        # a.md not really linked -> missing; fenced broken link not reported
        self.assertEqual(self.docs.main(), 1)


if __name__ == '__main__':
    unittest.main()
