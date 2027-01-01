const {
  boot,
  textTurn,
  toolTurn,
  scriptedProvider,
  parseToolPayload
} = require("./support/boot.js");

const abortError = () => {
  const err = new Error("The operation was aborted");
  err.name = "AbortError";
  return err;
};

const toolMessages = (messages) => messages.filter((m) => m.role === "tool");
const assistantMessages = (messages) => messages.filter((m) => m.role === "assistant");

describe("agent loop", () => {
  test("a plain answer ends the turn after one model call", async () => {
    const api = await boot({ onFetch: scriptedProvider([textTurn("Hello there")]) });
    api.patchCfg({ autoRetry: false, reflect: false, maxSteps: 5 });
    api.setAbort(new AbortController());

    await api.runAgent("hi");

    expect(api.fetchCalls).toHaveLength(1);
    const messages = api.getMessages();
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(messages[1].content).toBe("Hello there");
    expect(messages[1].tool_calls).toBeUndefined();
    expect(api.getRunning()).toBe(false);
  });

  test("the request body carries the system prompt, tools and streaming flag", async () => {
    const api = await boot({ onFetch: scriptedProvider([textTurn("ok")]) });
    api.patchCfg({ autoRetry: false, reflect: false, maxSteps: 3 });
    api.setAbort(new AbortController());

    await api.runAgent("hello");

    const body = JSON.parse(api.fetchCalls[0].init.body);
    expect(body.stream).toBe(true);
    expect(body.messages[0].role).toBe("system");
    expect(body.messages[0].content).toContain("autonomous AI coding agent");
    expect(Array.isArray(body.tools)).toBe(true);
    const toolNames = body.tools.map((t) => t.function.name);
    expect(toolNames).toEqual(expect.arrayContaining(["run_javascript", "web_search", "memory", "update_plan"]));
    /* With no folder mounted the built-in workspace stands in, so the file tools are always there. */
    expect(toolNames).toEqual(expect.arrayContaining(["list_files", "read_file", "write_file", "edit_file", "delete_file", "repo_map", "search_workspace"]));
    expect(body.messages[body.messages.length - 1]).toMatchObject({ role: "user", content: "hello" });
  });

  test("a tool call is executed, its result is fed back, and the loop finishes", async () => {
    const api = await boot({
      onFetch: scriptedProvider([
        toolTurn([{ id: "call_a", name: "list_journal", args: {} }]),
        textTurn("All done.")
      ])
    });
    api.patchCfg({ autoRetry: false, reflect: false, maxSteps: 5 });
    api.setAbort(new AbortController());

    await api.runAgent("what files are there?");

    expect(api.fetchCalls).toHaveLength(2);
    const messages = api.getMessages();
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);

    const assistant = messages[1];
    expect(assistant.tool_calls).toHaveLength(1);
    expect(assistant.tool_calls[0].function.name).toBe("list_journal");
    expect(assistant.tool_calls[0].type).toBe("function");

    const tool = messages[2];
    expect(tool.tool_call_id).toBe("call_a");
    expect(tool.name).toBe("list_journal");
    const payload = parseToolPayload(tool);
    expect(payload.error).toBeUndefined();
    expect(Array.isArray(payload.commits)).toBe(true);

    const followUp = JSON.parse(api.fetchCalls[1].init.body);
    expect(followUp.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "call_a" });
    expect(messages[3].content).toBe("All done.");
  });

  test("a failing tool returns a JSON error to the model instead of throwing", async () => {
    const api = await boot({
      onFetch: scriptedProvider([
        toolTurn([{ id: "call_b", name: "read_file", args: {} }]),
        textTurn("Recovered.")
      ])
    });
    api.patchCfg({ autoRetry: false, reflect: false, maxSteps: 5 });
    api.setAbort(new AbortController());

    await expect(api.runAgent("read something")).resolves.toBeUndefined();

    const tool = toolMessages(api.getMessages())[0];
    expect(parseToolPayload(tool).error).toBe("Missing path");
    expect(assistantMessages(api.getMessages())).toHaveLength(2);
    expect(api.fetchCalls).toHaveLength(2);
  });

  test("each tool call in one step gets its own result message", async () => {
    const api = await boot({
      onFetch: scriptedProvider([
        toolTurn([
          { id: "call_c", name: "list_journal", args: {} },
          { id: "call_d", name: "memory", args: { op: "list" } }
        ]),
        textTurn("Both done.")
      ])
    });
    api.patchCfg({ autoRetry: false, reflect: false, maxSteps: 5 });
    api.setAbort(new AbortController());

    await api.runAgent("do two things");

    const tools = toolMessages(api.getMessages());
    expect(tools.map((m) => m.name)).toEqual(["list_journal", "memory"]);
    expect(tools.map((m) => m.tool_call_id)).toEqual(["call_c", "call_d"]);
  });

  test("the hard step limit stops a tool-calling loop", async () => {
    const api = await boot({
      onFetch: () => {
        return Promise.resolve(
          require("./support/boot.js").sseResponse(toolTurn([{ name: "list_journal", args: {} }]))
        );
      }
    });
    api.patchCfg({ autoRetry: false, reflect: false, maxSteps: 2, autoContinue: false });
    api.setAbort(new AbortController());

    await api.runAgent("loop forever");

    expect(api.fetchCalls).toHaveLength(2);
    expect(toolMessages(api.getMessages())).toHaveLength(2);
    expect(api.getRunning()).toBe(false);
  });

  test("auto-continue nudges past the step limit instead of stopping", async () => {
    let turn = 0;
    const api = await boot({
      onFetch: () => {
        turn += 1;
        const body = turn === 1 ? toolTurn([{ name: "list_journal", args: {} }]) : textTurn("Finished after nudge.");
        return Promise.resolve(require("./support/boot.js").sseResponse(body));
      }
    });
    api.patchCfg({ autoRetry: false, reflect: false, maxSteps: 1, autoContinue: true });
    api.setAbort(new AbortController());

    await api.runAgent("keep going");

    expect(api.fetchCalls).toHaveLength(2);
    const nudges = api.getMessages().filter((m) => m.role === "user" && /Continue the task from where you left off/.test(m.content));
    expect(nudges).toHaveLength(1);
    expect(api.getMessages().at(-1).content).toBe("Finished after nudge.");
  });

  test("the reflection pass runs once when enabled", async () => {
    let turn = 0;
    const api = await boot({
      onFetch: () => {
        turn += 1;
        return Promise.resolve(
          require("./support/boot.js").sseResponse(textTurn(turn === 1 ? "First answer." : "Reflected answer."))
        );
      }
    });
    api.patchCfg({ autoRetry: false, reflect: true, mode: "code", maxSteps: 5 });
    api.setAbort(new AbortController());

    await api.runAgent("write something");

    expect(api.fetchCalls).toHaveLength(2);
    const reflections = api.getMessages().filter((m) => m.role === "user" && /Reflection pass/.test(m.content));
    expect(reflections).toHaveLength(1);
    expect(assistantMessages(api.getMessages()).map((m) => m.content)).toEqual([
      "First answer.",
      "Reflected answer."
    ]);
  });

  test("an aborted turn resolves quietly and keeps the user message", async () => {
    const api = await boot({ onFetch: () => Promise.reject(abortError()) });
    api.patchCfg({ autoRetry: false, reflect: false, maxSteps: 5 });
    api.setAbort(new AbortController());

    await expect(api.runAgent("stop me")).resolves.toBeUndefined();

    expect(api.fetchCalls).toHaveLength(1);
    expect(api.getMessages().map((m) => m.role)).toEqual(["user"]);
    expect(api.getRunning()).toBe(false);
  });

  test("abort is not retried even with auto-retry enabled", async () => {
    const api = await boot({ onFetch: () => Promise.reject(abortError()) });
    api.patchCfg({ autoRetry: true, reflect: false, maxSteps: 5 });
    api.setAbort(new AbortController());

    await api.runAgent("stop me now");

    expect(api.fetchCalls).toHaveLength(1);
  });

  test("a rate-limited call is retried by the retry wrapper", async () => {
    let turn = 0;
    const api = await boot({
      onFetch: () => {
        turn += 1;
        if (turn === 1) {
          return Promise.resolve({ ok: false, status: 429, statusText: "Too Many Requests", text: async () => "slow down" });
        }
        return Promise.resolve(require("./support/boot.js").sseResponse(textTurn("Recovered after retry.")));
      }
    });
    api.patchCfg({ autoRetry: true, reflect: false, maxSteps: 5 });
    api.setAbort(new AbortController());

    await api.runAgent("go");

    expect(api.fetchCalls).toHaveLength(2);
    expect(api.getMessages().at(-1).content).toBe("Recovered after retry.");
  });
});
