const { boot, sseChunk, sseResponse, textTurn, toolTurn } = require("./support/boot.js");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = { "glmagent.config.v1": { zaiKey: "zai-key-123456" } };
const send = async (api, text) => { document.getElementById("input").value = text; await api.app("onSend()"); };

describe("markdown", () => {
  let md;
  beforeAll(async () => { md = (await boot()).renderMarkdown; });
  const cases = {
    "headings and paragraphs": ["# One\ntext\nmore", "<h2>One</h2><p>text<br>more</p>"],
    "bold, italic, strike": ["**b** *i* ~~s~~ ***bi***", "<p><strong>b</strong> <em>i</em> <del>s</del> <strong><em>bi</em></strong></p>"],
    "code keeps its stars": ["`a * b * c` and `**x**`", '<p><code class="inline">a * b * c</code> and <code class="inline">**x**</code></p>'],
    "snake_case stays": ["my_var_name and 2*3*4", "<p>my_var_name and 2*3*4</p>"],
    "numbered list that starts later": ["3. c\n4. d", '<ol start="3"><li>c</li><li>d</li></ol>'],
    "nested lists": ["- a\n  - b\n- c", "<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>"],
    "list with code keeps counting": ["1. one\n\n2. two", '<ol class="loose"><li><p>one</p></li><li><p>two</p></li></ol>'],
    "quote": ["> hi\n> there", "<blockquote><p>hi<br>there</p></blockquote>"],
    "rule": ["a\n\n---\n\nb", "<p>a</p><hr><p>b</p>"],
    "link": ["[x](https://a.b/c_(d))", '<p><a href="https://a.b/c_(d)" target="_blank" rel="noopener noreferrer">x</a></p>'],
    "bare address": ["see https://a.b/c.", '<p>see <a href="https://a.b/c" target="_blank" rel="noopener noreferrer">https://a.b/c</a>.</p>']
  };
  for (const name of Object.keys(cases)) test(name, () => expect(md(cases[name][0])).toBe(cases[name][1]));
  test("tables with alignment", () => {
    const html = md("| a | b |\n|---|--:|\n| 1 | `x|y` |");
    expect(html).toContain("<th>a</th>");
    expect(html).toContain('<td style="text-align:right">');
  });
  test("task lists", () => expect(md("- [x] done\n- [ ] open")).toMatch(/tick on[\s\S]*done[\s\S]*aria-label="to do"[\s\S]*open/));
  test("nothing a model writes becomes live markup", () => {
    for (const evil of ["<img src=x onerror=alert(1)>", "[x](javascript:alert(1))", "`<b>`", "```html\n<script>alert(1)</script>\n```", '[a"onmouseover="x](https://a.b)', "| <i>x</i> |\n|---|\n| <svg/onload=1> |", "![x](https://tracker.example/p.png)", '```"><img src=x>\ncode\n```']) {
      const d = document.createElement("div"); d.innerHTML = md(evil);
      expect([evil, [...d.querySelectorAll("script,img,svg:not(.icn),b,iframe")].length]).toEqual([evil, 0]);
      for (const e of d.querySelectorAll("*")) for (const a of e.attributes) expect(a.name.startsWith("on")).toBe(false);
      for (const a of d.querySelectorAll("a")) expect(a.href).toMatch(/^https?:/);
    }
  });
  test("highlighting never changes the code", async () => {
    const api = await boot(), hl = api.app("highlight");
    const code = { js: "const a = `x${1}`; // c\n/* d */ let r = /a\"b/g; fn('q');", py: "def f(x):\n  '''doc'''\n  return \"a\" # c", html: "<!-- c --><a href='x' b=1>t & u</a>", css: "a:hover { --x: 1px; color: #fff } /* c */", json: '{"a": [1, true, null, "b"]}', sh: "echo \"$A\" # hi", sql: "SELECT 'a''b' FROM t -- c", yaml: "a: 1\n- b: 'c' # d", rust: 'fn main() { let s = "a"; }', diff: "+a\n-b\n@@ 1" };
    for (const l of Object.keys(code)) { const d = document.createElement("pre"); d.innerHTML = hl(code[l], l); expect([l, d.textContent]).toEqual([l, code[l]]); }
  });
  test("code fences inside fences, tildes, and one left open", () => {
    const d = document.createElement("div");
    d.innerHTML = md("````md\n```js\nx\n```\n````\n~~~py\ny\n~~~\n```js\nopen");
    expect([...d.querySelectorAll("code")].map((c) => c.textContent)).toEqual(["```js\nx\n```", "y", "open"]);
  });
});

