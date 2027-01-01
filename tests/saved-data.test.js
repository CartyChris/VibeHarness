/* What people already have in their browser from the version before must open unchanged. */
const { boot } = require("./support/boot.js");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const OLD = {
  "glmagent.config.v1": { provider: "openrouter", orKey: "sk-or-v1-oldkey-000000", orModel: "z-ai/glm-5", temperature: 0.3, maxSteps: 25, systemPrompt: "Be brief.", confirmWrites: false, contextBudget: 90000, mode: "ask" },
  "glmagent.sessions.v1": { activeId: "s2", list: [{ id: "s2", name: "My game", ts: 1700000000000 }, { id: "s1", name: "Chat 1", ts: 1690000000000 }] },
  "glmagent.session.s2": [
    { role: "user", content: "make a game", images: ["data:image/png;base64,AAAA"] },
    { role: "assistant", content: "", reasoning: "think", tool_calls: [{ id: "c1", type: "function", function: { name: "list_journal", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "c1", name: "list_journal", content: '{"commits":[]}' },
    { role: "assistant", content: "**Done**", reasoning: "" }
  ],
  "glmagent.session.s1": [{ role: "user", content: "older chat" }],
  "glmagent.theme.v1": "peach",
  "glmagent.memory.v1": [{ id: "n1", text: "likes tabs", ts: 1700000000000 }],
  "glmagent.plan.v1": { steps: [{ text: "one", status: "done" }, { text: "two", status: "pending" }], note: "n" },
  "glmagent.perms.v1": { mode: "auto", rules: { web_search: "ask" } },
  "glmagent.snippets.v1": [{ name: "greet", text: "Say hello" }],
  "glmagent.journal.v1": [{ id: "abc12345", ts: 1700000000000, label: "Edit a.js", changes: [{ path: "a.js", before: "1", after: "2" }], affected: ["a.js"] }],
  "glmagent.events.v1": [{ seq: 7, at: 1700000000000, kind: "turn/end", detail: "done" }],
  "glmagent.notify.v1": "1"
};

describe("saved data from before", () => {
  test("settings, chats, notes, plan, rules, snippets, journal, log and theme all open", async () => {
    const api = await boot({ storage: OLD });
    const cfg = api.getCfg();
    expect(cfg).toMatchObject(OLD["glmagent.config.v1"]);
    expect(cfg.autoRetry).toBe(true);
    expect(api.currentModel()).toBe("z-ai/glm-5");
    expect(document.getElementById("systemPrompt").value).toBe("Be brief.");
    expect(document.documentElement.dataset.theme).toBe("peach");
    expect(api.getMessages()).toEqual(OLD["glmagent.session.s2"]);
    expect(api.chatText()).toContain("make a game");
    expect(document.querySelector("#chat strong").textContent).toBe("Done");
    expect(document.querySelectorAll("#chat .tool-card")).toHaveLength(1);
    expect(document.getElementById("sessionList").textContent).toContain("My game");
    expect(document.getElementById("memCount").textContent).toContain("1 note");
    expect(document.getElementById("planCard").textContent).toContain("two");
    expect(api.getPerms()).toEqual(OLD["glmagent.perms.v1"]);
    expect(api.app("loadSnips()")).toEqual(OLD["glmagent.snippets.v1"]);
    expect(api.app("loadJournal()")[0].id).toBe("abc12345");
    expect(api.app("hwEvents")[0].seq).toBe(7);
    expect(api.app("notifyOn")).toBe(true);
  });
  test("switching back and forth keeps both chats", async () => {
    const api = await boot({ storage: OLD });
    await api.app('switchSession("s1")');
    expect(api.getMessages()).toEqual(OLD["glmagent.session.s1"]);
    await api.app('switchSession("s2")');
    expect(api.getMessages()).toEqual(OLD["glmagent.session.s2"]);
    expect(JSON.parse(localStorage.getItem("glmagent.session.s1"))).toEqual(OLD["glmagent.session.s1"]);
  });
  test("the single history from before there were sessions becomes the first chat", async () => {
    const api = await boot({ storage: { "glmagent.history.v1": [{ role: "user", content: "very old" }] } });
    expect(api.getMessages()).toEqual([{ role: "user", content: "very old" }]);
  });
  test("damaged storage falls back to a clean start", async () => {
    const api = await boot({ storage: { "glmagent.config.v1": "{nope", "glmagent.sessions.v1": "[]", "glmagent.journal.v1": '{"a":1}', "glmagent.perms.v1": "null" } });
    expect(api.getCfg().provider).toBe("zai");
    expect(document.querySelector(".hero")).not.toBeNull();
  });
  test("a chat too long for localStorage moves to IndexedDB and comes back", async () => {
    const api = await boot();
    const big = [{ role: "user", content: "x".repeat(700000) }, { role: "assistant", content: "seen" }];
    api.setMessages(big);
    api.app("saveHistory()");
    await wait(60);
    const sid = api.app("sessions.activeId");
    expect(localStorage.getItem("glmagent.session." + sid)).toBeNull();
    expect(localStorage.getItem("glmagent.session." + sid + ".idb")).toBe("1");
    const keep = {}; for (let i = 0; i < localStorage.length; i++) keep[localStorage.key(i)] = localStorage.getItem(localStorage.key(i));
    const again = await boot({ storage: keep, keepDb: true });
    await wait(120);
    expect(again.getMessages()).toEqual(big);
  });
  test("files, checkpoints and the journal survive a reload", async () => {
    const api = await boot();
    api.setPerms({ mode: "auto", rules: {} });
    await api.executeTool("write_file", JSON.stringify({ path: "src/a.js", content: "let a = 1;" }));
    await wait(700);
    const keep = {}; for (let i = 0; i < localStorage.length; i++) keep[localStorage.key(i)] = localStorage.getItem(localStorage.key(i));
    const again = await boot({ storage: keep, keepDb: true });
    await wait(150);
    expect(JSON.parse(await again.executeTool("list_files", "{}")).files).toEqual(["src/a.js"]);
    expect(JSON.parse(await again.executeTool("list_checkpoints", "{}")).checkpoints[0].label).toBe("Create src/a.js");
    expect(JSON.parse(await again.executeTool("list_journal", "{}")).commits).toHaveLength(1);
  });
  test("without IndexedDB the app still works", async () => {
    const api = await boot({ noDb: true });
    api.setPerms({ mode: "auto", rules: {} });
    await api.executeTool("write_file", JSON.stringify({ path: "a.txt", content: "hi" }));
    expect(JSON.parse(await api.executeTool("read_file", '{"path":"a.txt"}')).content).toBe("hi");
  });
});

describe("two tabs", () => {
  test("a chat made in another tab is not lost when this one saves", async () => {
    const { boot } = require("./support/boot.js");
    const api = await boot();
    const mine = api.app("sessions.activeId");
    const other = { activeId: "sB", list: [{ id: "sB", name: "From the other tab", ts: 1 }, { id: mine, name: "Old name", ts: 1 }] };
    localStorage.setItem("glmagent.sessions.v1", JSON.stringify(other));
    window.dispatchEvent(new StorageEvent("storage", { key: "glmagent.sessions.v1", newValue: JSON.stringify(other) }));
    expect(api.app("sessions.activeId")).toBe(mine);
    api.app("saveSessions()");
    expect(JSON.parse(localStorage.getItem("glmagent.sessions.v1")).list.map((s) => s.name)).toEqual(["From the other tab", "Chat 1"]);
  });
});
