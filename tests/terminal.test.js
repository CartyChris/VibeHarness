const { boot, sseResponse, textTurn, toolTurn } = require("./support/boot.js");
const open = async (opts) => {
  const api = await boot(opts);
  api.app("termToggle(true)");
  api.sh = async (line) => { const s = document.getElementById("termScreen"), from = s.childElementCount; await api.app("tExec(" + JSON.stringify(line) + ")"); return [...s.children].slice(from - 1).map((d) => d.textContent).join("\n").replace(/^agent ~.*?❯\s*/, "").trim(); };
  return api;
};
describe("terminal", () => {
  test("files, pipes, redirects and chains", async () => {
    const api = await open();
    await api.sh('echo "b two" > a.txt'); await api.sh('echo "a one" >> a.txt');
    expect(await api.sh("cat a.txt | sort")).toBe("a one\nb two");
    expect(await api.sh("cat a.txt | grep two | wc")).toContain("lines 1");
    expect(await api.sh("mkdir src && cd src && pwd")).toBe("/src");
    await api.sh("echo hi > x.js"); await api.sh("cd ..");
    expect(await api.sh("ls")).toBe("src/  a.txt");
    expect(await api.sh("tree")).toContain("└── x.js");
    await api.sh("cp -r src lib"); expect(await api.sh("find .js")).toBe("lib/x.js\nsrc/x.js");
    expect(await api.sh("rm src")).toContain("use rm -r"); await api.sh("rm -r src");
    expect(await api.sh("find .js")).toBe("lib/x.js");
    await api.sh("undo"); expect(await api.sh("find .js")).toBe("lib/x.js\nsrc/x.js");
    expect(await api.sh("cd nowhere")).toContain("no such directory");
  });
  test("grep takes real patterns, and plain text with brackets in it", async () => {
    const api = await open();
    await api.sh("echo a.b(c > f.txt"); await api.sh("echo axb >> f.txt");
    expect(await api.sh("grep a.b f.txt")).toBe("f.txt:1: a.b(c\nf.txt:2: axb");
    expect(await api.sh("grep b( f.txt")).toBe("f.txt:1: a.b(c");
  });
  test("the cursor stays with the line being typed", async () => {
    const api = await open();
    await api.app('(async () => { T.input = "pwd"; T.pos = 3; await tSubmit(); })()');
    expect(document.querySelectorAll("#termScreen .cursor")).toHaveLength(1);
    expect(document.getElementById("termScreen").textContent).toContain("❯ pwd");
  });
  test("settings commands", async () => {
    const api = await open();
    expect(await api.sh("theme nord")).toContain("nord"); expect(document.documentElement.dataset.theme).toBe("nord");
    expect(await api.sh("provider groq")).toBe("provider: groq"); expect(await api.sh("model llama-x")).toBe("model: llama-x");
    expect(await api.sh("temp 0")).toBe("temperature: 0"); expect(await api.sh("nonsense")).toContain("command not found");
    expect(await api.sh("config")).not.toContain("key-");
  });
  test("an agent run from the terminal shares the chat", async () => {
    let n = 0;
    const api = await open({ storage: { "glmagent.config.v1": { zaiKey: "zai-key-123456" } }, onFetch: async () => sseResponse(n++ ? textTurn("finished") : toolTurn([{ id: "c", name: "list_journal" }])) });
    expect(await api.sh("codex -m glm-x do it")).toContain("finished");
    expect(api.getMessages().map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(JSON.parse(api.fetchCalls[0].init.body).model).toBe("glm-x");
    expect(api.getRunning()).toBe(false); expect(api.currentModel()).toBe("glm-5.3-flash");
  });
  test("a phone keyboard can type and delete", async () => {
    const api = await open(), f = document.getElementById("termInput");
    f.value = "\u200bls"; f.dispatchEvent(new Event("input")); expect(api.app("T.input")).toBe("ls");
    f.value = ""; f.dispatchEvent(new Event("input")); expect(api.app("T.input")).toBe("l");
  });
});
