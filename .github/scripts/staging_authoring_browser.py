"""Shared, reviewed staging-only authoring browser identity; never contains a secret."""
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


def staging_browser_settings(config_path=None):
    path = Path(config_path) if config_path else Path(__file__).resolve().parents[1] / "config/staging-authoring-browser.json"
    settings = json.loads(path.read_text())
    if not isinstance(settings, dict):
        raise ValueError("Invalid reviewed staging browser identity.")
    provider = settings.get("AUTHORING_VERIFICATION_BROWSER_PROVIDER")
    version_key = PROVIDER_VERSION_KEY.get(provider)
    if (not version_key
            or set(settings) != {"AUTHORING_VERIFICATION_BROWSER_PROVIDER", version_key}
            or not isinstance(settings[version_key], str)
            or not VERSION_RE.fullmatch(settings[version_key])):
        raise ValueError("Invalid reviewed staging browser identity.")
    return settings


if __name__ == "__main__":
    if os.environ.get("ZYX_ENVIRONMENT") != "staging" or len(sys.argv) < 2:
        raise SystemExit("Staging browser settings require an explicit staging command.")
    os.environ.update(staging_browser_settings())
    os.execvp(sys.argv[1], sys.argv[1:])
