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

- **One file.** About 530 KB of hand-written HTML, CSS and JavaScript (154 KB zipped), with no library in it. Double-click it, drop it in Textastic, or publish it.
- **It finishes the job.** The agent plans, edits files, runs the tests, opens the page it built at phone width, looks at a picture of it, and fixes what it finds.
- **Nothing is lost.** Every change shows as a diff, and every change can be undone: one file, one turn, or the chat and its files back to an earlier message.
- **Any model.** 20 providers: Z.ai, OpenRouter, Anthropic, OpenAI, Gemini, DeepSeek, Groq, Cerebras, Mistral, xAI, Moonshot, Together, Fireworks, Venice, Hugging Face, Vercel AI Gateway, Ollama, LM Studio, llama.cpp and any address that speaks the OpenAI format. If one fails or runs out, a backup model takes over.
- **Works on a phone.** Files live in the browser when there is no folder to open, so the whole agent works on an iPhone too.
- **17 themes, all readable.** Every text color is checked against its background in every theme, by a test.

## Quick start

1. Open `index.html`.
2. Pick a provider and paste a key. Ollama and LM Studio need none.
3. Say what you want built. To work on files on your disk, open **Files** and choose **Mount Folder** (Chrome and Edge on a computer).

Type `/` for commands, `@` to name a file, and press Ctrl+K (or Cmd+K) for everything else.

## Feature tour

| | |
|---|---|
| **Agent loop** | Streaming with live reasoning, tools run side by side when they only read, Stop, Pause, Resume and Retry, turns picked up again after a reload, messages you send while it works reach it before its next step |
| **Modes** | Code, Plan (looks around and changes nothing until you approve its plan) and Ask (chat without tools) |
| **Long jobs** | Old tool results are shortened first, then the older part of the chat is summed up; `/context` shows what fills the space, `/compact` does it now |
| **Helpers** | The agent can hand a part of the work to a second agent with its own context, on a cheaper model if you choose one |
| **Files** | Read, write, edit, several edits at once, move, delete, grep, a map of the code, ranked search; drag files in, open or save a zip, copy a public GitHub repository |
| **Undo** | Diffs before a write, checkpoints, a commit journal, a card after each turn with what changed, `/rewind` for the chat and its files |
| **Running code** | JavaScript and test files (`describe`, `test`, `expect`, ES modules, CommonJS) in a sandbox with no network, no keys and a time limit |
| **Checking pages** | Opens a page from the workspace out of sight, clicks and types in it, reports errors, missing files, anything wider than the screen, and sends the model a picture |
| **Live preview** | The whole project with its scripts, styles and pictures, at computer, tablet or phone width, with a console and a button that hands its errors to the agent. On a wide screen it can stay beside the chat, and it refreshes itself when a file changes |
| **MCP** | Tools from any MCP server that a browser can reach, in the current and the older form of the protocol; each call asks first unless you allow it |
| **Approvals** | Read-only, ask or auto, with a rule per tool, "Always allow", and keys removed from anything the model sees |
| **Project rules** | `AGENTS.md` or `CLAUDE.md` in the workspace is read at the start; `/init` writes one |
| **Terminal** | A shell over your files with pipes, redirects, `grep`, `find`, `tree` and more, the agent as a command, a key row on phones, and a bridge to real programs on your computer |
| **Chats** | Any number, named by themselves, with search, fork, edit and resend, export to Markdown or JSON, and a full backup without keys |
| **Memory and plan** | Notes the agent keeps between chats, and a plan it ticks off as it goes |
| **Access** | Full keyboard use, screen reader labels, large touch targets, respect for reduced motion and high contrast |
| **Rust WASM core** | Token estimate, fuzzy match, bracket check and hashing, with JavaScript in reserve |

## Speed

Measured in Chromium on a GitHub runner with `npm run bench`, against the version before this one:

| | before | now |
|---|--:|--:|
| Open a chat of 500 messages | 259 ms | 20 ms |
| Browser work for one very long streamed answer | 1,843 ms | 1,106 ms |
| Each key typed in the message box | 0.8 ms | 0.3 ms |
| Start | 34 ms | 39 ms |
| Size (zipped) | 234 KB (62 KB) | 530 KB (155 KB) |

A long chat opens on its last 150 messages; the earlier ones are one tap away and search still finds them.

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
npm test                                   # everything that needs no browser
npx playwright install chromium            # once
npm run test:browsers -- --project=chrome  # or firefox, safari, iphone
```

The Jest tests load the real `index.html` in jsdom with no network and drive it with a scripted model, so they run the code that ships. The Playwright tests open the same file from disk in Chromium, Firefox and WebKit (desktop and iPhone size), and GitHub runs all of them on every push.

- `inventory.test.js` holds a list of every control, setting, command, tool, theme and saved-data key the app had before its rewrite, and fails if one goes missing. `npm run inventory` prints the list.
- `saved-data.test.js` opens chats and settings saved by older versions.
- `contrast.test.js` checks every theme's text colors; `npm run contrast` shows the numbers. The browser tests check them again as painted.
- `agent-loop`, `tool-pipeline`, `tools`, `providers`, `mcp`, `sandbox`, `files`, `chat`, `terminal`, `ui-wiring` and `wasm-core` cover the parts they are named after.

No test talks to a real provider, since that needs a key.

## External kernel runtimes

Two projects were evaluated for running a real Linux userland in this tab, and deliberately not embedded:

- [unkernel](https://github.com/pithings/unkernel) — Linux 7.x compiled to WebAssembly, booting Alpine in ~0.3 s. The browser SDK is `unkernel/web`; the kernel ships in the npm package and a distro image is fetched separately (~10 MB in total), and networking is off unless you pass a backend such as `wispBackend`.
- [wasmlinux-project](https://github.com/okuoku/wasmlinux-project) — a patched LKL kernel with musl and BusyBox, still an early proof of concept.

Neither fits this app's constraints: a single file that runs from `file://` on iOS Safari, offline, with no build step and no server. A kernel plus a distro image plus a network proxy is a different product surface, and claiming it works here would be a claim this repo cannot test. The useful ideas were taken instead: cl100k-style tokenisation (from `openai/tiktoken`), fzf-style scoring with gap penalties (`junegunn/fzf`), and aider-style checkpoints, which the terminal already uses.

There is no Zig module. The core is Rust only; a second toolchain compiling the same arithmetic would grow the single file for no functional gain. If a Zig module is wanted, `zig build-lib -target wasm32-freestanding` produces a drop-in module for the same ABI, and `wasm/build.mjs` can embed it alongside the Rust blob.

## Notes

- 100% client-side. API keys live only in your browser's localStorage.
- Native CLI binaries work through the terminal's loopback `bridge` mode.
- A browser may only call a server that allows it (CORS). When a provider does not, **Test connection** in Settings says so, and OpenRouter or the Vercel AI Gateway usually carries the same model. Local servers need their own switch for web pages; the app shows which.
- A page opened from `https://` can only reach a server on your own computer if the browser permits it; opening the file from disk avoids that.
