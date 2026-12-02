"""Prepare private Neon worker settings from one explicit GitHub environment."""
import argparse
import json
import os
from pathlib import Path
from urllib.parse import urlparse

from cloud_run_runtime import (ALIASES, LEGACY_BROWSER_SECRETS, REQUIRED, RUNTIME_KEYS,
                               STAGING_FLY_ORIGIN, database_target_issue)
from staging_authoring_browser import staging_browser_settings

STAGING_PUBLIC_TARGET_KEYS = {
    "ZYX_ENVIRONMENT", "ZYX_MCP_ENVIRONMENT", "NEXT_PUBLIC_APP_URL", "QUEUE_PROVIDER",
    "STORAGE_PROVIDER_MODE", "AWS_REGION", "AWS_ENDPOINT_URL_S3", "NEON_STORAGE_BUCKET",
    "INNGEST_ENV", "DIKTAT_RENDERER_URL", "FLY_BROWSER_URL",
}


TARGETS = {
    "production": {
        "host": "ep-quiet-math-azyey0mb-pooler.c-3.ap-southeast-1.aws.neon.tech",
        "branch": "br-wandering-butterfly-azi11h8r",
        "bucket": "zyx-production",
        "origin": "https://www.zyxacademy.com",
        "inngest": "production-1bedaa8a",
        "renderer": "https://zyx-diktat-renderer.16922204.workers.dev",
    },
    "staging": {
        "host": "ep-sparkling-lab-azrp3ymj-pooler.c-3.ap-southeast-1.aws.neon.tech",
        "branch": "br-gentle-scene-azq0gp91",
        "bucket": "zyx-staging",
        "origin": "https://staging.zyxacademy.com",
        "inngest": "staging-40f1da25",
        "renderer": STAGING_FLY_ORIGIN,
    },
}
EXPO_IOS_APNS_KEYS = tuple(f"APNS_EXPO_IOS_{environment}_{field}"
                          for environment in ("DEVELOPMENT", "PRODUCTION")
                          for field in ("KEY_ID", "TEAM_ID", "PRIVATE_KEY"))
CI_KEYS = {"NEON_API_KEY", "GITHUB_TOKEN", "VERCEL_TOKEN", "GCP_SERVICE_ACCOUNT_KEY",
           "SKIP_ENV_VALIDATION"}
SECRET_ENV_PREFIX = "NEON_RUNTIME_SECRET_"


