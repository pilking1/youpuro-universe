import test from 'node:test';
import assert from 'node:assert/strict';

// No simula el enrutado de Pages: comprueba que cada ruta existe y responde 404.
for (const route of [
  'tools/[[path]].js',
  'tests/[[path]].js',
  'migrations/[[path]].js',
  'scripts/[[path]].js',
  'informe-prueba-imagekit.txt.js'
]) {
  test(`functions/${route} responde 404`, async () => {
    const { onRequest } = await import(new URL(`../functions/${route}`, import.meta.url));
    const response = onRequest();
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  });
}
