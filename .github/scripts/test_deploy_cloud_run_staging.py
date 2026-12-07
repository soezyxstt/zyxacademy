import copy
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch
from staging_authoring_browser import staging_browser_settings

from deploy_cloud_run_staging import (
    FLY_STAGING_URL, LEGACY_STAGING_RENDERER, REQUIRED_SECRET_KEYS, REVISION, RUNTIME_ACCOUNT, STAGING,
    candidate_env_flags, change_traffic, fly_candidate_binding_flags,
    IMAGE, prepare, public_config, pushed_image, release, resolve_candidate_queue_provider,
    traffic, validate_template,
)


CONFIG = {"NEXT_PUBLIC_APP_URL": "https://app-staging.zyxacademy.com"}
CANDIDATE = "zyx-academy-staging-web-r123a1"
PREVIOUS = "zyx-academy-staging-web-r122a1"


def service_with_traffic(revision):
    return {"status": {"traffic": [{"revisionName": revision, "percent": 100},
                                   {"revisionName": CANDIDATE, "tag": "isolated"}],
                       "url": "https://staging.run.app"}}


def spec():
    endpoint = f"https://{STAGING['branch']}.storage.c-3.ap-southeast-1.aws.neon.tech"
    settings = {
        **CONFIG,
        "ZYX_ENVIRONMENT": "staging",
        "ZYX_MCP_ENVIRONMENT": "staging",
        "BETTER_AUTH_URL": CONFIG["NEXT_PUBLIC_APP_URL"],
        "STORAGE_PROVIDER_MODE": "neon",
        "NEON_STORAGE_BUCKET": STAGING["bucket"],
        "AWS_REGION": "ap-southeast-1",
        "AWS_ENDPOINT_URL_S3": endpoint,
        "QUEUE_ENVIRONMENT": STAGING["queueEnvironment"],
        "DIKTAT_RENDERER_URL": LEGACY_STAGING_RENDERER,
        "COMPUTE_SERVICE_URL": f"https://{STAGING['branch']}-zyxcompute.compute.c-3.ap-southeast-1.aws.neon.tech",
        "CF_ACCOUNT_ID": "fake-staging-account",
        "ZYRA_CONTROL_PLANE_URL": "https://zyra-control-plane.example.workers.dev",
    }
    secrets = REQUIRED_SECRET_KEYS | {
        "CF_BROWSER_API_TOKEN", "DIKTAT_RENDERER_SECRET",
    }
    env = ([{"name": name, "value": value} for name, value in settings.items()] +
           [{"name": name, "valueFrom": {"secretKeyRef": {"name": "zyx-staging-web-" + name.lower().replace("_", "-"),
                                                          "key": "1"}}} for name in secrets])
    return {"serviceAccountName": RUNTIME_ACCOUNT, "containers": [{"env": env}]}


