// Run independent prebuild steps in parallel before `next build`.
const tasks = [
  { name: "build-authoring-skills", cmd: [process.execPath, "scripts/build-authoring-skills.ts"] },
  { name: "prepare-web-verification", cmd: [process.execPath, "scripts/authoring/prepare-web-verification.ts"] },
] as const;

const results = await Promise.all(
  tasks.map(async ({ name, cmd }) => {
    const proc = Bun.spawn([...cmd], { stdout: "inherit", stderr: "inherit" });
    return { name, exitCode: await proc.exited };
  }),
);

const failed = results.filter((result) => result.exitCode !== 0);
if (failed.length > 0) {
  for (const item of failed) {
    console.error(`[prebuild] ${item.name} exited with code ${item.exitCode}`);
  }
  process.exit(failed[0].exitCode);
}
