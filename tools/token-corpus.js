const fs = require("node:fs");
const path = require("node:path");

function loadCorpus(root) {
  const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
  const docs = [];
  const add = (name, text, note) => {
    const t = String(text || "").trim();
    if (t.length < 40) return;
    docs.push({ name, note, text: t });
  };

  add("README (prose)", read("README.md"), "markdown, product prose");
  const html = read("index.html");
  add("index.html (app source)", html.slice(0, 40000), "dense JS + CSS + HTML");
  add("index.html (tail)", html.slice(-30000), "JS plugins");

  add(
    "python snippet",
    `def summarise(items, key=lambda x: x["score"]):\n    ranked = sorted(items, key=key, reverse=True)\n    out = []\n    for item in ranked[:10]:\n        out.append({"id": item["id"], "score": round(item["score"], 2)})\n    return out\n\n\nclass Cache:\n    def __init__(self, size=128):\n        self.size = size\n        self.data = {}\n\n    def get(self, key):\n        return self.data.get(key)\n`,
    "python"
  );
  add(
    "rust snippet",
    `#[no_mangle]\npub extern "C" fn estimate_tokens(ptr: usize, len: usize) -> u32 {\n    let bytes = unsafe { core::slice::from_raw_parts(ptr as *const u8, len) };\n    let mut total = 0u32;\n    for chunk in bytes.chunks(4) {\n        total += 1;\n    }\n    total\n}\n`,
    "rust"
  );
  add(
    "json payload",
    JSON.stringify(
      {
        model: "z-ai/glm-5.3-flash",
        messages: [
          { role: "system", content: "You are an autonomous AI coding agent running in the user's browser." },
          { role: "user", content: "Refactor the diff renderer and add tests." }
        ],
        stream: true,
        temperature: 0.7,
        tools: [{ type: "function", function: { name: "read_file", parameters: { type: "object", properties: { path: { type: "string" } } } } }]
      },
      null,
      2
    ),
    "json"
  );
  add(
    "minified js",
    html.replace(/\s+/g, " ").slice(2000, 12000),
    "minified js"
  );
  add(
    "numbers and ids",
    Array.from({ length: 120 }, (_, i) => `${100000 + i * 37}:${(i * 2654435761) % 99991}`).join(" "),
    "digits"
  );
  add(
    "prose paragraph",
    `The harness keeps the agent honest: every tool call passes through a policy gate, every write shows a diff, and every turn can be paused or resumed. When the model proposes a change the user did not ask for, the guard rejects it before it reaches the disk. That is the difference between a demo and a tool you can leave running.`,
    "english prose"
  );
  add(
    "cjk text",
    "这是一个用于测试分词估算的中文段落。它包含标点符号，并且混合了English words与数字12345，用来检验估算器在多语言场景下的准确度。",
    "cjk"
  );
  add(
    "markdown table",
    `| Tool | Purpose | Notes |\n|---|---|---|\n| read_file | Read a text file | truncates at 60000 chars |\n| write_file | Create or overwrite | shows a diff, needs confirmation |\n| edit_file | Exact string replace | must match exactly once |\n`,
    "markdown table"
  );
  return docs;
}

module.exports = { loadCorpus };
