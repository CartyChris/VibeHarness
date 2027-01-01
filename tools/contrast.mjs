/* Reads the themes out of index.html and measures text contrast (WCAG) on every surface each theme has.
   node tools/contrast.mjs          prints what is under the limit
   node tools/contrast.mjs --fix    prints the nearest colors that pass */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const parse = (c) => {
  c = c.trim();
  let m;
  if ((m = /^#([0-9a-f]{3})$/i.exec(c))) return [...m[1]].map((x) => parseInt(x + x, 16)).concat(1);
  if ((m = /^#([0-9a-f]{6})$/i.exec(c))) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  if ((m = /^rgba?\(([^)]+)\)$/i.exec(c))) { const p = m[1].split(",").map(Number); return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]]; }
  return null;
};
export const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);
const lum = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
export const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const hex = (c) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a, b, k) => [0, 1, 2].map((i) => a[i] * (1 - k) + b[i] * k).concat(1);

export function readThemes(html) {
  const vars = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].replace(/\s+/g, " ").trim()]));
  const root = vars(/:root\s*\{([\s\S]*?)\n  \}/.exec(html)[1]);
  const themes = { midnight: root };
  for (const m of html.matchAll(/\[data-theme="([\w-]+)"\]\s*\{([\s\S]*?)\n  \}/g)) themes[m[1]] = { ...root, ...vars(m[2]) };
  return themes;
}
const resolve = (v, name) => { let s = v[name]; for (let i = 0; i < 5 && /^var\(/.test(s || ""); i++) s = v[/var\(--([\w-]+)/.exec(s)[1]]; return s ? parse(s) : null; };

export const INKS = ["text", "muted", "label2", "accent-bright", "green", "red", "yellow", "purple", "orange"];
export function surfaces(v) {
  const stops = (v["bg-gradient"].match(/linear-gradient\(180deg,([^()]*)\)/) || [])[1].split(",").map((c) => parse(c)).filter(Boolean);
  const out = {};
  const glow = [...v["bg-gradient"].matchAll(/radial-gradient\([^()]*?(rgba\([^)]*\))/g)].map((m) => parse(m[1]));
  stops.concat(stops.length ? glow.map((g) => over(g, stops[0])) : []).forEach((s, i) => {
    out["page" + i] = s;
    const side = over(resolve(v, "sidebar-bg"), s);
    out["panel" + i] = over(resolve(v, "panel"), s);
    out["side" + i] = side;
    out["section" + i] = over(resolve(v, "panel2"), side);
    out["dialog" + i] = over(resolve(v, "dialog-bg"), s);
    out["field" + i] = over(resolve(v, "input-bg"), out["section" + i]);
    out["code" + i] = over(resolve(v, "code-bg"), s);
    out["toast" + i] = over(resolve(v, "toast-bg"), s);
  });
  return out;
}
export function audit(v) {
  const bad = [], on = surfaces(v);
  for (const ink of INKS) {
    const c = resolve(v, ink); if (!c) { bad.push({ ink, on: "-", ratio: 0 }); continue; }
    let low = { ratio: 99 };
    for (const k in on) { const r = ratio(over(c, on[k]), on[k]); if (r < low.ratio) low = { ink, on: k, ratio: r }; }
    if (low.ratio < 4.5) bad.push(low);
  }
  for (const fill of ["fill1", "fill2"]) { const f = resolve(v, fill), t = resolve(v, "on-accent"); if (!f || ratio(t, f) < 4.5) bad.push({ ink: "on-accent", on: fill, ratio: f ? ratio(t, f) : 0 }); }
  return bad;
}
function fix(v) {
  const on = surfaces(v), out = {}, text = resolve(v, "text");
  for (const ink of INKS) {
    let c = resolve(v, ink); if (!c) c = resolve(v, "accent");
    const solid = over(c, on.panel0), worst = (x) => Math.min(...Object.values(on).map((s) => ratio(x, s)));
    const flat = (x) => Math.min(...Object.values(on).map((s) => ratio(over(x, s), s)));
    if (flat(c) >= 4.5) continue;
    const goal = lum(text) > 0.4 ? [255, 255, 255, 1] : [0, 0, 0, 1];
    for (let k = 0.02; k <= 1; k += 0.02) { const x = mix(solid, ink === "muted" || ink === "label2" ? text : goal, k); if (worst(x) >= 4.6) { out[ink] = hex(x); break; } }
  }
  const a = resolve(v, "accent"), b = resolve(v, "accent2"), keep = resolve(v, "on-accent");
  const tries = [keep, [255, 255, 255, 1], mix(a, [0, 0, 0, 1], 0.9)].map((t) => {
    const go = (f) => { const dir = lum(t) > 0.4 ? [0, 0, 0, 1] : [255, 255, 255, 1]; for (let k = 0; k <= 1; k += 0.02) { const x = mix(f, dir, k); if (ratio(t, x) >= 4.55) return [x, k]; } return [f, 9]; };
    const x = go(a), y = go(b); return { on: hex(t), fill1: hex(x[0]), fill2: hex(y[0]), cost: x[1] + y[1] };
  });
  const pick = tries.sort((p, q) => p.cost - q.cost)[0];
  if (pick.on !== hex(keep)) out["on-accent"] = pick.on;
  out.fill1 = pick.fill1; out.fill2 = pick.fill2;
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const themes = readThemes(readFileSync(new URL("../index.html", import.meta.url), "utf8")), doFix = process.argv.includes("--fix");
  if (doFix) console.log(JSON.stringify(Object.fromEntries(Object.entries(themes).map(([n, v]) => [n, fix(v)])), null, 1));
  else { let n = 0; for (const [name, v] of Object.entries(themes)) for (const b of audit(v)) { n++; console.log(name.padEnd(16) + b.ink.padEnd(14) + b.on.padEnd(10) + b.ratio.toFixed(2)); } console.log(n ? n + " below 4.5" : "Every theme passes"); process.exitCode = n ? 1 : 0; }
}
