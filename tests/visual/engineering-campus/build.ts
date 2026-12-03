import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const here = import.meta.dir;
const repository = resolve(here, "../../..");
const destination = resolve(process.argv[2] ?? join(repository, "artifacts/visual-quality/engineering-campus/engineering-campus.html"));
const katex = join(repository, "node_modules/katex/dist");

const [bundle, shell, styles, mathStyles] = await Promise.all([
  Bun.build({
    entrypoints: [join(here, "main.tsx")],
    format: "iife",
    target: "browser",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  }),
  readFile(join(here, "index.html"), "utf8"),
  readFile(join(here, "style.css"), "utf8"),
  readFile(join(katex, "katex.min.css"), "utf8"),
]);
if (!bundle.success || bundle.outputs.length !== 1) {
  throw new AggregateError(bundle.logs, "Could not bundle one standalone campus script");
}

const fontPattern = /url\(fonts\/([\w.-]+\.woff2)\)/g;
const fonts = new Set(Array.from(mathStyles.matchAll(fontPattern), match => match[1]));
const encoded = new Map(await Promise.all([...fonts].map(async file => [
  file, (await readFile(join(katex, "fonts", file))).toString("base64"),
] as const)));
const embeddedMathStyles = mathStyles
  .replace(/,url\(fonts\/[\w.-]+\.(?:woff|ttf)\) format\("[^"]+"\)/g, "")
  .replace(fontPattern, (_, file: string) => `url(data:font/woff2;base64,${encoded.get(file)})`);
if (fonts.size === 0 || /url\(fonts\//.test(embeddedMathStyles)) {
  throw new Error("The standalone file must embed every KaTeX font");
}

const script = (await bundle.outputs[0].text()).replace(/<\/script/gi, "<\\/script");
const output = shell
  .replace(/<title>[^<]*<\/title>/, "<title>Zyx Campus 3D Lab</title>")
  .replace("<!--STYLE-->", () => `<style>${embeddedMathStyles}\n${styles}</style>`)
  .replace("<!--SCRIPT-->", () => `<script>${script}</script>`);
await mkdir(dirname(destination), { recursive: true });
const bytes = await Bun.write(destination, output);
console.log(`${destination} (${bytes} bytes)`);
