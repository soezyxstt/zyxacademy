"""Verify production/staging isolation using synthetic credentials only."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from prepare_worker_runtime import CI_KEYS, SECRET_ENV_PREFIX, TARGETS, prepare_worker_runtime
from staging_authoring_browser import authoring_browser_settings, staging_browser_settings


def fixture(environment):
    target = TARGETS[environment]
    return {
        "DATABASE_URL": f"postgresql://synthetic:synthetic@{target['host']}/neondb?sslmode=verify-full",
        "STORAGE_PROVIDER_MODE": "neon", "AWS_REGION": "ap-southeast-1",
        "NEON_STORAGE_BUCKET": target["bucket"],
        "AWS_ENDPOINT_URL_S3": f"https://{target['branch']}.storage.c-3.ap-southeast-1.aws.neon.tech",
        "AWS_ACCESS_KEY_ID": "synthetic-access", "AWS_SECRET_ACCESS_KEY": "synthetic-storage-secret",
        "BETTER_AUTH_SECRET": "synthetic-auth-secret", "GOOGLE_CLIENT_ID": "synthetic-google-id",
        "GOOGLE_CLIENT_SECRET": "synthetic-google-secret", "RESEND_API_KEY": "synthetic-resend",
        "QUEUE_ENVIRONMENT": target["queueEnvironment"],
        "COMPUTE_SERVICE_SECRET": "synthetic-compute", "DIKTAT_RENDERER_SECRET": "synthetic-renderer",
        "DIKTAT_RENDERER_URL": target["renderer"], "CF_ACCOUNT_ID": "synthetic-account",
        "CF_API_TOKEN": "synthetic-browser-token", "NEXT_PUBLIC_APP_URL": target["origin"],
        "STEEL_API_KEY": "synthetic-steel-key", "FLY_BROWSER_SECRET": "synthetic-fly-secret",
        "FLY_BROWSER_URL": target["renderer"],
    }


class WorkerRuntimeTest(unittest.TestCase):
    def test_background_vector_writer_does_not_change_web_settings(self):
        source = fixture("production") | {"VECTORIZE_SHARED_SECRET": "existing-web-key",
            "BACKGROUND_VECTORIZE_SHARED_SECRET": "synthetic-background-key"}
        result = prepare_worker_runtime("production", source,
            {"BACKGROUND_VECTORIZE_WORKER_URL": "https://zyx-vector-api-background.16922204.workers.dev"})
        self.assertEqual(result["VECTORIZE_SHARED_SECRET"], "synthetic-background-key")
        self.assertEqual(source["VECTORIZE_SHARED_SECRET"], "existing-web-key")
        self.assertNotIn("BACKGROUND_VECTORIZE_SHARED_SECRET", result)

    def test_background_vector_writer_requires_exact_production_pair(self):
        for environment, url, key in [
            ("staging", "https://zyx-vector-api-background.16922204.workers.dev", "synthetic"),
            ("production", "https://other.workers.dev", "synthetic"),
            ("production", "https://zyx-vector-api-background.16922204.workers.dev", ""),
            ("production", "", "synthetic"),
        ]:
            with self.subTest(environment=environment, url=url), self.assertRaisesRegex(ValueError, "WORKER_VECTOR_WRITER_TARGET_MISMATCH"):
                prepare_worker_runtime(environment, fixture(environment) | {"BACKGROUND_VECTORIZE_SHARED_SECRET": key},
                    {"BACKGROUND_VECTORIZE_WORKER_URL": url})

    def test_explicit_environment_is_required(self):
        for name in (None, "", "Production", "preview", "development"):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "WORKER_ENVIRONMENT_REQUIRED"):
                prepare_worker_runtime(name, fixture("production"), {})

    def test_exact_targets_and_all_flag_values_are_preserved(self):
        for environment in TARGETS:
            with self.subTest(environment=environment):
                source = fixture(environment)
                source.update(FEATURE_REFLECTION_EMAIL="0", FEATURE_EXISTING_OTHER="1", GA_PRIVATE_KEY='line one\nline two,="literal"')
                result = prepare_worker_runtime(environment, source, {"FEATURE_DIKTAT_AI": "0"})
                for name in ("GA_PRIVATE_KEY", "AWS_SECRET_ACCESS_KEY", "FEATURE_REFLECTION_EMAIL", "FEATURE_EXISTING_OTHER"):
                    self.assertEqual(result[name], source[name])
                self.assertEqual(result["FEATURE_DIKTAT_AI"], "0")
                self.assertEqual(result["ZYX_ENVIRONMENT"], environment)
                self.assertEqual(result["ZYX_MCP_ENVIRONMENT"], environment)
                self.assertEqual(result["BETTER_AUTH_URL"], TARGETS[environment]["origin"])
                for name, value in authoring_browser_settings(environment).items():
                    self.assertEqual(result[name], value)
                self.assertIn(TARGETS[environment]["branch"], result["COMPUTE_SERVICE_URL"])

    def test_staging_uses_only_fly_for_browser_and_direct_pdf(self):
        source = fixture("staging")
        for key in ("CF_ACCOUNT_ID", "CF_API_TOKEN"):
            del source[key]
        result = prepare_worker_runtime("staging", source, {"AUTHORING_VERIFICATION_BROWSER_PROVIDER": "steel"})
        self.assertEqual(result["AUTHORING_VERIFICATION_BROWSER_PROVIDER"], "fly")
        self.assertEqual(result["DIKTAT_RENDERER_URL"], result["FLY_BROWSER_URL"])
        for key in ("DIKTAT_RENDERER_SECRET", "CF_BROWSER_API_TOKEN", "STEEL_API_KEY", "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION"):
            self.assertNotIn(key, result)

    def test_production_only_accepts_the_actions_secret_and_uses_the_reviewed_pin(self):
        source = fixture("production")
        variables = {"FLY_BROWSER_SECRET": "ignored", "AUTHORING_VERIFICATION_BROWSER_PROVIDER": "steel",
                     "AUTHORING_VERIFICATION_FLY_BROWSER_VERSION": "1.2.3.4"}
        result = prepare_worker_runtime("production", source, variables)
        self.assertEqual(result["FLY_BROWSER_SECRET"], source["FLY_BROWSER_SECRET"])
        for key, val in authoring_browser_settings("production").items():
            self.assertEqual(result[key], val)
        for key in ("STEEL_API_KEY", "CF_BROWSER_API_TOKEN", "DIKTAT_RENDERER_SECRET",
                    "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION"):
            self.assertNotIn(key, result)
        with self.assertRaisesRegex(ValueError, "WORKER_FLY_BROWSER_SECRET_REQUIRED"):
            prepare_worker_runtime("production", source | {"FLY_BROWSER_SECRET": ""}, variables)
        with self.assertRaisesRegex(ValueError, "WORKER_FLY_BROWSER_URL_REQUIRED"):
            prepare_worker_runtime("production", source, {"FLY_BROWSER_URL": TARGETS["staging"]["renderer"]})

    def test_expo_apns_credentials_only_enter_staging_and_private_keys_use_secrets(self):
        private = "APNS_EXPO_IOS_DEVELOPMENT_PRIVATE_KEY"
        key_id = "APNS_EXPO_IOS_DEVELOPMENT_KEY_ID"
        values = {private: "fixture-private-key", key_id: "FIXTUREKEY"}
        development = prepare_worker_runtime("staging", fixture("staging") | values, {private: "ignored-variable"})
        self.assertEqual(development[private], values[private])
        self.assertEqual(development[key_id], values[key_id])
        self.assertNotIn(private, prepare_worker_runtime("staging", fixture("staging"), {private: "ignored-variable"}))
        production = prepare_worker_runtime("production", fixture("production") | values, {})
        self.assertNotIn(private, production)
        self.assertNotIn(key_id, production)

    def test_ci_credentials_and_unknown_values_are_never_copied(self):
        source = fixture("production") | {key: "synthetic-ci-credential" for key in CI_KEYS}
        result = prepare_worker_runtime("production", source | {"UNRECOGNIZED_SECRET": "hidden"}, {})
        self.assertFalse(result.keys() & CI_KEYS)
        self.assertNotIn("UNRECOGNIZED_SECRET", result)

    def test_missing_environment_label_uses_the_explicit_target(self):
        for environment in ("production", "staging"):
            source = fixture(environment)
            del source["QUEUE_ENVIRONMENT"]
            result = prepare_worker_runtime(environment, source, {})
            self.assertEqual(result["QUEUE_ENVIRONMENT"], TARGETS[environment]["queueEnvironment"])

    def test_transition_origins_are_accepted_but_output_stays_canonical(self):
        staging = prepare_worker_runtime("staging", fixture("staging") | {"NEXT_PUBLIC_APP_URL": "https://staging.zyxacademy.com"}, {})
        self.assertEqual(staging["NEXT_PUBLIC_APP_URL"], "https://app-staging.zyxacademy.com")
        self.assertEqual(staging["BETTER_AUTH_URL"], "https://app-staging.zyxacademy.com")
        production = prepare_worker_runtime("production", fixture("production") | {"NEXT_PUBLIC_APP_URL": "https://www.zyxacademy.com/"}, {})
        self.assertEqual(production["NEXT_PUBLIC_APP_URL"], "https://app.zyxacademy.com")
        self.assertEqual(production["BETTER_AUTH_URL"], "https://app.zyxacademy.com")
        with self.assertRaisesRegex(ValueError, "WORKER_APP_ORIGIN_MISMATCH"):
            prepare_worker_runtime("staging", fixture("staging") | {"NEXT_PUBLIC_APP_URL": "https://app.zyxacademy.com"}, {})
        with self.assertRaisesRegex(ValueError, "WORKER_APP_ORIGIN_MISMATCH"):
            prepare_worker_runtime("production", fixture("production") | {"NEXT_PUBLIC_APP_URL": "https://app-staging.zyxacademy.com"}, {})

    def test_cross_environment_targets_fail_closed(self):
        for environment, other in (("production", "staging"), ("staging", "production")):
            for key in ("DATABASE_URL", "NEON_STORAGE_BUCKET", "AWS_ENDPOINT_URL_S3", "QUEUE_ENVIRONMENT", "DIKTAT_RENDERER_URL", "NEXT_PUBLIC_APP_URL"):
                with self.subTest(environment=environment, key=key), self.assertRaises(ValueError):
                    prepare_worker_runtime(environment, fixture(environment) | {key: fixture(other)[key]}, {})

    def test_production_database_validation_matches_verified_tls_contract(self):
        source = fixture("production")
        invalid = [source["DATABASE_URL"].replace("verify-full", "require"),
                   source["DATABASE_URL"] + "&sslmode=disable", source["DATABASE_URL"] + "&host=other.neon.tech",
                   source["DATABASE_URL"].replace("/neondb?", "/other?"),
                   source["DATABASE_URL"].replace("postgresql:", "postgres:"), "[SENSITIVE]"]
        for url in invalid:
            with self.subTest(url=url), self.assertRaisesRegex(ValueError, "WORKER_DATABASE_TARGET_MISMATCH"):
                prepare_worker_runtime("production", source | {"DATABASE_URL": url}, {})

    def test_required_credentials_and_storage_identity_are_checked(self):
        for key in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "BETTER_AUTH_SECRET", "COMPUTE_SERVICE_SECRET", "FLY_BROWSER_SECRET"):
            for value in ("", "[SENSITIVE]"):
                with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                    prepare_worker_runtime("production", fixture("production") | {key: value}, {})
        for changes in ({"AWS_REGION": "auto"}, {"STORAGE_PROVIDER_MODE": "r2"},
                        {"AWS_ENDPOINT_URL_S3": fixture("production")["AWS_ENDPOINT_URL_S3"] + "?other=1"},
                        {"ZYX_ENVIRONMENT": "staging"}, {"QUEUE_PROVIDER": "retired"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                prepare_worker_runtime("production", fixture("production") | changes, {})

    def test_database_conflict_and_legacy_runtime_aliases(self):
        source = fixture("production")
        with self.assertRaisesRegex(ValueError, "WORKER_DATABASE_CREDENTIALS_CONFLICT"):
            prepare_worker_runtime("production", source, {"DATABASE_URL": source["DATABASE_URL"] + "&application_name=other"})
        result = prepare_worker_runtime("production", source | {"VECTORIZE_WORKER_SECRET": "legacy-vector-secret"}, {})
        self.assertEqual(result["VECTORIZE_SHARED_SECRET"], "legacy-vector-secret")

    def test_worker_database_diagnostics_are_specific_and_never_log_values(self):
        source = fixture("staging")
        valid = source["DATABASE_URL"]
        cases = {
            "MISSING": "",
            "SCHEME": valid.replace("postgresql:", "postgres:"),
            "HOST": valid.replace("-pooler.", "."),
            "DATABASE": valid.replace("/neondb?", "/other?"),
            "PORT": valid.replace(".tech/", ".tech:5433/"),
            "DUPLICATE_QUERY": valid + "&sslmode=verify-full",
            "QUERY": valid + "&schema=public",
            "TLS": valid.replace("verify-full", "require"),
            "FRAGMENT": valid + "#secret-canary",
            "FORMAT": "postgresql://secret-canary@[invalid",
        }
        for reason, url in cases.items():
            with self.subTest(reason=reason):
                with self.assertRaises(ValueError) as caught:
                    prepare_worker_runtime("staging", {**source, "DATABASE_URL": url}, {})
                self.assertEqual(str(caught.exception), "WORKER_DATABASE_TARGET_MISMATCH:" + reason)
                self.assertNotIn("synthetic", str(caught.exception))
                self.assertNotIn("secret-canary", str(caught.exception))

    def test_cli_writes_private_envelope_without_printing_credentials(self):
        script = Path(__file__).with_name("prepare_worker_runtime.py")
        for environment in TARGETS:
            secrets = fixture(environment) | {"GA_PRIVATE_KEY": 'line one\nline two,="literal"', "GOOGLE_REFRESH_TOKEN": ""}
            variables = {key: secrets.pop(key) for key in (
                "STORAGE_PROVIDER_MODE", "AWS_REGION", "NEON_STORAGE_BUCKET", "AWS_ENDPOINT_URL_S3",
                "QUEUE_ENVIRONMENT", "DIKTAT_RENDERER_URL", "NEXT_PUBLIC_APP_URL",
            )}
            variables["FLY_BROWSER_URL"] = secrets.pop("FLY_BROWSER_URL")
            variables["FEATURE_REFLECTION_EMAIL"] = "0"
            env = {
                "GITHUB_ENVIRONMENT_NAME": environment, "GITHUB_RUNTIME_VARS": json.dumps(variables),
                "GITHUB_SHA": "a" * 40,
            }
            for explicit in (False, True):
                with self.subTest(environment=environment, explicit=explicit), tempfile.TemporaryDirectory() as directory:
                    path = Path(directory) / ".env.runtime.json"
                    args = [sys.executable, str(script), str(path)]
                    if explicit:
                        args.append("--explicit-secrets")
                        inputs = {SECRET_ENV_PREFIX + name: value for name, value in secrets.items()}
                        inputs["GITHUB_RUNTIME_SECRETS"] = "ignored legacy input"
                    else:
                        inputs = {"GITHUB_RUNTIME_SECRETS": json.dumps(secrets)}
                    result = subprocess.run(args, env=env | inputs, capture_output=True, text=True)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    expected = prepare_worker_runtime(environment, secrets, variables)
                    self.assertEqual(json.loads(path.read_text()), {"sourceRevision": "a" * 40, "environment": expected})
                    self.assertNotIn("synthetic-storage-secret", result.stdout + result.stderr)
                    if os.name != "nt":
                        self.assertEqual(path.stat().st_mode & 0o777, 0o600)

    def test_staging_fly_normalizes_only_public_target_settings(self):
        source = fixture("staging")
        result = prepare_worker_runtime("staging", source, {
            "ZYX_ENVIRONMENT": "\uFEFFstaging", "NEXT_PUBLIC_APP_URL": "\uFEFF" + TARGETS["staging"]["origin"],
            "QUEUE_PROVIDER": "\uFEFFcloud-tasks", "AWS_REGION": "\uFEFFap-southeast-1",
            "NEON_STORAGE_BUCKET": "\uFEFFzyx-staging",
            "AWS_ENDPOINT_URL_S3": "\uFEFF" + source["AWS_ENDPOINT_URL_S3"],
            "DIKTAT_RENDERER_URL": "\uFEFF" + source["DIKTAT_RENDERER_URL"],
            "FLY_BROWSER_URL": "\uFEFFhttps://zyx-browser-staging.fly.dev",
            "STORAGE_PROVIDER_MODE": "\uFEFFr2",
        })
        self.assertEqual(result["STORAGE_PROVIDER_MODE"], "neon")
        self.assertEqual(result["AUTHORING_VERIFICATION_BROWSER_PROVIDER"], "fly")
        self.assertEqual(result["AWS_SECRET_ACCESS_KEY"], source["AWS_SECRET_ACCESS_KEY"])
        with self.assertRaisesRegex(ValueError, "WORKER_STORAGE_TARGET_MISMATCH"):
            prepare_worker_runtime("staging", source, {"NEON_STORAGE_BUCKET": "\uFEFFzyx-production"})

    def test_staging_and_production_fly_browser_settings(self):
        fly_identity = {
            "AUTHORING_VERIFICATION_BROWSER_PROVIDER": "fly",
            "AUTHORING_VERIFICATION_FLY_BROWSER_VERSION": "151.0.7922.34",
        }
        with tempfile.TemporaryDirectory() as directory:
            cfg = Path(directory) / "fly.json"
            cfg.write_text(json.dumps(fly_identity), encoding="utf-8")
            self.assertEqual(staging_browser_settings(cfg), fly_identity)
            cfg.write_text(json.dumps({"AUTHORING_VERIFICATION_BROWSER_PROVIDER": "fly", "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION": "151.0.7922.34"}), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Invalid reviewed authoring browser identity"):
                staging_browser_settings(cfg)

        source = fixture("staging")
        source.pop("STEEL_API_KEY", None)
        source.pop("FLY_BROWSER_SECRET", None)
        with patch("prepare_worker_runtime.authoring_browser_settings", return_value=fly_identity):
            result = prepare_worker_runtime(
                "staging",
                source | {"FLY_BROWSER_SECRET": "synthetic-fly-secret"},
                {"FLY_BROWSER_URL": "https://zyx-browser-staging.fly.dev"},
            )
            self.assertEqual(result["AUTHORING_VERIFICATION_BROWSER_PROVIDER"], "fly")
            self.assertEqual(result["AUTHORING_VERIFICATION_FLY_BROWSER_VERSION"], "151.0.7922.34")
            self.assertEqual(result["FLY_BROWSER_URL"], "https://zyx-browser-staging.fly.dev")
            self.assertEqual(result["FLY_BROWSER_SECRET"], "synthetic-fly-secret")

            with self.assertRaisesRegex(ValueError, "WORKER_FLY_BROWSER_URL_REQUIRED"):
                prepare_worker_runtime("staging", source | {"FLY_BROWSER_SECRET": "synthetic-fly-secret"}, {"FLY_BROWSER_URL": "http://insecure.fly.dev"})
            with self.assertRaisesRegex(ValueError, "WORKER_FLY_BROWSER_SECRET_REQUIRED"):
                prepare_worker_runtime("staging", source, {"FLY_BROWSER_URL": "https://zyx-browser-staging.fly.dev"})

        prod = prepare_worker_runtime(
            "production",
            fixture("production") | {"FLY_BROWSER_SECRET": "synthetic-prod-fly"},
            {"AUTHORING_VERIFICATION_BROWSER_PROVIDER": "fly", "FLY_BROWSER_URL": "https://zyx-browser.fly.dev", "AUTHORING_VERIFICATION_FLY_BROWSER_VERSION": "151.0.7922.34"},
        )
        self.assertEqual(prod["AUTHORING_VERIFICATION_BROWSER_PROVIDER"], "fly")
        self.assertEqual(prod["FLY_BROWSER_URL"], "https://zyx-browser.fly.dev")
        self.assertEqual(prod["FLY_BROWSER_SECRET"], "synthetic-prod-fly")
        self.assertEqual(prod["AUTHORING_VERIFICATION_FLY_BROWSER_VERSION"], "151.0.7922.34")


if __name__ == "__main__":
    unittest.main()
