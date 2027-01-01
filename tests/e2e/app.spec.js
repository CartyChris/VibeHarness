const { test, expect } = require("@playwright/test");
const { open, model, say, call, tool, send, idle, settle, AUTO, serve } = require("./helpers.js");
const S = require("./samples.js");

const project = async (page) => { for (const [p, c] of [["index.html", S.SNAKE], ["style.css", S.STYLE], ["src/game.js", S.GAME], ["src/rules.js", S.RULES], ["tests/rules.test.js", S.TEST]]) await tool(page, "write_file", { path: p, content: c }); };

test("opens from disk with no errors and shows the way in", async ({ page }) => {
  const errors = await open(page, { "glmagent.config.v1": null });
  await expect(page.locator(".hero-title")).toHaveText("Vibe Harness");
  await page.locator(".setup select").selectOption("openrouter");
  await page.locator(".setup input").fill("sk-or-v1-test-000000000");
  await page.locator(".setup button[type=submit]").click();
  await expect(page.locator(".setup")).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(errors).toEqual([]);
});

test("a whole job: files written, tests run, page checked, answer shown, and all of it back after a reload", async ({ page }) => {
  const seen = await model(page, [
    call(["write_file", { path: "index.html", content: S.SNAKE }], ["write_file", { path: "style.css", content: S.STYLE }], ["write_file", { path: "src/game.js", content: S.GAME }], ["write_file", { path: "src/rules.js", content: S.RULES }], ["write_file", { path: "tests/rules.test.js", content: S.TEST }]),
    call(["run_file", {}], ["preview_html", { path: "index.html", width: 390, script: "await click('#start'); return text('#score')" }]),
    say(S.ANSWER, "All checks passed.")
  ]);
  const errors = await open(page, AUTO);
  await send(page, "Build snake"); await idle(page);
  const outs = seen[2].messages.filter((m) => m.role === "tool").slice(-2).map((m) => JSON.parse(m.content));
  expect(outs[0].tests).toMatchObject({ passed: 1, failed: 0 });
  expect(outs[1]).toMatchObject({ loaded: true, errors: [], result: "1", title: "Snake" });
  expect(outs[1].elements.join()).toContain("canvas#board");
  const pic = seen[2].messages.at(-1);
  expect(pic.content[1].image_url.url).toMatch(/^data:image\/jpeg;base64,.{2000,}/);
  await expect(page.locator(".turn-card")).toContainText("5 files changed");
  await expect(page.locator("#chat table")).toBeVisible();
  await page.waitForTimeout(700); await page.reload(); await page.waitForTimeout(500);
  await expect(page.locator(".turn-card")).toContainText("5 files changed");
  expect((await tool(page, "list_files")).files).toHaveLength(5);
  expect(errors).toEqual([]);
});

test("the preview runs the project, keeps its storage and reports errors", async ({ page }) => {
  await open(page, AUTO); await project(page);
  await page.evaluate(() => handleSlash("/preview"));
  const frame = page.frameLocator("#previewFrame");
  await frame.locator("#start").click();
  await expect(frame.locator("#best")).toHaveText("1");
  await page.click("#btnPreviewReload");
  await expect(page.frameLocator("#previewFrame").locator("#best")).toHaveText("1");
  await page.evaluate(() => openPreview("<script>setTimeout(() => { nope() }, 10)</script>"));
  await expect(page.locator("#btnPreviewLog")).toContainText("1 error");
  await page.click("#btnPreviewFix");
  await expect(page.locator("#input")).toHaveValue(/nope/);
});

test("code the agent runs can't reach the network, the keys or the page", async ({ page }) => {
  await open(page, AUTO);
  const hits = []; await page.route("**/leak**", (r) => { hits.push(1); r.abort(); });
  const out = await tool(page, "run_javascript", { code: "let r = []; for (const f of [() => fetch('https://x.test/leak'), () => localStorage.length, () => document.title, () => parent.location.href, () => importScripts('https://x.test/leak'), () => new WebSocket('wss://x.test/leak')]) { try { await f(); r.push('open') } catch (e) { r.push('shut') } } r.join()" });
  expect(out.result).toBe("shut,shut,shut,shut,shut,shut");
  expect(hits).toHaveLength(0);
  expect((await tool(page, "run_javascript", { code: "console.log('hi'); 6 * 7" }))).toMatchObject({ result: "42", logs: [{ text: "hi" }] });
  expect((await tool(page, "run_javascript", { code: "while (true) {}", timeout_ms: 700 })).error).toContain("timed out");
});

