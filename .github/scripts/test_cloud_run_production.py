import os
from pathlib import Path
import subprocess
import sys
import unittest


class ProductionRuntimeTest(unittest.TestCase):
    def test_preparation_reports_setting_codes_without_values(self):
        scripts = Path(__file__).resolve().parent
        env = {**os.environ, "CLOUD_RUN_ENVIRONMENT": "production",
               "GITHUB_REPOSITORY": "soezyxstt/zyxacademy", "GITHUB_REF": "refs/heads/main",
               "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUNTIME_VARS": "{}"}
        for bindings, expected in [({}, "WORKER_DATABASE_TARGET_MISMATCH:MISSING"),
                                   ({"CLOUD_RUN_RUNTIME_SECRET_NEXT_PUBLIC_APP_URL": "https://private-value.invalid"},
                                    "WORKER_APP_ORIGIN_MISMATCH")]:
            code = """
import os, sys
from prepare_cloud_run_production import runtime_secrets, settings
try:
    settings(runtime_secrets(os.environ), {})
except ValueError as error:
    sys.exit(str(error))
"""
            result = subprocess.run([sys.executable, "-c", code], cwd=scripts,
                                    env={**env, **bindings}, capture_output=True, text=True)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stderr.strip(), expected)
            self.assertNotIn("private-value", result.stdout + result.stderr)

    def test_explicit_runtime_bindings_preserve_secret_bytes_and_ignore_other_inputs(self):
        from prepare_cloud_run_production import runtime_secrets

        self.assertEqual(runtime_secrets({
            "CLOUD_RUN_RUNTIME_SECRET_FLY_BROWSER_SECRET": "padded==",
            "CLOUD_RUN_RUNTIME_SECRET_GA_PRIVATE_KEY": "line 1\nline 2\n",
            "CLOUD_RUN_RUNTIME_SECRET_GOOGLE_REFRESH_TOKEN": "",
            "GITHUB_RUNTIME_SECRETS": '{"DATABASE_URL":"old"}',
            "SENTRY_AUTH_TOKEN": "separate-step",
        }), {"FLY_BROWSER_SECRET": "padded==", "GA_PRIVATE_KEY": "line 1\nline 2\n"})

    def test_inventory_accepts_ready_serving_revision_without_candidate_metadata(self):
        code = """
import json
from unittest.mock import patch
from prepare_cloud_run_production import current_runtime, RUNTIME_ACCOUNT, SERVICE, SECRET_PREFIX

revision = SERVICE + "-00012-abc"
service = {"status": {"traffic": [{"revisionName": revision, "percent": 100}]}}
spec = {"metadata": {"name": revision, "labels": {"serving.knative.dev/service": SERVICE}},
        "status": {"conditions": [{"type": "Ready", "status": "True"}]},
        "spec": {"serviceAccountName": RUNTIME_ACCOUNT, "containers": [{"env": [
            {"name": "PYTHON_RUNTIME_TOKEN_SECRET", "valueFrom": {"secretKeyRef": {
                "name": SECRET_PREFIX + "python-runtime-token-secret", "key": "5"}}},
        ]}]}}
with patch("prepare_cloud_run_production.describe_service", return_value=service), patch(
    "prepare_cloud_run_production.run", return_value=json.dumps(spec)
):
    actual, entries, refs = current_runtime()
    assert actual == revision
    assert refs["PYTHON_RUNTIME_TOKEN_SECRET"]["key"] == "5"
    assert refs.keys() == entries.keys()
"""
        scripts = Path(__file__).resolve().parent
        result = subprocess.run([sys.executable, "-c", code], cwd=scripts,
                                env={**os.environ, "CLOUD_RUN_ENVIRONMENT": "production"}, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_production_runtime_keeps_web_retrieval_and_rejects_cross_environment(self):
        code = '''
from prepare_cloud_run_production import settings
from deploy_cloud_run_staging import public_config, validate_template, SECRET_PREFIX, RUNTIME_ACCOUNT, REQUIRED_SECRET_KEYS
from test_prepare_worker_runtime import fixture
source = fixture("production") | {"TURSO_AUTH_TOKEN": "legacy-secret", "TURSO_CONNECTION_URL": "libsql://legacy.invalid", "UPLOADTHING_TOKEN": "synthetic-upload", "VECTORIZE_WORKER_URL": "https://web.invalid", "VECTORIZE_SHARED_SECRET": "web-key",
    "BACKGROUND_VECTORIZE_SHARED_SECRET": "worker-key", "FEATURE_EXISTING": "0"}
values, public = settings(source, {"BACKGROUND_VECTORIZE_WORKER_URL": "https://zyx-vector-api-background.16922204.workers.dev"})
assert values["QUEUE_PROVIDER"] == "cloud-tasks"
assert values["VECTORIZE_WORKER_URL"] == "https://web.invalid"
assert values["VECTORIZE_SHARED_SECRET"] == "web-key"
assert settings(source, {"BACKGROUND_VECTORIZE_WORKER_URL": "https://worker.invalid"}) == (values, public)
assert settings({key: value for key, value in source.items() if key != "BACKGROUND_VECTORIZE_SHARED_SECRET"},
                {"BACKGROUND_VECTORIZE_WORKER_URL": "https://zyx-vector-api-background.16922204.workers.dev"}) == (values, public)
assert "FEATURE_EXISTING" not in values
assert "DATABASE_URL" not in public
assert "FLY_BROWSER_SECRET" not in public
assert values["FLY_BROWSER_SECRET"] == source["FLY_BROWSER_SECRET"]
assert values["AUTHORING_VERIFICATION_BROWSER_PROVIDER"] == public["AUTHORING_VERIFICATION_BROWSER_PROVIDER"] == "fly"
assert values["AUTHORING_VERIFICATION_FLY_BROWSER_VERSION"] == "151.0.7922.34"
assert values["FLY_BROWSER_URL"] == values["DIKTAT_RENDERER_URL"] == "https://zyx-browser.fly.dev"
assert values["CODING_BROWSER_PROVIDER"] == "fly"
assert not {"STEEL_API_KEY", "DIKTAT_RENDERER_SECRET", "TURSO_AUTH_TOKEN", "TURSO_CONNECTION_URL", "UPLOADTHING_TOKEN"} & values.keys()
assert public["NEXT_PUBLIC_APP_URL"] == "https://app.zyxacademy.com"
split_values, split_public = settings(source, {
    "NEXT_PUBLIC_MARKETING_URL": "https://www.zyxacademy.com",
    "NEXT_PUBLIC_LMS_URL": "https://app.zyxacademy.com",
    "NEXT_PUBLIC_RELEASE_CHANNEL": "stable",
})
assert split_public["NEXT_PUBLIC_MARKETING_URL"] == "https://www.zyxacademy.com"
assert split_public["NEXT_PUBLIC_LMS_URL"] == "https://app.zyxacademy.com"
assert split_public["NEXT_PUBLIC_RELEASE_CHANNEL"] == "stable"
assert split_values["ZYX_MCP_ENVIRONMENT"] == "production"
assert SECRET_PREFIX == "zyx-production-web-"
from deploy_cloud_run_staging import verify_database
from unittest.mock import patch
with patch("deploy_cloud_run_staging.read_secret", return_value=source["DATABASE_URL"]), patch("deploy_cloud_run_staging.command", return_value='{"state":"pending"}'):
    try: verify_database({"DATABASE_URL": {}})
    except ValueError: pass
    else: raise AssertionError("pending production schema accepted")
for unsafe in [fixture("staging"), source | {"NEXT_PUBLIC_APP_URL": "https://evil.invalid"}]:
    try: settings(unsafe, {})
    except ValueError: pass
    else: raise AssertionError("cross-environment runtime accepted")
assert public_config('{"NEXT_PUBLIC_APP_URL":"https://app.zyxacademy.com"}')["NEXT_PUBLIC_APP_URL"] == "https://app.zyxacademy.com"
for origin in ["https://staging.zyxacademy.com", "https://app-staging.zyxacademy.com", "https://www.zyxacademy.com/path", "https://app.zyxacademy.com/path", "https://www.zyxacademy.com@evil.invalid"]:
    try: public_config('{"NEXT_PUBLIC_APP_URL":"' + origin + '"}')
    except ValueError: pass
    else: raise AssertionError("invalid production origin accepted")
'''
        scripts = Path(__file__).resolve().parent
        result = subprocess.run([sys.executable, "-c", code], cwd=scripts,
                                env={**os.environ, "CLOUD_RUN_ENVIRONMENT": "production"}, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_prepared_candidate_validates_with_production_feature_inputs(self):
        code = '''
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from deploy_cloud_run_staging import SECRET_PREFIX, SERVICE, validate_template
from prepare_cloud_run_production import SECRET_ENV_PREFIX, main
from test_prepare_worker_runtime import fixture

def reference(key, value=None):
    return {"name": SECRET_PREFIX + key.lower().replace("_", "-"), "key": "8"}

source = fixture("production")
database = source.pop("DATABASE_URL")
variables = {key: source.pop(key) for key in (
    "STORAGE_PROVIDER_MODE", "AWS_REGION", "NEON_STORAGE_BUCKET", "AWS_ENDPOINT_URL_S3",
    "DIKTAT_RENDERER_URL", "FLY_BROWSER_URL", "NEXT_PUBLIC_APP_URL",
)}
source.update({
    "CF_AI_GATEWAY_URL": "https://gateway.invalid", "CF_AI_GATEWAY_TOKEN": "synthetic-gateway-token",
    "PYTHON_RUNTIME_TOKEN_SECRET": "synthetic-python-token",
    "ZYRA_CONTROL_PLANE_URL": "https://control.invalid", "ZYRA_CONTROL_PLANE_TOKEN": "synthetic-control-token",
    "FEATURE_DIKTAT_AI": "1", "FEATURE_DRIVE_EDITOR_SYNC": "0",
    "FEATURE_GRAPH": "0", "FEATURE_MATERIAL_LIVE": "1",
    "FEATURE_REFLECTION": "0", "FEATURE_REFLECTION_EMAIL": "1",
})
for live_value, image_value in (("0", "1"), ("1", "0")):
    bindings = {SECRET_ENV_PREFIX + key: value for key, value in
                (source | {"FEATURE_ZYRA_IMAGE_INPUT_V1": image_value}).items()}
    configured = variables | {
        "FEATURE_LIVE": live_value, "FEATURE_PKA": "1", "FEATURE_GRAPH": "1", "FEATURE_UNRECOGNIZED": "0",
        "NEXT_PUBLIC_FEATURE_ZYRA_IMAGE_INPUT_V1": image_value,
    }
    current = (SERVICE + "-00012-abc", {"QUEUE_PROVIDER": {"value": "cloud-tasks"}}, {
        "DATABASE_URL": reference("DATABASE_URL"),
        "FEATURE_MATERIAL_LIVE": reference("FEATURE_MATERIAL_LIVE"),
    })
    with (
        TemporaryDirectory() as directory,
        patch.dict(os.environ, bindings | {
            "CLOUD_RUN_ENVIRONMENT": "production", "GITHUB_REPOSITORY": "soezyxstt/zyxacademy",
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "workflow_dispatch", "CLOUD_RUN_OPERATION": "candidate",
            "GITHUB_RUNTIME_VARS": json.dumps(configured), "RUNNER_TEMP": directory,
        }, clear=True),
        patch("prepare_cloud_run_production.current_runtime", return_value=current),
        patch("prepare_cloud_run_production.read_secret", return_value=database),
        patch("prepare_cloud_run_production.secret_version", side_effect=reference) as secret_version,
        patch("prepare_cloud_run_production.validate_vectorize"),
    ):
        main()
        spec = json.loads((Path(directory) / "cloud-run-spec.json").read_text())
        public = json.loads((Path(directory) / "cloud-run-public.json").read_text())
        refs = validate_template(spec, public)
        assert refs["DATABASE_URL"] == reference("DATABASE_URL")
        assert public["NEXT_PUBLIC_FEATURE_ZYRA_IMAGE_INPUT_V1"] == image_value
        flags = {entry["name"]: entry["value"] for entry in spec["containers"][0]["env"]
                 if entry["name"].startswith("FEATURE_")}
        assert flags == {"FEATURE_LIVE": live_value, "FEATURE_ZYRA_IMAGE_INPUT_V1": image_value}
        assert all(not call.args[0].startswith("FEATURE_") for call in secret_version.call_args_list)
'''
        scripts = Path(__file__).resolve().parent
        result = subprocess.run([sys.executable, "-c", code], cwd=scripts,
                                env={**os.environ, "CLOUD_RUN_ENVIRONMENT": "production"}, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_production_fly_candidate_and_pre_cutover_rollback(self):
        code = '''
from email.message import Message
from io import BytesIO
import os
from unittest.mock import Mock, patch
from deploy_cloud_run_staging import (BROWSER_IDENTITY_KEYS, LEGACY_PRODUCTION_RENDERER,
    PLAIN_RUNTIME_KEYS, REQUIRED_SECRET_KEYS, RUNTIME_ACCOUNT, SECRET_PREFIX, SERVICE, change_traffic, validate_template, verify_fly_browser)
from prepare_cloud_run_production import settings
from test_prepare_worker_runtime import fixture

values, public = settings(fixture("production") | {"ZYRA_CONTROL_PLANE_URL": "https://control.invalid"}, {})
plain = {key: {"name": key, "value": value} for key, value in values.items() if key in PLAIN_RUNTIME_KEYS or key in public}
def reference(name, prefix=SECRET_PREFIX):
    return {"name": name, "valueFrom": {"secretKeyRef": {"name": prefix + name.lower().replace("_", "-"), "key": "8"}}}
keys = REQUIRED_SECRET_KEYS | {"FLY_BROWSER_SECRET", "CF_API_TOKEN"}
refs = {key: reference(key) for key in keys}
def spec(entries):
    return {"serviceAccountName": RUNTIME_ACCOUNT, "containers": [{"env": list(entries.values())}]}

candidate = plain | refs
pinned = validate_template(spec(candidate), public)
assert pinned["FLY_BROWSER_SECRET"] == {"name": "zyx-production-web-fly-browser-secret", "key": "8"}
def rejects(entries, config=public):
    try: validate_template(spec(entries), config)
    except ValueError: pass
    else: raise AssertionError("invalid candidate accepted")
rejects(candidate | {"FLY_BROWSER_SECRET": reference("FLY_BROWSER_SECRET", "zyx-staging-web-")})
rejects(candidate | {"STEEL_API_KEY": reference("STEEL_API_KEY")})
rejects(candidate | {"UPLOADTHING_TOKEN": reference("UPLOADTHING_TOKEN")})
retired_flags = {
    "FEATURE_GRAPH": {"name": "FEATURE_GRAPH", "value": "0"},
    "FEATURE_MATERIAL_LIVE": reference("FEATURE_MATERIAL_LIVE"),
    "FEATURE_PKA": {"name": "FEATURE_PKA", "value": "1"},
    "FEATURE_REFLECTION": {"name": "FEATURE_REFLECTION", "value": "1"},
}
rejects(candidate | retired_flags)
version = "AUTHORING_VERIFICATION_FLY_BROWSER_VERSION"
rejects(candidate | {version: {"name": version, "value": "1.2.3.4"}}, public | {version: "1.2.3.4"})

legacy = {key: value for key, value in candidate.items() if key not in BROWSER_IDENTITY_KEYS | {"FLY_BROWSER_SECRET", "FLY_BROWSER_URL"}}
for key, value in {"AUTHORING_VERIFICATION_BROWSER_PROVIDER": "steel", "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION": "158.0.8127.88",
                   "DIKTAT_RENDERER_URL": LEGACY_PRODUCTION_RENDERER}.items():
    legacy[key] = {"name": key, "value": value}
for key in ("STEEL_API_KEY", "DIKTAT_RENDERER_SECRET", "GEMINI_API_KEY", "UPLOADTHING_TOKEN"):
    legacy[key] = reference(key)
legacy.update(retired_flags)
legacy_refs = validate_template(spec(legacy), public, allow_browser_transition=True, existing_revision=True)
assert "STEEL_API_KEY" in legacy_refs
assert not retired_flags.keys() & legacy_refs.keys()
rejects(legacy)

def fly_responses(pin):
    health = BytesIO(('{"ok":true,"browserVersion":"' + pin + '"}').encode())
    pdf = BytesIO(b"%PDF-example")
    pdf.headers = Message()
    pdf.headers["Content-Type"] = "application/pdf"
    return [health, pdf]

opener = Mock()
opener.open.side_effect = fly_responses(public[version])
with patch("deploy_cloud_run_staging.build_opener", return_value=opener), patch("deploy_cloud_run_staging.read_secret", return_value="synthetic-fly-secret") as read_secret:
    verify_fly_browser(spec(candidate), pinned)
    read_secret.assert_called_once_with(pinned["FLY_BROWSER_SECRET"])
    assert opener.open.call_args_list[0].args[0] == "https://zyx-browser.fly.dev/health"
    request = opener.open.call_args_list[1].args[0]
    assert request.full_url == "https://zyx-browser.fly.dev/render"
    assert request.get_header("Authorization") == "Bearer synthetic-fly-secret"

sha = "f" * 40
revision = SERVICE + "-r123a1"
previous = SERVICE + "-r122a1"
before = {"status": {"traffic": [{"revisionName": previous, "percent": 100}]}}
after = {"status": {"traffic": [{"revisionName": revision, "percent": 100}], "url": "https://production.run.app"}}
older_pin = "150.0.1.1"
older_candidate = candidate | {version: {"name": version, "value": older_pin},
                               "FLY_BROWSER_SECRET": {"name": "FLY_BROWSER_SECRET", "valueFrom": {"secretKeyRef": {
                                   "name": pinned["FLY_BROWSER_SECRET"]["name"], "key": "7"}}}}
for operation, entries, chromium in (("promote", candidate, public[version]),
                                     ("rollback", older_candidate, older_pin),
                                     ("rollback", legacy, None)):
    data = {"spec": spec(entries), "metadata": {"labels": {"zyx-source-sha": sha}}}
    for healthy in ((True, False) if chromium else (True,)):
        timeline = Mock()
        opener = Mock()
        timeline.attach_mock(opener.open, "open_fly")
        opener.open.side_effect = fly_responses(chromium) if healthy and chromium else OSError("Fly unavailable")
        with (
            patch.dict(os.environ, {"CLOUD_RUN_REVISION": revision, "GITHUB_SHA": sha}),
            patch("deploy_cloud_run_staging.check_revision", return_value=(data, "verified-digest")),
            patch("deploy_cloud_run_staging.verify_database"),
            patch("deploy_cloud_run_staging.read_tag", return_value="https://tagged.run.app"),
            patch("deploy_cloud_run_staging.smoke"),
            patch("deploy_cloud_run_staging.build_opener", return_value=opener) as build_opener,
            patch("deploy_cloud_run_staging.read_secret", return_value="synthetic-fly-secret") as read_secret,
            patch("deploy_cloud_run_staging.describe_service", side_effect=[before, after]),
            patch("deploy_cloud_run_staging.run", timeline.update_traffic),
            patch("deploy_cloud_run_staging.summarize"),
        ):
            if not healthy:
                try: change_traffic(public, before, operation)
                except OSError as error: assert str(error) == "Fly unavailable"
                else: raise AssertionError("unhealthy Fly revision moved traffic")
                assert [call[0] for call in timeline.mock_calls] == ["open_fly"]
                read_secret.assert_not_called()
                continue
            change_traffic(public, before, operation)
            expected = ["open_fly", "open_fly", "update_traffic"] if chromium else ["update_traffic"]
            assert [call[0] for call in timeline.mock_calls] == expected
            if chromium:
                read_secret.assert_called_once_with(entries["FLY_BROWSER_SECRET"]["valueFrom"]["secretKeyRef"])
            else:
                build_opener.assert_not_called()
                read_secret.assert_not_called()
'''
        scripts = Path(__file__).resolve().parent
        result = subprocess.run([sys.executable, "-c", code], cwd=scripts,
                                env={**os.environ, "CLOUD_RUN_ENVIRONMENT": "production"}, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
