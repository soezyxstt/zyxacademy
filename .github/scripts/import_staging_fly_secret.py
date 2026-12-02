"""Provision the sole Fly credential used by the staging Cloud Run candidate."""
import os
from pathlib import Path
import re
import subprocess
import sys

from deploy_cloud_run_staging import PROJECT, RUNTIME_ACCOUNT, FLY_STAGING_SECRET
from staging_authoring_browser import staging_browser_settings


def invoke(*args, value=None):
    # Never put the secret in the command line, subprocess environment, or logs.
    clean_env = {key: val for key, val in os.environ.items() if key != "FLY_BROWSER_SECRET"}
    return subprocess.run(["gcloud", "--quiet", "--project", PROJECT, "secrets", *args],
                          input=value, text=True, capture_output=True, check=False, env=clean_env)


def main():
    if (os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GITHUB_REF"), os.environ.get("GITHUB_EVENT_NAME")) != (
            "soezyxstt/zyxacademy", "refs/heads/staging", "workflow_dispatch"):
        sys.exit("Only manual Zyx staging Fly credential imports are allowed.")
    if staging_browser_settings()["AUTHORING_VERIFICATION_BROWSER_PROVIDER"] != "fly":
        sys.exit("The reviewed staging browser configuration is not Fly.")
    token = os.environ.get("FLY_BROWSER_SECRET", "")
    if not token.strip() or any(ord(char) < 33 or ord(char) > 126 for char in token):
        sys.exit("The staging Fly credential is absent or contains invalid header characters.")
    description = invoke("describe", FLY_STAGING_SECRET, "--format=value(name)")
    if description.returncode and "NOT_FOUND" in description.stderr:
        created = invoke("create", FLY_STAGING_SECRET, "--replication-policy=automatic")
        if created.returncode:
            sys.exit("Cannot create the dedicated staging Fly secret. Check the staging Secret Manager permissions.")
    elif description.returncode:
        sys.exit("Cannot inspect the dedicated staging Fly secret. Check the staging Secret Manager permissions.")
    binding = invoke("add-iam-policy-binding", FLY_STAGING_SECRET,
                     f"--member=serviceAccount:{RUNTIME_ACCOUNT}", "--role=roles/secretmanager.secretAccessor",
                     "--condition=None")
    if binding.returncode:
        sys.exit("Cannot grant the staging Cloud Run runtime access to its Fly secret. Check resource-level IAM.")
    added = invoke("versions", "add", FLY_STAGING_SECRET, "--data-file=-", "--format=value(name)", value=token)
    version = added.stdout.strip().rsplit("/", 1)[-1]
    if added.returncode or not re.fullmatch(r"[1-9][0-9]*", version):
        sys.exit("Cannot add a numeric version of the staging Fly secret.")
    with Path(os.environ["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as output:
        output.write(f"version={version}\n")
    print("Staging Fly credential version pinned for the candidate.")


if __name__ == "__main__":
    main()
