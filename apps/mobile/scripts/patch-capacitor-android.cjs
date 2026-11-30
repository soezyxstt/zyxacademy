const { readFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const { execFileSync } = require("node:child_process");

const mobile = join(__dirname, "..");
const android = join(mobile, "node_modules", "@capacitor", "android");
const patch = join(mobile, "patches", "capacitor-android-origin-scope.patch");
const { version } = JSON.parse(readFileSync(join(android, "package.json"), "utf8"));
if (version !== "7.6.10") {
  throw new Error(`Review Zyx's origin-scoped bridge patch before using Capacitor Android ${version}`);
}

const apply = (...args) => execFileSync("git", ["apply", ...args, patch], {
  cwd: android,
  env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(android) },
  stdio: args.includes("--reverse") ? "ignore" : "inherit",
});
try {
  apply("--reverse", "--check");
} catch {
  apply("--check");
  apply();
}
