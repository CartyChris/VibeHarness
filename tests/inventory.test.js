/* Everything the app could do before version 2 (tests/baseline/inventory.json, taken from the last version before it)
   must still be there: every control, option, setting with its default, theme, storage key, command and tool. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { execFileSync } = require("node:child_process");

const root = join(__dirname, "..");
const before = JSON.parse(readFileSync(join(__dirname, "baseline", "inventory.json"), "utf8"));
const now = JSON.parse(execFileSync(process.execPath, [join(root, "tools", "inventory.mjs"), join(root, "index.html")], { encoding: "utf8", maxBuffer: 1e8 }));
const { boot } = require("./support/boot.js");

const missing = (a, b) => a.filter((x) => !b.includes(x));

describe("nothing was taken away", () => {
  test("every control", async () => {
    await boot();
    /* Some are made by the script, so the running page counts too. */
    const live = new Set([...document.querySelectorAll("[id]")].map((e) => e.id).concat(now.ids));
    expect(before.ids.filter((id) => !live.has(id))).toEqual([]);
  });
  test("every option of every menu", async () => {
    await boot();
    for (const id of Object.keys(before.selects)) {
      const el = document.getElementById(id);
      expect(missing(before.selects[id], [...el.options].map((o) => o.value))).toEqual([]);
    }
  });
  test("every setting keeps its default", () => {
    for (const k of Object.keys(before.defaults)) expect([k, now.defaults[k]]).toEqual([k, before.defaults[k]]);
  });
  test("themes, storage keys, slash commands and terminal commands", () => {
    for (const k of ["themes", "storageKeys", "slashCommands", "terminalCommands"]) expect([k, missing(before[k], now[k])]).toEqual([k, []]);
  });
  test("every tool, under the same name", async () => {
    const api = await boot();
    expect(missing(before.tools, api.app("toolSchemas().map((t) => t.function.name)"))).toEqual([]);
  });
  test("the page is still one file that loads nothing from elsewhere", () => {
    const html = readFileSync(join(root, "index.html"), "utf8").replace(/<script>[\s\S]*?<\/script>\n<\/body>/, "");
    expect(html.match(/<script\b[^>]*\bsrc=/g)).toBeNull();
    expect(html.match(/<link\b[^>]*rel="(stylesheet|preload|modulepreload)"/g)).toBeNull();
    expect(html.match(/@import|url\(\s*["']?https?:/g)).toBeNull();
  });
});
