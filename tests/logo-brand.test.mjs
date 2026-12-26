import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const excluded = new Set(["google6ca701eaddc022dd.html"]);
const noBrandPages = new Set(["parati/index.html", "video-visor/index.html"]);
function htmlFiles(dir = root) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === ".git" || name === "node_modules" || name === ".github") return [];
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith(".html") && !excluded.has(name) ? [path] : [];
  });
}

test("las páginas incluyen la marca oficial, excepto las vistas diseñadas sin logo", () => {
  const pages = htmlFiles();
  assert.ok(pages.length > 0, "No se encontraron páginas HTML");
  for (const path of pages) {
    const html = readFileSync(path, "utf8");
    const relative = path.slice(root.length + 1);
    if (noBrandPages.has(relative)) {
      assert.doesNotMatch(html, /<img\\b[^>]*src=["']https:\/\/ik\.imagekit\.io\/4xirynotr\/Logo\/3lb77f\.png/i, relative + ": esta vista debe permanecer sin logo visible");
      assert.doesNotMatch(html, /\/js\/logo-aura\.js/, relative + ": esta vista no usa el efecto de logo");
      continue;
    }
    assert.match(html, /https:\/\/ik\.imagekit\.io\/4xirynotr\/Logo\/3lb77f\.png/, relative + ": falta el logo oficial");
    assert.match(html, /\/js\/logo-aura\.js/, relative + ": falta el efecto de aura");
    assert.match(html, /\/css\/logo-brand\.css/, relative + ": falta la hoja de estilos común");
  }
});
