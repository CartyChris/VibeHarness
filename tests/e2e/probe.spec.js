const { test } = require("@playwright/test");
const { open } = require("./helpers.js");
test.skip(!process.env.PROBE);
test("errors in a sandboxed frame", async ({ page }) => {
  await open(page);
  const out = await page.evaluate(async () => {
    const code = "setTimeout(function(){ lateBoom(); }, 20); document.addEventListener('x', function(){ evBoom(); }); document.dispatchEvent(new Event('x')); topBoom();";
    const bad = "let a = ;";
    const head = "<script>addEventListener('error',(e)=>parent.postMessage({p:1,m:e.message,l:e.lineno,f:String(e.filename).slice(0,40),e:!!e.error},'*'));</" + "script>";
    const data = (c) => "data:text/javascript;base64," + btoa(c);
    const kinds = {
      inline: (c) => "<script>" + c + "</" + "script>",
      data: (c) => "<script src='" + data(c) + "'></" + "script>",
      dataCors: (c) => "<script crossorigin src='" + data(c) + "'></" + "script>",
      sourceURL: (c) => "<script>" + c + "\n//# sourceURL=app.js</" + "script>",
      blobInside: (c) => "<script>document.write('<script src=\"' + URL.createObjectURL(new Blob([" + JSON.stringify(c) + "])) + '\"></' + 'script>')</" + "script>",
      blobCors: (c) => "<script>document.write('<script crossorigin src=\"' + URL.createObjectURL(new Blob([" + JSON.stringify(c) + "])) + '\"></' + 'script>')</" + "script>",
      module: (c) => "<script type=module>" + c + "</" + "script>",
      evalIn: (c) => "<script>(0,eval)(" + JSON.stringify(c) + ")</" + "script>"
    };
    const res = {};
    for (const k in kinds) for (const [n, c] of [["run", code], ["syntax", bad]]) {
      const f = document.createElement("iframe"); f.setAttribute("sandbox", "allow-scripts"); const got = [];
      const on = (e) => { if (e.source === f.contentWindow) got.push(JSON.stringify(e.data)); }; addEventListener("message", on);
      f.srcdoc = "<!doctype html>" + head + kinds[k](c); document.body.appendChild(f); await new Promise((r) => setTimeout(r, 500)); res[k + " " + n] = got; f.remove(); removeEventListener("message", on);
    }
    return res;
  });
  for (const k in out) console.log("@@", k, out[k].join(" | "));
});