class CloudRunStagingTest(unittest.TestCase):
    def test_push_digest_requires_one_registry_receipt_for_the_exact_release_tag(self):
        digest = "sha256:" + "a" * 64
        receipt = f"release-123: digest: {digest} size: 2629"
        image = f"{IMAGE}:release-123"
        self.assertEqual(pushed_image(image, "existing layer\n" + receipt), f"{IMAGE}@{digest}")
        for invalid in (receipt.replace("release-123", "other"), receipt + "\n" + receipt, ""):
            with self.assertRaisesRegex(ValueError, "exactly one digest"):
                pushed_image(image, invalid)

    def test_missing_python_ticket_key_blocks_deployment(self):
        candidate = spec()
        entries = candidate["containers"][0]["env"]
        entries[:] = [item for item in entries if item["name"] != "PYTHON_RUNTIME_TOKEN_SECRET"]
        with self.assertRaisesRegex(ValueError, "missing required Secret Manager references"):
            validate_template(candidate, CONFIG)

    def test_missing_ai_gateway_or_control_plane_settings_block_deployment(self):
        for key in ("CF_AI_GATEWAY_URL", "CF_AI_GATEWAY_TOKEN", "ZYRA_CONTROL_PLANE_TOKEN"):
            candidate = spec()
            entries = candidate["containers"][0]["env"]
            entries[:] = [item for item in entries if item["name"] != key]
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "missing required Secret Manager references"):
                validate_template(candidate, CONFIG)

        candidate = spec()
        entries = candidate["containers"][0]["env"]
        entries[:] = [item for item in entries if item["name"] != "ZYRA_CONTROL_PLANE_URL"]
        with self.assertRaisesRegex(ValueError, "missing ZYRA_CONTROL_PLANE_URL"):
            validate_template(candidate, CONFIG)

        # ZYRA_CONTROL_PLANE_URL is accepted as a pinned Secret Manager reference as well as plaintext.
        entries.append({
            "name": "ZYRA_CONTROL_PLANE_URL",
            "valueFrom": {"secretKeyRef": {"name": "zyx-staging-web-zyra-control-plane-url", "key": "1"}},
        })
        validate_template(candidate, CONFIG)

    def test_cloud_run_jobs_require_manual_staging_dispatch(self):
        text = (Path(__file__).resolve().parents[1] / 'workflows/deploy-cloud-run-staging.yml').read_text()
        triggers = text.split('\non:\n', 1)[1].split('\npermissions:', 1)[0]
        self.assertEqual(re.findall(r'^  ([\w_]+):', triggers, re.MULTILINE), ['workflow_dispatch'])
        jobs = re.findall(r'^  ([\w-]+):\n(?:    needs: .+\n)?    if: (.+)\n    environment: (.+)$', text, re.MULTILINE)
        self.assertEqual({name: environment for name, _, environment in jobs},
                         {'release': 'staging-cloud-run', 'import-secrets': 'staging',
                          'fly-preflight': 'staging', 'fly-cloud-run-readiness': 'staging-cloud-run',
                          'fly-candidate-secret': 'staging', 'marketing-release': 'staging-cloud-run'})
        for name, condition, _ in jobs:
            for event in ('push', 'pull_request', 'workflow_call', 'workflow_dispatch'):
                for branch in ('staging', 'main'):
                    for operation in ('candidate', 'promote', 'rollback', 'import-secrets', 'fly-preflight', 'fly-candidate',
                                      'marketing-candidate', 'marketing-promote', 'marketing-rollback'):
                        values = {'github.event_name': event, 'github.repository': 'soezyxstt/zyxacademy',
                                  'github.ref': f'refs/heads/{branch}', 'inputs.operation': operation,
                                  'needs.fly-candidate-secret.result': 'success'}
                        expression = re.sub(r'(?:github|inputs|needs)\.[\w.-]+',
                                            lambda match: repr(values[match.group()]), condition).replace('always()', 'True').replace('!cancelled()', 'True')
                        with self.subTest(condition=condition, event=event, branch=branch, operation=operation):
                            expected_operation = operation in {
                                'release': ('candidate', 'promote', 'rollback', 'fly-candidate'),
                                'fly-candidate-secret': ('fly-candidate',),
                                'import-secrets': ('import-secrets',),
                                'fly-preflight': ('fly-preflight',),
                                'fly-cloud-run-readiness': ('fly-preflight',),
                                'marketing-release': ('marketing-candidate', 'marketing-promote', 'marketing-rollback'),
                            }[name]
                            self.assertEqual(eval(expression.replace('&&', 'and').replace('||', 'or'), {'__builtins__': {}}),
                                             event == 'workflow_dispatch' and branch == 'staging' and expected_operation)

    def test_candidate_pins_only_the_staging_fly_secret(self):
        self.assertEqual(fly_candidate_binding_flags("steel", []), [])
        self.assertEqual(fly_candidate_binding_flags("fly", [], "4"),
                         ["--update-secrets", "FLY_BROWSER_SECRET=zyx-staging-web-fly-browser-secret:4"])
        for version in ("", "latest", "0", "4,OTHER=wrong"):
            with self.assertRaisesRegex(ValueError, "numeric version"):
                fly_candidate_binding_flags("fly", [], version)
        with self.assertRaisesRegex(ValueError, "only valid"):
            fly_candidate_binding_flags("steel", [], "4")

    def test_traffic_dispatch_requires_an_exact_revision(self):
        sha = "f" * 40
        with tempfile.TemporaryDirectory() as temp:
            env = {
                "GITHUB_REPOSITORY": "soezyxstt/zyxacademy",
                "GITHUB_REF": "refs/heads/staging",
                "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_SHA": sha,
                "CLOUD_RUN_WORKLOAD_IDENTITY_PROVIDER": "projects/1/locations/global/workloadIdentityPools/staging/providers/github",
                "CLOUD_RUN_PREFLIGHT_DATABASE_VERSION": "1",
                "CLOUD_RUN_PUBLIC_CONFIG": '{"NEXT_PUBLIC_APP_URL":"https://app-staging.zyxacademy.com"}',
                "RUNNER_TEMP": temp,
            }
            with patch.dict("os.environ", env, clear=True), patch("deploy_cloud_run_staging.command", return_value=sha):
                for operation, revision in (("promote", CANDIDATE), ("rollback", PREVIOUS)):
                    with self.subTest(operation=operation):
                        with patch.dict("os.environ", {"CLOUD_RUN_OPERATION": operation, "CLOUD_RUN_REVISION": revision}):
                            self.assertEqual(prepare(), CONFIG | staging_browser_settings() if operation == "promote" else CONFIG)
                        for invalid in ("", "latest", "zyx-academy-production-web-r123a1"):
                            with patch.dict("os.environ", {"CLOUD_RUN_OPERATION": operation, "CLOUD_RUN_REVISION": invalid}):
                                with self.assertRaisesRegex(ValueError, "An exact revision is required"):
                                    prepare()

    def test_rejects_non_staging_or_unlisted_build_settings(self):
        self.assertEqual(public_config('{"NEXT_PUBLIC_APP_URL":"https://app-staging.zyxacademy.com"}'), CONFIG)
        # Legacy staging marketing host stays accepted during the transition.
        self.assertEqual(public_config('{"NEXT_PUBLIC_APP_URL":"https://staging.zyxacademy.com"}')["NEXT_PUBLIC_APP_URL"],
                         "https://staging.zyxacademy.com")
        for origin in ("https://www.zyxacademy.com", "https://app.zyxacademy.com", "https://app-staging.zyxacademy.com@untrusted.com",
                       "https://app-staging.zyxacademy.com/anything", "https://arbitrary.workers.dev"):
            with self.subTest(origin=origin), self.assertRaises(ValueError):
                public_config(f'{{"NEXT_PUBLIC_APP_URL":"{origin}"}}')
        with self.assertRaises(ValueError):
            public_config('{"NEXT_PUBLIC_APP_URL":"https://app-staging.zyxacademy.com","DATABASE_URL":"value"}')
        with self.assertRaises(ValueError):
            public_config('{"NEXT_PUBLIC_APP_URL":"https://app-staging.zyxacademy.com","NEXT_PUBLIC_STAGING_MEDIA_ORIGIN":"https://cdn.zyxacademy.com"}')

    def test_requires_exact_staging_runtime_and_pinned_scoped_secrets(self):
        original = spec()
        validate_template(original, CONFIG)
        for key, value in (("DATABASE_URL", {"value": "server-secret"}),
                           ("CLOUD_RUN_ORIGIN_TOKEN", {"valueFrom": {"secretKeyRef": {
                               "name": "zyx-staging-web-origin", "key": "latest"}}}),
                           ("NODE_OPTIONS", {"valueFrom": {"secretKeyRef": {
                               "name": "zyx-staging-web-node-options", "key": "1"}}}),
                           ("NODE_ENV", {"value": "development"}),
                           ("ZYX_ENVIRONMENT", {"value": "production"}),
                           ("NEXT_PUBLIC_APP_URL", {"value": "https://www.zyxacademy.com"}),
                           ("NEON_STORAGE_BUCKET", {"value": "zyx-production"})):
            changed = copy.deepcopy(original)
            entries = changed["containers"][0]["env"]
            entries[:] = [entry for entry in entries if entry["name"] != key] + [{"name": key, **value}]
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_template(changed, CONFIG)

    def test_staging_browser_transition_keeps_other_runtime_settings_strict(self):
        steel = {"AUTHORING_VERIFICATION_BROWSER_PROVIDER": "steel",
                 "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION": "158.0.8127.88"}
        desired = CONFIG | steel
        previous = spec()
        validate_template(previous, desired, allow_browser_transition=True)
        with self.assertRaisesRegex(ValueError, "public settings do not match"):
            validate_template(previous, desired)
        candidate = spec()
        entries = candidate["containers"][0]["env"]
        entries.extend({"name": key, "value": value} for key, value in steel.items())
        validate_template(candidate, desired)
        validate_template(candidate, CONFIG, allow_browser_transition=True)
        entries[:] = [entry for entry in entries if entry["name"] != "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION"]
        with self.assertRaisesRegex(ValueError, "previous browser identity is invalid"):
            validate_template(candidate, desired, allow_browser_transition=True)
        with self.assertRaisesRegex(ValueError, "public settings do not match"):
            validate_template(candidate, desired)

    def test_live_candidate_preflight_accepts_only_known_retired_bindings(self):
        live = spec()
        entries = live["containers"][0]["env"]
        retired_ref = {"name": "GEMINI_API_KEY", "valueFrom": {"secretKeyRef": {
            "name": "zyx-staging-web-gemini-api-key", "key": "1"}}}
        entries.append(retired_ref)
        config = CONFIG | staging_browser_settings()
        service = {"spec": {"template": {"spec": live}},
                   "status": {"conditions": [{"type": "Ready", "status": "True"}]}}
        with (
            patch.dict("os.environ", {"CLOUD_RUN_OPERATION": "candidate"}),
            patch("deploy_cloud_run_staging.prepare", return_value=config),
            patch("deploy_cloud_run_staging.describe_service", return_value=service),
            patch("deploy_cloud_run_staging.verify_database") as verify_database,
            patch("deploy_cloud_run_staging.candidate") as deploy_candidate,
        ):
            release()
            deploy_candidate.assert_called_once_with(config, service)
            self.assertNotIn("GEMINI_API_KEY", verify_database.call_args.args[0])
            self.assertIn("CF_AI_GATEWAY_TOKEN", verify_database.call_args.args[0])
            for unknown in ({**retired_ref, "name": "GEMINI_API_KEY_5"},
                            {"name": "UPLOADTHING_UNRECOGNIZED", "value": "unexpected"},
                            {"name": "FEATURE_UNRECOGNIZED", "value": "1"}):
                entries.append(unknown)
                with self.subTest(key=unknown["name"]), self.assertRaisesRegex(ValueError, unknown["name"]):
                    release()
                entries.pop()
            deploy_candidate.assert_called_once()

        self.assertIn("GEMINI_API_KEY", validate_template(live, config, allow_browser_transition=True))
        with self.assertRaisesRegex(ValueError, "contains retired environment settings"):
            validate_template(live, CONFIG)

    def test_accepts_gateway_route_and_byok_aliases_and_rejects_provider_keys_in_plaintext(self):
        candidate = spec()
        entries = candidate["containers"][0]["env"]
        entries.extend({"name": key, "value": value} for key, value in (
            ("AI_META_GATEWAY_ROUTE", "custom-meta"), ("AI_META_MODEL_5", "muse-spark-1.2-contributor"),
            ("AI_META_BYOK_ALIASES", "meta-1,meta-2")))
        validate_template(candidate, CONFIG)
        entries.append({"name": "AI_META_API_KEY", "value": "test"})
        with self.assertRaises(ValueError):
            validate_template(candidate, CONFIG)

    def test_accepts_expo_and_capacitor_staging_app_links_fingerprints_in_plaintext(self):
        candidate = spec()
        candidate["containers"][0]["env"].append({
            "name": "ANDROID_APP_LINKS_EXPO_STAGING_SHA256_FINGERPRINTS",
            "value": ":".join(["AA"] * 32),
        })
        candidate["containers"][0]["env"].append({
            "name": "ANDROID_APP_LINKS_NIGHTLY_SHA256_FINGERPRINTS",
            "value": ":".join(["BB"] * 32),
        })
        validate_template(candidate, CONFIG)

    def test_ignores_tagged_revisions_without_traffic(self):
        self.assertTrue(REVISION.fullmatch(CANDIDATE))
        self.assertEqual(traffic(service_with_traffic(PREVIOUS)), {PREVIOUS: 100})

    def test_rollback_accepts_only_known_retired_bindings_on_previous_revision(self):
        previous_spec = spec()
        entries = previous_spec["containers"][0]["env"]
        entries.extend([
            {"name": "AUTHORING_VERIFICATION_BROWSER_PROVIDER", "value": "steel"},
            {"name": "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION", "value": "158.0.8127.88"},
            {"name": "UPLOADTHING_TOKEN", "value": "fixture-token"},
            {"name": "GEMINI_API_KEY", "valueFrom": {"secretKeyRef": {
                "name": "zyx-staging-web-gemini-api-key", "key": "1"}}},
            {"name": "STEEL_API_KEY", "valueFrom": {"secretKeyRef": {
                "name": "zyx-staging-web-steel-api-key", "key": "1"}}},
            {"name": "TURSO_AUTH_TOKEN", "valueFrom": {"secretKeyRef": {
                "name": "zyx-staging-web-turso-auth-token", "key": "1"}}},
        ])
        before, after = service_with_traffic(CANDIDATE), service_with_traffic(PREVIOUS)
        rollback_url = "https://rollback.run.app"
        before["status"]["traffic"].append({"revisionName": PREVIOUS, "tag": "rollback", "url": rollback_url})
        with (
            patch.dict("os.environ", {"CLOUD_RUN_REVISION": PREVIOUS}),
            patch("deploy_cloud_run_staging.check_revision", return_value=({"spec": previous_spec}, "verified-digest")),
            patch("deploy_cloud_run_staging.verify_database") as verify_database,
            patch("deploy_cloud_run_staging.smoke") as smoke,
            patch("deploy_cloud_run_staging.describe_service", side_effect=[before, after]),
            patch("deploy_cloud_run_staging.run") as cli,
            patch("deploy_cloud_run_staging.summarize"),
            patch("deploy_cloud_run_staging.build_opener") as fly_opener,
        ):
            for unknown in ({"name": "UPLOADTHING_UNRECOGNIZED", "value": "unexpected"},
                            {"name": "GEMINI_API_KEY_5", "valueFrom": {"secretKeyRef": {
                                "name": "zyx-staging-web-gemini-api-key-5", "key": "1"}}}):
                entries.append(unknown)
                with self.subTest(key=unknown["name"]), self.assertRaisesRegex(ValueError, unknown["name"]):
                    change_traffic(CONFIG, before, "rollback")
                entries.pop()
            cli.assert_not_called()
            verify_database.assert_not_called()
            smoke.assert_not_called()

            change_traffic(CONFIG, before, "rollback")

        fly_opener.assert_not_called()
        self.assertEqual(cli.call_count, 1)
        self.assertIn(f"--to-revisions={PREVIOUS}=100", cli.call_args.args)
        self.assertIn(f"--update-tags=rollback={CANDIDATE}", cli.call_args.args)
        self.assertEqual([call.args[0] for call in smoke.call_args_list], [rollback_url, after["status"]["url"]])

    def test_post_switch_smoke_failure_restores_previous_traffic(self):
        before, after = service_with_traffic(PREVIOUS), service_with_traffic(CANDIDATE)
        with (
            patch.dict("os.environ", {"CLOUD_RUN_REVISION": CANDIDATE, "GITHUB_SHA": "f" * 40}),
            patch("deploy_cloud_run_staging.check_revision", return_value=({
                "spec": spec(), "metadata": {"labels": {"zyx-source-sha": "f" * 40}},
            }, "verified-digest")),
            patch("deploy_cloud_run_staging.verify_database"),
            patch("deploy_cloud_run_staging.read_tag", return_value="https://candidate.run.app"),
            patch("deploy_cloud_run_staging.smoke", side_effect=[None, ValueError("unhealthy")]),
            patch("deploy_cloud_run_staging.describe_service", side_effect=[before, after, after, before]),
            patch("deploy_cloud_run_staging.run") as cli,
        ):
            with self.assertRaisesRegex(SystemExit, "Previous Cloud Run traffic was restored"):
                change_traffic(CONFIG, before, "promote")
        self.assertEqual(cli.call_count, 2)
        self.assertIn(f"--to-revisions={PREVIOUS}=100", cli.call_args.args)

    def test_candidate_tag_fits_cloud_run_combined_length_limit(self):
        from deploy_cloud_run_staging import candidate_tag
        for service in ("zyx-academy-staging-web", "zyx-academy-production-web"):
            with patch("deploy_cloud_run_staging.SERVICE", service):
                tag = candidate_tag("44681066182", "1")
                self.assertEqual(tag, "c-44681066182-1")
                self.assertLessEqual(len(tag) + len(service), 46)

    def test_candidate_preflight_and_template_reject_legacy_queue_provider(self):
        self.assertEqual(resolve_candidate_queue_provider(""), "cloud-tasks")
        self.assertEqual(resolve_candidate_queue_provider("cloud-tasks"), "cloud-tasks")
        for invalid in ("inngest", "noop", "memory", "unknown"):
            with self.subTest(provider=invalid), self.assertRaisesRegex(ValueError, "Unsupported staging QUEUE_PROVIDER"):
                resolve_candidate_queue_provider(invalid)

        sha = "f" * 40
        with tempfile.TemporaryDirectory() as temp:
            env = {
                "GITHUB_REPOSITORY": "soezyxstt/zyxacademy",
                "GITHUB_REF": "refs/heads/staging",
                "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_SHA": sha,
                "CLOUD_RUN_OPERATION": "candidate",
                "CLOUD_RUN_REVISION": "",
                "CLOUD_RUN_WORKLOAD_IDENTITY_PROVIDER": "projects/1/locations/global/workloadIdentityPools/staging/providers/github",
                "CLOUD_RUN_PREFLIGHT_DATABASE_VERSION": "1",
                "CLOUD_RUN_PUBLIC_CONFIG": '{"NEXT_PUBLIC_APP_URL":"https://app-staging.zyxacademy.com"}',
                "RUNNER_TEMP": temp,
                "QUEUE_PROVIDER": "inngest",
            }
            with patch.dict("os.environ", env, clear=True), patch("deploy_cloud_run_staging.command", return_value=sha):
                with self.assertRaisesRegex(ValueError, "Unsupported staging QUEUE_PROVIDER 'inngest'"):
                    prepare()

        legacy_revision = spec()
        entries = legacy_revision["containers"][0]["env"]
        entries.append({"name": "QUEUE_PROVIDER", "value": "inngest"})
        with self.assertRaisesRegex(ValueError, "Invalid staging queue provider"):
            validate_template(legacy_revision, CONFIG)
        with self.assertRaisesRegex(ValueError, "Invalid staging queue provider"):
            validate_template(legacy_revision, CONFIG, allow_browser_transition=True)

    def test_fly_browser_identity_and_steel_to_fly_transition(self):
        fly_config = public_config(
            '{"NEXT_PUBLIC_APP_URL":"https://app-staging.zyxacademy.com","AUTHORING_VERIFICATION_BROWSER_PROVIDER":"fly","AUTHORING_VERIFICATION_FLY_BROWSER_VERSION":"151.0.7922.34"}'
        )
        self.assertEqual(fly_config["AUTHORING_VERIFICATION_BROWSER_PROVIDER"], "fly")
        self.assertEqual(fly_config["AUTHORING_VERIFICATION_FLY_BROWSER_VERSION"], "151.0.7922.34")

        # Transition from live Steel revision to Fly candidate succeeds with allow_browser_transition=True.
        steel_live = spec()
        steel_live["containers"][0]["env"].extend([
            {"name": "AUTHORING_VERIFICATION_BROWSER_PROVIDER", "value": "steel"},
            {"name": "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION", "value": "158.0.8127.88"},
        ])
        validate_template(steel_live, fly_config, allow_browser_transition=True)

        # Fly candidate without FLY_BROWSER_URL / FLY_BROWSER_SECRET is rejected; with both it passes.
        fly_candidate = spec()
        fly_candidate["containers"][0]["env"].extend([
            {"name": "AUTHORING_VERIFICATION_BROWSER_PROVIDER", "value": "fly"},
            {"name": "AUTHORING_VERIFICATION_FLY_BROWSER_VERSION", "value": "151.0.7922.34"},
        ])
        with self.assertRaisesRegex(ValueError, "Cloud Run staging Fly browser and direct renderer bindings are incomplete"):
            validate_template(fly_candidate, fly_config)

        entries = fly_candidate["containers"][0]["env"]
        entries[:] = [entry for entry in entries if entry["name"] not in
                      {"DIKTAT_RENDERER_URL", "DIKTAT_RENDERER_SECRET", "CF_ACCOUNT_ID", "CF_BROWSER_API_TOKEN"}]
        entries.extend([
            {"name": "DIKTAT_RENDERER_URL", "value": FLY_STAGING_URL},
            {"name": "CODING_BROWSER_PROVIDER", "value": "fly"},
            {"name": "FLY_BROWSER_URL", "value": FLY_STAGING_URL},
            {"name": "FLY_BROWSER_SECRET", "valueFrom": {"secretKeyRef": {"name": "zyx-staging-web-fly-browser-secret", "key": "1"}}},
        ])
        validate_template(fly_candidate, fly_config)
        for key in ("FLY_BROWSER_URL", "FLY_BROWSER_SECRET", "DIKTAT_RENDERER_URL",
                    "AUTHORING_VERIFICATION_BROWSER_PROVIDER", "AUTHORING_VERIFICATION_FLY_BROWSER_VERSION"):
            missing = copy.deepcopy(fly_candidate)
            missing["containers"][0]["env"] = [entry for entry in entries if entry["name"] != key]
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_template(missing, fly_config)

    def test_fly_candidate_removes_retired_plain_settings_and_secret_bindings(self):
        def apply_cloud_run_env_flags(template, flags):
            """Simulate Cloud Run inheriting prior revision env with --update-env-vars and --remove-env-vars."""
            next_template = copy.deepcopy(template)
            env_list = next_template["containers"][0]["env"]
            by_name = {item["name"]: item for item in env_list}
            it = iter(flags)
            for flag in it:
                arg = next(it)
                if flag in ("--remove-env-vars", "--remove-secrets"):
                    for key in arg.split(","):
                        by_name.pop(key, None)
                elif flag == "--update-secrets":
                    for pair in arg.split(","):
                        key, value = pair.split("=", 1)
                        name, version = value.split(":", 1)
                        by_name[key] = {"name": key, "valueFrom": {"secretKeyRef": {"name": name, "key": version}}}
                elif flag == "--update-env-vars":
                    for pair in arg.split(","):
                        key, value = pair.split("=", 1)
                        by_name[key] = {"name": key, "value": value}
            next_template["containers"][0]["env"] = list(by_name.values())
            return next_template

        steel_settings = {
            "AUTHORING_VERIFICATION_BROWSER_PROVIDER": "steel",
            "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION": "158.0.8127.88",
        }
        fly_settings = {
            "AUTHORING_VERIFICATION_BROWSER_PROVIDER": "fly",
            "AUTHORING_VERIFICATION_FLY_BROWSER_VERSION": "151.0.7922.34",
        }
        base = spec()
        base["containers"][0]["env"].extend([
            {"name": "FLY_BROWSER_URL", "value": "https://zyx-browser-staging.fly.dev"},
            {"name": "FLY_BROWSER_SECRET", "valueFrom": {"secretKeyRef": {"name": "zyx-staging-web-fly-browser-secret", "key": "1"}}},
        ])

        # Steel -> Fly: inherited Steel pin must be removed and Fly candidate must pass strict validation.
        steel_live = copy.deepcopy(base)
        env_rows = steel_live["containers"][0]["env"]
        env_rows.extend({"name": k, "value": v} for k, v in steel_settings.items())
        retired_plain = {"AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION", "UPLOADTHING_TOKEN", "FEATURE_DIKTAT_AI"}
        retired_secrets = {"CF_BROWSER_API_TOKEN", "DIKTAT_RENDERER_SECRET", "STEEL_API_KEY", "TURSO_AUTH_TOKEN",
                           "GEMINI_API_KEY", "GEMINI_API_KEY_1", "GEMINI_API_KEY_2", "GEMINI_API_KEY_3",
                           "GEMINI_API_KEY_4"}
        env_rows.extend({"name": key, "value": "retired"} for key in retired_plain - steel_settings.keys())
        env_rows.extend({"name": key, "valueFrom": {"secretKeyRef": {
            "name": "zyx-staging-web-" + key.lower().replace("_", "-"), "key": "1"}}}
                        for key in retired_secrets - {row["name"] for row in env_rows})
        original = copy.deepcopy(steel_live)
        validate_template(steel_live, CONFIG | fly_settings, allow_browser_transition=True, existing_revision=True)
        to_fly_flags = candidate_env_flags("cloud-tasks", {**fly_settings, "DIKTAT_RENDERER_URL": FLY_STAGING_URL,
                                                            "CODING_BROWSER_PROVIDER": "fly"}, env_rows)
        self.assertEqual(to_fly_flags[to_fly_flags.index("--remove-env-vars") + 1], ",".join(sorted(retired_plain)))
        self.assertEqual(to_fly_flags[to_fly_flags.index("--remove-secrets") + 1], ",".join(sorted(retired_secrets)))
        bindings = fly_candidate_binding_flags("fly", env_rows)
        fly_inherited = apply_cloud_run_env_flags(steel_live, to_fly_flags + bindings)
        refs = validate_template(fly_inherited, CONFIG | fly_settings)
        self.assertEqual(refs["FLY_BROWSER_SECRET"], {"name": "zyx-staging-web-fly-browser-secret", "key": "1"})
        self.assertEqual(steel_live, original)

    def test_split_deployment_public_config_and_existing_staging_transition(self):
        split_config = public_config(
            '{"NEXT_PUBLIC_APP_URL":"https://app-staging.zyxacademy.com",'
            '"NEXT_PUBLIC_MARKETING_URL":"https://staging.zyxacademy.com",'
            '"NEXT_PUBLIC_LMS_URL":"https://app-staging.zyxacademy.com",'
            '"NEXT_PUBLIC_RELEASE_CHANNEL":"nightly"}'
        )
        self.assertEqual(split_config["NEXT_PUBLIC_MARKETING_URL"], "https://staging.zyxacademy.com")
        self.assertEqual(split_config["NEXT_PUBLIC_LMS_URL"], "https://app-staging.zyxacademy.com")
        self.assertEqual(split_config["NEXT_PUBLIC_RELEASE_CHANNEL"], "nightly")

        # Existing pre-split staging revision passes preflight/rollback transition,
        # while a fresh candidate without split keys fails strict validation.
        legacy_live = spec()
        for entry in legacy_live["containers"][0]["env"]:
            if entry["name"] in ("NEXT_PUBLIC_APP_URL", "BETTER_AUTH_URL"):
                entry["value"] = "https://staging.zyxacademy.com"
        validate_template(legacy_live, split_config, allow_browser_transition=True, existing_revision=True)
        with self.assertRaisesRegex(ValueError, "BETTER_AUTH_URL"):
            validate_template(legacy_live, split_config)

        # Fresh candidate with split keys and updated BETTER_AUTH_URL passes strict validation.
        candidate_spec = spec()
        candidate_spec["containers"][0]["env"].extend([
            {"name": "NEXT_PUBLIC_MARKETING_URL", "value": "https://staging.zyxacademy.com"},
            {"name": "NEXT_PUBLIC_LMS_URL", "value": "https://app-staging.zyxacademy.com"},
            {"name": "NEXT_PUBLIC_RELEASE_CHANNEL", "value": "nightly"},
        ])
        validate_template(candidate_spec, split_config)


if __name__ == "__main__":
    unittest.main()
