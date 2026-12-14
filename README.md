<div align="center">

<img src="assets/mobile-hero.png" alt="Vibe Harness welcome screen" width="340">

# Vibe Harness

**An entire AI coding agent in one HTML file.** No build. No install. No server.

`index.html` — that's the whole app.

*Streams reasoning · Calls tools on your real files · Runs code in a sandbox · Loops until done*

<br>

**Desktop — Midnight theme** &nbsp;·&nbsp; **iPhone Air — Synthwave theme**

<img src="assets/desktop-midnight.png" alt="Desktop view — Midnight theme, agent building a snake game" width="760">
<br><br>
<img src="assets/mobile-synthwave.png" alt="iPhone Air view — Synthwave theme" width="420">

<br>

**Aurora theme with the built-in ghostty-style terminal**

<img src="assets/desktop-aurora-terminal.png" alt="Aurora theme with terminal running the agent CLI" width="760">

<br>

**Peach (Light) — on iPhone Air**

<img src="assets/mobile-peach.png" alt="Peach light theme on iPhone Air" width="420">

</div>

---

## Why you'll like it

- **One file.** 248 KB of hand-rolled HTML/CSS/JS. Drop it in Textastic, double-click it, publish it — done.
- **Actually autonomous.** A real multi-step agent loop: the model decides which tools to call, watches the results, and keeps working. SSE streaming shows its reasoning live.
- **Two providers, zero config.** OpenRouter and Z.ai's GLM Coding Plan endpoints built in — paste a key and go.
- **Sandboxed, but powerful.** Writes show unified diffs before touching your disk. Every destructive action has a checkpoint.
- **17 themes.** Midnight, Aurora, Synthwave, Peach, Dracula, Nord, Catppuccin, Matrix, and more.

## Feature tour

