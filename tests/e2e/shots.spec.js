/* Pictures for a person to look at: npx playwright test shots --project=chrome   (they land in shots/). Not a check. */
const { test } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const { open, model, say, call, tool, send, idle, AUTO } = require("./helpers.js");
const S = require("./samples.js");
test.skip(!process.env.SHOTS, "set SHOTS=1 to take pictures");
test.describe.configure({ mode: "serial" });
const DIR = path.join(__dirname, "..", "..", "shots");
const sizes = { desk: { width: 1280, height: 800 }, phone: { width: 393, height: 852 } };
const turns = [call(["update_plan", { steps: [{ text: "Write the rules with a test", status: "done" }, { text: "Draw the board", status: "done" }, { text: "Play a round at phone width", status: "in_progress" }] }], ["write_file", { path: "index.html", content: S.SNAKE }], ["write_file", { path: "style.css", content: S.STYLE }], ["write_file", { path: "src/game.js", content: S.GAME }], ["write_file", { path: "src/rules.js", content: S.RULES }], ["write_file", { path: "tests/rules.test.js", content: S.TEST }]), call(["run_file", {}], ["preview_html", { path: "index.html", width: 390, height: 560, script: "await click('#start'); return text('#score')" }]), say(S.ANSWER, "The rules are small, so I will test them on their own and then play the page.")];
async function sheet(page, name, shots, w, cols) {
  const html = '<body style="margin:0;background:#888;display:grid;gap:10px;padding:10px;grid-template-columns:repeat(' + cols + ',max-content)">' + shots.map((s) => '<figure style="margin:0;font:600 13px sans-serif;color:#fff">' + s[0] + '<br><img style="width:' + w + 'px" src="data:image/jpeg;base64,' + s[1].toString("base64") + '"></figure>').join("");
  await page.setContent(html); await page.waitForTimeout(300);
  fs.mkdirSync(DIR, { recursive: true });
  await page.screenshot({ path: path.join(DIR, name + ".jpg"), type: "jpeg", quality: 62, fullPage: true });
}
for (const size of Object.keys(sizes)) {
  test("screens " + size, async ({ browser }) => {
    test.setTimeout(180000);
    const ctx = await browser.newContext({ viewport: sizes[size], deviceScaleFactor: 1, hasTouch: size === "phone", isMobile: size === "phone" && browser.browserType().name() !== "firefox" });
    const page = await ctx.newPage(), shots = [], snap = async (n) => { await page.waitForTimeout(450); shots.push([n, await page.screenshot({ type: "jpeg", quality: 85 })]); };
    await model(page, turns);
    await open(page, { "glmagent.config.v1": null, ...AUTO }); await snap("first visit");
    await page.evaluate(() => { els.zaiKey.value = "k-123456789"; readCfgFromUi(); renderHistory(); }); await snap("connected");
    await send(page, "Build a snake game with a high score, and test it on a phone"); await idle(page); await snap("after a job (end)");
    await page.evaluate(() => { stickBottom = false; chatEl.scrollTop = 0; }); await snap("after a job (top)");
    await page.evaluate(() => { const c = document.querySelectorAll(".tool-card"); c[3].open = true; c[3].scrollIntoView({ block: "start" }); }); await snap("a call, opened");
    for (const t of ["chats", "files", "settings"]) { await page.evaluate((x) => showTab(x), t); await snap(t); }
    await page.evaluate(() => closeDrawer());
    await page.evaluate(() => { confirmAction("Edit file: src/rules.js", diffHtml("a\nlet x = 1;\nb\nc", "a\nlet x = 2;\nlet y = 3;\nb\nc"), "Apply", { always: "edit_file" }); }); await snap("your OK"); await page.evaluate(() => document.getElementById("confirmNo").click());
    await page.evaluate(() => handleSlash("/preview")); await page.waitForTimeout(500); await snap("preview"); if (size === "desk") { await page.click("#btnPreviewDock"); await page.waitForTimeout(300); await snap("preview beside the chat"); await page.click("#btnPreviewDock"); } await page.evaluate(() => els.previewDialog.close());
    await page.evaluate(() => previewFile("src/game.js")); await snap("file"); await page.evaluate(() => els.fileViewDialog.close());
    await page.fill("#input", "/co"); await snap("commands"); await page.evaluate(() => { setComposer(""); closeSuggest(); });
    await page.evaluate(() => openModelPicker()); await snap("models"); await page.evaluate(() => $("dlgModel").close());
    await page.evaluate(async () => { termToggle(true); await tExec("help"); await tExec("tree"); tShowPrompt(); }); await snap("terminal"); await page.evaluate(() => termToggle(false));
    await page.evaluate(() => openHelp()); await snap("help"); await page.evaluate(() => $("dlgHelp").close());
    if (size === "phone") { await page.click("#btnMore"); await snap("more"); await page.keyboard.press("Escape"); }
    await page.evaluate(() => { handleSlash("/context"); }); await snap("context"); await page.evaluate(() => $("dlgContext").close());
    const names = await page.evaluate(() => THEME_NAMES.filter((t) => t !== "auto")), themed = [];
    await page.evaluate((d) => { if (d) showTab("settings"); const t = document.querySelector("#chat table"); stickBottom = false; t.scrollIntoView({ block: "center" }); }, size === "desk");
    for (const n of names) { await page.evaluate((t) => applyTheme(t), n); await page.waitForTimeout(220); themed.push([n, await page.screenshot({ type: "jpeg", quality: 85 })]); }
    await ctx.close();
    const p2 = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const half = Math.ceil(shots.length / 2), w = size === "desk" ? 760 : 300, c = size === "desk" ? 2 : 5;
    if (size === "desk") for (let i = 0; i < shots.length; i += 6) await sheet(p2, "desk-" + (i / 6 + 1), shots.slice(i, i + 6), w, c); else { await sheet(p2, "phone-1", shots.slice(0, half), w, c); await sheet(p2, "phone-2", shots.slice(half), w, c); }
    for (let i = 0; i < themed.length; i += size === "desk" ? 6 : 9) await sheet(p2, size + "-themes-" + (i + 1), themed.slice(i, i + (size === "desk" ? 6 : 9)), size === "desk" ? 760 : 290, size === "desk" ? 2 : 5);
  });
}

