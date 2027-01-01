const { boot } = require("./support/boot.js");

const waitFor = async (check, timeout = 3000) => {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() > deadline) return check();
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
};

describe("wasm-backed ui", () => {
  test("the palette highlights only the matched letters and escapes markup", async () => {
    const api = await boot();

    expect(api.palHighlight("Toggle theme", [7, 8, 9, 10, 11])).toBe(
      'Toggle <b class="pal-hit">theme</b>'
    );
    expect(api.palHighlight("Export <b>JSON</b>", [])).toBe("Export &lt;b&gt;JSON&lt;/b&gt;");
    expect(api.palHighlight("Theme: Aurora", [0, 1, 2, 3, 4])).toBe(
      '<b class="pal-hit">Theme</b>: Aurora'
    );
  });

  test("the composer lint reports a line and column for unbalanced brackets", async () => {
    await boot();

    const input = document.getElementById("input");
    const hint = document.getElementById("syntaxHint");

    input.value = "function f() {";
    input.dispatchEvent(new window.Event("input"));
    await waitFor(() => hint.textContent.includes("unclosed"));

    expect(hint.textContent).toBe("\u2026 1 unclosed \u00b7 line 1:15");
    expect(hint.className).toBe("bad");

    input.value = "const x = { a: [1, 2] };";
    input.dispatchEvent(new window.Event("input"));
    await waitFor(() => hint.textContent === "\u2713 balanced");

    expect(hint.textContent).toBe("\u2713 balanced");
    expect(hint.className).toBe("");
  });

  test("the badge advertises the loaded abi", async () => {
    await boot();

    const badge = document.getElementById("wasmBadge");
    expect(badge.textContent).toContain("WASM");
    expect(badge.title).toContain("abi 2");
    expect(badge.className).toBe("ok");
  });
});