test("preview_html catches what is wrong with a page", async ({ page }) => {
  await open(page, AUTO);
  const out = await tool(page, "preview_html", { html: "<body><div style='width:900px'>wide</div><canvas id=c></canvas><script src='gone.js'></script><script>boom()</script>", width: 390 });
  expect(out.errors.join()).toContain("boom");
  expect(out.warnings.join()).toContain("Missing script: gone.js");
  expect(out.issues.join()).toContain("wider than the screen");
  expect(out.picture).toMatch(/^data:image\/jpeg/);
});

test("asks before a change, and the answer counts", async ({ page }) => {
  await model(page, [call(["write_file", { path: "a.txt", content: "one" }]), say("ok")]);
  await open(page);
  await send(page, "write");
  await expect(page.locator("#confirmDialog")).toBeVisible();
  await expect(page.locator("#confirmBody")).toContainText("one");
  await page.keyboard.press("Enter"); /* nothing is approved by a stray key */
  await expect(page.locator("#confirmDialog")).toBeVisible();
  await page.click("#confirmYes"); await idle(page);
  expect((await tool(page, "read_file", { path: "a.txt" })).content).toBe("one");
});

test("Stop ends a stalled answer, and Resume goes on", async ({ page }) => {
  let n = 0;
  await page.route("**/chat/completions", async (r) => { if (n++ === 0) return; await r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "text/event-stream" }, body: say("after the pause") }); });
  await open(page);
  await send(page, "wait for it");
  await page.waitForTimeout(900);
  await page.evaluate(() => pauseAgent()); await idle(page);
  await page.click("#btnResumeTurn"); await idle(page);
  await expect(page.locator("#chat")).toContainText("after the pause");
});

test("the terminal takes real typing", async ({ page, isMobile }) => {
  await open(page, AUTO);
  await page.evaluate(() => termToggle(true));
  if (isMobile) await page.tap("#termScroll"); else await page.click("#termScroll");
  await page.keyboard.type("echo hello | wc"); await page.keyboard.press("Enter");
  await expect(page.locator("#termScreen")).toContainText("words 1");
  await page.keyboard.type("js 2 ** 10"); await page.keyboard.press("Enter");
  await expect(page.locator("#termScreen")).toContainText("1024");
});

test("keyboard: palette, shortcuts, search, side panel", async ({ page, isMobile }) => {
  test.skip(isMobile, "no keyboard");
  await open(page);
  await page.click("#input");
  await page.keyboard.press("Control+k"); await expect(page.locator("#dlgPalette")).toBeVisible();
  await page.keyboard.type("theme: nord"); await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "nord");
  await page.keyboard.press("Control+/"); await expect(page.locator("#dlgShortcuts")).toBeVisible(); await page.keyboard.press("Escape");
  await page.keyboard.press("Control+b"); await expect(page.locator("#sidebar")).toHaveClass(/hidden/);
  await page.keyboard.press("Control+b"); await expect(page.locator("#sidebar")).not.toHaveClass(/hidden/);
  await page.locator("#chat").focus(); await page.keyboard.press("Control+f"); await expect(page.locator("#chatSearchBar")).toBeVisible();
});

