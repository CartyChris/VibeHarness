const { boot } = require("./support/boot.js");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ready = async (mode = "auto") => {
  const api = await boot();
  api.setPerms({ mode, rules: {} });
  api.call = async (name, args) => JSON.parse(await api.executeTool(name, JSON.stringify(args || {})));
  api.put = (path, content) => api.call("write_file", { path, content });
  api.text = async (path) => (await api.call("read_file", { path })).content;
  return api;
};
const click = async (id) => { for (let i = 0; i < 40 && !document.getElementById("confirmDialog").hasAttribute("open"); i++) await wait(5); document.getElementById(id).click(); };

describe("files", () => {
  test("write, read, list, move and delete in the built-in workspace", async () => {
    const api = await ready();
    expect(await api.put("src/a.js", "let a = 1;\n")).toMatchObject({ created: true });
    await api.put("./src//b.js", "let b = 2;");
    expect((await api.call("list_files")).files).toEqual(["src/a.js", "src/b.js"]);
    expect((await api.call("list_files", { glob: "**/a.*" })).files).toEqual(["src/a.js"]);
    expect(await api.call("move_file", { from: "src", to: "lib" })).toMatchObject({ files: 2 });
    expect((await api.call("list_files")).files).toEqual(["lib/a.js", "lib/b.js"]);
    await api.call("delete_file", { path: "lib" });
    expect((await api.call("list_files")).files).toEqual([]);
    await api.call("restore_checkpoint", { index: 0 });
    expect(await api.text("lib/b.js")).toBe("let b = 2;");
    await api.call("restore_checkpoint", { index: 0 });
    expect((await api.call("list_files")).files).toEqual(["src/a.js", "src/b.js"]);
  });
  test("paths can't leave the workspace", async () => {
    const api = await ready();
    expect((await api.put("../x", "1")).error).toContain("outside the workspace");
    expect((await api.call("read_file", { path: "a/../../b" })).error).toContain("outside the workspace");
  });
  test("edit_file keeps $& and $1 in the new text as they are", async () => {
    const api = await ready();
    await api.put("a.js", "x = OLD;");
    await api.call("edit_file", { path: "a.js", find: "OLD", replace: "s.replace(/a/, '$&$1$$')" });
    expect(await api.text("a.js")).toBe("x = s.replace(/a/, '$&$1$$');");
  });
  test("edit_file refuses what is unclear and says where to look", async () => {
    const api = await ready();
    await api.put("a.js", "foo();\nbar();\nfoo();\nfunction hello() {}\n");
    expect((await api.call("edit_file", { path: "a.js", find: "foo();", replace: "x" })).error).toMatch(/2 occurrences \(lines 1, 3\)/);
    expect((await api.call("edit_file", { path: "a.js", find: "function hello() { }", replace: "x" })).error).toContain("find not found");
    expect(await api.call("edit_file", { path: "a.js", find: "foo();", replace: "baz();", replace_all: true })).toMatchObject({ added: 2, removed: 2 });
    expect(await api.text("a.js")).toBe("baz();\nbar();\nbaz();\nfunction hello() {}\n");
  });
  test("edit_file still forgives different indentation, and Windows line ends", async () => {
    const api = await ready();
    await api.put("a.py", "def f():\n        return 1\n");
    expect((await api.call("edit_file", { path: "a.py", find: "def f():\n    return 1", replace: "def f():\n        return 2" })).result).toContain("fuzzy");
    await api.put("w.txt", "one\r\ntwo\r\nthree");
    await api.call("edit_file", { path: "w.txt", find: "one\ntwo", replace: "1\n2" });
    expect(await api.text("w.txt")).toBe("1\r\n2\r\nthree");
  });
  test("lines found with other indentation go in with the file's own", async () => {
    const api = await ready();
    await api.put("a.py", "class A:\n    def f(self):\n        return 1\n");
    await api.call("edit_file", { path: "a.py", find: "def f(self):\n    return 1", replace: "def f(self):\n    x = 2\n\n    return x" });
    expect(await api.text("a.py")).toBe("class A:\n    def f(self):\n        x = 2\n\n        return x\n");
    await api.put("b.js", "if (a) {\n  go();\n}\n");
    await api.call("edit_file", { path: "b.js", find: "    if (a) {\n      go();\n    }", replace: "    if (b) {\n      stop();\n    }" });
    expect(await api.text("b.js")).toBe("if (b) {\n  stop();\n}\n");
  });
  test("a folder can't move into itself", async () => {
    const api = await ready();
    await api.put("src/a.js", "a");
    expect((await api.call("move_file", { from: "src", to: "src/nested" })).error).toContain("into itself");
    expect((await api.call("move_file", { from: "src", to: "src" })).error).toContain("same path");
    expect(await api.text("src/a.js")).toBe("a");
    await api.call("move_file", { from: "src", to: "src2" });
    expect(await api.text("src2/a.js")).toBe("a");
  });
  test("multi_edit is all or nothing", async () => {
    const api = await ready();
    await api.put("a.js", "a b c");
    expect((await api.call("multi_edit", { path: "a.js", edits: [{ find: "a", replace: "1" }, { find: "zzz", replace: "2" }] })).error).toContain("Edit 2 of 2");
    expect(await api.text("a.js")).toBe("a b c");
    await api.call("multi_edit", { path: "a.js", edits: [{ find: "a", replace: "1" }, { find: "1 b", replace: "2" }] });
    expect(await api.text("a.js")).toBe("2 c");
  });
  test("long files come in parts", async () => {
    const api = await ready();
    await api.put("big.txt", Array.from({ length: 9000 }, (_, i) => "line " + (i + 1)).join("\n"));
    const first = await api.call("read_file", { path: "big.txt" });
    expect(first.lines).toBe(9000);
    expect(first.more).toMatch(/offset=\d+/);
    expect((await api.call("read_file", { path: "big.txt", offset: 8999, limit: 5 })).content).toBe("line 8999\nline 9000");
  });
  test("a hidden secret is never overwritten with its placeholder", async () => {
    const api = await ready();
    await api.put(".env", "OPENAI_API_KEY=abcdef1234567890\nPORT=1");
    expect(await api.text(".env")).toContain("[redacted]");
    expect((await api.put(".env", "OPENAI_API_KEY=[redacted]\nPORT=2")).error).toContain("secret");
    await api.call("edit_file", { path: ".env", find: "PORT=1", replace: "PORT=2" });
    expect(api.app('T.vfs[".env"]')).toBe("OPENAI_API_KEY=abcdef1234567890\nPORT=2");
  });
  test("search by pattern and by meaning", async () => {
    const api = await ready();
    await api.put("src/user.js", "// TODO: check the age\nexport function parseUserAge(text) {\n  return Number(text);\n}\n");
    await api.put("readme.md", "# Shop\n\nA shop for tea.\n");
    expect(await api.call("grep_files", { pattern: "todo", ignore_case: true })).toMatchObject({ matches: 1, files: 1, results: [{ path: "src/user.js", line: 1 }] });
    expect((await api.call("grep_files", { pattern: "(" })).error).toContain("literal=true");
    const hits = (await api.call("search_workspace", { query: "user age" })).results;
    expect(hits[0]).toMatchObject({ path: "src/user.js", line: 1 });
    expect((await api.call("repo_map")).map).toContain("parseUserAge");
  });
});

