"""Prepare Cloud Run runtime settings without putting credentials in an image."""
import json
import os
import re
from pathlib import Path
from urllib.parse import parse_qsl, urlparse

from staging_authoring_browser import BROWSER_IDENTITY_KEYS, staging_browser_settings

STAGING_FLY_ORIGIN = "https://zyx-browser-staging.fly.dev"
PRODUCTION_FLY_ORIGIN = "https://zyx-browser.fly.dev"
STAGING_FLY_SECRET = "zyx-staging-web-fly-browser-secret"
LEGACY_BROWSER_SECRETS = {"CF_BROWSER_API_TOKEN", "STEEL_API_KEY", "DIKTAT_RENDERER_SECRET"}


# CI credentials, deployment tokens, build-only switches and mutation opt-ins
# deliberately do not belong to the application runtime.
AI_PROVIDER_SETTINGS = {"AI_PROVIDERS", "AI_META_GATEWAY_ROUTE", "AI_COMPATIBLE_GATEWAY_ROUTE"}
for provider, slots in (("OPENAI", 4), ("META", 5), ("DEEPSEEK", 3), ("COMPATIBLE", 3)):
    AI_PROVIDER_SETTINGS.add(f"AI_{provider}_BYOK_ALIASES")
    for slot in range(1, slots + 1):
        suffix = "" if slot == 1 else f"_{slot}"
        AI_PROVIDER_SETTINGS.add(f"AI_{provider}_MODEL{suffix}")
AI_PROVIDER_SETTINGS.add("AI_GEMINI_BYOK_ALIASES")

RUNTIME_KEYS = AI_PROVIDER_SETTINGS | set("""
DATABASE_URL TURSO_DATABASE_URL TURSO_CONNECTION_URL TURSO_AUTH_TOKEN
BETTER_AUTH_SECRET GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GOOGLE_REFRESH_TOKEN GOOGLE_FORMS_REFRESH_TOKEN GOOGLE_MEET_REFRESH_TOKEN
RESEND_API_KEY WHATSAPP_ADMIN_NUMBER
GEMINI_PROJECT_ALIAS_1 GEMINI_PROJECT_ALIAS_2 GEMINI_PROJECT_ALIAS_3
GEMINI_PROJECT_ALIAS_4 QUEUE_PROVIDER INNGEST_EVENT_KEY INNGEST_SIGNING_KEY INNGEST_ENV
R2_ENDPOINT R2_BUCKET R2_PUBLIC_URL R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY STORAGE_PROVIDER_MODE
NEON_STORAGE_BUCKET AWS_ENDPOINT_URL_S3 AWS_REGION AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
CF_ACCOUNT_ID CF_API_TOKEN CF_BROWSER_API_TOKEN CF_AI_GATEWAY_URL CF_AI_GATEWAY_TOKEN CF_KV_NAMESPACE_ID
VECTORIZE_WORKER_URL VECTORIZE_SHARED_SECRET VECTOR_SYNC_BATCH_SIZE
DIKTAT_RENDERER_URL DIKTAT_RENDERER_SECRET AUTHORING_VERIFICATION_RENDERER_URL
AUTHORING_VERIFICATION_RENDERER_SECRET AUTHORING_VERIFICATION_ACCESS_URL AUTHORING_VERIFICATION_BROWSER_PROVIDER
AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION AUTHORING_VERIFICATION_FLY_BROWSER_VERSION STEEL_API_KEY
FLY_BROWSER_URL FLY_BROWSER_SECRET CODING_BROWSER_PROVIDER
PYTHON_RUNTIME_TOKEN_SECRET
COMPUTE_SERVICE_URL COMPUTE_SERVICE_SECRET ZYRA_CONTROL_PLANE_URL ZYRA_CONTROL_PLANE_TOKEN
LIVE_HMAC_SECRET CRON_SECRET STAGING_ZYRA_PEDAGOGY_USER_ID
FEATURE_PKA FEATURE_LIVE FEATURE_REFLECTION_EMAIL FEATURE_DIKTAT_AI
FEATURE_ZYRA_IMAGE_INPUT_V1 FEATURE_ZYRA_SEMANTIC_CACHE_V1 FEATURE_DRIVE_EDITOR_SYNC
FEATURE_STRUCTURED_ARTICLE_READER_V1 FIREBASE_SERVICE_ACCOUNT_JSON
GA_PROPERTY_ID GA_CLIENT_EMAIL GA_PRIVATE_KEY
ANDROID_APP_LINKS_SHA256_FINGERPRINTS ANDROID_APP_LINKS_NIGHTLY_SHA256_FINGERPRINTS ANDROID_APP_LINKS_EXPO_STAGING_SHA256_FINGERPRINTS
SENTRY_ORG SENTRY_PROJECT SENTRY_PUBLIC_KEY SENTRY_OTLP_TRACES_URL SENTRY_VERCEL_LOG_DRAIN_URL
NEXT_PUBLIC_APP_URL NEXT_PUBLIC_SENTRY_DSN NEXT_PUBLIC_DESMOS_API_KEY
NEXT_PUBLIC_WHATSAPP_NUMBER NEXT_PUBLIC_REALTIME_URL NEXT_PUBLIC_BRAND_EMAIL
NEXT_PUBLIC_BRAND_INSTAGRAM NEXT_PUBLIC_BRAND_TIKTOK NEXT_PUBLIC_POSTHOG_KEY
NEXT_PUBLIC_POSTHOG_HOST NEXT_PUBLIC_FEATURE_ZYRA_IMAGE_INPUT_V1
NEXT_PUBLIC_FIREBASE_API_KEY NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN NEXT_PUBLIC_FIREBASE_PROJECT_ID
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
NEXT_PUBLIC_FIREBASE_APP_ID NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID NEXT_PUBLIC_FIREBASE_VAPID_KEY
""".split())
ALIASES = {"R2_BUCKET": "CF_R2_BUCKET", "R2_ACCESS_KEY_ID": "CF_R2_ACCESS_KEY_ID",
           "R2_SECRET_ACCESS_KEY": "CF_R2_SECRET_ACCESS_KEY",
           "VECTORIZE_SHARED_SECRET": "VECTORIZE_WORKER_SECRET"}