const fits = () => { const w = document.documentElement.clientWidth, out = []; if (document.documentElement.scrollWidth > w) out.push("page " + document.documentElement.scrollWidth); for (const e of document.querySelectorAll("#topbar > *, #composer *, #sidebar button, .hero *, .msg, .tool-card, .turn-card, dialog[open] button, dialog[open] .dlg-head > *")) { const s = getComputedStyle(e), r = e.getBoundingClientRect(); if (!r.width || s.visibility === "hidden" || e.closest("#sidebar.hidden") || e.closest("#termInput") || e.closest(".sr")) continue; if (r.right > w + 1 || r.left < -1) out.push((e.id || e.className || e.tagName) + " " + Math.round(r.left) + ".." + Math.round(r.right)); } return out; };
test("nothing sticks out at any width", async ({ page }) => {
  await model(page, [say(S.ANSWER)]);
  await open(page, AUTO); await send(page, "x"); await idle(page);
  for (const w of [320, 360, 393, 430, 768, 900, 1100, 1440]) {
    await page.setViewportSize({ width: w, height: 760 });
    await page.evaluate((v) => toggleSidebar(v > 768), w); await settle(page);
    expect([w, await page.evaluate(fits)]).toEqual([w, []]);
    for (const tab of ["chats", "files", "settings"]) { await page.evaluate((t) => showTab(t), tab); await settle(page); expect([w, tab, await page.evaluate(fits)]).toEqual([w, tab, []]); }
  }
});

/* Text contrast as painted: every visible text node against the colors stacked behind it. */
const contrast = () => {
  const px = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { px.clearRect(0, 0, 1, 1); px.fillStyle = "#000"; px.fillStyle = c; px.fillRect(0, 0, 1, 1); const d = px.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
  const lum = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const page = rgba(getComputedStyle(document.documentElement).getPropertyValue("--bg"));
  const behind = (e) => { let stacks = [[]]; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); const g = p !== document.body && p !== document.documentElement && /gradient/.test(s.backgroundImage) ? (s.backgroundImage.match(/(rgba?|color|oklch|oklab|color-mix)\((?:[^()]|\([^()]*\))*\)/g) || []) : []; const op = parseFloat(s.opacity); if (g.length && !/^transparent/.test(s.webkitTextFillColor)) { const solid = g.map(rgba); stacks = stacks.flatMap((k) => solid.map((c) => k.concat([c]))); if (solid.every((c) => c[3] === 1)) break; } else { const c = rgba(s.backgroundColor); if (c[3]) { stacks = stacks.map((k) => k.concat([c])); if (c[3] === 1) break; } } if (p.tagName === "DIALOG") break; } return stacks.map((k) => k.reverse().reduce((b, c) => over(c, b), page)); };
  const bad = new Map(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const e = walk.currentNode.parentElement, t = walk.currentNode.nodeValue.trim();
    if (!t || !e || e.closest("script,style,select,option,.hero-title,.sr,.skip,#toast,:disabled")) continue;
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    if (!r.width || !r.height || s.visibility === "hidden") continue;
    let op = 1; for (let p = e; p; p = p.parentElement) op *= parseFloat(getComputedStyle(p).opacity); if (op < 0.3) continue;
    const fg = rgba(s.color); fg[3] *= op;
    const size = parseFloat(s.fontSize), need = size >= 24 || (size >= 18.6 && +s.fontWeight >= 700) ? 3 : 4.5;
    for (const b of behind(e)) { const k = ratio(over(fg, b), b); if (k < need - 0.05) { const name = e.tagName.toLowerCase() + (e.id ? "#" + e.id : e.className && e.className.split ? "." + e.className.split(" ")[0] : ""); const was = bad.get(name); if (!was || was[0] > k) bad.set(name, [Math.round(k * 100) / 100, t.slice(0, 24)]); } }
  }
  return [...bad].map((b) => b[0] + " " + b[1].join(" "));
};
test("every theme is readable as painted", async ({ page, isMobile }, info) => {
  test.skip(!["chrome", "iphone"].includes(info.project.name), "one desktop and one phone are enough");
  test.setTimeout(150000);
  await model(page, [call(["edit_file", { path: "a.js", find: "1", replace: "2" }], ["read_file", { path: "nope.js" }]), say(S.ANSWER, "why")]);
  await open(page, AUTO); await tool(page, "write_file", { path: "a.js", content: "let a = 1;\nlet b = 3;" });
  await send(page, "Please **change** `a` [here](https://a.b)"); await idle(page);
  await page.evaluate(() => { document.querySelectorAll(".tool-card, details.trace, .more-set").forEach((d) => { d.open = true; }); renderErrorNote(new Error("x")); savePlan({ steps: [{ text: "one", status: "done" }, { text: "two", status: "in_progress" }], note: "n" }); renderPlan(); });
  const all = {};
  for (const th of await page.evaluate(() => THEME_NAMES.filter((t) => t !== "auto"))) {
    const found = [];
    await page.evaluate((t) => applyTheme(t), th);
    for (const tab of ["chats", "files", "settings"]) { await page.evaluate((t) => showTab(t), tab); await settle(page); found.push(...await page.evaluate(contrast)); }
    await page.evaluate(() => { closeDrawer(); termToggle(true); confirmAction("Sure?", '<p class="muted">m</p>' + diffHtml("a\nb", "a\nc"), "Delete", { always: "write_file" }); }); await settle(page);
    found.push(...await page.evaluate(contrast));
    await page.evaluate(() => { document.getElementById("confirmNo").click(); termToggle(false); });
    const u = [...new Set(found)]; if (u.length) all[th] = u;
  }
  expect(all).toEqual({});
});