describe("diff", () => {
  test("shows both sides of a big change, and folds what stayed", async () => {
    const api = await boot(), ld = api.app("lineDiff");
    expect(ld("a\nb\nc", "a\nx\nc")).toEqual([[" ", "a"], ["-", "b"], ["+", "x"], [" ", "c"]]);
    const a = Array.from({ length: 3000 }, (_, i) => "a" + i), b = a.map((l, i) => (i % 2 ? l : "b" + i));
    const d = ld(a.join("\n"), b.join("\n"));
    expect(d.filter((x) => x[0] === "-")).toHaveLength(1500);
    expect(d.filter((x) => x[0] === "+")).toHaveLength(1500);
    expect(api.diffHtml(a.slice(0, 50).join("\n"), a.slice(0, 50).join("\n") + "\nnew")).toContain("unchanged lines");
  });
});

describe("streaming", () => {
  test("what is on the screen at the end equals a plain render of the whole text", async () => {
    const text = "# Title\n\nPara one\nline two\n\n- a\n- b\n\n  more b\n\n1. x\n\n2. y\n\n```js\nlet a = 1;\n\nlet b = 2;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nEnd **bold**";
    const api = await boot({ storage: KEY, onFetch: async () => sseResponse([...text].map((c) => sseChunk({ choices: [{ delta: { content: c } }] })).concat("data: [DONE]\n\n")) });
    await send(api, "x");
    expect(document.querySelector(".msg.assistant .bubble").innerHTML).toBe((() => { const d = document.createElement("div"); d.innerHTML = api.renderMarkdown(text); return d.innerHTML; })());
  });
  test("any cut point gives the same text as it grows", async () => {
    const api = await boot(), cut = api.app("safeCut"), md = api.renderMarkdown;
    const text = "Intro\n\n- a\n\n- b\n\nAfter\n\n```\nx\n\ny\n```\nTail\n\n> q\n\nLast";
    for (let n = 1; n <= text.length; n++) { const part = text.slice(0, n), c = cut(part, 0); expect(md(part.slice(0, c)) + md(part.slice(c))).toBe(md(part)); }
  });
});

