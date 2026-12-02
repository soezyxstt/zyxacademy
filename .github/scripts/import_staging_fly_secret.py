"""Add a version to the pre-provisioned staging Fly secret."""
import os
from pathlib import Path
import re
import subprocess
import sys

from deploy_cloud_run_staging import PROJECT, FLY_STAGING_SECRET
from staging_authoring_browser import staging_browser_settings


def invoke(*args, value=None):
    # Never put the secret in the command line, subprocess environment, or logs.
    clean_env = {key: val for key, val in os.environ.items() if key != "FLY_BROWSER_SECRET"}
    return subprocess.run(["gcloud", "--quiet", "--project", PROJECT, "secrets", *args],
                          input=value, text=True, capture_output=True, check=False, env=clean_env)


def error_code(stderr):
    normalized = stderr.upper()
    if re.search(r"PERMISSION .+ DENIED", normalized):
        return "PERMISSION_DENIED"
    for code, aliases in {
        "PERMISSION_DENIED": ("PERMISSION_DENIED", "PERMISSION DENIED"),
        "NOT_FOUND": ("NOT_FOUND", "NOT FOUND", "DOES NOT EXIST"),
        "UNAUTHENTICATED": ("UNAUTHENTICATED", "NOT AUTHENTICATED"),
        "RESOURCE_EXHAUSTED": ("RESOURCE_EXHAUSTED",),
        "UNAVAILABLE": ("UNAVAILABLE",),
    }.items():
        if any(alias in normalized for alias in aliases):
            return code
    return "UNKNOWN"


def main():
    if (os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GITHUB_REF"), os.environ.get("GITHUB_EVENT_NAME")) != (
            "soezyxstt/zyxacademy", "refs/heads/staging", "workflow_dispatch"):
        sys.exit("Only manual Zyx staging Fly credential imports are allowed.")
    if staging_browser_settings()["AUTHORING_VERIFICATION_BROWSER_PROVIDER"] != "fly":
        sys.exit("The reviewed staging browser configuration is not Fly.")
    token = os.environ.get("FLY_BROWSER_SECRET", "")
    if not token.strip() or any(ord(char) < 33 or ord(char) > 126 for char in token):
        sys.exit("The staging Fly credential is absent or contains invalid header characters.")
    # The deploy identity only needs Secret Version Adder on this existing secret.
    added = invoke("versions", "add", FLY_STAGING_SECRET, "--data-file=-", "--format=value(name)", value=token)
    if added.returncode:
        sys.exit(f"Cannot add the staging Fly secret version ({error_code(added.stderr)}). "
                 "Check the dedicated secret and its resource-level Secret Version Adder grant.")
    version = added.stdout.strip().rsplit("/", 1)[-1]
    if not re.fullmatch(r"[1-9][0-9]*", version):
        sys.exit("Secret Manager did not return a numeric staging Fly version.")
    with Path(os.environ["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as output:
        output.write(f"version={version}\n")
    print("Staging Fly credential version pinned for the candidate.")


if __name__ == "__main__":
    main()
