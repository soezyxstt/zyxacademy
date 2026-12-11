"""Release an explicitly selected Cloud Run environment with pinned targets."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from cloud_run_runtime import (AI_PROVIDER_SETTINGS, LEGACY_BROWSER_SECRETS, REQUIRED, RUNTIME_KEYS,
                               STAGING_FLY_ORIGIN as FLY_STAGING_URL, STAGING_FLY_SECRET as FLY_STAGING_SECRET,
                               validate_database)
from prepare_worker_runtime import TARGETS
from staging_authoring_browser import BROWSER_IDENTITY_KEYS, VERSION_RE as BROWSER_VERSION, authoring_browser_settings, staging_browser_settings

PROJECT = "zyx-academy"
REGION = "asia-southeast3"
ENVIRONMENT = os.environ.get("CLOUD_RUN_ENVIRONMENT", "staging")
if ENVIRONMENT not in ("staging", "production"):
    raise ValueError("Invalid Cloud Run environment.")
SERVICE = f"zyx-academy-{ENVIRONMENT}-web"
REPOSITORY = f"zyx-{ENVIRONMENT}-web"
REGISTRY = f"{REGION}-docker.pkg.dev"
IMAGE = f"{REGISTRY}/{PROJECT}/{REPOSITORY}/{SERVICE}"
RUNTIME_ACCOUNT = f"zyx-{ENVIRONMENT}-web-runtime@{PROJECT}.iam.gserviceaccount.com"
SECRET_PREFIX = f"zyx-{ENVIRONMENT}-web-"
LEGACY_STAGING_RENDERER = "https://zyx-diktat-renderer-staging.16922204.workers.dev"
LEGACY_PRODUCTION_RENDERER = "https://zyx-diktat-renderer.16922204.workers.dev"
STAGING = TARGETS["staging"]
TARGET = TARGETS[ENVIRONMENT]
ORIGIN_TOKEN = "CLOUD_RUN_ORIGIN_TOKEN"
BUILD_KEYS = {"AUTHORING_VERIFICATION_BROWSER_PROVIDER", "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION",
              "AUTHORING_VERIFICATION_FLY_BROWSER_VERSION",
              "SENTRY_ORG", "SENTRY_PROJECT", "NEXT_PUBLIC_STAGING_MEDIA_ORIGIN"}
STAGING_ORIGIN_RE = re.compile(
    r"https://(?:app-staging\.zyxacademy\.com|staging\.zyxacademy\.com|zyx-academy-staging-edge\.[a-z0-9-]+\.workers\.dev)"
)
SPLIT_TRANSITION_KEYS = {
    "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_MARKETING_URL", "NEXT_PUBLIC_LMS_URL", "NEXT_PUBLIC_RELEASE_CHANNEL",
}
PLAIN_RUNTIME_KEYS = BUILD_KEYS | AI_PROVIDER_SETTINGS | {
    "ZYX_ENVIRONMENT", "ZYX_MCP_ENVIRONMENT", "NODE_ENV", "BETTER_AUTH_URL",
    "STORAGE_PROVIDER_MODE", "NEON_STORAGE_BUCKET", "AWS_ENDPOINT_URL_S3", "AWS_REGION",
    "QUEUE_PROVIDER", "QUEUE_ENVIRONMENT", "DIKTAT_RENDERER_URL", "COMPUTE_SERVICE_URL", "R2_ENDPOINT", "R2_BUCKET", "R2_PUBLIC_URL",
    "CF_ACCOUNT_ID", "CF_KV_NAMESPACE_ID", "VECTORIZE_WORKER_URL", "VECTOR_SYNC_BATCH_SIZE",
    "AUTHORING_VERIFICATION_RENDERER_URL", "AUTHORING_VERIFICATION_ACCESS_URL", "CODING_BROWSER_PROVIDER",
    "FLY_BROWSER_URL",
    "ZYRA_CONTROL_PLANE_URL",
    "ANDROID_APP_LINKS_SHA256_FINGERPRINTS",  # Public Digital Asset Links certificate identifiers.
    "ANDROID_APP_LINKS_EXPO_STAGING_SHA256_FINGERPRINTS",
    "ANDROID_APP_LINKS_NIGHTLY_SHA256_FINGERPRINTS",
}
PRODUCTION_FEATURE_FLAGS = {"FEATURE_LIVE", "FEATURE_ZYRA_IMAGE_INPUT_V1"}
REQUIRED_SECRET_KEYS = set(REQUIRED) - PLAIN_RUNTIME_KEYS | {
    ORIGIN_TOKEN, "COMPUTE_SERVICE_SECRET",
    "PYTHON_RUNTIME_TOKEN_SECRET", "CF_AI_GATEWAY_URL", "CF_AI_GATEWAY_TOKEN",
    "ZYRA_CONTROL_PLANE_TOKEN",
}
REVISION = re.compile(re.escape(SERVICE) + r"-r([1-9][0-9]*)a([1-9][0-9]*)")
COMMIT_SHA = re.compile(r"[a-f0-9]{40}")
SOURCE_LABEL = "zyx-source-sha"
DIGEST = re.compile(r"sha256:[a-f0-9]{64}")
VERSION = re.compile(r"[1-9][0-9]*")
BLOCKED_KEYS = {"SKIP_ENV_VALIDATION", "ZYX_POSTGRES_BUILD_PLACEHOLDER", "TURSO_DATABASE_URL",
                "TURSO_CONNECTION_URL", "TURSO_AUTH_TOKEN", "GCP_SERVICE_ACCOUNT_KEY",
                "GITHUB_TOKEN", "VERCEL_TOKEN", "VERCEL_URL", "VERCEL_ENV", "VERCEL"}
# These settings can still be attached to older revisions. Only known retired keys
# are tolerated during rollback.
RETIRED_RUNTIME_KEYS = {
    "GEMINI_API_KEY", "GEMINI_API_KEY_1", "GEMINI_API_KEY_2", "GEMINI_API_KEY_3", "GEMINI_API_KEY_4",
    "UPLOADTHING_TOKEN", "TURSO_DATABASE_URL", "TURSO_CONNECTION_URL", "TURSO_AUTH_TOKEN",
    "FEATURE_DIKTAT_AI", "FEATURE_DRIVE_EDITOR_SYNC", "FEATURE_REFLECTION_EMAIL",
    "FEATURE_STRUCTURED_ARTICLE_READER_V1", "FEATURE_ZYRA_SEMANTIC_CACHE_V1",
    "SENTRY_PUBLIC_KEY", "STAGING_ZYRA_PEDAGOGY_USER_ID",
}
PRODUCTION_RETIRED_RUNTIME_KEYS = RETIRED_RUNTIME_KEYS | {
    "FEATURE_GRAPH", "FEATURE_MATERIAL_LIVE", "FEATURE_PKA", "FEATURE_REFLECTION",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def resolve_candidate_queue_provider(raw=None):
    value = os.environ.get("QUEUE_PROVIDER", "") if raw is None else raw
    provider = value.strip() or "cloud-tasks"
    require(
        provider == "cloud-tasks",
        f"Unsupported staging QUEUE_PROVIDER '{provider}'. The legacy queue provider was retired; use 'cloud-tasks' or unset vars.QUEUE_PROVIDER.",
    )
    return provider


def is_build_key(key):
    return key in BUILD_KEYS or key.startswith("NEXT_PUBLIC_") and key in RUNTIME_KEYS


def is_plain_runtime_key(key):
    if key in PLAIN_RUNTIME_KEYS or is_build_key(key):
        return True
    if ENVIRONMENT == "production":
        return key in PRODUCTION_FEATURE_FLAGS
    return key.startswith("FEATURE_") and key in RUNTIME_KEYS


def public_config(raw):
    config = json.loads(raw)
    require(isinstance(config, dict), "Cloud Run public configuration must be a JSON object.")
    require(all(is_build_key(key) and isinstance(value, str) and value.strip() and "\x00" not in value
                for key, value in config.items()), "Invalid key or value in Cloud Run public configuration.")
    canonical = config.get("NEXT_PUBLIC_APP_URL", "")
    if ENVIRONMENT == "production":
        # Production LMS runs on app.zyxacademy.com; www.zyxacademy.com remains
        # accepted for pre-cutover rollback revisions.
        require(canonical in ("https://app.zyxacademy.com", "https://www.zyxacademy.com")
                and "NEXT_PUBLIC_STAGING_MEDIA_ORIGIN" not in config,
                "Cloud Run production requires its exact public origin and production media.")
        return config
    require(STAGING_ORIGIN_RE.fullmatch(canonical),
            "Cloud Run public origin must be the staging LMS domain, the legacy staging domain, or the dedicated staging Worker.")
    require(config.get("NEXT_PUBLIC_STAGING_MEDIA_ORIGIN", "https://cdn-staging.zyxacademy.com")
            == "https://cdn-staging.zyxacademy.com", "Public media origin must be the staging CDN.")
    return config


def command(args, label, env=None, capture=True):
    result = subprocess.run(args, env=env, capture_output=capture, text=True, check=False)
    require(result.returncode == 0, label + " failed.")
    return result.stdout.strip() if capture else None


def gcloud(*args, capture=True):
    return command(["gcloud", "--quiet", "--project", PROJECT, *args],
                   "Google Cloud " + " ".join(args[:3]), capture=capture)


def run(*args):
    return gcloud("run", *args, "--region", REGION)


def describe_service():
    service = json.loads(run("services", "describe", SERVICE, "--format=json"))
    metadata = service["metadata"]
    annotations = metadata.get("annotations", {})
    require(metadata["name"] == SERVICE and metadata["labels"]["cloud.googleapis.com/location"] == REGION,
            "Cloud Run service identity mismatch.")
    require(annotations.get("run.googleapis.com/invoker-iam-disabled") == "true"
            and annotations.get("run.googleapis.com/ingress") == "all"
            and annotations.get("run.googleapis.com/default-url-disabled") != "true",
            "Cloud Run transport must match the staging Worker configuration.")
    return service


def validate_template(spec, config, *, allow_browser_transition=False, existing_revision=False):
    require(spec.get("serviceAccountName") == RUNTIME_ACCOUNT and len(spec["containers"]) == 1,
            "Cloud Run staging runtime identity or container count mismatch.")
    container = spec["containers"][0]
    require(not any(container.get(key) for key in ("command", "args", "volumeMounts")),
            "Cloud Run container entrypoint or filesystem was overridden.")
    retired_keys = PRODUCTION_RETIRED_RUNTIME_KEYS if ENVIRONMENT == "production" else RETIRED_RUNTIME_KEYS
    env = {item["name"]: item for item in container.get("env", [])
           if not existing_revision or item["name"] not in retired_keys}
    require(not (env.keys() & BLOCKED_KEYS), "Cloud Run service contains disallowed environment settings.")
    if not allow_browser_transition:
        require(not (env.keys() & retired_keys),
                "Cloud Run candidate still contains retired environment settings.")
    plain, refs = {}, {}
    for key, item in env.items():
        if "value" in item:
            require(is_plain_runtime_key(key),
                    "A staging runtime setting requires a Secret Manager reference: " + key)
            require(key not in REQUIRED_SECRET_KEYS, "A required staging secret is configured in plaintext.")
            plain[key] = item["value"]
        else:
            require(key in (RUNTIME_KEYS | {ORIGIN_TOKEN}) or (allow_browser_transition and key in retired_keys),
                    "Unsupported staging secret environment key: " + key)
            ref = item.get("valueFrom", {}).get("secretKeyRef", {})
            require(re.fullmatch(SECRET_PREFIX + r"[a-z0-9-]+", ref.get("name", ""))
                    and VERSION.fullmatch(ref.get("key", "")),
                    "Cloud Run staging secret must use a local staging name and numeric version: " + key)
            refs[key] = ref
    require(plain.get("NODE_ENV", "production") == "production", "Cloud Run must run the production Next.js server.")
    provider = plain.get("QUEUE_PROVIDER", "cloud-tasks")
    require(provider == "cloud-tasks", "Invalid staging queue provider.")
    require(REQUIRED_SECRET_KEYS <= refs.keys(), "Cloud Run staging runtime is missing required Secret Manager references.")
    require("ZYRA_CONTROL_PLANE_URL" in plain or "ZYRA_CONTROL_PLANE_URL" in refs,
            "Cloud Run staging runtime is missing ZYRA_CONTROL_PLANE_URL.")
    browser_provider = plain.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER", "cloudflare")
    fly_origin = TARGET["renderer"]
    fly_renderer = plain.get("DIKTAT_RENDERER_URL") == fly_origin
    if ENVIRONMENT == "production" and not allow_browser_transition:
        reviewed = authoring_browser_settings(ENVIRONMENT)
        require({key: plain[key] for key in BROWSER_IDENTITY_KEYS if key in plain} == reviewed,
                "Cloud Run production browser identity does not match the reviewed Fly pin.")
    if browser_provider == "fly" or fly_renderer or (
        not allow_browser_transition and config.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER") == "fly"
    ):
        require(fly_renderer and browser_provider == "fly" and plain.get("CODING_BROWSER_PROVIDER") == "fly"
                and plain.get("FLY_BROWSER_URL") == fly_origin
                and refs.get("FLY_BROWSER_SECRET", {}).get("name") == SECRET_PREFIX + "fly-browser-secret"
                and BROWSER_VERSION.fullmatch(plain.get("AUTHORING_VERIFICATION_FLY_BROWSER_VERSION", ""))
                and (existing_revision or not (LEGACY_BROWSER_SECRETS & env.keys())),
                "Cloud Run staging Fly browser and direct renderer bindings are incomplete.")
    else:
        legacy_renderer = LEGACY_PRODUCTION_RENDERER if ENVIRONMENT == "production" else LEGACY_STAGING_RENDERER
        require(plain.get("DIKTAT_RENDERER_URL") == legacy_renderer
                and "DIKTAT_RENDERER_SECRET" in refs,
                "Cloud Run staging legacy renderer bindings are incomplete.")
        require("CF_ACCOUNT_ID" in plain and bool({"CF_API_TOKEN", "CF_BROWSER_API_TOKEN"} & refs.keys()),
                "Cloud Run staging legacy Cloudflare Browser Run settings are incomplete.")
    expected_auth_url = config["NEXT_PUBLIC_APP_URL"]
    if existing_revision:
        previous_origin = plain.get("NEXT_PUBLIC_APP_URL", "")
        if ENVIRONMENT == "staging":
            require(STAGING_ORIGIN_RE.fullmatch(previous_origin),
                    "Cloud Run staging runtime does not match an accepted staging public origin.")
        else:
            require(previous_origin in ("https://app.zyxacademy.com", "https://www.zyxacademy.com"),
                    "Cloud Run production runtime does not match an accepted production public origin.")
        expected_auth_url = previous_origin
    expected = {
        "ZYX_ENVIRONMENT": ENVIRONMENT, "ZYX_MCP_ENVIRONMENT": ENVIRONMENT,
        "BETTER_AUTH_URL": expected_auth_url,
        "STORAGE_PROVIDER_MODE": "neon", "NEON_STORAGE_BUCKET": TARGET["bucket"], "AWS_REGION": "ap-southeast-1",
        "AWS_ENDPOINT_URL_S3": f"https://{TARGET['branch']}.storage.c-3.ap-southeast-1.aws.neon.tech",
        "QUEUE_ENVIRONMENT": TARGET["queueEnvironment"],
        "COMPUTE_SERVICE_URL": f"https://{TARGET['branch']}-zyxcompute.compute.c-3.ap-southeast-1.aws.neon.tech",
    }
    for key, value in expected.items():
        require(plain.get(key) == value, "Cloud Run staging runtime does not match the expected " + key + ".")
    actual_build = {key: value for key, value in plain.items() if is_build_key(key)}
    if ENVIRONMENT == "production" and plain.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER") == "steel":
        require("STEEL_API_KEY" in refs, "Steel requires a versioned Secret Manager reference.")
    if allow_browser_transition:
        # Only reviewed browser identity keys may differ during candidate preparation
        # or rollback. All other existing runtime/build and secret checks still apply.
        previous_provider = actual_build.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER", "cloudflare")
        require(previous_provider in ("cloudflare", "steel", "fly")
                and (previous_provider != "steel" or re.fullmatch(r"\d+\.\d+\.\d+\.\d+$",
                     actual_build.get("AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION", "")))
                and (previous_provider != "fly" or re.fullmatch(r"\d+\.\d+\.\d+\.\d+$",
                     actual_build.get("AUTHORING_VERIFICATION_FLY_BROWSER_VERSION", ""))),
                "Cloud Run previous browser identity is invalid.")
        actual_build = {key: value for key, value in actual_build.items() if key not in BROWSER_IDENTITY_KEYS}
        config = {key: value for key, value in config.items() if key not in BROWSER_IDENTITY_KEYS}
    if existing_revision:
        actual_build = {key: value for key, value in actual_build.items() if key not in SPLIT_TRANSITION_KEYS}
        config = {key: value for key, value in config.items() if key not in SPLIT_TRANSITION_KEYS}
    require(actual_build == config,
            "Cloud Run staging runtime public settings do not match the image build configuration.")
    return refs


def read_secret(ref):
    value = gcloud("secrets", "versions", "access", ref["key"], "--secret", ref["name"])
    require(bool(value) and "\n" not in value and "\r" not in value, "Invalid staging preflight secret format.")
    return value


def verify_database(refs):
    runtime_url = read_secret(refs["DATABASE_URL"])
    if ENVIRONMENT == "production":
        validate_database(runtime_url, TARGET["host"])
        result = command(["bun", "scripts/production/cloud-run-migration.ts", "--check", "--source-metadata", "scripts/production/cloud-run-source.json"], "Read-only production database gate",
                env={**os.environ, "DATABASE_URL": runtime_url, "NEON_BRANCH_ID": TARGET["branch"],
                     "NEON_EXPECTED_HOST": TARGET["host"], "NEON_EXPECTED_DATABASE": "neondb"})
        require(json.loads(result).get("state") == "already complete", "Production database migration and history cutover must be complete before deployment.")
        return
    validate_database(runtime_url, STAGING["host"])
    require(urlsplit(runtime_url).scheme == "postgresql" and urlsplit(runtime_url).username == "zyx_staging_app_20261115",
            "The staged runtime database URL must use the dedicated application role.")
    check = read_secret({
        "name": SECRET_PREFIX + "preflight-database-url",
        "key": os.environ["CLOUD_RUN_PREFLIGHT_DATABASE_VERSION"],
    })
    validate_database(check, STAGING["host"])
    require(urlsplit(check).username == "zyx_staging_web_preflight", "Staging preflight URL must use the read-only role.")
    for mode, url in (("journal", check), ("runtime", runtime_url)):
        command(["bun", "scripts/cloud-run/check-staging.ts", mode], "Read-only staging database gate",
                env={**os.environ, "CLOUD_RUN_PREFLIGHT_DATABASE_URL": url}, capture=False)


def prepare():
    require(os.environ.get("GITHUB_REPOSITORY") == "soezyxstt/zyxacademy"
            and os.environ.get("GITHUB_REF") == ("refs/heads/main" if ENVIRONMENT == "production" else "refs/heads/staging")
            and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch", "Only manual releases from the selected environment branch are supported.")
    sha = os.environ["GITHUB_SHA"]
    require(COMMIT_SHA.fullmatch(sha) and command(["git", "rev-parse", "HEAD"], "Read checkout") == sha,
            "Cloud Run checkout does not match the dispatched SHA.")
    operation, revision = os.environ["CLOUD_RUN_OPERATION"], os.environ["CLOUD_RUN_REVISION"]
    require(operation in ("candidate", "promote", "rollback"), "Unknown Cloud Run operation.")
    if operation == "candidate":
        require(not revision, "Candidate operation derives its own exact revision.")
        resolve_candidate_queue_provider()
    else:
        require(REVISION.fullmatch(revision), "An exact revision is required for traffic changes.")
    require(re.fullmatch(r"projects/[1-9][0-9]*/locations/global/workloadIdentityPools/[a-z0-9-]+/providers/[a-z0-9-]+",
                         os.environ["CLOUD_RUN_WORKLOAD_IDENTITY_PROVIDER"]),
            "Configure CLOUD_RUN_STAGING_WORKLOAD_IDENTITY_PROVIDER in the staging-cloud-run GitHub environment.")
    require(ENVIRONMENT == "production" or VERSION.fullmatch(os.environ.get("CLOUD_RUN_PREFLIGHT_DATABASE_VERSION", "")),
            "Configure CLOUD_RUN_STAGING_PREFLIGHT_DATABASE_VERSION in the staging-cloud-run GitHub environment.")
    raw_config = os.environ.get("CLOUD_RUN_PUBLIC_CONFIG")
    if ENVIRONMENT == "production" and operation != "candidate":
        data, _ = check_revision(revision)
        raw_config = json.dumps({entry["name"]: entry["value"]
                                 for entry in data["spec"]["containers"][0].get("env", [])
                                 if is_build_key(entry["name"])})
    config = public_config(raw_config)
    if operation != "rollback":
        config = {key: value for key, value in config.items() if key not in BROWSER_IDENTITY_KEYS}
        config.update(authoring_browser_settings(ENVIRONMENT))
    (Path(os.environ["RUNNER_TEMP"]) / "cloud-run-public.json").write_text(json.dumps(config), encoding="utf-8")
    return config


def is_ready(resource):
    return any(item.get("type") == "Ready" and item.get("status") == "True"
               for item in resource["status"].get("conditions", []))


def traffic(service):
    return {item["revisionName"]: int(item["percent"]) for item in service["status"].get("traffic", [])
            if item.get("percent", 0)}


def check_revision(revision):
    data = json.loads(run("revisions", "describe", revision, "--format=json"))
    labels = data["metadata"]["labels"]
    require(data["metadata"]["name"] == revision
            and labels["serving.knative.dev/service"] == SERVICE
            and COMMIT_SHA.fullmatch(labels.get(SOURCE_LABEL, ""))
            and is_ready(data), "Cloud Run revision identity or readiness mismatch.")
    image = data["spec"]["containers"][0]["image"]
    prefix, _, digest = image.partition("@")
    resolved = data["status"].get("imageDigest", "")
    require(prefix == IMAGE and DIGEST.fullmatch(digest) and resolved in (image, digest),
            "Cloud Run revision does not resolve to the staging registry image digest.")
    return data, image


def read_tag(service, tag, revision):
    matching = [entry for entry in service["status"]["traffic"]
                if entry.get("tag") == tag and entry.get("revisionName") == revision]
    require(len(matching) == 1, "Cloud Run revision does not have the expected verification tag.")
    return matching[0]["url"]


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def smoke(url, refs):
    require(re.fullmatch(r"https://[a-z0-9-]+\.(?:[a-z0-9-]+\.)?run\.app", url),
            "Invalid Cloud Run smoke target.")
    token = read_secret(refs[ORIGIN_TOKEN])
    require(re.fullmatch(r"[A-Za-z0-9_-]{43,}", token), "Invalid Cloud Run origin token.")
    opener = build_opener(NoRedirect())

    def request(path, expected, headers=None, method="GET"):
        try:
            response = opener.open(Request(url + path, headers=headers or {}, method=method), timeout=60)
        except HTTPError as error:
            response = error
        with response:
            allowed = expected if isinstance(expected, tuple) else (expected,)
            require(response.status in allowed, f"Unexpected HTTP status at {path}: {response.status}.")
            return response.read(2_000_000).decode("utf-8", errors="replace"), response.headers, response.status

    request("/", 403, {"X-Forwarded-Host": urlsplit(TARGET["origin"]).hostname, "X-Forwarded-Proto": "https"})
    headers = {"X-Zyx-Origin-Token": token}
    home, home_headers, home_status = request("/", (200, 307), headers)
    if home_status == 307:
        location = home_headers.get("Location", "")
        require(location.endswith("/sign-in"), f"Unexpected split LMS root redirect: {location}")
        home, _, _ = request("/sign-in", 200, headers)
    require("<html" in home.lower(), "Cloud Run did not return the application entry page.")
    static = re.search(r'["\'](/_next/static/[-a-zA-Z0-9_./]+\.js(?:\?dpl=[-a-zA-Z0-9]+)?)["\']', home)
    require(static, "No standalone static JavaScript chunk found.")
    _, asset_headers, _ = request(static.group(1), 200, headers, method="HEAD")
    require("immutable" in asset_headers.get("Cache-Control", ""), "Static JavaScript cache policy is missing.")
    session, _, _ = request("/api/auth/get-session", 200, headers)
    require(json.loads(session) is None, "Anonymous Better Auth session must be empty.")
    _, attachment_headers, _ = request("/api/storage/file/zyx-attachments/2099-01-01/cloud-run-smoke.png", 404, headers)
    require("no-store" in attachment_headers.get("Cache-Control", ""), "Private file denial must not be cached.")
    request("/api/storage/file/courses/cloud-run-smoke/diktats/untitled.pdf", 404, headers)
    request("/cloud-run-smoke-missing-page", 404, headers)


def pushed_image(tagged_image, push_output):
    repository, separator, tag = tagged_image.rpartition(":")
    require(repository == IMAGE and separator and tag, "Invalid Cloud Run image push target.")
    digests = re.findall(rf"^{re.escape(tag)}: digest: ({DIGEST.pattern}) size: [0-9]+$", push_output, re.MULTILINE)
    require(len(digests) == 1, "Artifact Registry push did not publish exactly one digest for the release tag.")
    return f"{repository}@{digests[0]}"


def candidate_tag(run_id, attempt):
    tag = f"c-{run_id}-{attempt}"
    require(len(tag) + len(SERVICE) <= 46, "Cloud Run traffic tag and service name exceed 46 characters.")
    return tag


def candidate_env_flags(queue_provider, browser_settings, env_rows):
    """Update candidate settings and remove inherited bindings by their Cloud Run type."""
    updates = ",".join(f"{key}={value}" for key, value in {"QUEUE_PROVIDER": queue_provider, **browser_settings}.items())
    retired = RETIRED_RUNTIME_KEYS | (BROWSER_IDENTITY_KEYS - browser_settings.keys())
    if browser_settings["AUTHORING_VERIFICATION_BROWSER_PROVIDER"] == "fly":
        retired |= LEGACY_BROWSER_SECRETS
    flags = ["--update-env-vars", updates]
    for flag, secret in (("--remove-env-vars", False), ("--remove-secrets", True)):
        names = sorted(row["name"] for row in env_rows if row["name"] in retired and ("valueFrom" in row) == secret)
        if names:
            flags.extend([flag, ",".join(names)])
    return flags


def fly_candidate_binding_flags(provider, env_rows, supplied_version="", bootstrap_version=""):
    if provider != "fly":
        require(not supplied_version and not bootstrap_version, "A Fly credential version is only valid for a Fly candidate.")
        return []
    rows = {item["name"]: item for item in env_rows}
    ref = rows.get("FLY_BROWSER_SECRET", {}).get("valueFrom", {}).get("secretKeyRef", {})
    inherited_version = ref.get("key", "") if ref.get("name") == FLY_STAGING_SECRET else ""
    version = supplied_version or inherited_version or bootstrap_version
    require(VERSION.fullmatch(version), "Fly candidate requires the numeric version of the staging Fly secret.")
    require("valueFrom" not in rows.get("FLY_BROWSER_URL", {}),
            "Replace the inherited staging Fly URL secret reference with the approved public URL before deploying.")
    return ["--update-secrets", f"FLY_BROWSER_SECRET={FLY_STAGING_SECRET}:{version}"]


def candidate(config, before):
    sha = os.environ["GITHUB_SHA"]
    run_id, attempt = os.environ["GITHUB_RUN_ID"], os.environ["GITHUB_RUN_ATTEMPT"]
    revision = f"{SERVICE}-r{run_id}a{attempt}"
    require(REVISION.fullmatch(revision), "Invalid GitHub run identity.")
    tag = candidate_tag(run_id, attempt)
    if ENVIRONMENT == "production":
        directory = Path(os.environ["RUNNER_TEMP"])
        runtime_args = ["--env-vars-file", str(directory / "cloud-run-runtime.json"),
                        "--set-secrets", (directory / "cloud-run-secret-refs.txt").read_text(),
                        "--service-account", RUNTIME_ACCOUNT]
    else:
        browser_settings = staging_browser_settings()
        provider_name = browser_settings["AUTHORING_VERIFICATION_BROWSER_PROVIDER"]
        env_rows = before["spec"]["template"]["spec"]["containers"][0].get("env", [])
        fly_flags = fly_candidate_binding_flags(provider_name, env_rows,
                                               os.environ.get("CLOUD_RUN_FLY_SECRET_VERSION", ""),
                                               os.environ.get("CLOUD_RUN_FLY_BOOTSTRAP_SECRET_VERSION", ""))
        require(all(config.get(key) == value for key, value in browser_settings.items()),
                "Cloud Run candidate browser configuration is not the reviewed staging identity.")
        if provider_name == "fly":
            browser_settings.update(FLY_BROWSER_URL=FLY_STAGING_URL, DIKTAT_RENDERER_URL=FLY_STAGING_URL,
                                    CODING_BROWSER_PROVIDER="fly")
        runtime_updates = {
            **config,
            "BETTER_AUTH_URL": config["NEXT_PUBLIC_APP_URL"],
            **browser_settings,
        }
        runtime_args = candidate_env_flags(resolve_candidate_queue_provider(), runtime_updates, env_rows) + fly_flags
    repository = json.loads(gcloud("artifacts", "repositories", "describe", REPOSITORY,
                                   "--location", REGION, "--format=json"))
    require(repository["format"] == "DOCKER", "Cloud Run staging requires a Docker repository.")
    gcloud("auth", "configure-docker", REGISTRY)
    tagged_image = f"{IMAGE}:{sha}-{run_id}-{attempt}"
    command(["docker", "tag", f"zyx-{ENVIRONMENT}-web:{sha}", tagged_image], "Tag release image")
    push_output = command(["docker", "push", tagged_image], "Push Cloud Run image")
    image = pushed_image(tagged_image, push_output)
    run("deploy", SERVICE, "--image", image, *runtime_args, "--no-traffic", "--tag", tag, "--revision-suffix", f"r{run_id}a{attempt}",
        "--labels", f"{SOURCE_LABEL}={sha},environment={ENVIRONMENT}",
        "--execution-environment=gen2", "--cpu=1", "--memory=1Gi", "--min=0", "--max=1",
        "--min-instances=0", "--max-instances=1", "--concurrency=8", "--cpu-throttling",
        "--no-cpu-boost", "--timeout=300", "--port=8080")
    after = describe_service()
    require(traffic(before) == traffic(after) and revision not in traffic(after),
            "Unexpected staging traffic change during candidate release.")
    data, actual = check_revision(revision)
    require(actual == image and data["metadata"]["labels"][SOURCE_LABEL] == sha,
            "Deployed revision does not match the published image and source commit.")
    url = read_tag(after, tag, revision)
    smoke(url, validate_template(data["spec"], config))
    summarize("Verified staging candidate", revision, image, url, traffic(before))


def summarize(title, revision, image, url, previous):
    with (Path(os.environ["GITHUB_STEP_SUMMARY"])).open("a", encoding="utf-8") as out:
        out.write(f"\n### {title}\n\n"
                  f"- Project `{PROJECT}`, region `{REGION}`, service `{SERVICE}`\n"
                  f"- Dispatch SHA `{os.environ['GITHUB_SHA']}`\n"
                  f"- Revision `{revision}`\n"
                  f"- Image `{image}`\n"
                  f"- Smoke endpoint {url}\n"
                  f"- Previous traffic `{json.dumps(previous, sort_keys=True)}`\n")


def change_traffic(config, before, operation):
    revision = os.environ["CLOUD_RUN_REVISION"]
    identity = REVISION.fullmatch(revision)
    run_id, attempt = identity.groups()
    tag = candidate_tag(run_id, attempt) if operation == "promote" else "rollback"
    data, image = check_revision(revision)
    if operation == "promote":
        require(data["metadata"]["labels"][SOURCE_LABEL] == os.environ["GITHUB_SHA"],
                "Promotion requires a candidate built from the dispatched SHA.")
    rollback = operation == "rollback"
    refs = validate_template(data["spec"], config, allow_browser_transition=rollback, existing_revision=rollback)
    verify_database(refs)
    smoke(read_tag(before, tag, revision), refs)
    verify_fly_browser(data["spec"], refs)
    previous = traffic(before)
    require(traffic(describe_service()) == previous, "Traffic changed during verification. Retry after review.")
    require(len(previous) == 1 and list(previous.values()) == [100],
            "Cloud Run staging expects a single serving revision for rollback.")
    current = next(iter(previous))
    require(current != revision, "Requested revision already serves staging.")
    args = ["services", "update-traffic", SERVICE, f"--to-revisions={revision}=100"]
    if REVISION.fullmatch(current):
        args.append(f"--update-tags=rollback={current}")
    run(*args)
    after = describe_service()
    require(traffic(after) == {revision: 100}, "Cloud Run staging traffic readback mismatch.")
    try:
        smoke(after["status"]["url"], refs)
    except (ValueError, OSError):
        require(traffic(describe_service()) == {revision: 100},
                "Post-switch smoke failed and traffic changed externally. Inspect live routing.")
        run("services", "update-traffic", SERVICE, f"--to-revisions={current}=100")
        require(traffic(describe_service()) == previous, "Failed to restore prior Cloud Run traffic.")
        sys.exit("Post-switch smoke failed. Previous Cloud Run traffic was restored.")
    summarize("Updated staging traffic", revision, image, after["status"]["url"], previous)


def release():
    config = prepare()
    before = describe_service()
    require(is_ready(before), "Pre-provisioned Cloud Run staging service is not ready.")
    operation = os.environ["CLOUD_RUN_OPERATION"]
    if operation == "candidate":
        spec = (json.loads((Path(os.environ["RUNNER_TEMP"]) / "cloud-run-spec.json").read_text())
                if ENVIRONMENT == "production" else before["spec"]["template"]["spec"])
        staging = ENVIRONMENT == "staging"
        refs = validate_template(spec, config, allow_browser_transition=staging, existing_revision=staging)
        verify_database(refs)
        candidate(config, before)
    else:
        change_traffic(config, before, operation)


def verify_model_catalog(spec, refs):
    catalog_keys = AI_PROVIDER_SETTINGS | {"ZYX_ENVIRONMENT", "BETTER_AUTH_URL"}
    runtime = {item["name"]: item["value"] for item in spec["containers"][0]["env"]
               if item["name"] in catalog_keys and "value" in item}
    runtime.update({key: read_secret(refs[key]) for key in ("CF_AI_GATEWAY_URL", "CF_AI_GATEWAY_TOKEN")})
    probe = subprocess.run(["bun", "scripts/production/check-text-model-catalog.ts"],
                           env={**os.environ, **runtime}, capture_output=True, text=True, check=False)
    counts = json.loads(probe.stdout)
    require(set(counts) == {"openai", "muse"} and all(count is None or type(count) is int and count >= 0 for count in counts.values()),
            "Unexpected production model catalog probe result.")
    for provider, count in counts.items():
        print(f"Production {provider} model catalog: {count if count is not None else 'disabled'}", flush=True)
    require(probe.returncode == 0, "Production OpenAI or Muse model discovery failed.")


def verify_fly_browser(spec, refs):
    browser_config = {entry["name"]: entry["value"] for entry in spec["containers"][0].get("env", [])
                      if entry["name"] in BROWSER_IDENTITY_KEYS and "value" in entry}
    if browser_config.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER") != "fly":
        return
    origin = TARGET["renderer"]
    expected_version = browser_config["AUTHORING_VERIFICATION_FLY_BROWSER_VERSION"]
    opener = build_opener(NoRedirect())
    with opener.open(origin + "/health", timeout=45) as response:
        health = json.load(response)
    require(health.get("ok") is True and health.get("browserVersion") == expected_version,
            "Fly health did not report the target revision's Chromium version.")
    token = read_secret(refs["FLY_BROWSER_SECRET"])
    request = Request(origin + "/render", method="POST",
                      data=json.dumps({"html": "<p>Zyx Cloud Run Fly preflight</p>"}).encode("utf-8"),
                      headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    with opener.open(request, timeout=65) as response:
        require(response.headers.get_content_type() == "application/pdf" and response.read(5) == b"%PDF-",
                "Fly did not return a PDF.")
    print(f"Verified {ENVIRONMENT} Fly health, Chromium version and authenticated PDF rendering.")


def preflight():
    require(ENVIRONMENT == "production", "Production preflight requires an explicit environment.")
    config = prepare()
    spec = json.loads((Path(os.environ["RUNNER_TEMP"]) / "cloud-run-spec.json").read_text())
    refs = validate_template(spec, config)
    verify_database(refs)
    verify_fly_browser(spec, refs)
    verify_model_catalog(spec, refs)


if __name__ == "__main__":
    try:
        {"prepare": prepare, "preflight": preflight, "release": release}[sys.argv[1]]()
    except (ValueError, KeyError, IndexError, OSError) as error:
        # URL/JSON exceptions and subprocess output may contain runtime data.
        sys.exit(str(error) if type(error) is ValueError else "Cloud Run staging operation failed. Check its prerequisites.")
