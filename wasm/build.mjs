import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.join(new URL(".", import.meta.url).pathname, "..");
const coreDir = path.join(root, "wasm", "core");
const wasmPath = path.join(coreDir, "target", "wasm32-unknown-unknown", "release", "vibe_core.wasm");
const htmlPath = path.join(root, "index.html");

const skipBuild = process.argv.includes("--no-build");
if (!skipBuild) {
  execFileSync("cargo", ["build", "--release"], { cwd: coreDir, stdio: "inherit" });
}

if (!fs.existsSync(wasmPath)) {
  console.error("missing wasm artifact:", wasmPath);
  process.exit(1);
}

const bin = fs.readFileSync(wasmPath);
const b64 = bin.toString("base64");
const html = fs.readFileSync(htmlPath, "utf8");
const pattern = /const WASM_B64 = "[^"]*";/;
if (!pattern.test(html)) {
  console.error("index.html: WASM_B64 declaration not found");
  process.exit(1);
}

const previous = html.match(pattern)[0];
const next = 'const WASM_B64 = "' + b64 + '";';
const updated = html.replace(pattern, next);
fs.writeFileSync(htmlPath, updated);

const previousBytes = Math.round((previous.length - 19) * 3 / 4);

const { instance } = await WebAssembly.instantiate(bin, {});
const exports = Object.keys(instance.exports).sort();

console.log("wasm built:", bin.length, "bytes (was", previousBytes + ")", "| base64:", b64.length, "chars");
console.log("abi:", instance.exports.abi_version(), "| exports:", exports.join(", "));
console.log("index.html updated:", htmlPath);
