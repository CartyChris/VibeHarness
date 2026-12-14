const { encode } = require("gpt-tokenizer");
const fs = require("node:fs");
const path = require("node:path");
const { boot } = require("./support/boot.js");
const { loadCorpus } = require("../tools/token-corpus.js");

const root = path.join(__dirname, "..");
const corpus = loadCorpus(root);

const meanAbsError = (estimates, truths) => {
  const total = estimates.reduce((sum, est, i) => sum + Math.abs(est - truths[i]) / truths[i], 0);
  return total / estimates.length;
};

describe("wasm core", () => {
  test("the embedded core is abi 2 and exposes the full surface", async () => {
    const api = await boot();

    expect(api.Wasm.ok).toBe(true);
    expect(api.Wasm.abi).toBe(2);
    const exports = Object.keys(api.Wasm.exports);
    expect(exports).toEqual(
      expect.arrayContaining([
        "memory",
        "buf",
        "buf2",
        "buf3",
        "cap",
        "estimate_tokens",
        "fuzzy_score",
        "fuzzy_hits",
        "scan_brackets",
        "scan_report",
        "fnv1a",
        "wasm_ok",
        "abi_version"
      ])
    );
  });

  test("token estimate is within 15% mean error of cl100k_base", async () => {
    const api = await boot();

    const truths = corpus.map((doc) => encode(doc.text).length);
    const estimates = corpus.map((doc) => api.estTokens(doc.text));
    const naive = corpus.map((doc) => Math.ceil(doc.text.length / 4));

    const wasmError = meanAbsError(estimates, truths);
    const naiveError = meanAbsError(naive, truths);

    expect(wasmError).toBeLessThan(0.15);
    expect(wasmError).toBeLessThan(naiveError);
  });

  test("the estimator stays close to cl100k on non-english text", async () => {
    const api = await boot();
    const text = "这是一个用于测试分词估算的中文段落。它包含标点符号，并且混合了English words与数字12345。";

    const truth = encode(text).length;
    const estimate = api.estTokens(text);

    expect(Math.abs(estimate - truth) / truth).toBeLessThan(0.2);
  });

  test("js and wasm estimators agree exactly", async () => {
    const wasmApi = await boot();
    const jsApi = await boot({ skipWasm: true });

    const samples = [
      "",
      "hello world",
      "const x = 1; // hi",
      "  indented\n\ttabbed\n",
      "1234567890 3.14159",
      "emoji 🚀 and 中文 and Ünïcode",
      corpus[0].text.slice(0, 500)
    ];

    for (const sample of samples) {
      expect(wasmApi.estTokens(sample)).toBe(jsApi.estTokens(sample));
    }
  });

  test("fuzzy match reports the contiguous run, not a greedy scatter", async () => {
    const api = await boot();

    const match = api.fuzzyHits("theme", "Toggle theme");

    expect(match.score).toBeGreaterThan(0);
    expect(match.hits).toEqual([7, 8, 9, 10, 11]);
  });

  test("a contiguous run beats a scattered match that only hits word boundaries", async () => {
    const api = await boot();

    const contiguous = api.fuzzy("theme", "Toggle theme");
    const scattered = api.fuzzy("theme", "t-h-e-m-e");

    expect(contiguous).toBeGreaterThan(scattered);
  });

  test("fuzzy ranking prefers tighter and boundary-aligned matches", async () => {
    const api = await boot();

    const exact = api.fuzzy("render", "renderMarkdown");
    const scattered = api.fuzzy("render", "r-e-n-d-e-r");
    const boundary = api.fuzzy("md", "xMd");
    const midWord = api.fuzzy("md", "xmd");
    const prefix = api.fuzzy("theme", "Theme: Aurora");

    expect(api.fuzzy("zzz", "Toggle theme")).toBe(-1);
    expect(api.fuzzy("", "anything")).toBe(1);
    expect(exact).toBeGreaterThan(scattered);
    expect(prefix).toBeGreaterThan(0);
    expect(boundary).toBeGreaterThan(midWord);
  });

  test("js and wasm fuzzy scores and hits agree exactly", async () => {
    const wasmApi = await boot();
    const jsApi = await boot({ skipWasm: true });

    const cases = [
      ["theme", "Toggle theme"],
      ["thm", "Toggle theme"],
      ["render", "renderAssistantShell"],
      ["zzz", "Toggle theme"],
      ["", "anything"],
      ["a", ""],
      ["WASM", "wasm core badge"],
      ["ctrl k", "Command palette ctrl+k"]
    ];

    for (const [pattern, haystack] of cases) {
      expect(wasmApi.fuzzyHits(pattern, haystack)).toEqual(jsApi.fuzzyHits(pattern, haystack));
    }
  });

  test("scan report names the diagnostic and its position", async () => {
    const api = await boot();

    expect(api.scanReport("(){}[]")).toMatchObject({ code: 0 });
    expect(api.scanReport("const f = () => ({a:1})")).toMatchObject({ code: 0 });
    expect(api.scanReport('"a ( string"')).toMatchObject({ code: 0 });
    expect(api.scanReport("// ( comment")).toMatchObject({ code: 0 });

    expect(api.scanReport("code ((")).toMatchObject({ code: 1, detail: 2 });
    expect(api.scanReport("x }")).toMatchObject({ code: 2 });
    const mismatched = api.scanReport('{\n  "a": [1,2 }');
    expect(mismatched).toMatchObject({ code: 3, line: 2 });
  });

  test("legacy bracket codes keep the values the UI used", async () => {
    const api = await boot();

    expect(api.scan("(){}[]")).toBe(0);
    expect(api.scan("code ((")).toBe(-1002);
    expect(api.scan("x }")).toBe(3);
  });

  test("js and wasm scan reports agree exactly", async () => {
    const wasmApi = await boot();
    const jsApi = await boot({ skipWasm: true });

    const cases = ["", "(){}[]", "code ((", "x }", '{\n "a": [1,2 }', '"str(("', "/* ( */ ok", "`tick (`"];

    for (const sample of cases) {
      expect(wasmApi.scanReport(sample)).toEqual(jsApi.scanReport(sample));
    }
  });

  test("the core keeps working past the old 64 KiB input ceiling", async () => {
    const api = await boot();
    const big = "const value = 42;\n".repeat(4000);

    const estimate = api.estTokens(big);
    expect(estimate).toBeGreaterThan(10000);
    expect(api.scanReport(big)).toMatchObject({ code: 0 });
  });
});
