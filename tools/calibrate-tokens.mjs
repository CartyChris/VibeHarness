import { encode } from "gpt-tokenizer";
import { loadCorpus } from "./token-corpus.js";

const root = new URL("..", import.meta.url).pathname;

const EXTRA = [
  ["shell script", "#!/bin/sh\nset -eu\nfor f in src/*.js; do\n  echo \"checking $f\"\n  node --check \"$f\" || exit 1\ndone\nnpm test -- --watch=false\n"],
  ["css block", ".msg.user .bubble{background:color-mix(in srgb,var(--accent) 12%,transparent);border:.5px solid var(--line);border-radius:14px;padding:10px 12px;max-width:min(720px,86vw)}\n@media (max-width:430px){.msg.user .bubble{border-radius:20px}}\n"],
  ["english long", "Working in a browser tab means every request crosses an origin boundary, so the harness has to be honest about what it can and cannot do. It cannot open a socket, it cannot spawn a process, and it cannot hide behind a server. What it can do is stream, cache, checkpoint and ask before it writes. That constraint is the product."],
  ["yaml config", "name: vibe-harness\nversion: 1.0.0\nsteps:\n  - run: npm ci\n  - run: npm test\n    env:\n      CI: 'true'\n  - deploy:\n      provider: vercel\n      alias: harness.example.com\n"],
  ["html fragment", '<div class="card" role="group" aria-label="Approvals"><h2>Approvals</h2><p class="muted">Writes ask first unless you change the mode.</p><button class="primary" id="ok">Run tool</button></div>\n'],
  ["commit log", "b5da06b 3 new themes (Aurora, Synthwave, Peach) + README screenshots\n1240963 Apple-grade UI polish pass + repo cleaned to single-file\n178cba5 iPhone Air mobile optimization + full SVG icon system\n471bb8a Massive enhancement pass\nf12c357 Add 14-theme appearance system + terminal theme command\n"],
  ["emoji text", "Shipped 🚀 the harness today — tests pass ✅, docs updated 📚, and the badge shows 🧠 WASM when the core loads."],
  ["identifiers", "enhanceToolCallPreview renderAssistantShell hwPermit redactSecrets streamCompletionWithRetry buildRequestBody estimate_tokens fuzzy_score scan_brackets\n"],
  ["urls and paths", "https://openrouter.ai/api/v1/chat/completions https://api.z.ai/api/coding/paas/v4/chat/completions wasm/core/src/lib.rs tests/support/boot.js node_modules/.bin/jest\n"]
];

const docs = loadCorpus(root).concat(EXTRA.map(([name, text]) => ({ name, note: "", text })));
const truth = docs.map((d) => encode(d.text).length);
const encoder = new TextEncoder();
const bytesOf = docs.map((d) => encoder.encode(d.text));

const isLetter = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
const isDigit = (c) => c >= 48 && c <= 57;

function model(b, p) {
  let total = 0;
  let i = 0;
  while (i < b.length) {
    const c = b[i];
    if (c < 0x80) {
      if (isLetter(c)) {
        let n = 0;
        while (i < b.length && isLetter(b[i])) { i++; n++; }
        total += Math.max(1, n / p.A);
      } else if (isDigit(c)) {
        let n = 0;
        while (i < b.length && isDigit(b[i])) { i++; n++; }
        total += Math.max(1, n / p.D);
      } else if (c === 32 || c === 9) {
        let n = 0;
        while (i < b.length && (b[i] === 32 || b[i] === 9)) { i++; n++; }
        total += n / p.S;
      } else if (c === 10 || c === 13) {
        let n = 0;
        while (i < b.length && (b[i] === 10 || b[i] === 13)) { i++; n++; }
        total += n * p.NL;
      } else {
        let n = 0;
        while (i < b.length && b[i] < 0x80 && !isLetter(b[i]) && !isDigit(b[i]) && b[i] !== 32 && b[i] !== 9 && b[i] !== 10 && b[i] !== 13) { i++; n++; }
        total += Math.max(1, n / p.P);
      }
    } else {
      const len = c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : 2;
      i += len;
      total += len === 4 ? p.E : p.C;
    }
  }
  return Math.max(1, Math.round(total));
}

const meanErr = (p) => {
  let sum = 0;
  let biasNum = 0;
  let biasDen = 0;
  for (let d = 0; d < docs.length; d++) {
    const est = model(bytesOf[d], p);
    sum += Math.abs(est - truth[d]) / truth[d];
    biasNum += est;
    biasDen += truth[d];
  }
  return { err: sum / docs.length, bias: biasNum / biasDen };
};

let best = { A: 4.5, D: 3, S: 4, NL: 0.6, P: 2.5, C: 1.2, E: 2 };
let bestScore = meanErr(best).err;

const grids = {
  A: [3.0, 3.2, 3.4, 3.6, 3.8, 4.0, 4.2, 4.4, 4.6, 4.8, 5.0, 5.5],
  D: [1.5, 2.0, 2.5, 3.0, 3.5, 4.0],
  S: [1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 5.0, 6.0],
  NL: [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1.0],
  P: [1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 5.0],
  C: [0.6, 0.8, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0],
  E: [1.0, 1.5, 2.0, 2.5, 3.0]
};

for (let pass = 0; pass < 4; pass++) {
  for (const key of Object.keys(grids)) {
    let localBest = best[key];
    let localScore = bestScore;
    for (const value of grids[key]) {
      const candidate = { ...best, [key]: value };
      const score = meanErr(candidate).err;
      if (score < localScore - 1e-6) { localScore = score; localBest = value; }
    }
    best = { ...best, [key]: localBest };
    bestScore = localScore;
  }
}

const final = meanErr(best);
console.log("params:", JSON.stringify(best));
console.log("mean abs error:", (final.err * 100).toFixed(1) + "%", " bias:", final.bias.toFixed(3));
console.log();
console.log("doc".padEnd(26), "truth".padStart(7), "model".padStart(7), "err".padStart(8));
for (let d = 0; d < docs.length; d++) {
  const est = model(bytesOf[d], best);
  console.log(docs[d].name.padEnd(26), String(truth[d]).padStart(7), String(est).padStart(7), (((Math.abs(est - truth[d]) / truth[d]) * 100).toFixed(1) + "%").padStart(8));
}

// A tighter, integer-friendly grid around the optimum is written out for the Rust port.
console.log("\nrounded params:", JSON.stringify(Object.fromEntries(Object.entries(best).map(([k, v]) => [k, Math.round(v * 20) / 20]))));
