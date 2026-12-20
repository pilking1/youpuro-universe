import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveImageKitKey, imagekitUnavailableResponse } from '../functions/_lib/imagekit-key.js';

test('Production sin selector usa la clave principal aunque exista la secundaria', () => {
  const result = resolveImageKitKey({ IMAGEKIT_PRIVATE_KEY: 'primary-secret', IMAGEKIT_PRIVATE_KEY_2: 'secondary-secret' });
  assert.deepEqual(result, { ok: true, varName: 'IMAGEKIT_PRIVATE_KEY', key: 'primary-secret' });
});

test('Preview selecciona IMAGEKIT_PRIVATE_KEY_2 cuando el selector lo indica', () => {
  const result = resolveImageKitKey({ IMAGEKIT_KEY_VAR: 'IMAGEKIT_PRIVATE_KEY_2', IMAGEKIT_PRIVATE_KEY: 'primary-secret', IMAGEKIT_PRIVATE_KEY_2: 'secondary-secret' });
  assert.deepEqual(result, { ok: true, varName: 'IMAGEKIT_PRIVATE_KEY_2', key: 'secondary-secret' });
});

test('No cae a otra clave cuando falta la clave seleccionada', () => {
  const result = resolveImageKitKey({ IMAGEKIT_KEY_VAR: 'IMAGEKIT_PRIVATE_KEY_2', IMAGEKIT_PRIVATE_KEY: 'primary-secret' });
  assert.deepEqual(result, { ok: false, varName: 'IMAGEKIT_PRIVATE_KEY_2', error: 'imagekit_key_missing' });
});

test('Un nombre de variable fuera de la lista permitida falla cerrado', () => {
  const result = resolveImageKitKey({ IMAGEKIT_KEY_VAR: 'OTHER_SECRET', IMAGEKIT_PRIVATE_KEY: 'primary-secret' });
  assert.deepEqual(result, { ok: false, varName: 'OTHER_SECRET', error: 'imagekit_key_var_invalid' });
});

test('IMAGEKIT_KEY_VAR vacía se trata como no configurada', () => {
  const result = resolveImageKitKey({ IMAGEKIT_KEY_VAR: '   ', IMAGEKIT_PRIVATE_KEY: 'primary-secret' });
  assert.deepEqual(result, { ok: true, varName: 'IMAGEKIT_PRIVATE_KEY', key: 'primary-secret' });
});

test('Un IMAGEKIT_KEY_VAR que no sea texto falla cerrado', () => {
  const result = resolveImageKitKey({ IMAGEKIT_KEY_VAR: 42, IMAGEKIT_PRIVATE_KEY: 'primary-secret' });
  assert.deepEqual(result, { ok: false, varName: 'invalid_type', error: 'imagekit_key_var_invalid' });
});

test('Acepta un sufijo numérico permitido distinto de 2', () => {
  const result = resolveImageKitKey({ IMAGEKIT_KEY_VAR: 'IMAGEKIT_PRIVATE_KEY_12', IMAGEKIT_PRIVATE_KEY_12: 'twelve-secret' });
  assert.deepEqual(result, { ok: true, varName: 'IMAGEKIT_PRIVATE_KEY_12', key: 'twelve-secret' });
});

test('Recorta espacios alrededor del selector y de la clave', () => {
  const result = resolveImageKitKey({ IMAGEKIT_KEY_VAR: ' IMAGEKIT_PRIVATE_KEY_2 ', IMAGEKIT_PRIVATE_KEY_2: '  secondary-secret  ' });
  assert.deepEqual(result, { ok: true, varName: 'IMAGEKIT_PRIVATE_KEY_2', key: 'secondary-secret' });
});

test('La respuesta de indisponibilidad es 503 JSON no-cache con items vacío', async () => {
  const response = imagekitUnavailableResponse({ ok: false, varName: 'IMAGEKIT_PRIVATE_KEY_2', error: 'imagekit_key_missing' });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await response.json(), { ok: false, error: 'imagekit_key_missing', missing: 'IMAGEKIT_PRIVATE_KEY_2', items: [] });
});

test('La respuesta 503 nunca incluye valores secretos', async () => {
  const secret = 'do-not-leak-this-secret-value';
  const response = imagekitUnavailableResponse({ ok: false, varName: 'IMAGEKIT_PRIVATE_KEY_2', error: 'imagekit_key_missing', key: secret });
  const body = await response.text();
  assert.equal(body.includes(secret), false);
  assert.equal(body.includes('IMAGEKIT_PRIVATE_KEY_2'), true);
});
