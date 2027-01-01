const { boot, sseChunk, sseResponse, textTurn, toolTurn } = require("./support/boot.js");

const fail = (status, text, headers = {}) => Promise.resolve({ ok: false, status, statusText: "bad", headers: { get: (k) => headers[k.toLowerCase()] || null }, text: async () => text });
const ok = (parts) => Promise.resolve(sseResponse(parts));
const start = async (cfg, onFetch, storage) => {
  const api = await boot({ onFetch, storage: { "glmagent.config.v1": Object.assign({ zaiKey: "zai-key-123456", orKey: "or-key-1234567" }, cfg), ...storage } });
  api.turn = async (text) => { api.setAbort(new AbortController()); await api.runAgent(text); api.setAbort(null); };
  api.body = (i) => JSON.parse(api.fetchCalls[i].init.body);
  return api;
};

describe("requests", () => {
  test("Z.ai and OpenRouter go where they always went", async () => {
    const z = await start({}, () => ok(textTurn("a")));
    await z.turn("hi");
    expect(z.fetchCalls[0].url).toBe("https://api.z.ai/api/coding/paas/v4/chat/completions");
    expect(z.fetchCalls[0].init.headers.Authorization).toBe("Bearer zai-key-123456");
    expect(z.body(0)).toMatchObject({ model: "glm-5.3-flash", temperature: 0.7, top_p: 1, stream: true, tool_choice: "auto" });
    const o = await start({ provider: "openrouter", reasoningMode: "think_off" }, () => ok(textTurn("a")));
    await o.turn("hi");
    expect(o.fetchCalls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(o.fetchCalls[0].init.headers["X-Title"]).toBe("Vibe Harness");
    expect(o.body(0).reasoning).toEqual({ effort: "none" });
  });
  test("every provider in the list makes a complete request", async () => {
    for (const id of Object.keys((await boot()).app("PROVIDERS"))) {
      const more = { [id]: { key: "k-123456789012", model: "m1", base: id === "custom" ? "http://localhost:9/v1/" : "" } };
      const api = await start({ provider: id, more }, () => ok(id === "anthropic" ? ['data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":"hi"}}\n', 'data: {"type":"message_stop"}\n'] : textTurn("hi")));
      await api.turn("hello");
      expect([id, api.getMessages().at(-1).content]).toEqual([id, "hi"]);
      expect(api.fetchCalls[0].url).toMatch(/^https?:\/\/[^ ]+[^/]\/(chat\/completions|messages)$/);
    }
  });
  test("attached pictures reach the model", async () => {
    const api = await start({}, () => ok(textTurn("a cat")));
    api.app('attachImgs = ["data:image/png;base64,QUJD"]');
    await api.turn("what is this?");
    expect(api.body(0).messages.at(-1)).toEqual({ role: "user", content: [{ type: "text", text: "what is this?" }, { type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } }] });
  });
  test("a call that lost its result in a reload gets one, so the chat goes on", async () => {
    const api = await start({}, () => ok(textTurn("ok")));
    api.setMessages([{ role: "user", content: "x" }, { role: "assistant", content: "", tool_calls: [{ id: "c9", type: "function", function: { name: "read_file", arguments: "{}" } }] }]);
    await api.turn("go on");
    const roles = api.body(0).messages.map((m) => m.role);
    expect(roles).toEqual(["system", "user", "assistant", "tool", "system", "user"]);
    expect(api.body(0).messages[3].tool_call_id).toBe("c9");
  });
  test("raw JSON still overrides the request", async () => {
    const api = await start({ rawOverride: '{"top_logprobs":3,"temperature":0}' }, () => ok(textTurn("ok")));
    await api.turn("x");
    expect(api.body(0)).toMatchObject({ top_logprobs: 3, temperature: 0 });
  });
});

