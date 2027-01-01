const fs = require("node:fs");
const path = require("node:path");
const { TextEncoder: NodeTextEncoder, TextDecoder: NodeTextDecoder } = require("node:util");
const { ReadableStream: NodeReadableStream } = require("node:stream/web");

const HTML_PATH = path.join(__dirname, "..", "..", "index.html");
const html = fs.readFileSync(HTML_PATH, "utf8");

const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) throw new Error("index.html: inline app script not found");

const appScript = scriptMatch[1];

const EXPORTS = `
;return {
  Wasm,
  runAgent,
  executeTool,
  validateSyntax,
  diffHtml,
  renderMarkdown,
  escapeHtml,
  estTokens: wEstTokens,
  fuzzy: wFuzzy,
  fuzzyHits: wFuzzyHits,
  scan: wScanBrackets,
  scanReport: wScanReport,
  palHighlight,
  currentModel,
  endpointUrl,
  buildRequestBody,
  getCfg: () => cfg,
  patchCfg: (o) => { Object.assign(cfg, o); },
  getMessages: () => messages,
  setMessages: (m) => { messages = m; },
  getRunning: () => running,
  getAbort: () => abortCtl,
  setAbort: (c) => { abortCtl = c; },
  redactSecrets,
  getPerms: () => hwPerms,
  setPerms: (p) => { hwPerms = p; },
  stepBadgeText: () => els.stepBadge.textContent,
  chatText: () => chatEl.textContent,
  /* Runs code inside the app's own scope, so tests can reach any function without a list of exports. */
  app: (__code) => eval(__code)
};
`;

const stubWindow = (win) => {
  win.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false
  });
  win.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  win.WebAssembly = win.WebAssembly || WebAssembly;
  win.TextEncoder = NodeTextEncoder;
  win.TextDecoder = NodeTextDecoder;
  win.ReadableStream = NodeReadableStream;
  win.URL.createObjectURL = () => "blob:test";
  win.URL.revokeObjectURL = () => {};
  win.scrollTo = () => {};
  const dialog = win.HTMLDialogElement && win.HTMLDialogElement.prototype;
  if (dialog && !dialog.showModal) {
    dialog.showModal = function () { this.setAttribute("open", ""); };
    dialog.close = function () { if (this.hasAttribute("open")) { this.removeAttribute("open"); this.dispatchEvent(new win.Event("close")); } };
  }
  win.Element.prototype.scrollIntoView = () => {};
  Object.defineProperty(win.navigator, "clipboard", {
    value: { writeText: async () => {} },
    configurable: true
  });
};

const loadDom = () => {
  const withoutScript = html.replace(/<script>[\s\S]*?<\/script>/, "");
  const root = withoutScript.match(/<html[^>]*>([\s\S]*)<\/html>/);
  if (!root) throw new Error("index.html: <html> root not found");
  /* jsdom does no layout, and its CSS parser does not know @container: the styles are left out. */
  document.documentElement.innerHTML = root[1].replace(/<style>[\s\S]*?<\/style>/g, "<style></style>");
};

const boot = async (opts = {}) => {
  localStorage.clear();
  sessionStorage.clear();
  for (const key of Object.keys(opts.storage || {})) localStorage.setItem(key, typeof opts.storage[key] === "string" ? opts.storage[key] : JSON.stringify(opts.storage[key]));
  if (!opts.keepDb) window.indexedDB = opts.noDb ? undefined : new (require("fake-indexeddb").IDBFactory)();
  loadDom();
  stubWindow(window);

  const calls = [];
  window.fetch = (url, init) => {
    calls.push({ url, init });
    if (opts.onFetch) return opts.onFetch(url, init, calls.length - 1);
    return Promise.reject(new Error("network disabled in tests"));
  };

  const api = new Function(appScript + EXPORTS).call(window);
  api.fetchCalls = calls;

  await new Promise((resolve) => setTimeout(resolve, 0));

  if (opts.skipWasm) {
    api.Wasm.ok = false;
    api.Wasm.exports = null;
  } else {
    await api.Wasm.init();
    if (!api.Wasm.ok) throw new Error("WASM core failed to instantiate in the test environment");
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  return api;
};

const encoder = new NodeTextEncoder();

const sseChunk = (payload) => `data: ${JSON.stringify(payload)}\n\n`;

const sseResponse = (chunks) => {
  const parts = chunks.map((c) => (typeof c === "string" ? c : JSON.stringify(c)));
  let i = 0;
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    headers: { get: () => "text/event-stream" },
    body: {
      getReader: () => ({
        read: async () =>
          i < parts.length
            ? { done: false, value: encoder.encode(parts[i++]) }
            : { done: true, value: undefined },
        cancel: async () => {}
      })
    },
    text: async () => parts.join("")
  };
};

const textTurn = (text, reasoning) => {
  const out = [];
  if (reasoning) out.push(sseChunk({ choices: [{ delta: { reasoning_content: reasoning } }] }));
  out.push(sseChunk({ choices: [{ delta: { content: text } }] }));
  out.push("data: [DONE]\n\n");
  return out;
};

const toolTurn = (calls, text = "") => {
  const out = [];
  if (text) out.push(sseChunk({ choices: [{ delta: { content: text } }] }));
  calls.forEach((call, index) => {
    out.push(
      sseChunk({
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index,
                  id: call.id || "call_" + index,
                  type: "function",
                  function: { name: call.name, arguments: JSON.stringify(call.args || {}) }
                }
              ]
            }
          }
        ]
      })
    );
  });
  out.push("data: [DONE]\n\n");
  return out;
};

const scriptedProvider = (turns) => {
  let turn = 0;
  return (url, init) => {
    const body = JSON.parse(init.body);
    if (turn >= turns.length) {
      return Promise.resolve(
        sseResponse(textTurn("(unscripted turn " + (turn + 1) + " after " + JSON.stringify(body.messages.length) + " messages)"))
      );
    }
    return Promise.resolve(sseResponse(turns[turn++]));
  };
};

const parseToolPayload = (message) => {
  try {
    return JSON.parse(message.content);
  } catch (e) {
    return message.content;
  }
};

module.exports = {
  boot,
  sseResponse,
  sseChunk,
  textTurn,
  toolTurn,
  scriptedProvider,
  parseToolPayload,
  htmlPath: HTML_PATH
};