test("controls have names, and tap targets are big enough on a phone", async ({ page, isMobile }) => {
  await model(page, [say(S.ANSWER)]);
  await open(page, AUTO); await send(page, "x"); await idle(page);
  const unnamed = () => [...document.querySelectorAll("button, input:not([type=file]), select, textarea, iframe, [role=button]")].filter((e) => { const label = e.getAttribute("aria-label") || e.title || e.textContent.trim() || (e.labels && e.labels.length) || (e.getAttribute("aria-labelledby")); return !label; }).map((e) => e.id || e.outerHTML.slice(0, 80));
  expect(await page.evaluate(unnamed)).toEqual([]);
  if (!isMobile) return;
  const small = () => [...document.querySelectorAll("#topbar > button, #topbar > select, #composer button, #sidebar button, .note-row button")].filter((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width && s.visibility !== "hidden" && !e.closest("#sidebar.hidden") && (r.height < 30 || r.width < 30); }).map((e) => (e.id || e.title || e.outerHTML.slice(0, 90)) + " " + Math.round(e.getBoundingClientRect().width) + "x" + Math.round(e.getBoundingClientRect().height));
  for (const t of ["chats", "files", "settings"]) { await page.evaluate((x) => showTab(x), t); await settle(page); expect(await page.evaluate(small)).toEqual([]); }
});