| | |
|---|---|
| **Dual provider routing** | OpenRouter + Z.ai GLM Coding Plan, persisted in localStorage |
| **Autonomous agent loop** | Multi-step tool calling, SSE streaming, live reasoning traces, Max Steps control, Stop / Pause / Resume |
| **Workspace tools** | File System Access mounting, `list_files` / `read_file` / `write_file` / `delete_file` / `edit_file`, `repo_map`, diff-confirm writes, checkpoints |
| **Sandboxed JS** | `run_javascript` in a Blob Web Worker with console capture and timeout |
| **Web search** | DuckDuckGo + Wikipedia in parallel |
| **ghostty-style terminal** | From-scratch ANSI/VT emulator, local shell over your mounted folder or an in-memory VFS, CLI adapters (`codex`, `kimi`, `glm`, `claude`, `agent`) sharing the real agent loop, WebSocket bridge for native CLIs |
| **Rust WASM core** | Embedded `no_std` module (abi 2): cl100k-calibrated token estimate, fuzzy scoring with match positions, bracket diagnostics with line:col, FNV-1a |
| **Approvals & policy** | Read-only / ask / auto modes, per-tool allow/ask/deny rules, "always allow", secrets redaction, append-only event log *(ported from [harness-wasm](https://github.com/CartyChris/harness-wasm))* |
| **Pause / Resume / Retry** | Pause a turn mid-flight, retry the last turn, recover interrupted turns after a reload |
| **Persistent memory** | MemGPT-style notes the agent stores and recalls across sessions |
| **BM25 workspace search** | LlamaIndex-style chunked, ranked retrieval over your files |
| **Task plan panel** | OpenHands-style live plan the agent updates itself |
| **Commit journal** | aider-style automatic checkpoints with `revert_commit` |
| **Command palette** | Ctrl/Cmd+K — fuzzy everything: commands, files, themes, with the matched letters highlighted |
| **iPhone Air native feel** | Safe-area layouts, drawer sidebar, bottom-sheet dialogs, 44 px touch targets, inline-SVG icon set |

## Quick start

1. Open `index.html` (Chrome/Edge desktop, or Documents/Textastic on iPhone Air).
2. Paste an OpenRouter or Z.ai API key.
3. Optionally mount a folder (desktop) — or just use the built-in VFS.
4. Send a task. Type `/help` for everything else.

## WebAssembly core

The core is a real `no_std` Rust crate in `wasm/core`, compiled to a 3.4 KB module and embedded in `index.html` as base64. It is not a toy polyfill: every function has a JavaScript fallback that mirrors its arithmetic exactly, and a test asserts the two agree byte for byte.

| export | purpose |
|---|---|
| `estimate_tokens` | token estimate calibrated against `cl100k_base` |
| `fuzzy_score` / `fuzzy_hits` | command-palette scoring, plus the matched byte offsets the palette highlights |
| `scan_report` / `scan_brackets` | bracket diagnostics: unbalanced kind, offset, line and column |
| `fnv1a` | stable hashing |
| `buf` / `buf2` / `buf3` / `cap` | 256 KiB staging buffers (`buf3` receives hit offsets and scan reports) |

Rebuild after editing the crate:

```sh
rustup target add wasm32-unknown-unknown
npm run build:wasm        # cargo build --release, then re-embeds the blob in index.html
```

Accuracy is measured, not asserted by hand. `npm run tokens:measure` prints per-document error against `cl100k_base`:

```
mean abs error  wasm: 9.3%   len/4: 20.7%
```

The previous fixed-ratio estimator scored 50.1% on the same corpus, and 255% on the Chinese sample. `npm run tokens:calibrate` re-fits the byte-class coefficients from `tools/token-corpus.js` if you extend the corpus.

Without WebAssembly the badge reads `JS` and the fallbacks take over, which the test suite checks by booting the app with the core disabled.

## Tests

```sh
npm ci
npm test
```

Thirty-three Jest tests run the real `index.html` in jsdom with no network. `tests/support/boot.js` loads the page, evaluates the app's inline script, stubs the browser APIs it needs, and drives `runAgent` with a scripted SSE provider, so the tests exercise the shipped code rather than a copy.

- `tests/agent-loop.test.js` — turn lifecycle: single-answer turns, tool calls fed back to the model, multiple tool calls in one step, failing tools, the hard step limit, auto-continue, the reflection pass, aborts, and retry on 429.
- `tests/tool-pipeline.test.js` — the approval gate: deny rules, read-only mode, unknown tools, invalid arguments, and secret redaction.
- `tests/wasm-core.test.js` — ABI surface, token accuracy against `cl100k_base`, JS/WASM parity for every export, fuzzy ranking, scan diagnostics, and inputs past the old 64 KiB ceiling.

## External kernel runtimes

Two projects were evaluated for running a real Linux userland in this tab, and deliberately not embedded:

- [unkernel](https://github.com/pithings/unkernel) — Linux 7.x compiled to WebAssembly, booting Alpine in ~0.3 s. The browser SDK is `unkernel/web`; the kernel ships in the npm package and a distro image is fetched separately (~10 MB in total), and networking is off unless you pass a backend such as `wispBackend`.
- [wasmlinux-project](https://github.com/okuoku/wasmlinux-project) — a patched LKL kernel with musl and BusyBox, still an early proof of concept.

Neither fits this app's constraints: a 248 KB file that runs from `file://` on iOS Safari, offline, with no build step and no server. A kernel plus a distro image plus a network proxy is a different product surface, and claiming it works here would be a claim this repo cannot test. The useful ideas were taken instead: cl100k-style tokenisation (from `openai/tiktoken`), fzf-style scoring with gap penalties (`junegunn/fzf`), and aider-style checkpoints, which the terminal already uses.

There is no Zig module. The core is Rust only; a second toolchain compiling the same arithmetic would grow the single file for no functional gain. If a Zig module is wanted, `zig build-lib -target wasm32-freestanding` produces a drop-in module for the same ABI, and `wasm/build.mjs` can embed it alongside the Rust blob.

## Notes

- 100% client-side. API keys live only in your browser's localStorage.
- Native CLI binaries work through the terminal's loopback `bridge` mode.
- CORS can block some endpoints depending on where you host it; the OpenRouter and Z.ai coding endpoints are normally reachable.
