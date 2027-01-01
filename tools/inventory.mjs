/* Lists everything a person can see or use in a build of index.html, by booting it in jsdom.
   node tools/inventory.mjs [path/to/index.html] [out.json]
   tests/baseline/inventory.json was made from the last release before the 2027 upgrade;
   tests/inventory.test.js fails if anything in it is missing from the current file. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export function staticInventory(html) {
  const script = (html.match(/<script>([\s\S]*?)<\/script>/) || ["", ""])[1];
  const css = (html.match(/<style>([\s\S]*?)<\/style>/) || ["", ""])[1];
  const body = html.replace(/<script>[\s\S]*?<\/script>/, "").replace(/<style>[\s\S]*?<\/style>/, "");
  const uniq = (a) => Array.from(new Set(a)).sort();
  const all = (re, s) => Array.from(s.matchAll(re), (m) => m[1]);
  const block = (from, to) => { const a = script.indexOf(from); const b = script.indexOf(to, a + 1); return a < 0 ? "" : script.slice(a, b < 0 ? undefined : b); };
  const cases = (s) => uniq(all(/case "([a-z_]+)":/g, s));
  const defaults = {};
  const d = block("const DEFAULT_CFG = {", "\n};");
  for (const m of d.matchAll(/^  (\w+): (.+?),?$/gm)) defaults[m[1]] = m[2];
  return {
    ids: uniq(all(/\bid="([\w-]+)"/g, body)),
    selects: Object.fromEntries(Array.from(body.matchAll(/<select id="(\w+)"[\s\S]*?<\/select>/g), (m) => [m[1], all(/<option value="([^"]*)"/g, m[0])])),
    themes: uniq(all(/\[data-theme="([\w-]+)"\]/g, css).concat(all(/"([\w-]+)"/g, block("const THEME_NAMES = [", "]")))),
    settings: Object.keys(defaults).sort(),
    defaults,
    storageKeys: uniq(all(/"(glmagent\.[\w.]+)"/g, script)),
    slashCommands: cases(block("async function handleSlash(", "\n}\n")),
    terminalCommands: cases(block("async function tDispatch(", "\n}\n")),
    tools: uniq(all(/^ {8,12}name: "(\w+)",$/gm, block("function toolSchemas()", "\n}\n"))),
    functions: uniq(all(/^(?:async )?function (\w+)\(/gm, script))
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || path.join(root, "index.html");
  const inv = staticInventory(fs.readFileSync(file, "utf8"));
  const out = JSON.stringify(inv, null, 2) + "\n";
  if (process.argv[3]) fs.writeFileSync(process.argv[3], out); else process.stdout.write(out);
}