describe("approvals", () => {
  test("auto mode writes without asking, as its name says", async () => {
    const api = await ready("auto");
    expect(api.getCfg().confirmWrites).toBe(true);
    expect(await api.put("a.txt", "1")).toMatchObject({ created: true });
  });
  test("ask mode shows the change first, and no means no", async () => {
    const api = await ready("ask");
    const first = api.put("a.txt", "hello");
    await click("confirmNo");
    expect((await first).result).toContain("CANCELLED");
    const second = api.put("a.txt", "hello");
    await wait(20);
    expect(document.getElementById("confirmBody").textContent).toContain("+ hello");
    await click("confirmYes");
    expect(await second).toMatchObject({ created: true });
  });
  test("Always allow saves a rule for that tool only", async () => {
    const api = await ready("ask");
    const first = api.put("a.txt", "1");
    await click("confirmAlways");
    await first;
    expect(JSON.parse(localStorage.getItem("glmagent.perms.v1")).rules).toEqual({ write_file: "allow" });
    expect(await api.put("a.txt", "2")).toMatchObject({ added: 1 });
    const del = api.call("delete_file", { path: "a.txt" });
    await click("confirmNo");
    expect((await del).result).toContain("CANCELLED");
  });
  test("an ask rule on a reading tool asks too", async () => {
    const api = await ready("auto");
    api.setPerms({ mode: "auto", rules: { memory: "ask" } });
    const out = api.call("memory", { op: "list" });
    await click("confirmNo");
    expect((await out).result).toContain("DENIED");
  });
  test("plan mode blocks changes and offers present_plan", async () => {
    const api = await ready("auto");
    api.app('setMode("plan")');
    const names = api.app("toolSchemas().map((t) => t.function.name)");
    expect(names).toContain("present_plan");
    expect(names).not.toContain("write_file");
    expect((await api.put("a.txt", "1")).error).toContain("Plan mode");
    const plan = api.call("present_plan", { plan: "# Do it", steps: ["one", "two"] });
    await wait(20);
    document.querySelector(".ask-card button.primary").click();
    expect(await plan).toMatchObject({ approved: true });
    expect(api.getCfg().mode).toBe("code");
    expect(api.app("loadPlan().steps.length")).toBe(2);
    expect(await api.put("a.txt", "1")).toMatchObject({ created: true });
  });
  test("ask_user waits for the person", async () => {
    const api = await ready();
    const out = api.call("ask_user", { question: "Tabs or spaces?", options: ["Tabs", "Spaces"] });
    await wait(20);
    document.querySelectorAll(".ask-card .ask-row > button")[1].click();
    expect(await out).toEqual({ answer: "Spaces" });
  });
});

describe("web", () => {
  test("http_fetch turns a page into text and reads long ones in parts", async () => {
    const api = await boot({ onFetch: async () => ({ status: 200, headers: { get: () => "text/html" }, text: async () => "<title>Hi</title><nav>menu</nav><main><h2>Head</h2><p>Some <a href='/x'>link</a></p><script>bad()</script></main>" }) });
    const out = JSON.parse(await api.executeTool("http_fetch", '{"url":"https://example.com/a"}'));
    expect(out.body).toBe("# Hi\n\n## Head\n\nSome [link](https://example.com/x)");
    expect(JSON.parse(await api.executeTool("http_fetch", '{"url":"file:///etc/passwd"}')).error).toContain("http(s)");
  });
});
