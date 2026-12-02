"""Exercise Neon deployment isolation with synthetic runtime settings."""
from pathlib import Path, PurePosixPath
import re
import unittest

from cloud_run_runtime import ALIASES, RUNTIME_KEYS
from deploy_cloud_run_staging import PRODUCTION_FEATURE_FLAGS
from prepare_cloud_run_production import CANDIDATE_RETIRED_KEYS, SECRET_ENV_PREFIX as CLOUD_RUN_SECRET_PREFIX, WORKER_VECTORIZE_KEYS
from prepare_worker_runtime import CI_KEYS, EXPO_IOS_APNS_KEYS, SECRET_ENV_PREFIX, TARGETS, prepare_worker_runtime
from test_prepare_worker_runtime import fixture


WORKFLOWS = Path(__file__).resolve().parents[1] / "workflows"


def job(workflow, name):
    match = re.search(rf"^  {re.escape(name)}:\n(.*?)(?=^  [\w-]+:\n|\Z)", workflow, re.MULTILINE | re.DOTALL)
    if not match:
        raise AssertionError("Missing workflow job: " + name)
    return match.group(1)


class DeployEnvFilterTest(unittest.TestCase):
    def test_both_explicit_targets_keep_their_own_database_storage_and_inngest(self):
        for environment, target in TARGETS.items():
            with self.subTest(environment=environment):
                result = prepare_worker_runtime(environment, fixture(environment), {})
                self.assertIn(target["host"], result["DATABASE_URL"])
                self.assertEqual(result["NEON_STORAGE_BUCKET"], target["bucket"])
                self.assertIn(target["branch"], result["AWS_ENDPOINT_URL_S3"])
                self.assertEqual(result["INNGEST_ENV"], target["inngest"])
                self.assertEqual(result["NEXT_PUBLIC_APP_URL"], target["origin"])
        with self.assertRaisesRegex(ValueError, "WORKER_ENVIRONMENT_REQUIRED"):
            prepare_worker_runtime(None, fixture("production"), {})

    def test_preserves_padded_secrets_embedded_equals_and_multiline_credentials(self):
        values = {
            "BETTER_AUTH_SECRET": "ZHVtbXktdmFsdWU=",
            "R2_SECRET_ACCESS_KEY": "YQ==",
            "GOOGLE_REFRESH_TOKEN": "=value==",
            "CF_AI_GATEWAY_URL": "https://example.invalid/?a=b=c",
            "GA_PRIVATE_KEY": 'line one,="value"\nline two\\literal',
        }
        result = prepare_worker_runtime("production", fixture("production") | values, {})
        for key, value in values.items():
            with self.subTest(key=key):
                self.assertEqual(result[key], value)

    def test_allowlist_omits_ci_credentials_unknown_keys_and_empty_optional_values(self):
        source = fixture("production") | {key: "synthetic-ci-token" for key in CI_KEYS}
        source.update(UNKNOWN_SECRET="unrecognized", GOOGLE_REFRESH_TOKEN="", FEATURE_REFLECTION_EMAIL="0")
        result = prepare_worker_runtime("production", source, {"FEATURE_DIKTAT_AI": "0"})
        self.assertFalse(result.keys() & CI_KEYS)
        self.assertNotIn("UNKNOWN_SECRET", result)
        self.assertNotIn("GOOGLE_REFRESH_TOKEN", result)
        self.assertEqual(result["FEATURE_REFLECTION_EMAIL"], "0")
        self.assertEqual(result["FEATURE_DIKTAT_AI"], "0")
        with self.assertRaises(ValueError):
            prepare_worker_runtime("production", {}, {})

    def test_wrapper_keeps_manual_diagnostics_out_of_both_deployment_targets(self):
        workflow = (WORKFLOWS / "deploy.yml").read_text()
        for environment in TARGETS:
            block = job(workflow, "deploy-neon-" + environment)
            with self.subTest(environment=environment):
                self.assertIn("uses: ./.github/workflows/deploy-neon-worker.yml", block)
                self.assertIn("environment: " + environment, block)
                self.assertIn("github.event_name == 'workflow_dispatch'" if environment == 'staging'
                              else "github.event_name != 'pull_request'", block)
                for flag in ("business_acceptance", "browser_diagnostics"):
                    self.assertIn("!inputs." + flag, block)
        block = job(workflow, "browser-diagnostics")
        self.assertNotIn("scripts/neon/deploy-worker.mjs", block)
        self.assertNotIn("scripts/neon/sync-worker.mjs", block)

    def test_reusable_workflow_passes_the_selected_environment_before_cutover(self):
        workflow = (WORKFLOWS / "deploy-neon-worker.yml").read_text()
        self.assertIn("environment: ${{ inputs.environment }}", job(workflow, "deploy"))
        self.assertIn("GITHUB_ENVIRONMENT_NAME: ${{ inputs.environment }}", workflow)
        self.assertIn("GITHUB_RUNTIME_VARS: ${{ toJSON(vars) }}", workflow)
        self.assertIn("prepare_worker_runtime.py artifacts/neon-worker/.env.runtime.json --explicit-secrets", workflow)
        self.assertLess(workflow.index('smoke-worker.ts "$COMPUTE_ENVIRONMENT" --preflight'),
                        workflow.index('sync-worker.mjs "$COMPUTE_ENVIRONMENT"'))
        self.assertNotIn("deno run", workflow)

    def test_reusable_workflow_maps_each_secret_to_its_consumer(self):
        workflow = (WORKFLOWS / "deploy-neon-worker.yml").read_text()
        self.assertNotIn("toJSON(secrets)", workflow)
        self.assertNotIn("GITHUB_RUNTIME_SECRETS", workflow)
        preparation = workflow.split("- name: Prepare verified environment configuration", 1)[1].split("- name:", 1)[0]
        deploy = workflow.split("- name: Deploy to the verified Neon branch", 1)[1].split("- name:", 1)[0]
        references = re.findall(r"secrets\.([A-Z0-9_]+)", workflow)
        mappings = re.findall(rf"^\s+{SECRET_ENV_PREFIX}([A-Z0-9_]+): .*\bsecrets\.([A-Z0-9_]+)",
                              preparation, re.MULTILINE)
        self.assertTrue(all(env_name == secret_name for env_name, secret_name in mappings), mappings)
        runtime_names = {name for name, _ in mappings}
        self.assertFalse(runtime_names & CI_KEYS)
        self.assertNotIn("DIKTAT_RENDERER_SECRET", references)
        accepted = RUNTIME_KEYS | set(ALIASES.values()) | set(EXPO_IOS_APNS_KEYS) | {"BACKGROUND_VECTORIZE_SHARED_SECRET"}
        self.assertLessEqual({name for name in runtime_names if not name.startswith("FEATURE_")}, accepted)
        self.assertCountEqual(references, [*runtime_names, "NEON_API_KEY"])
        self.assertIn("NEON_API_KEY: ${{ secrets.NEON_API_KEY }}", deploy)
        self.assertLessEqual({
            "DATABASE_URL", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "BETTER_AUTH_SECRET",
            "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "RESEND_API_KEY", "COMPUTE_SERVICE_SECRET",
            "INNGEST_EVENT_KEY", "INNGEST_SIGNING_KEY", "CF_ACCOUNT_ID",
            "CF_API_TOKEN", "FLY_BROWSER_SECRET", "BACKGROUND_VECTORIZE_SHARED_SECRET",
        }, runtime_names)

    def test_production_cloud_run_scopes_explicit_secrets_to_their_steps(self):
        workflow = (WORKFLOWS / "deploy-cloud-run-production.yml").read_text()
        self.assertNotIn("toJSON(secrets)", workflow)
        self.assertNotIn("GITHUB_RUNTIME_SECRETS", workflow)
        release = job(workflow, "release")
        preparation = release.split("- name: Prepare production runtime and public build configuration", 1)[1].split("- name:", 1)[0]
        mappings = re.findall(rf"^\s+{CLOUD_RUN_SECRET_PREFIX}([A-Z0-9_]+): \$\{{\{{ secrets\.([A-Z0-9_]+) \}}\}}$",
                              preparation, re.MULTILINE)
        self.assertTrue(all(binding == secret for binding, secret in mappings))
        runtime_names = {secret for _, secret in mappings}
        self.assertFalse(runtime_names & (CI_KEYS | CANDIDATE_RETIRED_KEYS | WORKER_VECTORIZE_KEYS |
                                         {"DATABASE_URL", "CLOUD_RUN_ORIGIN_TOKEN", "SENTRY_AUTH_TOKEN"}))
        self.assertLessEqual(runtime_names, RUNTIME_KEYS)
        self.assertEqual({name for name in runtime_names if name.startswith("FEATURE_")},
                         PRODUCTION_FEATURE_FLAGS - {"FEATURE_LIVE"})
        self.assertLessEqual({
            "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "BETTER_AUTH_SECRET", "CF_ACCOUNT_ID",
            "CF_AI_GATEWAY_TOKEN", "CF_AI_GATEWAY_URL", "CF_API_TOKEN", "COMPUTE_SERVICE_SECRET",
            "FLY_BROWSER_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "LIVE_HMAC_SECRET",
            "PYTHON_RUNTIME_TOKEN_SECRET", "RESEND_API_KEY", "VECTORIZE_SHARED_SECRET",
            "VECTORIZE_WORKER_URL", "ZYRA_CONTROL_PLANE_TOKEN",
        }, runtime_names)
        self.assertCountEqual(re.findall(r"secrets\.([A-Z0-9_]+)", workflow),
                              [*runtime_names, "VERCEL_TOKEN", "SENTRY_AUTH_TOKEN"])
        self.assertIn("VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }}", job(workflow, "inventory"))
        build = release.split("- name: Build and smoke-test production image", 1)[1].split("- name:", 1)[0]
        self.assertIn("SENTRY_AUTH_TOKEN: ${{ secrets.SENTRY_AUTH_TOKEN }}", build)

    def test_uploaded_artifacts_are_an_explicit_safe_report_allowlist(self):
        workflow = (WORKFLOWS / "deploy-neon-worker.yml").read_text()
        match = re.search(r"^          path: \|\n((?:            .+\n)+)", workflow, re.MULTILINE)
        self.assertIsNotNone(match)
        allowed = {"inventory.json", "before.json", "after.json", "sync.json", "http-smoke.json", "inngest-smoke.json", "cloud-tasks-smoke.json", "business-smoke.json"}
        paths = [PurePosixPath(line.strip()) for line in match.group(1).splitlines()]
        self.assertTrue(paths)
        for path in paths:
            with self.subTest(path=str(path)):
                self.assertIn(str(path.parent), ("artifacts/neon-worker", "artifacts/neon-worker/production"))
                self.assertIn(path.name, allowed)
                self.assertNotIn("*", str(path))
                self.assertNotIn(".env", str(path))


if __name__ == "__main__":
    unittest.main()