describe("streams", () => {
  test("reasoning arrives from both spellings, and from think tags", async () => {
    const T = String.fromCharCode(60) + "think>", E = String.fromCharCode(60) + "/think>";
    const api = await start({}, () => ok([sseChunk({ choices: [{ delta: { reasoning: "A" } }] }), sseChunk({ choices: [{ delta: { reasoning_content: "B" } }] }), sseChunk({ choices: [{ delta: { content: T + "C" + E + "Hello" } }] }), "data: [DONE]\n\n"]));
    await api.turn("x");
    expect(api.getMessages().at(-1)).toMatchObject({ reasoning: "ABC", content: "Hello" });
  });
  test("a server that answers in one piece works too", async () => {
    const api = await start({}, () => ok(['{"choices":[{"message":{"role":"assistant","content":"whole"},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":1}}']));
    await api.turn("x");
    expect(api.getMessages().at(-1).content).toBe("whole");
    expect(api.app("sessions.list[0].usage")).toMatchObject({ in: 5, out: 1, calls: 1 });
  });
  test("text split in the middle of a character or a line stays whole", async () => {
    const bytes = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"žluťoučký 🐎"}}]}\r\n\r\ndata: [DONE]\n');
    let i = 0;
    const api = await start({}, async () => ({ ok: true, status: 200, headers: { get: () => null }, body: { getReader: () => ({ read: async () => (i < bytes.length ? { done: false, value: bytes.slice(i, (i += 7)) } : { done: true }), cancel: async () => {} }) } }));
    await api.turn("x");
    expect(api.getMessages().at(-1).content).toBe("žluťoučký 🐎");
  });
  test("an answer cut at the output limit goes on by itself", async () => {
    let n = 0;
    const api = await start({}, () => ok(n++ ? textTurn(" and the rest") : [sseChunk({ choices: [{ delta: { content: "First half" }, finish_reason: "length" }] }), "data: [DONE]\n\n"]));
    await api.turn("x");
    expect(api.fetchCalls).toHaveLength(2);
    expect(api.getMessages().filter((m) => m.role === "assistant").map((m) => m.content)).toEqual(["First half", " and the rest"]);
  });
  test("calls written as text are understood, examples in prose are not", async () => {
    const api = await boot();
    const names = new Set(["read_file"]), f = api.app("callsFromText");
    expect(f('Look: <tool_call>{"name":"read_file","arguments":{"path":"a"}}</tool_call>', names)).toMatchObject({ text: "Look:", calls: [{ name: "read_file", arguments: '{"path":"a"}' }] });
    expect(f("<tool_call>read_file\n<arg_key>path</arg_key>\n<arg_value>b.js</arg_value></tool_call>", names).calls[0].arguments).toBe('{"path":"b.js"}');
    expect(f('<tool_call>{"name":"rm_rf","arguments":{}}</tool_call>', names)).toBeNull();
  });
  test("small slips in tool arguments are mended, real nonsense is not", async () => {
    const p = (await boot()).app("parseArgs");
    expect(p('{"a":1,}').args).toEqual({ a: 1 });
    expect(p('{"a":"two\nlines"}').args).toEqual({ a: "two\nlines" });
    expect(p('{}{"path":"x"}').args).toEqual({ path: "x" });
    expect(p("").args).toEqual({});
    expect(p("{nope").ok).toBe(false);
    expect(p("[1]").ok).toBe(false);
  });
});

