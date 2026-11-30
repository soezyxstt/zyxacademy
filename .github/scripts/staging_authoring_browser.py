"""Reviewed authoring browser identities; never contain a secret."""
import json
import os
from pathlib import Path
import re
import sys


def authoring_browser_settings(environment):
    if environment not in {"staging", "production"}:
        raise ValueError("Invalid authoring browser environment.")
    settings = json.loads((Path(__file__).resolve().parents[1] / f"config/{environment}-authoring-browser.json").read_text())
    if (not isinstance(settings, dict)
            or set(settings) != {"AUTHORING_VERIFICATION_BROWSER_PROVIDER", "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION"}
            or settings["AUTHORING_VERIFICATION_BROWSER_PROVIDER"] != "steel"
            or not isinstance(settings["AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION"], str)
            or not re.fullmatch(r"\d+\.\d+\.\d+\.\d+", settings["AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION"])):
        raise ValueError("Invalid reviewed authoring browser identity.")
    return settings


def staging_browser_settings():
    return authoring_browser_settings("staging")


if __name__ == "__main__":
    environment = os.environ.get("ZYX_ENVIRONMENT")
    if environment not in {"staging", "production"} or len(sys.argv) < 2:
        raise SystemExit("Authoring browser settings require an explicit deployed environment and command.")
    os.environ.update(authoring_browser_settings(environment))
    os.execvp(sys.argv[1], sys.argv[1:])
