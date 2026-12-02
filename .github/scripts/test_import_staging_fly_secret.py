import os
from pathlib import Path
from subprocess import CompletedProcess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from import_staging_fly_secret import main


class ImportFlySecretTest(unittest.TestCase):
    def test_import_uses_version_adder_only_and_pins_the_version(self):
        with TemporaryDirectory() as directory:
            output = Path(directory) / "output"
            with patch.dict(os.environ, self.environment() | {"GITHUB_OUTPUT": str(output)}, clear=True):
                with patch("import_staging_fly_secret.subprocess.run", return_value=CompletedProcess(
                    [], 0, "projects/123/secrets/zyx-staging-web-fly-browser-secret/versions/7\n", "",
                )) as run:
                    main()
            args, kwargs = run.call_args
            self.assertEqual(args[0][4:], ["secrets", "versions", "add", "zyx-staging-web-fly-browser-secret",
                                           "--data-file=-", "--format=value(name)"])
            self.assertEqual(kwargs["input"], "fixture-secret")
            self.assertNotIn("FLY_BROWSER_SECRET", kwargs["env"])
            self.assertEqual(output.read_text(), "version=7\n")
            run.assert_called_once()

    def test_only_fixed_error_category_reaches_the_operator(self):
        with patch.dict(os.environ, self.environment(), clear=True):
            for message, code in [("Permission 'private-error-detail' denied", "PERMISSION_DENIED"),
                                  ("NOT_FOUND: private-error-detail", "NOT_FOUND"),
                                  ("private-error-detail", "UNKNOWN")]:
                with self.subTest(code=code), patch("import_staging_fly_secret.invoke", return_value=CompletedProcess([], 1, "", message)):
                    with self.assertRaises(SystemExit) as error:
                        main()
                    self.assertIn(f"({code})", str(error.exception))
                    self.assertNotIn("private-error-detail", str(error.exception))

    @staticmethod
    def environment():
        return {"GITHUB_REPOSITORY": "soezyxstt/zyxacademy", "GITHUB_REF": "refs/heads/staging",
                "GITHUB_EVENT_NAME": "workflow_dispatch", "FLY_BROWSER_SECRET": "fixture-secret"}