def prepare_worker_runtime(environment, secrets, variables):
    if environment not in TARGETS:
        raise ValueError("WORKER_ENVIRONMENT_REQUIRED")
    if not isinstance(secrets, dict) or not isinstance(variables, dict):
        raise ValueError("WORKER_SETTINGS_INVALID")
    target = TARGETS[environment]
    browser_settings = staging_browser_settings() if environment == "staging" else {}
    staging_fly = browser_settings.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER") == "fly"
    if environment == "staging" and not staging_fly:
        raise ValueError("WORKER_STAGING_FLY_PROVIDER_REQUIRED")
    if staging_fly:
        variables = {name: (value.strip().removeprefix("\uFEFF").strip()
                            if name in STAGING_PUBLIC_TARGET_KEYS and isinstance(value, str) else value)
                     for name, value in variables.items()}
        # The running staging worker already uses Neon. Retire the legacy R2
        # selector only here; the exact branch, endpoint, region and bucket are
        # still verified below. Never normalize credentials or production inputs.
        if variables.get("STORAGE_PROVIDER_MODE") == "r2":
            variables["STORAGE_PROVIDER_MODE"] = "neon"
    for source in (secrets, variables):
        for marker in ("ZYX_ENVIRONMENT", "ZYX_MCP_ENVIRONMENT"):
            if source.get(marker) not in (None, "", environment):
                raise ValueError("WORKER_ENVIRONMENT_MISMATCH")
        if source.get("NEXT_PUBLIC_APP_URL") not in (None, "", target["origin"], target["origin"] + "/"):
            raise ValueError("WORKER_APP_ORIGIN_MISMATCH")
    if variables.get("DATABASE_URL") and variables["DATABASE_URL"] != secrets.get("DATABASE_URL"):
        raise ValueError("WORKER_DATABASE_CREDENTIALS_CONFLICT")

    settings = {}
    keys = RUNTIME_KEYS | {name for name in secrets.keys() | variables.keys() if name.startswith("FEATURE_")}
    for name in keys - CI_KEYS:
        value = variables.get(name) or secrets.get(name)
        if not value and name in ALIASES:
            value = variables.get(ALIASES[name]) or secrets.get(ALIASES[name])
        if value is not None and value != "":
            if not isinstance(value, str):
                raise ValueError("WORKER_SETTING_TYPE_INVALID")
            settings[name] = value
    if settings.get("QUEUE_PROVIDER", "cloud-tasks") != "cloud-tasks":
        raise ValueError("WORKER_QUEUE_PROVIDER_INVALID")
    settings["DATABASE_URL"] = secrets.get("DATABASE_URL", "")
    issue = database_target_issue(settings["DATABASE_URL"], target["host"])
    if not issue and urlparse(settings["DATABASE_URL"]).scheme != "postgresql":
        issue = "SCHEME"
    if issue:
        raise ValueError("WORKER_DATABASE_TARGET_MISMATCH:" + issue)

    endpoint = f"https://{target['branch']}.storage.c-3.ap-southeast-1.aws.neon.tech"
    if (settings.get("STORAGE_PROVIDER_MODE") != "neon"
            or settings.get("AWS_REGION") != "ap-southeast-1"
            or settings.get("NEON_STORAGE_BUCKET") != target["bucket"]
            or settings.get("AWS_ENDPOINT_URL_S3") not in (endpoint, endpoint + "/")):
        raise ValueError("WORKER_STORAGE_TARGET_MISMATCH")
    settings.setdefault("INNGEST_ENV", target["inngest"])
    if settings.get("INNGEST_ENV") != target["inngest"]:
        raise ValueError("WORKER_INNGEST_ENV_MISMATCH")
    if settings.get("DIKTAT_RENDERER_URL") not in (target["renderer"], target["renderer"] + "/"):
        raise ValueError("WORKER_PDF_RENDERER_MISMATCH")
    required = (*REQUIRED, "INNGEST_SIGNING_KEY", "COMPUTE_SERVICE_SECRET")
    if not staging_fly:
        required += ("DIKTAT_RENDERER_SECRET", "CF_ACCOUNT_ID")
    for name in required:
        if settings.get("QUEUE_PROVIDER") == "cloud-tasks" and name in ("INNGEST_EVENT_KEY", "INNGEST_SIGNING_KEY"):
            continue
        value = settings.get(name)
        if not value or not value.strip() or value == "[SENSITIVE]":
            raise ValueError("WORKER_SETTING_REQUIRED:" + name)
    if not staging_fly and not (settings.get("CF_BROWSER_API_TOKEN") or settings.get("CF_API_TOKEN")):
        raise ValueError("WORKER_BROWSER_TOKEN_REQUIRED")
    writer_url = variables.get("BACKGROUND_VECTORIZE_WORKER_URL") or secrets.get("BACKGROUND_VECTORIZE_WORKER_URL")
    writer_secret = secrets.get("BACKGROUND_VECTORIZE_SHARED_SECRET")
    if writer_url or writer_secret:
        if (environment != "production"
                or writer_url != "https://zyx-vector-api-background.16922204.workers.dev"
                or not isinstance(writer_secret, str) or not writer_secret.strip() or writer_secret == "[SENSITIVE]"):
            raise ValueError("WORKER_VECTOR_WRITER_TARGET_MISMATCH")
        settings.update(VECTORIZE_WORKER_URL=writer_url, VECTORIZE_SHARED_SECRET=writer_secret)
    settings.update(NODE_ENV="production", ZYX_ENVIRONMENT=environment, ZYX_MCP_ENVIRONMENT=environment,
                    NEXT_PUBLIC_APP_URL=target["origin"], BETTER_AUTH_URL=target["origin"],
                    COMPUTE_SERVICE_URL=f"https://{target['branch']}-zyxcompute.compute.c-3.ap-southeast-1.aws.neon.tech",
                    AUTHORING_VERIFICATION_BROWSER_PROVIDER="cloudflare")
    if environment == "staging":
        for key in EXPO_IOS_APNS_KEYS:
            value = secrets.get(key) if key.endswith("_PRIVATE_KEY") else variables.get(key) or secrets.get(key)
            if value:
                if not isinstance(value, str):
                    raise ValueError("STAGING_EXPO_IOS_APNS_VALUE_INVALID")
                settings[key] = value
        fly_url = settings.get("FLY_BROWSER_URL")
        if fly_url not in (STAGING_FLY_ORIGIN, STAGING_FLY_ORIGIN + "/"):
            raise ValueError("WORKER_FLY_BROWSER_URL_REQUIRED")
        fly_secret = secrets.get("FLY_BROWSER_SECRET")
        if not isinstance(fly_secret, str) or not fly_secret.strip() or fly_secret == "[SENSITIVE]":
            raise ValueError("WORKER_FLY_BROWSER_SECRET_REQUIRED")
        for key in LEGACY_BROWSER_SECRETS | {"AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION"}:
            settings.pop(key, None)
        settings.update(FLY_BROWSER_URL=STAGING_FLY_ORIGIN, DIKTAT_RENDERER_URL=STAGING_FLY_ORIGIN,
                        FLY_BROWSER_SECRET=fly_secret)
        settings.update(browser_settings)
    else:
        prod_provider = variables.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER") or secrets.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER")
        if prod_provider == "fly":
            fly_url = variables.get("FLY_BROWSER_URL") or secrets.get("FLY_BROWSER_URL")
            parsed_fly = urlparse(fly_url) if isinstance(fly_url, str) else None
            if (not parsed_fly or parsed_fly.scheme != "https" or not parsed_fly.hostname
                    or parsed_fly.username or parsed_fly.password or parsed_fly.query or parsed_fly.fragment):
                raise ValueError("WORKER_FLY_BROWSER_URL_REQUIRED")
            fly_secret = secrets.get("FLY_BROWSER_SECRET")
            if not isinstance(fly_secret, str) or not fly_secret.strip() or fly_secret == "[SENSITIVE]":
                raise ValueError("WORKER_FLY_BROWSER_SECRET_REQUIRED")
            settings["AUTHORING_VERIFICATION_BROWSER_PROVIDER"] = "fly"
            settings["FLY_BROWSER_URL"] = fly_url.strip()
            settings["FLY_BROWSER_SECRET"] = fly_secret
            fly_version = variables.get("AUTHORING_VERIFICATION_FLY_BROWSER_VERSION") or secrets.get("AUTHORING_VERIFICATION_FLY_BROWSER_VERSION")
            if fly_version:
                settings["AUTHORING_VERIFICATION_FLY_BROWSER_VERSION"] = fly_version
    if settings.keys() & CI_KEYS:
        raise ValueError("WORKER_CI_CREDENTIAL_LEAK")
    return settings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--explicit-secrets", action="store_true",
                        help="Read individual NEON_RUNTIME_SECRET_* environment variables.")
    args = parser.parse_args()
    try:
        if args.explicit_secrets:
            secrets = {name.removeprefix(SECRET_ENV_PREFIX): value for name, value in os.environ.items()
                       if name.startswith(SECRET_ENV_PREFIX) and value}
        else:
            # Maintenance and acceptance workflows still use the JSON input.
            secrets = json.loads(os.environ["GITHUB_RUNTIME_SECRETS"])
        variables = json.loads(os.environ["GITHUB_RUNTIME_VARS"])
        settings = prepare_worker_runtime(os.environ.get("GITHUB_ENVIRONMENT_NAME"), secrets, variables)
        path = args.output
        path.parent.mkdir(parents=True, exist_ok=True)
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as output:
            json.dump({"environment": settings, "sourceRevision": os.environ.get("GITHUB_SHA")}, output)
        print("Verified worker settings prepared; values were not printed.")
    except (KeyError, ValueError) as error:
        message = str(error) if isinstance(error, ValueError) and str(error).startswith("WORKER_") else "WORKER_SETTINGS_INVALID"
        raise SystemExit(message) from None


if __name__ == "__main__":
    main()
