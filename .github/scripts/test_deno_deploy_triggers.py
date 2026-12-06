"""Check Neon release guards and independent background-worker planner coverage."""
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
from test_ci_scope import ci
from test_deploy_env_filter import job

ROOT = Path(__file__).resolve().parents[2]


class BackgroundDeployTriggersTest(unittest.TestCase):
    def test_ci_checks_remain_automatic_but_deployment_is_main_only(self):
        text = (ROOT / '.github/workflows/ci.yml').read_text()
        self.assertIn('  pull_request:\n', text)
        self.assertIn('  push:\n    branches: [main, staging]', text)
        for name in ('deploy-web', 'deploy-worker'):
            condition = re.search(r'^    if: (.+)$', job(text, name), re.MULTILINE).group(1)
            for event in ('push', 'pull_request', 'workflow_dispatch'):
                for branch in ('main', 'staging'):
                    values = {'github.event_name': event, 'github.ref': f'refs/heads/{branch}',
                              'vars.HOLD_WEB_DEPLOYMENT': 'false', 'needs.impact.result': 'success',
                              'needs.gate.result': 'success', 'needs.deploy-worker.result': 'success',
                              **{f'needs.impact.outputs.{scope}': 'true' for scope in ('web', 'worker', 'v4')}}
                    expression = re.sub(r'(?:github|vars|needs)\.[\w.-]+',
                                        lambda match: repr(values[match.group()]), condition[3:-3])
                    expression = expression.replace('!cancelled()', 'True').replace('&&', 'and').replace('||', 'or')
                    with self.subTest(job=name, event=event, branch=branch):
                        self.assertEqual(eval(expression, {'__builtins__': {}}), event == 'push' and branch == 'main')

    def test_worker_checks_use_the_neon_runtime_toolchain(self):
        text = (ROOT / '.github/workflows/ci.yml').read_text()
        block = text.split('  worker-check:\n', 1)[1].split('  gate:\n', 1)[0]
        self.assertNotIn('denoland/setup-deno', block)
        self.assertNotIn('deno check', block)
        self.assertIn('node scripts/neon/build-worker.mjs', block)
        self.assertIn('bun workers/neon-background/diktat-assets-smoke.ts', block)

    def test_archive_build_uses_placeholder_and_prepares_matching_verification_identity(self):
        text = (ROOT / '.github/workflows/deploy-neon-worker.yml').read_text()
        preparation = text.split("- name: Build bounded worker archive", 1)[1].split("- name:", 1)[0]
        self.assertIn("ZYX_POSTGRES_BUILD_PLACEHOLDER: '1'", preparation)
        self.assertLess(preparation.index("prepare-web-verification.ts"), preparation.index("build-worker.mjs"))
        self.assertNotIn("toJSON(secrets)", preparation)

    def test_automatic_calls_are_release_scoped_and_manual_dispatch_is_explicit(self):
        text = (ROOT / '.github/workflows/deploy-neon-worker.yml').read_text()
        condition = re.search(r'^    if: (.+)$', text, re.MULTILINE).group(1)

        def allowed(event, branch, environment, hold="false"):
            values = {'github.event_name': event, 'github.ref_name': branch, 'inputs.environment': environment,
                      'vars.HOLD_WEB_DEPLOYMENT': hold}
            expression = re.sub(r'(?:github|inputs|vars)\.[\w.]+', lambda match: repr(values[match.group()]), condition)
            return eval(expression.replace('&&', 'and').replace('||', 'or'), {'__builtins__': {}})

        for branch in ('main', 'staging', 'agent/worker-repair'):
            for environment in ('production', 'staging'):
                with self.subTest(branch=branch, environment=environment):
                    self.assertEqual(allowed('push', branch, environment),
                                     (branch, environment) == ('main', 'production'))
                    self.assertFalse(allowed('push', branch, environment, hold="true"))
                    self.assertEqual(allowed('workflow_dispatch', branch, environment),
                                     environment == 'staging' or branch == 'main')
        inputs = text.split('  workflow_call:', 1)[1].split('permissions:', 1)[0]
        self.assertIn('environment:', inputs)
        self.assertIn('required: true', inputs)
        self.assertIn('options: [production, staging]', inputs)

    def test_target_validation_and_preflight_precede_queue_cutover(self):
        text = (ROOT / '.github/workflows/deploy-neon-worker.yml').read_text()
        prepare = text.index('prepare_worker_runtime.py artifacts/neon-worker/.env.runtime.json')
        deploy = text.index('node scripts/neon/deploy-worker.mjs')
        preflight = text.index('smoke-worker.ts "$COMPUTE_ENVIRONMENT" --preflight')
        exercise = text.index('Exercise deployed PDF and authentication boundaries')
        self.assertLess(prepare, deploy)
        self.assertLess(deploy, preflight)
        self.assertLess(preflight, exercise)
        self.assertIn('environment: ${{ inputs.environment }}', text)
        self.assertIn('deploy-neon-${{ inputs.environment }}', text)
        self.assertNotIn('Provision Deno Deploy App', text)

    def test_all_audited_worker_and_fingerprint_inputs_are_planned(self):
        with tempfile.TemporaryDirectory() as directory:
            impact = Path(directory) / 'impact.txt'
            result = subprocess.run(['node', '--experimental-strip-types', 'scripts/audit-worker-dependencies.ts',
                                     f'--impact-output={impact}'], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            paths = ci.scope_paths(ci.Snapshot())
            covered = paths['worker'] | paths['v4'] | {'.github/workflows/deploy.yml', '.github/workflows/deploy-neon-worker.yml'}
            # These Python tests run in the planner job; changing them alone
            # must not require deploying the worker.
            covered |= {'.github/scripts/test_deno_deploy_triggers.py', '.github/scripts/test_deploy_env_filter.py'}
            self.assertEqual(sorted(set(impact.read_text().splitlines()) - covered), [])

    def test_reusable_deploy_has_no_independent_automatic_trigger(self):
        for file in ('deploy.yml', 'deploy-neon-worker.yml'):
            text = (ROOT / '.github/workflows' / file).read_text()
            with self.subTest(file=file):
                self.assertIn('  workflow_call:', text)
                self.assertNotIn('  push:', text)
                self.assertNotIn('  pull_request:', text)


if __name__ == '__main__':
    unittest.main()
