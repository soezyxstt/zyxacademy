"""Reviewed authoring browser identities; never contain a secret."""
import json
import os
from pathlib import Path
import re
import sys


VERSION_RE = re.compile(r"\d+\.\d+\.\d+\.\d+")
BROWSER_IDENTITY_KEYS = {
    "AUTHORING_VERIFICATION_BROWSER_PROVIDER",
    "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION",
    "AUTHORING_VERIFICATION_FLY_BROWSER_VERSION",
}
PROVIDER_VERSION_KEY = {
    "steel": "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION",
    "fly": "AUTHORING_VERIFICATION_FLY_BROWSER_VERSION",
}


def authoring_browser_settings(environment, config_path=None):
    if environment not in {"staging", "production"}:
        raise ValueError("Invalid authoring browser environment.")
    path = Path(config_path) if config_path else Path(__file__).resolve().parents[1] / f"config/{environment}-authoring-browser.json"
    settings = json.loads(path.read_text())
    if not isinstance(settings, dict):
        raise ValueError("Invalid reviewed authoring browser identity.")
    provider = settings.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER")
    version_key = PROVIDER_VERSION_KEY.get(provider)
    if (not version_key
            or set(settings) != {"AUTHORING_VERIFICATION_BROWSER_PROVIDER", version_key}
            or not isinstance(settings[version_key], str)
            or not VERSION_RE.fullmatch(settings[version_key])):
        raise ValueError("Invalid reviewed authoring browser identity.")
    return settings


def staging_browser_settings(config_path=None):
    return authoring_browser_settings("staging", config_path)


if __name__ == "__main__":
    environment = os.environ.get("ZYX_ENVIRONMENT")
    if environment not in {"staging", "production"} or len(sys.argv) < 2:
        raise SystemExit("Authoring browser settings require an explicit deployed environment and command.")
    os.environ.update(authoring_browser_settings(environment))
    os.execvp(sys.argv[1], sys.argv[1:])
