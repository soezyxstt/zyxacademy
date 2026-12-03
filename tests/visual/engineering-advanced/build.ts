import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const here = import.meta.dir;
const repository = resolve(here, "../../..");
const fallback = join(repository, "artifacts/visual-quality/engineering-advanced/engineering-advanced.html");
const destination = resolve(process.argv[2] ?? fallback);
const katex = join(repository, "node_modules/katex/dist");

const [bundle, shell, styles, mathStyles] = await Promise.all([
  Bun.build({ entrypoints: [join(here, "main.ts")], format: "iife", target: "browser", minify: true }),
  readFile(join(here, "index.html"), "utf8"),
  readFile(join(here, "style.css"), "utf8"),
  readFile(join(katex, "katex.min.css"), "utf8"),
]);
if (!bundle.success || bundle.outputs.length !== 1) throw new AggregateError(bundle.logs, "Could not bundle one standalone script");

const fontPattern = /url\(fonts\/([\w.-]+\.woff2)\)/g;
const fonts = new Set(Array.from(mathStyles.matchAll(fontPattern), match => match[1]));
const encoded = new Map(await Promise.all([...fonts].map(async file => [
  file, (await readFile(join(katex, "fonts", file))).toString("base64"),
] as const)));
const embeddedMathStyles = mathStyles
  .replace(/,url\(fonts\/[\w.-]+\.(?:woff|ttf)\) format\("[^"]+"\)/g, "")
  .replace(fontPattern, (_, file: string) => `url(data:font/woff2;base64,${encoded.get(file)})`);
if (/url\(fonts\//.test(embeddedMathStyles)) throw new Error("A KaTeX font was left outside the standalone file");

const script = (await bundle.outputs[0].text()).replace(/<\/script/gi, "<\\/script");
const output = shell
  .replace("<!--STYLE-->", () => `<style>${embeddedMathStyles}\n${styles}</style>`)
  .replace("<!--SCRIPT-->", () => `<script>${script}</script>`);
await mkdir(dirname(destination), { recursive: true });
const bytes = await Bun.write(destination, output);
console.log(`${destination} (${bytes} bytes)`);