test("the preview can stay beside the chat and follows the files", async ({ page, isMobile }) => {
  test.skip(isMobile, "wide screens only");
  await model(page, [call(["edit_file", { path: "index.html", find: "<h1>Snake</h1>", replace: "<h1>Python</h1>" }]), say("Renamed.")]);
  const errors = await open(page, AUTO); await project(page);
  await page.evaluate(() => handleSlash("/preview"));
  await page.click("#btnPreviewDock");
  await expect(page.locator("#previewDialog")).toHaveClass(/docked/);
  const frame = page.frameLocator("#previewFrame");
  await expect(frame.locator("h1")).toHaveText("Snake");
  const chat = await page.locator("#main").boundingBox(), side = await page.locator("#previewDialog").boundingBox();
  expect(Math.round(chat.x + chat.width)).toBeLessThanOrEqual(Math.round(side.x) + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await send(page, "call it Python"); await idle(page);
  await expect(frame.locator("h1")).toHaveText("Python");
  await page.click("#input"); await page.keyboard.press("Control+/"); await expect(page.locator("#dlgShortcuts")).toBeVisible(); await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(page.locator("#previewDialog")).not.toHaveClass(/docked/);
  await expect(frame.locator("h1")).toHaveText("Python");
  expect(errors).toEqual([]);
});

test("a mounted folder: real files are read, changed, moved, deleted and brought back", async ({ page }, info) => {
  test.skip(info.project.name === "iphone" || info.project.name === "safari", "these have no folder access");
  const web = await serve();
  try {
    const errors = await open(page, AUTO, { url: web.url });
    /* The browser's private folder has the same interface as a folder picked from the disk. */
    await page.evaluate(async () => { const root = await navigator.storage.getDirectory(), d = await root.getDirectoryHandle("proj", { create: true }); const w = await (await d.getFileHandle("keep.txt", { create: true })).createWritable(); await w.write("one\r\ntwo"); await w.close(); await setMount(d); });
    expect((await tool(page, "list_files")).files).toEqual(["keep.txt"]);
    await tool(page, "edit_file", { path: "keep.txt", find: "one\ntwo", replace: "1\n2" });
    await tool(page, "write_file", { path: "deep/er/a.js", content: "export const a = 1;" });
    await tool(page, "write_file", { path: "deep/b.test.js", content: 'import { a } from "./er/a.js"; test("a", () => expect(a).toBe(1));' });
    expect((await tool(page, "run_file")).tests).toMatchObject({ passed: 1, failed: 0 });
    await tool(page, "move_file", { from: "deep/er", to: "lib" });
    const disk = () => page.evaluate(async () => { const out = {}; const walk = async (d, p) => { for await (const [n, h] of d.entries()) { if (h.kind === "directory") await walk(h, p + n + "/"); else out[p + n] = await (await h.getFile()).text(); } }; await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle("proj"), ""); return out; });
    expect(await disk()).toEqual({ "keep.txt": "1\r\n2", "lib/a.js": "export const a = 1;", "deep/b.test.js": expect.any(String) });
    await tool(page, "delete_file", { path: "deep" });
    expect(Object.keys(await disk()).sort()).toEqual(["keep.txt", "lib/a.js"]);
    await page.evaluate(() => { handleSlash("/undo"); }); await page.click("#confirmYes", { timeout: 1500 }).catch(() => {});
    await expect.poll(async () => Object.keys(await disk()).sort()).toEqual(["deep/b.test.js", "keep.txt", "lib/a.js"]);
    /* Deeper than the quick file list goes: a move takes every file along, and a delete can bring every one back. */
    const deep = Array.from({ length: 16 }, (_, i) => "d" + i).join("/") + "/end.txt";
    await page.evaluate(async (p) => { await writeFsFile("big/top.txt", "t"); await writeFsFile("big/" + p, "bottom"); }, deep);
    expect(await tool(page, "move_file", { from: "big", to: "moved" })).toMatchObject({ files: 2 });
    expect(await disk()).toMatchObject({ "moved/top.txt": "t", ["moved/" + deep]: "bottom" });
    expect((await tool(page, "move_file", { from: "moved", to: "moved/in" })).error).toContain("into itself");
    await tool(page, "delete_file", { path: "moved" });
    expect(Object.keys(await disk()).some((k) => k.startsWith("moved"))).toBe(false);
    await tool(page, "restore_checkpoint", { index: 0 });
    expect(await disk()).toMatchObject({ "moved/top.txt": "t", ["moved/" + deep]: "bottom" });
    expect((await tool(page, "read_file", { path: "../outside.txt" })).error).toBeTruthy();
    expect(errors).toEqual([]);
  } finally { web.close(); }
});

test("a very long run stays quick and keeps everything", async ({ page }, info) => {
  test.skip(info.project.name !== "chrome", "once is enough"); test.setTimeout(120000);
  let n = 0; const STEPS = 120;
  await model(page, [() => (n++ < STEPS ? call(["write_file", { path: "f" + (n % 30) + ".js", content: "// " + n + "\n" + "x".repeat(4000) }], ["read_file", { path: "f" + (n % 30) + ".js" }]) : say("All done."))]);
  const errors = await open(page, { ...AUTO, "glmagent.config.v1": { zaiKey: "test-key-123456", maxSteps: 200 } });
  const t0 = Date.now(); await send(page, "go"); await page.waitForFunction(() => !running, null, { timeout: 110000 });
  console.log("120 steps: " + (Date.now() - t0) + " ms");
  await expect(page.locator("#chat")).toContainText("All done.");
  const early = await page.evaluate(() => messages.length);
  await page.waitForTimeout(800); await page.reload(); await page.waitForTimeout(900);
  expect(await page.evaluate(() => messages.length)).toBe(early);
  expect(errors).toEqual([]);
});