REQUIRED = ("DATABASE_URL", "STORAGE_PROVIDER_MODE", "NEON_STORAGE_BUCKET", "AWS_ENDPOINT_URL_S3",
            "AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "BETTER_AUTH_SECRET", "GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_SECRET", "RESEND_API_KEY", "INNGEST_EVENT_KEY")


def database_target_issue(database, expected_host):
    """Return a fixed safe code; never include any URL component in diagnostics."""
    if not isinstance(database, str) or not database.strip() or database == "[SENSITIVE]":
        return "MISSING"
    try:
        parsed = urlparse(database)
        parameters = parse_qsl(parsed.query, keep_blank_values=True)
        host, port = parsed.hostname, parsed.port
    except ValueError:
        return "FORMAT"
    if parsed.scheme not in ("postgres", "postgresql"):
        return "SCHEME"
    if not expected_host or not expected_host.endswith(".neon.tech") or host != expected_host:
        return "HOST"
    if parsed.path != "/neondb":
        return "DATABASE"
    if parsed.fragment:
        return "FRAGMENT"
    if port not in (None, 5432):
        return "PORT"
    if len(parameters) != len(dict(parameters)):
        return "DUPLICATE_QUERY"
    if any(key not in ("sslmode", "channel_binding", "application_name", "connect_timeout") for key, _ in parameters):
        return "QUERY"
    if dict(parameters).get("sslmode") != "verify-full":
        return "TLS"
    return None


def validate_database(database, expected_host):
    if database_target_issue(database, expected_host):
        raise ValueError("GitHub staging must provide the exact expected Neon PostgreSQL target.")


def validate_staging_target(settings, variables):
    validate_database(settings.get("DATABASE_URL", ""), variables.get("NEON_EXPECTED_HOST", ""))
    endpoint = settings.get("AWS_ENDPOINT_URL_S3", "")
    parsed = urlparse(endpoint)
    region = settings.get("AWS_REGION", "")
    if (settings.get("STORAGE_PROVIDER_MODE") != "neon"
            or not variables.get("NEON_EXPECTED_STORAGE_ENDPOINT")
            or endpoint != variables["NEON_EXPECTED_STORAGE_ENDPOINT"]
            or not variables.get("NEON_EXPECTED_STORAGE_BUCKET")
            or settings.get("NEON_STORAGE_BUCKET") != variables["NEON_EXPECTED_STORAGE_BUCKET"]
            or parsed.scheme != "https" or not region
            or not (parsed.hostname or "").endswith("." + region + ".aws.neon.tech")
            or ".storage." not in (parsed.hostname or "")
            or parsed.username or parsed.password or parsed.port
            or parsed.path not in ("", "/") or parsed.query or parsed.fragment):
        raise ValueError("GitHub staging must provide the exact expected Neon storage target.")


def prepare_runtime(service, secrets, variables, origin):
    parsed = urlparse(origin)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
            or parsed.path not in ("", "/") or parsed.query or parsed.fragment
            or parsed.hostname in ("zyxacademy.com", "www.zyxacademy.com", "zyx.academy")):
        raise ValueError("A staging HTTPS build origin is required.")
    spec = service.get("spec", {}).get("template", {}).get("spec", {})
    containers = spec.get("containers", [])
    if len(containers) != 1:
        raise ValueError("Staging must have one web container.")
    existing = {item["name"]: item for item in containers[0].get("env", [])}
    if existing.get("ZYX_ENVIRONMENT", {}).get("value") not in (None, "", "staging"):
        raise ValueError("Refusing to overwrite a non-staging environment.")

    incoming = {}
    if variables.get("DATABASE_URL") and variables["DATABASE_URL"] != secrets.get("DATABASE_URL"):
        raise ValueError("Staging database variable conflicts with the shared web and worker secret.")
    for name in RUNTIME_KEYS:
        value = variables.get(name) or secrets.get(name)
        if not value and name in ALIASES:
            value = variables.get(ALIASES[name]) or secrets.get(ALIASES[name])
        if isinstance(value, str) and value != "":
            incoming[name] = value
    incoming["DATABASE_URL"] = secrets.get("DATABASE_URL", "")
    validate_database(incoming["DATABASE_URL"], variables.get("NEON_EXPECTED_HOST", ""))
    incoming.update(NODE_ENV="production", ZYX_ENVIRONMENT="staging", ZYX_MCP_ENVIRONMENT="staging",
                    BETTER_AUTH_URL=origin.rstrip("/"), NEXT_PUBLIC_APP_URL=origin.rstrip("/"))
    incoming.setdefault("AUTHORING_VERIFICATION_BROWSER_PROVIDER",
                        existing.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER", {}).get("value", "cloudflare"))
    if incoming["AUTHORING_VERIFICATION_BROWSER_PROVIDER"] == "fly":
        ref = existing.get("FLY_BROWSER_SECRET", {}).get("valueFrom", {}).get("secretKeyRef", {})
        if ref.get("name") != STAGING_FLY_SECRET or not re.fullmatch(r"[1-9][0-9]*", ref.get("key", "")):
            raise ValueError("Cloud Run staging Fly requires a numeric Secret Manager binding.")
        for key in LEGACY_BROWSER_SECRETS | BROWSER_IDENTITY_KEYS:
            existing.pop(key, None)
            incoming.pop(key, None)
        incoming.pop("FLY_BROWSER_SECRET", None)
        incoming.update(staging_browser_settings(), FLY_BROWSER_URL=STAGING_FLY_ORIGIN,
                        DIKTAT_RENDERER_URL=STAGING_FLY_ORIGIN, CODING_BROWSER_PROVIDER="fly")
    merged = {**existing, **{key: {"name": key, "value": value} for key, value in incoming.items()}}
    validate_staging_target({key: item.get("value", "") for key, item in merged.items()}, variables)
    merged.pop("SKIP_ENV_VALIDATION", None)
    # Never propagate CI-only secrets, including anything accidentally set manually.
    for name in ("GCP_SERVICE_ACCOUNT_KEY", "GITHUB_TOKEN", "VERCEL_TOKEN"):
        merged.pop(name, None)
    for key in REQUIRED:
        if key == "INNGEST_EVENT_KEY" and merged.get("QUEUE_PROVIDER", {}).get("value") == "cloud-tasks":
            continue
        item = merged.get(key, {})
        if not item.get("value") and not item.get("valueFrom", {}).get("secretKeyRef"):
            raise ValueError("Missing required GitHub staging runtime setting: " + key)
    plain, refs = {}, []
    for key, item in sorted(merged.items()):
        if "value" in item:
            plain[key] = item["value"]
        elif item.get("valueFrom", {}).get("secretKeyRef"):
            ref = item["valueFrom"]["secretKeyRef"]
            refs.append(f"{key}={ref['name']}:{ref['key']}")
    return plain, refs


def main():
    import sys
    try:
        service = json.loads(Path(sys.argv[1]).read_text())
        secrets = json.loads(os.environ["GITHUB_STAGING_SECRETS"])
        variables = json.loads(os.environ.get("GITHUB_STAGING_VARS", "{}"))
        if not isinstance(secrets, dict) or not isinstance(variables, dict):
            raise ValueError("Invalid GitHub staging settings.")
        plain, refs = prepare_runtime(service, secrets, variables, os.environ["CLOUD_RUN_BUILD_ORIGIN"])
        for name, contents in (("runtime.json", json.dumps(plain)), ("secret-refs.txt", ",".join(refs))):
            path = Path(sys.argv[2]) / name
            with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as output:
                output.write(contents)
        print("Staging runtime settings prepared from GitHub; values were not printed.")
    except (ValueError, KeyError) as error:
        # JSON errors must not include source material from the secret payload.
        message = str(error) if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError) else "Invalid GitHub staging runtime configuration."
        sys.exit(message)


if __name__ == "__main__":
    main()