describe("Anthropic", () => {
  const ev = (o) => "data: " + JSON.stringify(o) + "\n\n";
  const call = [
    ev({ type: "message_start", message: { usage: { input_tokens: 10, cache_read_input_tokens: 90 } } }),
    ev({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }), ev({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "hm" } }), ev({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "SIG" } }),
    ev({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_1", name: "list_journal", input: {} } }), ev({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{}" } }),
    ev({ type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 7 } }), ev({ type: "message_stop" })
  ];
  const text = [ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }), ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done" } }), ev({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } }), ev({ type: "message_stop" })];
  test("tool calls, thinking and results go back in its own format", async () => {
    let n = 0;
    const api = await start({ provider: "anthropic", more: { anthropic: { key: "sk-ant-test-123456789012345" } }, reasoningMode: "effort_low" }, () => ok(n++ ? text : call));
    await api.turn("go");
    const h = api.fetchCalls[0].init.headers, a = api.body(0), b = api.body(1);
    expect(api.fetchCalls[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(h["x-api-key"]).toBe("sk-ant-test-123456789012345");
    expect(h["anthropic-dangerous-direct-browser-access"]).toBe("true");
    for (const k of ["temperature", "top_p", "top_k", "beta", "stream_options"]) expect(a).not.toHaveProperty(k);
    expect(a.output_config).toEqual({ effort: "low" });
    expect(a.messages.map((m) => m.role)).toEqual(["user"]);
    expect(a.tools[0]).toHaveProperty("input_schema");
    expect(b.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(b.messages[1].content).toEqual([{ type: "thinking", thinking: "hm", signature: "SIG" }, { type: "tool_use", id: "toolu_1", name: "list_journal", input: {} }]);
    expect(b.messages[2].content[0]).toMatchObject({ type: "tool_result", tool_use_id: "toolu_1" });
    expect(b.messages[0]).toEqual(a.messages[0]);
    expect(api.getMessages().at(-1).content).toBe("Done");
    expect(api.app("sessions.list[0].usage")).toMatchObject({ in: 100, cached: 90, out: 9 });
  });
});

describe("when something goes wrong", () => {
  const spare = { fallbacks: "openrouter:spare/model" };
  test("Retry-After is respected, and Stop ends the wait", async () => {
    const api = await start({}, () => fail(429, "slow down", { "retry-after": "30" }));
    api.setAbort(new AbortController());
    const t = Date.now(), run = api.runAgent("x");
    setTimeout(() => api.getAbort().abort(), 60);
    await run;
    expect(Date.now() - t).toBeLessThan(2000);
    expect(api.fetchCalls).toHaveLength(1);
    expect(api.chatText()).toContain("in 30 s");
  });
  test("a used-up account moves on to the next model in the list", async () => {
    const api = await start(spare, (url) => (/z\.ai/.test(url) ? fail(402, '{"error":{"message":"Insufficient balance"}}') : ok(textTurn("from the spare"))));
    await api.turn("x");
    expect(api.fetchCalls).toHaveLength(2);
    expect(api.body(1).model).toBe("spare/model");
    expect(api.getMessages().at(-1)).toMatchObject({ content: "from the spare", by: "openrouter:spare/model" });
    expect(api.chatText()).toContain("Switching to OpenRouter · spare/model");
  });
  test("a setting that a model refuses is dropped and remembered", async () => {
    const api = await start({ provider: "openai", more: { openai: { key: "sk-test-123456789", model: "gpt-x" } } }, (u, i) => ("temperature" in JSON.parse(i.body) ? fail(400, '{"error":{"message":"Unsupported value: temperature"}}') : ok(textTurn("fine"))));
    await api.turn("x");
    await api.turn("y");
    expect(api.fetchCalls).toHaveLength(3);
    expect(api.body(2)).not.toHaveProperty("temperature");
  });
  test("a model without tool calls gets them in its text", async () => {
    let n = 0;
    const api = await start({ provider: "ollama", more: { ollama: { model: "tiny" } } }, (u, i) => { const b = JSON.parse(i.body); if (b.tools) return fail(400, '{"error":{"message":"tiny does not support tools"}}'); return ok(textTurn(n++ ? "All good" : '<tool_call>\n{"name":"list_journal","arguments":{}}\n</tool_call>')); });
    await api.turn("x");
    expect(api.getMessages().map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(api.body(1).messages[0].content).toContain("list_journal");
    expect(api.body(2).messages.at(-1).content).toContain("<tool_result>");
  });
  test("a clear message and a way on after an error", async () => {
    const api = await start({ autoRetry: false }, () => fail(401, '{"error":{"message":"bad key"}}'));
    document.getElementById("input").value = "x";
    await api.app("onSend()");
    const note = document.querySelector(".sysnote.error");
    expect(note.textContent).toContain("The API key was refused (Z.ai · glm-5.3-flash). bad key");
    expect([...note.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Try again", "Change model", "Check the key"]);
    expect(document.getElementById("btnRetryTurn").style.display).toBe("");
  });
  test("an empty answer is asked for once more", async () => {
    let n = 0;
    const api = await start({}, () => ok(n++ ? textTurn("here") : ["data: [DONE]\n\n"]));
    await api.turn("x");
    expect(api.getMessages().at(-1).content).toBe("here");
  });
  test("the same call over and over gets a hint", async () => {
    let n = 0;
    const api = await start({ maxSteps: 6 }, () => ok(n++ < 3 ? toolTurn([{ id: "c" + n, name: "list_journal" }]) : textTurn("stop")));
    await api.turn("x");
    const tools = api.getMessages().filter((m) => m.role === "tool");
    expect(tools[1].content).not.toContain("exact call");
    expect(tools[2].content).toContain("exact call 3 times");
  });
});

describe("long chats", () => {
  const long = (n) => { const out = []; for (let i = 0; i < n; i++) out.push({ role: "user", content: "question " + i }, { role: "assistant", content: "", tool_calls: [{ id: "t" + i, type: "function", function: { name: "read_file", arguments: "{}" } }] }, { role: "tool", tool_call_id: "t" + i, name: "read_file", content: "word ".repeat(1500) }, { role: "assistant", content: "answer " + i }); return out; };
  test("old tool results shrink first, and the newest stay whole", async () => {
    const api = await start({ contextBudget: 30000, autoCompact: false }, () => ok(textTurn("ok")));
    api.setMessages(long(16));
    await api.turn("next");
    const sent = api.body(0).messages, tools = sent.filter((m) => m.role === "tool");
    expect(tools[0].content).toContain("trimmed to save context");
    expect(tools.at(-1).content).toBe("word ".repeat(1500));
    expect(sent.map((m) => api.estTokens(JSON.stringify(m))).reduce((a, b) => a + b)).toBeLessThan(33000);
    expect(api.getMessages()[2].content).toBe("word ".repeat(1500));
  });
  test("a full chat is summed up, and the next request starts from the summary", async () => {
    const api = await start({ contextBudget: 12000 }, (u, i) => ok(textTurn(/Write a handover/.test(i.body) ? "HANDOVER: the user wants a shop; src/a.js is done; next, tests." : "ok")));
    const msgs = long(6); msgs.forEach((m) => { if (m.role === "assistant" && m.content) m.content = "text ".repeat(1500); });
    api.setMessages(msgs);
    api.app("renderHistory()");
    await api.turn("please go on with the shop");
    const last = api.body(api.fetchCalls.length - 1).messages;
    expect(last.some((m) => /HANDOVER: the user wants a shop/.test(m.content))).toBe(true);
    expect(last.some((m) => /question 0/.test(m.content))).toBe(false);
    expect(JSON.stringify(last)).toContain("please go on with the shop");
    expect(api.chatText()).toContain("question 0");
    expect(document.querySelector(".compact-note")).not.toBeNull();
  });
});

describe("helpers", () => {
  test("a helper works in its own conversation and only its report comes back", async () => {
    const api = await start({ maxSteps: 5 }, (u, i) => { const b = JSON.parse(i.body), sub = /You are a helper/.test(b.messages[0].content); if (sub) return ok(b.messages.at(-1).role === "tool" ? textTurn("REPORT: two files") : toolTurn([{ id: "s1", name: "list_files" }])); return ok(b.messages.at(-1).role === "tool" ? textTurn("Thanks") : toolTurn([{ id: "m1", name: "task", args: { description: "count", prompt: "Count the files" } }])); });
    await api.turn("how many files?");
    expect(api.getMessages().map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(JSON.parse(api.getMessages()[2].content)).toEqual({ report: "REPORT: two files", steps: 2 });
    const sub = api.fetchCalls.map((c) => JSON.parse(c.init.body)).find((b) => /You are a helper/.test(b.messages[0].content));
    expect(sub.tools.map((t) => t.function.name)).not.toContain("write_file");
    expect(JSON.stringify(sub.messages)).not.toContain("how many files?");
  });
});

describe("Claude without tools", () => {
  test("a chat that holds calls still names its tools when none may be used", async () => {
    const api = await start({ provider: "anthropic", more: { anthropic: { key: "sk-ant-test-123456789012345" } }, mode: "ask" }, () => ok(textTurn("x")));
    api.setMessages([{ role: "user", content: "a" }, { role: "assistant", content: "", tool_calls: [{ id: "t1", type: "function", function: { name: "read_file", arguments: '{"path":"a"}' } }] }, { role: "tool", tool_call_id: "t1", name: "read_file", content: "{}" }, { role: "user", content: "b" }]);
    const body = api.app("buildRequestBody()");
    expect(body.tools.map((t) => t.name)).toEqual(["read_file"]); expect(body.tool_choice).toEqual({ type: "none" });
  });
});
