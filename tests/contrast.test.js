const { execFileSync } = require("node:child_process");
const { join } = require("node:path");
test("text is readable on every surface of every theme (WCAG AA, 4.5 to 1)", () => {
  const out = execFileSync(process.execPath, [join(__dirname, "..", "tools", "contrast.mjs")], { encoding: "utf8" });
  expect(out.trim()).toBe("Every theme passes");
});