/* The pictures in README.md: SHOTS=readme. They land in shots/readme/. */
test("readme", async ({ browser }) => {
  test.skip(process.env.SHOTS !== "readme");
  test.setTimeout(180000);
  const out = path.join(DIR, "readme"); fs.mkdirSync(out, { recursive: true });
  const job = async (page) => { await send(page, "Build a snake game with a high score, and test it on a phone"); await idle(page); await page.waitForTimeout(500); };
  const desk = async () => { const c = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2 }); return c.newPage(); };
  const phone = async () => { const c = await browser.newContext({ viewport: { width: 420, height: 908 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); return c.newPage(); };
  const save = (page, name) => page.screenshot({ path: path.join(out, name + ".png") });
  let p = await desk();
  await model(p, turns); await open(p, AUTO); await job(p);
  await p.evaluate(() => { showTab("files"); savePlan({ steps: loadPlan().steps.map((s) => ({ text: s.text, status: "done" })) }); renderPlan(); stickBottom = false; document.querySelector(".shot").scrollIntoView({ block: "end" }); chatEl.scrollTop += 330; });
  await p.waitForTimeout(400); await save(p, "desktop-midnight");
  await p.evaluate(async () => { applyTheme("aurora"); stickBottom = true; scrollBottom(); termToggle(true); });
  await p.waitForTimeout(300);
  for (const line of ["tree", "grep -i score src/rules.js | wc", "test", "codex add a pause button"]) { await p.keyboard.type(line); await p.keyboard.press("Enter"); await p.waitForTimeout(900); }
  await p.waitForTimeout(600); await save(p, "desktop-aurora-terminal"); await p.context().close();
  p = await phone();
  await model(p, turns); await open(p, AUTO); await p.waitForTimeout(400); await save(p, "mobile-hero");
  await job(p); await p.evaluate(() => { savePlan({ steps: loadPlan().steps.map((s) => ({ text: s.text, status: "done" })) }); renderPlan(); applyTheme("synthwave"); stickBottom = false; chatEl.scrollTop = 0; }); await p.waitForTimeout(400); await save(p, "mobile-synthwave");
  await p.evaluate(() => { applyTheme("peach"); stickBottom = true; scrollBottom(); }); await p.waitForTimeout(400); await save(p, "mobile-peach");
});
