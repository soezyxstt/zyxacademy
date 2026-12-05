import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const targets = ["darwin-aarch64", "linux-x86_64", "windows-x86_64"];
const assets = ["zyx-macos-aarch64.app.tar.gz", "zyx-linux-x64.AppImage", "zyx-windows-x64.exe"];

test("stable publication requires nonempty signed artifacts for all desktop targets", () => {
  const dir = mkdtempSync(join(tmpdir(), "zyx-stable-updater-"));
  const run = (channel) => spawnSync(process.execPath, [
    "apps/desktop/scripts/generate-updater-manifest.mjs", "--dir", dir,
    "--channel", channel, "--version", "0.1.4", "--tag", "app-v0.1.4",
  ], { encoding: "utf8" });
  try {
    assert.equal(run("stable").status, 1);
    assert.equal(run("nightly").status, 0);
    assert.equal(existsSync(join(dir, "latest.json")), false);
    for (const name of assets.slice(0, 2)) {
      writeFileSync(join(dir, name), "fixture");
      writeFileSync(join(dir, name + ".sig"), "signature fixture");
    }
    const partial = run("stable");
    assert.equal(partial.status, 1);
    assert.match(partial.stderr, /windows-x86_64/);
    assert.equal(existsSync(join(dir, "latest.json")), false);
    writeFileSync(join(dir, assets[2]), "fixture");
    writeFileSync(join(dir, assets[2] + ".sig"), "   ");
    assert.equal(run("stable").status, 1);
    writeFileSync(join(dir, assets[2] + ".sig"), "signature fixture");
    assert.equal(run("stable").status, 0);
    const manifest = JSON.parse(readFileSync(join(dir, "latest.json"), "utf8"));
    assert.deepEqual(Object.keys(manifest.platforms).sort(), targets);
    assert.equal(manifest.version, "0.1.4");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
