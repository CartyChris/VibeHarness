const { boot } = require("./support/boot.js");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (body, status = 200, headers = {}) => ({ ok: status < 400, status, headers: { get: (k) => ({ "content-type": "application/json", ...headers })[k.toLowerCase()] || null }, text: async () => (body ? JSON.stringify(body) : "") });
const TOOL = { name: "look-up", description: "Look up a word", inputSchema: { type: "object", properties: { word: { type: "string" } }, required: ["word"] } };
const go = async (server) => {
  const api = await boot({ onFetch: async (url, init) => server(JSON.parse(init.body), init.headers), storage: { "glmagent.mcp.v1": [{ name: "Docs", url: "https://mcp.test/mcp", headers: "Authorization: Bearer t0k" }] } });
  for (let i = 0; i < 50 && !(api.app('mcpLive.get("Docs")') || { busy: true }).busy === false; i++) await wait(5);
  await wait(80);
  return api;
};
describe("MCP", () => {
  test("a server of today: no handshake, headers on every call", async () => {
    const seen = [];
    const api = await go((m, h) => { seen.push([m.method, h]); return json({ jsonrpc: "2.0", id: m.id, result: m.method === "tools/list" ? { tools: [TOOL] } : { content: [{ type: "text", text: "meaning of " + m.params.arguments.word }] } }); });
    expect(seen.map((s) => s[0])).toEqual(["tools/list"]);
    expect(seen[0][1]).toMatchObject({ "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/list", Authorization: "Bearer t0k" });
    const t = api.app("toolSchemas()").find((x) => x.function.name === "mcp__Docs__look-up");
    expect(t.function.parameters).toEqual(TOOL.inputSchema);
    const out = api.executeTool("mcp__Docs__look-up", '{"word":"tea"}');
    await wait(20); document.getElementById("confirmYes").click();
    expect(JSON.parse(await out)).toEqual({ result: "meaning of tea" });
    expect(seen[1][1]["Mcp-Name"]).toBe("look-up");
  });
  test("an older server: initialize, session and an event stream", async () => {
    const seen = [];
    const api = await go((m, h) => {
      seen.push([m.method, h["Mcp-Session-Id"]]);
      if (!h["Mcp-Session-Id"] && m.method !== "initialize") return json({ jsonrpc: "2.0", error: { code: -32000, message: "No session" }, id: null }, 400);
      if (m.method === "initialize") return json({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: {} } }, 200, { "mcp-session-id": "S1" });
      if (m.method === "notifications/initialized") return json(null, 202);
      const bytes = new TextEncoder().encode("event: message\ndata: " + JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { tools: [TOOL] } }) + "\n\n"); let done = false;
      return { ok: true, status: 200, headers: { get: (k) => (/type/i.test(k) ? "text/event-stream" : null) }, body: { getReader: () => ({ read: async () => (done ? { done: true } : ((done = true), { done: false, value: bytes })), cancel: async () => {} }) } };
    });
    expect(seen).toEqual([["tools/list", undefined], ["initialize", undefined], ["notifications/initialized", "S1"], ["tools/list", "S1"]]);
    expect(document.getElementById("mcpCount").textContent).toBe("1 server · 1 tools");
    expect(JSON.parse(localStorage.getItem("glmagent.mcp.v1"))[0].era).toBe("old");
  });
  test("a server that can't be reached says so and stops nothing", async () => {
    const api = await go(() => { throw new TypeError("Failed to fetch"); });
    expect(api.app('mcpLive.get("Docs").error')).toContain("CORS");
    expect(api.app("toolSchemas().length")).toBeGreaterThan(15);
  });
});
