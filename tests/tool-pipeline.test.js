const { boot, parseToolPayload } = require("./support/boot.js");

describe("tool pipeline", () => {
  test("a registered tool reaches its handler through the approval gate", async () => {
    const api = await boot();

    const out = await api.executeTool("list_journal", "{}");

    expect(parseToolPayload({ content: out })).toEqual({ commits: [] });
  });

  test("tool handlers are reachable for every registered non-filesystem tool", async () => {
    const api = await boot();

    const cases = [
      ["memory", '{"op":"list"}'],
      ["update_plan", '{"steps":[{"text":"ship it","status":"doing"}]}']
    ];
    for (const [name, args] of cases) {
      const payload = parseToolPayload({ content: await api.executeTool(name, args) });
      expect(payload.error).toBeUndefined();
    }
  });

  test("unknown tools come back as an error payload, not an exception", async () => {
    const api = await boot();

    const payload = parseToolPayload({ content: await api.executeTool("nope_not_a_tool", "{}") });

    expect(payload.error).toBe("Unknown tool: nope_not_a_tool");
  });

  test("invalid JSON arguments are rejected before the handler runs", async () => {
    const api = await boot();

    const payload = parseToolPayload({ content: await api.executeTool("list_journal", "{nope") });

    expect(payload.error).toContain("Invalid JSON arguments");
  });

  test("a deny rule blocks the tool without running it", async () => {
    const api = await boot();
    api.setPerms({ mode: "ask", rules: { list_journal: "deny" } });

    const payload = parseToolPayload({ content: await api.executeTool("list_journal", "{}") });

    expect(payload.error).toContain("blocked by the current approval policy");
    expect(payload.commits).toBeUndefined();
  });

  test("read-only mode blocks write tools", async () => {
    const api = await boot();
    api.setPerms({ mode: "read-only", rules: {} });

    const payload = parseToolPayload({ content: await api.executeTool("write_file", '{"path":"a.txt","content":"x"}') });

    expect(payload.error).toContain("blocked by the current approval policy");
  });

  test("secrets in tool output are redacted before the model sees them", async () => {
    const api = await boot();
    api.patchCfg({ confirmWrites: false });

    await api.executeTool("memory", JSON.stringify({ op: "store", text: "deploy key sk-or-v1-abcdef0123456789" }));
    const listed = await api.executeTool("memory", JSON.stringify({ op: "list" }));

    expect(listed).not.toContain("sk-or-v1-abcdef0123456789");
    expect(listed).toContain("sk-or-");
  });
});
