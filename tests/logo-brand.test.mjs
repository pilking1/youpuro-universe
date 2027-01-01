import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const excluded = new Set(["google6ca701eaddc022dd.html"]);
// Video Visor is temporarily inactive; its branding is outside the active-page CI gate.
const excludedDirs = new Set(["video-visor"]);
const noBrandPages = new Set(["parati/index.html"]);
function htmlFiles(dir = root) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === ".git" || name === "node_modules" || name === ".github" || excludedDirs.has(name)) return [];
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
      assert.doesNotMatch(html, /https:\/\/ik\.imagekit\.io\/4xirynotr\/Logo\/3lb77f\.png/, relative + ": esta vista debe permanecer sin logo");
      assert.doesNotMatch(html, /\/js\/logo-aura\.js/, relative + ": esta vista no usa el efecto de logo");
      continue;
    }
    assert.match(html, /https:\/\/ik\.imagekit\.io\/4xirynotr\/Logo\/3lb77f\.png/, relative + ": falta el logo oficial");
    assert.match(html, /\/js\/logo-aura\.js/, relative + ": falta el efecto de aura");
    assert.match(html, /\/css\/logo-brand\.css/, relative + ": falta la hoja de estilos común");
  }
});
