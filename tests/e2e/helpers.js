const path = require("node:path");
const { pathToFileURL } = require("node:url");
const FILE = pathToFileURL(process.env.APP_FILE || path.join(__dirname, "..", "..", "index.html")).href;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

/* The same file over http://localhost, for what browsers only allow there (folders on disk). */
async function serve() {
  const http = require("node:http"), fs = require("node:fs"), { fileURLToPath } = require("node:url");
  const s = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(q.url === "/" ? fs.readFileSync(fileURLToPath(FILE)) : ""); });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  return { url: "http://localhost:" + s.address().port + "/", close: () => s.close() };
}
const sse = (o) => "data: " + JSON.stringify(o) + "\n\n";
const say = (text, reasoning) => (reasoning ? sse({ choices: [{ delta: { reasoning_content: reasoning } }] }) : "") + sse({ choices: [{ delta: { content: text } }] }) + "data: [DONE]\n\n";
const call = (...calls) => calls.map(([name, args], index) => sse({ choices: [{ delta: { tool_calls: [{ index, id: "c" + Math.random().toString(36).slice(2, 9), type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] })).join("") + "data: [DONE]\n\n";

/* A scripted model: each request gets the next answer. Returns the requests it saw. */
async function model(page, turns) {
  const seen = [];
  await page.route("**/chat/completions", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    seen.push(JSON.parse(route.request().postData()));
    const t = turns[Math.min(seen.length, turns.length) - 1];
    await route.fulfill({ status: 200, headers: { ...CORS, "content-type": "text/event-stream" }, body: typeof t === "function" ? t(seen.at(-1)) : t });
  });
  return seen;
}
async function open(page, storage = {}, opts = {}) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR|interactive-widget/.test(m.text())) errors.push(m.text()); });
  const all = { "glmagent.config.v1": { zaiKey: "test-key-123456" }, ...storage };
  await page.addInitScript((s) => { if (window !== top) return; if (sessionStorage.getItem("seeded")) return; sessionStorage.setItem("seeded", "1"); for (const k in s) if (s[k] !== null) localStorage.setItem(k, typeof s[k] === "string" ? s[k] : JSON.stringify(s[k])); }, all);
  await page.goto(opts.url || FILE);
  await page.waitForSelector("#btnSend");
  page.errors = errors;
  return errors;
}
/* The app's functions are plain globals of a classic script, so a page script can call them. */
const tool = (page, name, args = {}) => page.evaluate(async ([n, a]) => JSON.parse(await executeTool(n, JSON.stringify(a))), [name, args]);
const send = async (page, text) => { await page.fill("#input", text); await page.click("#btnSend"); };
/* Waits for running transitions, so that positions and colors are the final ones. */
const settle = async (page) => { await page.waitForTimeout(60); await page.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 2000))])); };
const idle = (page) => page.waitForFunction(() => !running);

module.exports = { FILE, serve, CORS, sse, say, call, model, open, tool, send, idle, settle, AUTO: { "glmagent.perms.v1": { mode: "auto", rules: {} } } };
