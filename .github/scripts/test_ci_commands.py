"""Verify selection and argv handling without running package managers or compilers."""
import json
import os
import re
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class CheckCommandsTest(unittest.TestCase):
    def run_plan(self, extra_args=(), files=None, **overrides):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            bin_dir = root / 'bin'
            bin_dir.mkdir()
            argv_dir = root / 'argv_logs'
            argv_dir.mkdir()
            logger = '#!/usr/bin/env python3\nimport json,os,sys,time,uuid\np=os.path.join(os.environ["ARGV_DIR"],f"{time.time_ns():020d}-{os.getpid()}-{uuid.uuid4().hex}.json")\nopen(p,"w").write(json.dumps(sys.argv))\n'
            for command in ['bun', 'node']:
                file = bin_dir / command
                file.write_text(logger)
                file.chmod(0o755)
                if os.name == 'nt':
                    py_script = bin_dir / f'{command}_shim.py'
                    py_script.write_text(logger)
                    cmd_shim = bin_dir / f'{command}.cmd'
                    cmd_shim.write_text(f'@"{sys.executable}" "{py_script}" %*\r\n')
            for rel_path, content in (files or {}).items():
                target = root / rel_path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(content)
            plan = dict.fromkeys(['lint_all', 'typecheck', 'test_typecheck', 'structured_typecheck', 'i18n', 'python_worker'], False)
            plan.update({key: [] for key in ['lint_files', 'tests', 'compiler_tests', 'worker_projects']})
            plan.update(overrides)
            (root / 'plan.json').write_text(json.dumps(plan))
            env = {**os.environ, 'PATH': str(bin_dir) + os.pathsep + os.environ['PATH'], 'ARGV_DIR': str(argv_dir)}
            result = subprocess.run([sys.executable, str(ROOT / 'scripts/ci/check.py'), 'plan.json', *extra_args], cwd=root, env=env, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            lines = [entry.read_text() for entry in sorted(argv_dir.glob('*.json'))]
            combined = root / '.cache/typecheck/combined.json'
            selected = root / '.cache/typecheck/tests-selected.json'
            config = combined if combined.exists() else selected
            return [json.loads(line)[1:] for line in lines], json.loads(config.read_text()) if config.exists() else None

    def test_empty_plan_runs_nothing(self):
        self.assertEqual(self.run_plan()[0], [])

    def test_changed_file_is_literal_argument(self):
        name = 'components/a b;$(touch injected).tsx'
        commands, _ = self.run_plan(lint_files=[name])
        self.assertEqual(len(commands), 1)
        self.assertEqual(commands[0][-2:], ['--', name])

    def test_typegen_precedes_combined_compiler_check(self):
        commands, config = self.run_plan(typecheck=True, test_typecheck=True, compiler_tests=['tests/a.test.ts'])
        self.assertEqual(commands[0], ['run', 'typegen'])
        self.assertEqual(
            commands[1:],
            [['check', '-p', str(Path('.cache/typecheck/combined.json'))]],
        )
        self.assertTrue(config['files'][0].replace('\\', '/').endswith('/tests/a.test.ts'))
        self.assertEqual(config['extends'], '../../tsconfig.json')
        self.assertIn('../../**/*.ts', config['include'])
        self.assertIn('../../tests', config['exclude'])

    def test_test_only_typecheck_uses_tests_selected_config(self):
        commands, config = self.run_plan(typecheck=False, test_typecheck=True, compiler_tests=['tests/a.test.ts'])
        self.assertEqual(commands[0], ['run', 'typegen'])
        self.assertEqual(
            commands[1:],
            [['check', '-p', str(Path('.cache/typecheck/tests-selected.json'))]],
        )
        self.assertTrue(config['include'][0].replace('\\', '/').endswith('/tests/a.test.ts'))
        self.assertEqual(config['extends'], '../../tsconfig.test.json')

    def test_structured_config_runs_typegen_then_its_compiler_only(self):
        commands, _ = self.run_plan(structured_typecheck=True)
        self.assertEqual(commands, [['run', 'typegen'], ['run', 'typecheck:structured-articles']])

    def test_structured_typecheck_skipped_when_full_typecheck_runs(self):
        commands, _ = self.run_plan(typecheck=True, structured_typecheck=True)
        self.assertEqual(commands, [['run', 'typegen'], ['run', 'typecheck']])

    def test_contracts_batch_into_one_runner_invocation(self):
        commands, _ = self.run_plan(tests=['tests/contracts/a.test.ts', 'tests/contracts/db.test.ts'])
        self.assertEqual(commands, [['scripts/test-contracts.ts', 'tests/contracts/a.test.ts', 'tests/contracts/db.test.ts']])

    def test_mixed_contract_and_other_tests_unify_into_one_runner(self):
        files = {
            'tests/contracts/a.test.ts': 'export const a = 1;\n',
            'tests/contracts/db.test.ts': 'import { createPostgresTestDb } from "@/tests/helpers/postgres";\n',
            'tests/unit/pure.test.ts': 'export const b = 2;\n',
            'tests/unit/mocked.test.ts': 'import { mock } from "bun:test"; mock.module("x", () => ({}));\n',
        }
        commands, _ = self.run_plan(files=files, tests=list(files))
        self.assertEqual(len(commands), 1)
        command = commands[0]
        self.assertEqual(command[0], 'scripts/test-contracts.ts')
        self.assertIn('--other', command)
        separator = command.index('--other')
        self.assertGreater(separator, 1)
        self.assertCountEqual(
            command[1:separator],
            ['tests/contracts/a.test.ts', 'tests/contracts/db.test.ts'],
        )
        self.assertCountEqual(
            command[separator + 1:],
            ['tests/unit/pure.test.ts', 'tests/unit/mocked.test.ts'],
        )

    def test_bun_test_files_isolate_stateful_and_batch_stateless(self):
        # Missing/unreadable files fail closed into isolated processes.
        commands, _ = self.run_plan(tests=['tests/a.test.ts', 'tests/b.test.ts'])
        self.assertCountEqual(
            commands,
            [['test', '--timeout', '60000', 'tests/a.test.ts'], ['test', '--timeout', '60000', 'tests/b.test.ts']],
        )
        # Stateless unit tests (including read-only process.env reads) batch together;
        # mock.module and env-mutating tests stay isolated.
        files = {
            'tests/unit/pure-a.test.ts': 'export const a = process.env.CI ?? "1";\n',
            'tests/unit/pure-b.test.ts': 'export const b = 2;\n',
            'tests/unit/mocked.test.ts': 'import { mock } from "bun:test"; mock.module("x", () => ({}));\n',
            'tests/unit/env-mut.test.ts': 'process.env.TEST_FLAG = "1";\n',
            'tests/unit/env-compound.test.ts': 'process.env.SKIP_ENV_VALIDATION ??= "1";\n',
            'tests/unit/global-assign.test.ts': 'Object.assign(globalThis, { window: {} });\n',
            'tests/unit/global-cast.test.ts': '(globalThis as any).window = {};\n',
            'tests/unit/global-delete-cast.test.ts': 'delete (globalThis as any).localStorage;\n',
        }
        mixed, _ = self.run_plan(files=files, tests=list(files))
        self.assertCountEqual(
            mixed,
            [
                ['test', '--timeout', '60000', 'tests/unit/mocked.test.ts'],
                ['test', '--timeout', '60000', 'tests/unit/env-mut.test.ts'],
                ['test', '--timeout', '60000', 'tests/unit/env-compound.test.ts'],
                ['test', '--timeout', '60000', 'tests/unit/global-assign.test.ts'],
                ['test', '--timeout', '60000', 'tests/unit/global-cast.test.ts'],
                ['test', '--timeout', '60000', 'tests/unit/global-delete-cast.test.ts'],
                ['test', '--timeout', '60000', 'tests/unit/pure-a.test.ts', 'tests/unit/pure-b.test.ts'],
            ],
        )

    def _i18n_plan(self, changed, files=None):
        plan = dict.fromkeys(['lint_all', 'typecheck', 'test_typecheck', 'structured_typecheck', 'python_worker'], False)
        plan.update({key: [] for key in ['lint_files', 'tests', 'compiler_tests', 'worker_projects']})
        plan['i18n'] = True
        plan['changed'] = changed
        return plan

    def test_i18n_scoped_argv_is_literal_for_changed_sources(self):
        name = 'components/a b;$(touch injected).tsx'
        commands, _ = self.run_plan(files={name: 'export const x = 1;\n'}, **self._i18n_plan([name]))
        self.assertEqual(commands, [['scripts/check-i18n-catalogs.ts', name]])

    def test_i18n_changed_catalog_forces_full_check(self):
        name = 'components/a.ts'
        commands, _ = self.run_plan(files={name: 'export const x = 1;\n'},
                                    **self._i18n_plan(['messages/en/student.json', name]))
        self.assertEqual(commands, [['run', 'i18n:check']])

    def test_i18n_changed_copy_baseline_forces_full_check(self):
        name = 'components/a.ts'
        commands, _ = self.run_plan(files={name: 'export const x = 1;\n'},
                                    **self._i18n_plan(['plans/bilingual-copy-baseline.json', name]))
        self.assertEqual(commands, [['run', 'i18n:check']])

    def test_i18n_shell_html_change_forces_full_check(self):
        # Blocker regression: a regenerated native shell is scanned by the
        # copy audit but is not in the scoped argv set; a plain .ts change
        # alongside it must not downgrade to scoped mode.
        name = 'components/a.ts'
        commands, _ = self.run_plan(
            files={name: 'export const x = 1;\n'},
            **self._i18n_plan(['apps/desktop/dist/index.html', name]),
        )
        self.assertEqual(commands, [['run', 'i18n:check']])
        commands, _ = self.run_plan(
            files={name: 'export const x = 1;\n'},
            **self._i18n_plan(['apps/mobile/www/index.html', name]),
        )
        self.assertEqual(commands, [['run', 'i18n:check']])

    def test_i18n_deleted_code_forces_full_check(self):
        # A deleted code file is an i18n trigger but cannot be scoped.
        commands, _ = self.run_plan(
            files={'components/present.ts': 'export const x = 1;\n'},
            **self._i18n_plan(['components/deleted.ts', 'components/present.ts']),
        )
        self.assertEqual(commands, [['run', 'i18n:check']])

    def test_i18n_without_changed_key_forces_full_check(self):
        commands, _ = self.run_plan(files={'components/a.ts': 'export const x = 1;\n'}, **self._i18n_plan([]))
        self.assertEqual(commands, [['run', 'i18n:check']])

    def test_static_mode_skips_tests_and_tests_mode_skips_static(self):
        static_cmds, _ = self.run_plan(('--mode', 'static'), lint_all=True, tests=['tests/a.test.ts'])
        self.assertEqual(static_cmds, [['run', 'lint']])
        test_cmds, _ = self.run_plan(('--mode', 'tests', '--shard', '0', '--shards', '1'), lint_all=True, typecheck=True, tests=['tests/a.test.ts'])
        self.assertEqual(test_cmds, [['test', '--timeout', '60000', 'tests/a.test.ts']])

    def test_shards_partition_all_tests_and_put_heaviest_first(self):
        files = {
            'tests/contracts/light.test.ts': 'export const a = 1;\n',
            'tests/contracts/heavy-pg.test.ts': 'import { createPostgresTestDb } from "@/tests/helpers/postgres";\n',
            'tests/contracts/heavy-browser.test.ts': 'import { chromium } from "playwright";\n',
            'tests/unit/small.test.ts': 'export const b = 1;\n',
            'tests/discussions/heavy-series.test.cjs': 'generate_series(1, 10000)\n',
        }
        all_tests = list(files)
        seen = []
        for shard in range(2):
            cmds, _ = self.run_plan(
                ('--mode', 'tests', '--shard', str(shard), '--shards', '2'),
                files=files,
                tests=all_tests,
            )
            for cmd in cmds:
                if cmd[0] == 'scripts/test-contracts.ts':
                    # A mixed shard is one unified invocation; the separator
                    # itself is not a test, files sit on both sides of it.
                    seen.extend(arg for arg in cmd[1:] if arg != '--other')
                elif cmd[0] == 'test':
                    seen.extend(cmd[3:])
        self.assertCountEqual(seen, all_tests)
        # Single-shard order puts heavy contract tests before light ones.
        single, _ = self.run_plan(('--mode', 'tests'), files=files, tests=all_tests)
        contracts_order = next(cmd[1:] for cmd in single if cmd[0] == 'scripts/test-contracts.ts')
        if '--other' in contracts_order:
            contracts_order = contracts_order[:contracts_order.index('--other')]
        self.assertEqual(contracts_order[-1], 'tests/contracts/light.test.ts')


class GateTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import textwrap
        text = (ROOT / '.github/workflows/ci.yml').read_text().split('  gate:\n', 1)[1]
        cls.script = textwrap.dedent(text.split("python3 - <<'PY'\n", 1)[1].split('\n          PY', 1)[0])

    def gate(self, results, outputs=None, event='pull_request'):
        jobs = {key: {'result': value} for key, value in results.items()}
        jobs.setdefault('impact', {'result': 'success'})['outputs'] = outputs or {}
        return subprocess.run(['python3', '-c', self.script], env={**os.environ, 'RESULTS': json.dumps(jobs), 'EVENT_NAME': event}, capture_output=True, text=True).returncode

    def test_unselected_jobs_may_skip(self):
        self.assertEqual(self.gate({'static': 'skipped', 'tests': 'skipped'}), 0)

    def test_selected_job_cannot_skip(self):
        self.assertNotEqual(self.gate({'static': 'skipped', 'tests': 'success'}, {'static': 'true', 'has_tests': 'true'}), 0)
        self.assertNotEqual(self.gate({'static': 'success', 'tests': 'skipped'}, {'static': 'true', 'has_tests': 'true'}), 0)

    def test_selected_success_passes(self):
        self.assertEqual(self.gate({'static': 'success', 'tests': 'success'}, {'static': 'true', 'has_tests': 'true'}), 0)

    def test_planner_failure_blocks(self):
        self.assertNotEqual(self.gate({'impact': 'failure'}), 0)

    def test_cancelled_check_blocks(self):
        self.assertNotEqual(self.gate({'static': 'cancelled'}), 0)
        self.assertNotEqual(self.gate({'tests': 'cancelled'}), 0)

    def test_selected_pr_worker_cannot_skip(self):
        self.assertNotEqual(self.gate({'worker-check': 'skipped'}, {'worker': 'true'}), 0)

    def test_push_worker_is_checked_by_deployment(self):
        self.assertEqual(self.gate({'worker-check': 'skipped'}, {'worker': 'true'}, 'push'), 0)

    def test_selected_ci_contracts_cannot_skip(self):
        self.assertNotEqual(self.gate({'ci-contracts': 'skipped'}, {'ci': 'true'}), 0)
        self.assertEqual(self.gate({'ci-contracts': 'success'}, {'ci': 'true'}), 0)

    def test_selected_pr_cloud_run_cannot_skip(self):
        self.assertNotEqual(self.gate({'cloud-run-check': 'skipped'}, {'cloud_run': 'true'}), 0)

    def test_push_cloud_run_is_checked_by_candidate_workflow(self):
        self.assertEqual(self.gate({'cloud-run-check': 'skipped'}, {'cloud_run': 'true'}, 'push'), 0)



class DeploymentGateTest(unittest.TestCase):
    def expression(self, job):
        text = (ROOT / '.github/workflows/ci.yml').read_text()
        block = text.split(f'  {job}:\n', 1)[1]
        return re.search(r'^    if: (.+)$', block, re.MULTILINE).group(1)

    def allowed(self, job, gate='success', impact='success', event='push', cancelled=False, worker_result='success', web_hold='', branch='main', **outputs):
        expression = self.expression(job)
        # An explicit status function prevents implicit success() from suppressing
        # releases when an optional ancestor was skipped. Keep the gate authoritative.
        self.assertIn('!cancelled()', expression)
        expression = expression.removeprefix('${{').removesuffix('}}').strip()
        values = {'needs.gate.result': gate, 'needs.impact.result': impact, 'needs.deploy-worker.result': worker_result,
                  'github.event_name': event, 'github.ref': 'refs/heads/' + branch, 'vars.HOLD_WEB_DEPLOYMENT': web_hold, **{f'needs.impact.outputs.{k}': v for k, v in outputs.items()}}
        expression = re.sub(r'(?:needs|github|vars)\.[a-zA-Z0-9_.-]+', lambda m: repr(values.get(m.group(), '')), expression)
        expression = expression.replace('!cancelled()', repr(not cancelled)).replace('&&', 'and').replace('||', 'or')
        return eval(expression, {'__builtins__': {}})

    def test_optional_skips_do_not_suppress_selected_releases_after_successful_gate(self):
        # Optional job results have already been accepted by the gate, and must
        # not become an implicit second release gate.
        self.assertTrue(self.allowed('deploy-web', web='true'))
        self.assertTrue(self.allowed('deploy-worker', worker='true'))
        self.assertTrue(self.allowed('deploy-worker', worker='false', v4='true'))

    def test_failed_skipped_or_cancelled_gate_never_releases(self):
        for job in ['deploy-web', 'deploy-worker']:
            for result in ['failure', 'skipped', 'cancelled', '']:
                with self.subTest(job=job, gate=result):
                    self.assertFalse(self.allowed(job, gate=result, web='true', worker='true'))
            self.assertFalse(self.allowed(job, impact='failure', web='true', worker='true'))
            self.assertFalse(self.allowed(job, cancelled=True, web='true', worker='true'))

    def test_prs_and_unselected_surfaces_never_release(self):
        self.assertFalse(self.allowed('deploy-web', event='pull_request', web='true'))
        self.assertFalse(self.allowed('deploy-worker', event='pull_request', worker='true'))
        self.assertFalse(self.allowed('deploy-web', web='false'))
        self.assertFalse(self.allowed('deploy-worker', worker='false', v4='false'))

    def test_web_waits_for_successful_or_unselected_worker_release(self):
        for result in ('success', 'skipped'):
            with self.subTest(worker_result=result):
                self.assertTrue(self.allowed('deploy-web', worker_result=result, web='true'))
        for result in ('failure', 'cancelled', 'queued', 'in_progress', ''):
            with self.subTest(worker_result=result):
                self.assertFalse(self.allowed('deploy-web', worker_result=result, web='true'))

    def test_production_hold_blocks_automatic_releases_and_staging_is_manual(self):
        self.assertFalse(self.allowed('deploy-web', web_hold='true', web='true'))
        self.assertFalse(self.allowed('deploy-worker', web_hold='true', worker='true'))
        self.assertFalse(self.allowed('deploy-worker', web_hold='true', v4='true'))
        self.assertFalse(self.allowed('deploy-worker', branch='staging', web_hold='true', worker='true'))
        text = (ROOT / '.github/workflows/deploy-web.yml').read_text()
        self.assertIn("if: github.ref == 'refs/heads/main' && vars.HOLD_WEB_DEPLOYMENT != 'true'", text)

    def test_staging_web_never_deploys_from_a_push(self):
        self.assertFalse(self.allowed('deploy-web', branch='staging', web='true'))
        text = (ROOT / '.github/workflows/deploy-web.yml').read_text()
        staging = text.split('  staging:\n', 1)[1]
        condition = re.search(r'^    if: (.+)$', staging, re.MULTILINE).group(1)
        for event in ('push', 'workflow_dispatch', 'pull_request'):
            for branch in ('main', 'staging', 'feature/example'):
                expression = condition.replace('github.event_name', repr(event)).replace('github.ref', repr('refs/heads/' + branch))
                self.assertEqual(eval(expression.replace('&&', 'and'), {'__builtins__': {}}),
                                 event == 'workflow_dispatch' and branch == 'staging')
        self.assertIn('environment: staging', staging)
        self.assertIn('VERCEL_PROJECT_ID: prj_9wDdc36VFIH5wJT45jEXIHGst2pb', staging)
        self.assertIn('vercel deploy --target=staging --yes --archive=tgz', staging)
        self.assertNotIn('--prod', staging)
        self.assertNotIn('google-github-actions', text)
        self.assertNotIn('gcloud', text)

if __name__ == '__main__':
    unittest.main()