describe("the conversation", () => {
  test("one card shows a call and its result", async () => {
    let n = 0;
    const api = await boot({ storage: { ...KEY, "glmagent.perms.v1": { mode: "auto", rules: {} } }, onFetch: async () => sseResponse(n++ ? textTurn("Saved.") : toolTurn([{ id: "c1", name: "write_file", args: { path: "a.js", content: "one\ntwo" } }])) });
    await send(api, "write it");
    const cards = document.querySelectorAll(".tool-card");
    expect(cards).toHaveLength(1);
    expect(cards[0].querySelector(".tt").textContent).toBe("Write a.js");
    expect(cards[0].querySelector(".tm").textContent).toBe("+2 −0");
    expect(document.querySelector(".turn-card").textContent).toContain("1 file changed");
    api.app("renderHistory()");
    expect(document.querySelectorAll(".tool-card")).toHaveLength(1);
    expect(document.querySelector(".turn-card").textContent).toContain("a.js");
  });
  test("rewinding takes the files back with the chat", async () => {
    const turns = [toolTurn([{ id: "c1", name: "write_file", args: { path: "a.js", content: "first" } }]), textTurn("1"), toolTurn([{ id: "c2", name: "write_file", args: { path: "a.js", content: "second" } }]), textTurn("2")];
    const api = await boot({ storage: { ...KEY, "glmagent.perms.v1": { mode: "auto", rules: {} } }, onFetch: async () => sseResponse(turns.shift()) });
    await send(api, "one"); await wait(5); await send(api, "two");
    const back = api.app('handleSlash("/rewind")');
    await wait(20); document.getElementById("confirmYes").click(); await back;
    expect(JSON.parse(await api.executeTool("read_file", '{"path":"a.js"}')).content).toBe("first");
    expect(api.getMessages().filter((m) => m.role === "user").map((m) => m.content)).toEqual(["one"]);
    expect(document.getElementById("input").value).toBe("two");
  });
  test("editing a message keeps it until the new text is sent", async () => {
    const api = await boot({ storage: KEY, onFetch: async () => sseResponse(textTurn("answer")) });
    await send(api, "first try");
    document.querySelector('.msg.user [title^="Edit"]').click();
    expect(document.getElementById("input").value).toBe("first try");
    expect(api.getMessages()).toHaveLength(2);
    await send(api, "second try");
    expect(api.getMessages().map((m) => m.content)).toEqual(["second try", "answer"]);
    expect(document.querySelectorAll(".msg.user")).toHaveLength(1);
    expect(document.querySelectorAll(".msg.user .msg-actions")).toHaveLength(1);
  });
  test("a message sent while the agent works reaches it before the next step", async () => {
    let n = 0, api;
    api = await boot({ storage: KEY, onFetch: async () => { if (n++ === 0) { document.getElementById("input").value = "also this"; await api.app("onSend()"); return sseResponse(toolTurn([{ id: "c", name: "list_journal" }])); } return sseResponse(textTurn("both")); } });
    await send(api, "do this");
    expect(api.getMessages().map((m) => m.role)).toEqual(["user", "assistant", "tool", "user", "assistant"]);
    expect(JSON.parse(api.fetchCalls[1].init.body).messages.at(-1).content).toBe("also this");
  });
  test("chats take their name from the first message", async () => {
    const api = await boot({ storage: KEY, onFetch: async () => sseResponse(textTurn("ok")) });
    await send(api, "Build a small chess clock for two players with sounds");
    expect(api.app("sessions.list[0].name")).toBe("Build a small chess clock for two players…");
  });
  test("a long chat draws its last part first, and all of it on request", async () => {
    const api = await boot();
    api.setMessages(Array.from({ length: 400 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "m" + i })));
    api.app("renderHistory()");
    expect(document.querySelectorAll(".msg").length).toBe(150);
    document.querySelector(".older").click();
    expect(document.querySelectorAll(".msg").length).toBe(400);
  });
  test("search finds, counts and steps through matches without changing the chat", async () => {
    const api = await boot();
    api.setMessages([{ role: "user", content: "Apple pie" }, { role: "assistant", content: "An **apple** a day" }]);
    api.app("renderHistory()");
    const before = document.getElementById("chat").innerHTML;
    window.__enhOpenSearch();
    const box = document.querySelector("#chatSearchBar input"); box.value = "apple"; box.dispatchEvent(new Event("input")); await wait(160);
    expect(document.getElementById("searchCount").textContent).toBe("1/2");
    document.getElementById("searchNext").click();
    expect(document.querySelectorAll("mark.hit.cur")[0].textContent).toBe("apple");
    document.querySelector("#chatSearchBar .dlg-x").click();
    expect(document.getElementById("chat").innerHTML).toBe(before);
  });
  test("every slash command in the list exists", async () => {
    const api = await boot();
    for (const s of api.app("SLASH")) {
      if (["export", "exportmd", "backup", "notify", "clear", "github", "compact", "review", "init", "test"].includes(s[0])) continue;
      await api.app("handleSlash(" + JSON.stringify("/" + s[0]) + ")");
      expect([s[0], document.getElementById("toast").textContent.includes("Unknown command")]).toEqual([s[0], false]);
      document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    }
  });
  test("typing / or @ offers commands and files", async () => {
    const api = await boot();
    await api.executeTool("write_file", "{}");
    api.setPerms({ mode: "auto", rules: {} });
    await api.executeTool("write_file", '{"path":"src/app.js","content":"1"}');
    const input = document.getElementById("input"), type = async (t) => { input.value = t; input.setSelectionRange(t.length, t.length); input.dispatchEvent(new Event("input")); await wait(20); };
    await type("/comp");
    expect(document.querySelector("#suggest .sel b").textContent).toBe("/compact");
    await type("look at @app");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(input.value).toBe("look at @src/app.js ");
  });
  test("the exported chat can be opened again", async () => {
    const api = await boot();
    await api.app("openBackup")({ text: async () => JSON.stringify({ messages: [{ role: "user", content: "hello" }, { role: "assistant", content: "hi" }], exportedAt: "2026-01-01" }) });
    expect(api.getMessages()).toHaveLength(2);
    expect(api.app("sessions.list")).toHaveLength(2);
  });
});
