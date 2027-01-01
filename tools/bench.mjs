/* Size, start, streaming and long-chat speed of one or more builds, in a real browser.
   node tools/bench.mjs index.html other.html        (needs: npx playwright install chromium) */
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { resolve, basename } from "node:path";

const files = process.argv.slice(2).length ? process.argv.slice(2) : ["index.html"];
const RUNS = Number(process.env.RUNS || 5);
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const round = (n) => Math.round(n * 10) / 10;

/* A long answer of the usual kind: prose, lists, a table and code. */
const part = (i) => `## Part ${i}\n\nThis is a **paragraph** with \`code\` and some more words to read, number ${i}.\n\n- first point\n- second point with *stress*\n\n\`\`\`js\nfunction f${i}(a, b) {\n  return a + b * ${i}; // sum\n}\n\`\`\`\n\n`;
const ANSWER = Array.from({ length: 200 }, (_, i) => part(i)).join("");
const PIECES = ANSWER.match(/[\s\S]{1,12}/g);
const CHAT = Array.from({ length: 500 }, (_, i) => (i % 2 ? { role: "assistant", content: part(i) } : { role: "user", content: "Question " + i }));
const SESSION = { list: [{ id: "s1", name: "Long chat", ts: 1 }], active: "s1" };

const browser = await chromium.launch();
async function open(file, storage) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript((s) => { for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])); }, { "glmagent.config.v1": { zaiKey: "bench-key-000000" }, ...storage });
  await page.route(/^https?:/, (r) => r.abort());
  await page.goto(pathToFileURL(resolve(file)).href, { waitUntil: "load" });
  return { ctx, page };
}
const cpu = async (page) => { const c = await page.context().newCDPSession(page); await c.send("Performance.enable"); return async () => { const m = (await c.send("Performance.getMetrics")).metrics, v = (n) => m.find((x) => x.name === n).value * 1000; return { all: v("TaskDuration"), script: v("ScriptDuration"), layout: v("LayoutDuration") + v("RecalcStyleDuration") }; }; };

const rows = [];
for (const file of files) {
  const raw = readFileSync(file);
  const start = [], long = [], stream = [], script = [], layout = [], worst = [], type = [];
  for (let r = 0; r < RUNS; r++) {
    { const { ctx, page } = await open(file, {}); start.push(await page.evaluate(() => performance.timing.domContentLoadedEventEnd - performance.timing.navigationStart)); await ctx.close(); }
    { const { ctx, page } = await open(file, { "glmagent.sessions.v1": SESSION, "glmagent.history.v1": CHAT, "glmagent.session.s1": CHAT, "glmagent.session.s1.v1": CHAT });
      long.push(await page.evaluate((chat) => { messages = chat; const t = performance.now(); renderHistory(); void document.body.offsetHeight; return performance.now() - t; }, CHAT));
      type.push(await page.evaluate(() => { const i = document.getElementById("input"), t = performance.now(); for (let k = 0; k < 20; k++) { i.value += "x"; i.dispatchEvent(new Event("input", { bubbles: true })); void document.body.offsetHeight; } return (performance.now() - t) / 20; }));
      await ctx.close(); }
    if (r < 3) { const { ctx, page } = await open(file, {});
      const read = await cpu(page);
      const gap = await page.evaluate((pieces) => {
        window.fetch = async () => { let i = 0; const enc = new TextEncoder(); return new Response(new ReadableStream({ async pull(c) { if (i >= pieces.length) { c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); return; } let s = ""; for (let k = 0; k < 4 && i < pieces.length; k++) s += "data: " + JSON.stringify({ choices: [{ delta: { content: pieces[i++] } }] }) + "\n\n"; await new Promise((r) => setTimeout(r, 4)); c.enqueue(enc.encode(s)); } }), { status: 200, headers: { "content-type": "text/event-stream" } }); };
        window.__gap = 0; let last = performance.now(); const tick = (t) => { window.__gap = Math.max(window.__gap, t - last); last = t; window.__raf = requestAnimationFrame(tick); }; requestAnimationFrame(tick);
      }, PIECES);
      const before = await read();
      await page.fill("#input", "go"); await page.click("#btnSend");
      await page.waitForFunction((end) => !running && document.getElementById("chat").textContent.includes(end), "function f199", { timeout: 180000 });
      const after = await read(); stream.push(after.all - before.all); script.push(after.script - before.script); layout.push(after.layout - before.layout); worst.push(await page.evaluate(() => window.__gap)); await ctx.close(); }
  }
  rows.push({ file: basename(file), "size KB": round(raw.length / 1024), "gzip KB": round(gzipSync(raw, { level: 9 }).length / 1024), "start ms": round(median(start)), "open 500 messages ms": round(median(long)), "long answer CPU ms": round(median(stream)), "of it script": round(median(script)), "of it layout": round(median(layout)), "longest freeze ms": round(median(worst)), "ms per key typed": round(median(type)) });
}
await browser.close();
console.table(rows);
