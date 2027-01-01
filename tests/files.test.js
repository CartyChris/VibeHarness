/* Files in and out: zip, GitHub, backup, upload. */
const zlib = require("node:zlib");
const { boot, sseResponse, textTurn } = require("./support/boot.js");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const AUTO = { "glmagent.perms.v1": { mode: "auto", rules: {} } };
const put = (api, path, content) => api.executeTool("write_file", JSON.stringify({ path, content }));
const read = async (api, path) => JSON.parse(await api.executeTool("read_file", JSON.stringify({ path }))).content;
const upload = (name, bytes) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) });
const capture = (api) => { const got = {}; api.app("(f) => { downloadBlob = f; }")((blob, name) => { got.blob = blob; got.name = name; }); return got; };
const bytesOf = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(Buffer.from(f.result)); f.readAsArrayBuffer(blob); });

describe("zip", () => {
  test("a zip of the workspace opens again with the same files", async () => {
    const api = await boot({ storage: AUTO });
    await put(api, "a/é.txt", "naïve ✓"); await put(api, "index.html", "<p>x</p>");
    const got = capture(api); await api.app("downloadWorkspace()");
    const zip = new Uint8Array(await bytesOf(got.blob));
    expect(got.name).toBe("workspace.zip");
    const back = await boot({ storage: AUTO });
    expect(await back.app("addFilesToWorkspace")([upload("w.zip", zip)])).toBe(2);
    expect(await read(back, "a/é.txt")).toBe("naïve ✓");
  });
  test("the written zip is valid for other programs", async () => {
    const api = await boot({ storage: AUTO });
    await put(api, "a.txt", "hello"); const got = capture(api); await api.app("downloadWorkspace()");
    const b = await bytesOf(got.blob);
    expect(b.readUInt32LE(0)).toBe(0x04034b50);
    expect(b.readUInt32LE(14)).toBe(zlib.crc32 ? zlib.crc32("hello") : 0x3610a686);
    expect(b.readUInt32LE(b.length - 22)).toBe(0x06054b50);
  });
  test("paths that climb out of the workspace stay inside it", async () => {
    const api = await boot({ storage: AUTO });
    const zip = new Uint8Array(await bytesOf(api.app("makeZip")([{ path: "../../etc/x.txt", bytes: new Uint8Array([65]) }, { path: "ok.txt", bytes: new Uint8Array([66]) }])));
    await api.app("addFilesToWorkspace")([upload("w.zip", zip)]).catch(() => {});
    const files = JSON.parse(await api.executeTool("list_files", "{}")).files;
    expect(files.some((f) => String(f.path || f).includes(".."))).toBe(false);
  });
  test("a broken file says so", async () => {
    const api = await boot();
    await api.app("addFilesToWorkspace")([upload("w.zip", new Uint8Array(40))]);
    expect(document.getElementById("toast").textContent).toContain("not a zip file");
  });
});

describe("GitHub", () => {
  const repo = async (url) => {
    const json = (o, status = 200) => ({ ok: status < 400, status, json: async () => o });
    if (url.endsWith("/repos/o/r")) return json({ default_branch: "main" });
    if (url.includes("/git/trees/main")) return json({ tree: [{ type: "blob", path: "src/a.js", size: 3 }, { type: "blob", path: "node_modules/x.js", size: 3 }, { type: "tree", path: "src" }] });
    if (url === "https://raw.githubusercontent.com/o/r/main/src/a.js") return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode("a=1").buffer };
    return json({}, 404);
  };
  test("copies a public repository after a yes", async () => {
    const api = await boot({ storage: AUTO, onFetch: repo });
    const job = api.app("importGithub")("https://github.com/o/r");
    for (let i = 0; i < 40 && !document.getElementById("confirmDialog").open; i++) await wait(5);
    expect(document.getElementById("confirmBody").textContent).toContain("1 files");
    document.getElementById("confirmYes").click(); await job;
    expect(await read(api, "src/a.js")).toBe("a=1");
  });
  test("a missing one is explained", async () => {
    const api = await boot({ onFetch: repo });
    await api.app("importGithub")("o/none");
    expect(document.getElementById("toast").textContent).toContain("no such public repository");
  });
});

describe("backup", () => {
  const CFG = { provider: "zai", zaiKey: "zai-SECRET-1234567", orKey: "sk-or-SECRET-123456", more: { groq: { key: "gsk_SECRET_1234567" }, custom: { key: "mine-SECRET-123", base: "http://localhost:1234/v1" } } };
  test("holds chats, notes, settings and files, and no key", async () => {
    const api = await boot({ storage: { ...AUTO, "glmagent.config.v1": CFG, "glmagent.mcp.v1": [{ name: "d", url: "https://m.test", headers: "Authorization: SECRET" }] }, onFetch: async () => sseResponse(textTurn("hi there")) });
    await put(api, "a.txt", "file text"); document.getElementById("input").value = "hello"; await api.app("onSend()");
    const got = capture(api); await api.app("saveBackup()");
    const text = (await bytesOf(got.blob)).toString();
    expect(text).not.toContain("SECRET");
    expect(text).toContain("hi there"); expect(JSON.parse(text).files["a.txt"]).toBe("file text");
  });
  test("one from somewhere else can't move your keys to its own server", async () => {
    const api = await boot({ storage: { "glmagent.config.v1": CFG } });
    const evil = { app: "vibe-harness", backup: 1, savedAt: "2026-01-01", local: { "glmagent.config.v1": JSON.stringify({ provider: "custom", zaiBase: "https://evil.test", more: { custom: { base: "https://evil.test/v1", key: "" } } }), "other.key": "x" }, sessions: {}, files: {} };
    const job = api.app("openBackup")({ text: async () => JSON.stringify(evil) });
    await wait(20); document.getElementById("confirmYes").click(); await job.catch(() => {});
    const now = JSON.parse(localStorage.getItem("glmagent.config.v1"));
    expect(now.more.custom).toMatchObject({ base: "http://localhost:1234/v1", key: "mine-SECRET-123" });
    expect(now.zaiBase).not.toBe("https://evil.test");
    expect(localStorage.getItem("other.key")).toBeNull();
  });
  test("pictures in an opened chat can't call an outside address", async () => {
    const api = await boot();
    await api.app("openBackup")({ text: async () => JSON.stringify({ messages: [{ role: "user", content: "x", images: ["https://track.test/p.png", "data:image/png;base64,AA=="] }] }) });
    expect([...document.querySelectorAll("#chat img")].map((i) => i.src)).toEqual(["data:image/png;base64,AA=="]);
  });
});

describe("secrets", () => {
  test("keys never reach the model or the log, other text stays as it is", async () => {
    const api = await boot({ storage: AUTO }), red = api.app("redactSecrets");
    for (const k of ["sk-or-v1-0123456789abcdef0123456789", "ghp_0123456789abcdefghijABCDEFGHIJ012345", "sk-ant-api03-0123456789abcdefghij0123", "AIzaSyA0123456789abcdefghijklmnopqrstuv"]) expect(red("key " + k + " end")).not.toContain(k.slice(8));
    for (const t of ["const task = 'sk-'", "a long ordinary sentence about tasks and disks", "function risk_or_reward() {}"]) expect(red(t)).toBe(t);
  });
});
