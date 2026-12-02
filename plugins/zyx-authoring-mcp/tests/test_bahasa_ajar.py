import json
from pathlib import Path
import re
import subprocess
import sys
import unittest


LINTER = (
    Path(__file__).resolve().parents[1]
    / "skills/bahasa-ajar/scripts/lint_bahasa_ajar.py"
)


class BahasaAjarTests(unittest.TestCase):
    def lint(self, text, *options, expected_code=0):
        result = subprocess.run(
            [sys.executable, str(LINTER), "--stdin", *options],
            input=text,
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(result.returncode, expected_code, result.stdout + result.stderr)
        return json.loads(result.stdout)

    def test_natural_location_questions_pass(self):
        samples = (
            "Di mana titik yang sesuai?",
            "Dari titik A, di mana kita mulai mengukur?",
            "Tahukah kamu di mana garis itu memotong sumbu?",
            "Kita punya dua titik. Di mana garis memotong sumbu?",
            "Kalau kita geser garisnya, di mana titik potong yang baru?",
            "Jadi, di mana titik potong yang baru?",
            "Jadi, menurut kamu, di mana kedua garis berpotongan?",
            "Titik potongnya ada di mana?",
            "Coba tentukan di mana garis memotong sumbu.",
            "Kita bisa menentukan di mana garis memotong sumbu.",
            "Periksa pertanyaan ini: “Di mana letak titik potongnya?”",
        )
        for sample in samples:
            with self.subTest(sample=sample):
                self.assertEqual(self.lint(sample)["p0_issues"], [])

    def test_relative_use_and_spelling_still_fail(self):
        for sentence in (
            "Ada dua interval di mana tandanya sama.",
            "Kita melihat daerah di mana kurva itu naik.",
            "Pada grafik, apa nama interval, di mana gradiennya tetap?",
            "Grafik ini punya satu interval, di mana gradiennya tetap.",
            "Grafik di mana gradiennya tetap bisa dipakai?",
            "Dimana titik yang sesuai?",
        ):
            with self.subTest(sentence=sentence):
                report = self.lint(sentence, expected_code=1)
                self.assertEqual(report["p0_issues"][0]["rule_id"], "ID.LEXICON.NO_PLEONASM")

    def test_documented_filter_lints_nested_prose(self):
        skill = (LINTER.parents[1] / "SKILL.md").read_text(encoding="utf-8")
        recipe = re.search(r"jq -er --arg section tanda-fungsi '(.+?)' draft\.json", skill, re.DOTALL)
        self.assertIsNotNone(recipe)

        relation_meaning = "Cari interval di mana gradiennya tetap."
        relation_conditions = "Pilih daerah di mana garisnya naik."
        symbol_meaning = "Ukur jarak dari titik di mana garis memotong sumbu."
        symbol_conditions = "Lihat bagian di mana nilai x positif."
        step_conditions = "Gunakan interval di mana penyebutnya positif."
        worked_example = {
            "kind": "worked_example",
            "problemMarkdown": "Tentukan gradien garis.",
            "steps": [{
                "operationMarkdown": "Pilih dua titik.",
                "reasonMarkdown": "Kedua titik cukup untuk menghitung gradien.",
                "conditionsMarkdown": step_conditions,
                "parts": [{
                    "kind": "math_unit",
                    "meaningMarkdown": "Rumus ini membandingkan dua perubahan.",
                    "relations": [{
                        "latex": "m = a / b",
                        "meaningMarkdown": relation_meaning,
                        "conditionsMarkdown": relation_conditions,
                    }],
                    "symbolDefinitions": [{
                        "latex": "a",
                        "meaningMarkdown": symbol_meaning,
                        "conditionsMarkdown": symbol_conditions,
                    }],
                }],
            }],
            "verificationMarkdown": "Cocokkan gradien dengan arah garis.",
        }
        draft = {"products": [{
            "productType": "article",
            "sections": [{"id": "tanda-fungsi", "blocks": [{"parts": [worked_example]}]}],
        }]}
        extracted = subprocess.run(
            ["jq", "-er", "--arg", "section", "tanda-fungsi", recipe.group(1)],
            input=json.dumps(draft),
            text=True,
            capture_output=True,
            check=True,
        ).stdout
        report = self.lint(extracted, "--scope", "prose", expected_code=1)
        self.assertCountEqual(
            [(issue["rule_id"], issue["excerpt"]) for issue in report["p0_issues"]],
            [("ID.LEXICON.NO_PLEONASM", sentence) for sentence in (
                relation_meaning, relation_conditions, symbol_meaning, symbol_conditions, step_conditions,
            )],
        )

    def test_prose_scope_keeps_narrative_around_dense_structures(self):
        long_cell = " ".join(["panjang"] * 70)
        markdown = f"""# Tabel dan rumus

Coba kita cari titik potongnya.

Kasus | Catatan
----- | :-----
Awal | {long_cell}

| Kasus | Catatan |
| --- | --- |
| Akhir | {long_cell} |

$$
{long_cell}
$$

Di mana titik yang sesuai?
"""
        report = self.lint(markdown, "--scope", "prose")
        self.assertEqual(report["metrics"]["paragraphs"], 2)
        self.assertEqual(report["metrics"]["words"], 10)
        self.assertEqual(report["p1_warnings"], [])
        self.assertGreater(self.lint(markdown)["p1_warning_count"], 0)

    def test_prose_scope_keeps_prose_warnings_and_document_dash_check(self):
        markdown = "Kasus | Nilai\n--- | ---\nAwal | 1\u20132\n\n" + "kata " * 66
        report = self.lint(markdown, "--scope", "prose", expected_code=1)
        self.assertEqual(report["p0_issues"][0]["rule_id"], "STYLE.PUNCT.NO_LONG_DASHES")
        self.assertIn(
            "ID.PARAGRAPH.FOCUSED_LENGTH",
            [warning["rule_id"] for warning in report["p1_warnings"]],
        )
