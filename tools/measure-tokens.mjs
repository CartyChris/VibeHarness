import fs from "node:fs";
import { encode } from "gpt-tokenizer";
import { loadCorpus } from "./token-corpus.js";

const root = new URL("..", import.meta.url).pathname;
const html = fs.readFileSync(root + "index.html", "utf8");
const b64 = html.match(/const WASM_B64 = "([^"]+)";/)[1];
const { instance } = await WebAssembly.instantiate(Buffer.from(b64, "base64"), {});
const ex = instance.exports;
const enc = new TextEncoder();

const wasmEstimate = (text) => {
  const bytes = enc.encode(text);
  if (bytes.length > 65000) return null;
  new Uint8Array(ex.memory.buffer).set(bytes, ex.buf());
  return ex.estimate_tokens(ex.buf(), bytes.length);
};

const docs = loadCorpus(root);
const rows = [];
for (const doc of docs) {
  const truth = encode(doc.text).length;
  const wasm = wasmEstimate(doc.text);
  const naive = Math.ceil(doc.text.length / 4);
  rows.push({ name: doc.name, truth, wasm, naive });
}
const err = (v, t) => Math.abs(v - t) / t;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const pct = (x) => (x * 100).toFixed(1) + "%";

console.log("doc".padEnd(26), "truth".padStart(7), "wasm".padStart(7), "err".padStart(7), "len/4".padStart(8), "err".padStart(7));
for (const r of rows) {
  console.log(
    r.name.padEnd(26),
    String(r.truth).padStart(7),
    String(r.wasm).padStart(7),
    pct(err(r.wasm, r.truth)).padStart(7),
    String(r.naive).padStart(8),
    pct(err(r.naive, r.truth)).padStart(7)
  );
}
console.log("\nmean abs error  wasm:", pct(mean(rows.map((r) => err(r.wasm, r.truth)))), "  len/4:", pct(mean(rows.map((r) => err(r.naive, r.truth)))));
console.log("bias (sum wasm / sum truth):", (rows.reduce((a, r) => a + r.wasm, 0) / rows.reduce((a, r) => a + r.truth, 0)).toFixed(3));
