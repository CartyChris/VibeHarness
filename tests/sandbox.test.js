/* The worker's own source runs here in a bare Node context: jsdom has no workers. tests/e2e runs it in real browsers. */
const vm = require("node:vm");
const { boot } = require("./support/boot.js");
let source;
beforeAll(async () => { source = (await boot()).app("workerSource"); });
const run = (message, files) => new Promise((resolve) => {
  const self = { postMessage: resolve };
  const ctx = vm.createContext(Object.assign(self, { self, console: {}, setTimeout, fetch: () => 1, TextEncoder, URL }));
  ctx.self = ctx;
  vm.runInContext(source({ files, lockdown: true }), ctx);
  ctx.onmessage({ data: message });
});
const files = {
  "src/math.js": "export const add = (a, b) => a + b;\nexport default function twice(x) { return add(x, x); }\nexport { add as plus };",
  "src/old.js": "module.exports = { n: 4 };",
  "data.json": '{"v":7}',
  "tests/math.test.js": 'import twice, { add, plus as p } from "../src/math.js";\nimport old from "../src/old.js";\nimport data from "../data.json";\ndescribe("math", () => { test("adds", () => { expect(add(1, 2)).toBe(3); expect(p(1, 1)).toBe(2); expect(twice(4)).toEqual(8); }); it("fails", () => { expect({ a: 1 }).toEqual({ a: 2 }); }); test("async", async () => { await expect(Promise.reject(new Error("no"))).rejects.toThrow("no"); }); test("old", () => { expect(old.n + data.v).toBe(11); }); });'
};
describe("sandbox worker", () => {
  test("the value of the last expression and the console come back", async () => {
    expect(await run({ code: "console.log('a', { b: 1 }); console.error('x'); 1 + 2" })).toMatchObject({ result: "3", error: null, logs: [{ type: "log" }, { type: "error", text: "x" }] });
  });
  test("top-level await and imports", async () => {
    expect((await run({ code: "import { add } from './src/math.js';\nconst v = await Promise.resolve(2);\nadd(v, 3)" }, files)).result).toBe("5");
  });
  test("errors keep their message", async () => {
    expect((await run({ code: "null.x" })).error).toContain("TypeError");
    expect((await run({ code: "require('left-pad')" })).error).toContain("npm are not available");
  });
  test("test files with ES modules, CommonJS and JSON run and report", async () => {
    const out = await run({ entry: ["tests/math.test.js"] }, files);
    expect(out.error).toBeNull();
    expect(out.tests).toMatchObject({ passed: 3, failed: 1, failures: [{ test: "math > fails" }] });
  });
  test("there is no network in it", async () => {
    expect((await run({ code: "typeof fetch + typeof WebSocket + typeof importScripts" })).result).toBe("undefinedundefinedundefined");
  });
  test("code can use common names of the kit as its own", async () => {
    expect((await run({ code: "const files = 1, test = 2, process = 3, name = 'x'; files + test + process" })).result).toBe("6");
  });
});
