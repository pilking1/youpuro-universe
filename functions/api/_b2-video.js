// Backblaze B2 (S3-compatible) para Vídeo Visor.
// Usa exclusivamente las variables B2_VIDEO_*; nunca las credenciales de avatares.
// La firma es AWS Signature Version 4, compatible con la API S3 de B2.
// Ninguna credencial sale de este módulo: el navegador solo recibe URLs prefirmadas
// de corta duración generadas en el servidor.

const encoder = new TextEncoder();

export const VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const VIDEO_MAX_SECONDS = 90;

// Tipos admitidos, por extensión y por Content-Type declarado en la subida.
export const VIDEO_TYPES = Object.freeze({
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime'
});

const VIDEO_KEY_RE = /^videos\/[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{8,80}\.(mp4|webm|mov)$/;

export function isValidVideoKey(key) {
  return typeof key === 'string' && VIDEO_KEY_RE.test(key);
}

export function videoExtension(key) {
  const match = /\.(mp4|webm|mov)$/.exec(String(key || ''));
  return match ? match[1] : null;
}

function hex(bytes) {
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function sha256(value) {
  return hex(await crypto.subtle.digest('SHA-256', value));
}

async function hmac(key, value) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, value));
}

function awsEncode(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, c =>
    '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

function encodeKey(key) {
  return key.split('/').map(awsEncode).join('/');
}

// Devuelve la configuración normalizada o null si falta algo o no es válida.
// Se lanzan errores con código corto para que el llamador responda sin filtrar detalles.
export function videoB2Config(env) {
  const region = env?.B2_VIDEO_REGION;
  const bucket = env?.B2_VIDEO_BUCKET;
  const keyId = env?.B2_VIDEO_KEY_ID;
  const secret = env?.B2_VIDEO_APPLICATION_KEY;
  const rawEndpoint = env?.B2_VIDEO_ENDPOINT;

  if (!region || !bucket || !keyId || !secret || !rawEndpoint) return null;
  if (!/^[a-z0-9-]+$/.test(bucket) || !/^[a-z0-9-]+$/.test(region) || !/^[A-Za-z0-9]+$/.test(keyId)) {
    return null;
  }
  let endpoint;
  try {
    endpoint = new URL(rawEndpoint);
  } catch {
    return null;
  }
  if (
    endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
    endpoint.search || endpoint.hash ||
    (endpoint.pathname !== '/' && endpoint.pathname !== '')
  ) return null;
  return { region, bucket, keyId, secret, endpoint: endpoint.origin };
}

function signingScope(date, region) {
  return `${date}/${region}/s3/aws4_request`;
}

async function signingKey(secret, date, region) {
  const kDate = await hmac(encoder.encode(`AWS4${secret}`), encoder.encode(date));
  const kRegion = await hmac(kDate, encoder.encode(region));
  const kService = await hmac(kRegion, encoder.encode('s3'));
  return hmac(kService, encoder.encode('aws4_request'));
}

function amzDates(now = new Date()) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate, date: amzDate.slice(0, 8) };
}

// URL prefirmada (query-string auth) para PUT o GET directos contra B2.
// expiresSeconds se acota a un máximo de 1 hora.
export async function presignVideoUrl(env, method, key, { expiresSeconds = 600, contentType = null } = {}) {
  if (!['PUT', 'GET'].includes(method)) throw new Error('b2_invalid_method');
  if (!isValidVideoKey(key)) throw new Error('b2_invalid_object_key');
  const cfg = videoB2Config(env);
  if (!cfg) throw new Error('b2_not_configured');

  const expires = Math.min(Math.max(Math.floor(expiresSeconds) || 0, 60), 3600);
  const { amzDate, date } = amzDates();
  const scope = signingScope(date, cfg.region);
  const path = `/${awsEncode(cfg.bucket)}/${encodeKey(key)}`;
  const url = new URL(cfg.endpoint + path);

  // Nota de compatibilidad con B2: en URLs prefirmadas solo se firma "host".
  // Firmar también "content-type" hace que B2 devuelva SignatureDoesNotMatch
  // (verificado contra el endpoint real). El cliente sigue enviando el
  // Content-Type en la subida, pero no forma parte de la firma prefirmada.
  const signedHeadersList = ['host'];

  url.searchParams.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256');
  url.searchParams.set('X-Amz-Credential', `${cfg.keyId}/${scope}`);
  url.searchParams.set('X-Amz-Date', amzDate);
  url.searchParams.set('X-Amz-Expires', String(expires));
  url.searchParams.set('X-Amz-SignedHeaders', signedHeadersList.join(';'));

  const canonicalUri = path;
  const canonicalQuery = [...url.searchParams.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${awsEncode(k)}=${awsEncode(v)}`)
    .join('&');
  const canonicalHeaders = signedHeadersList
    .map(name => `${name}:${url.host}\n`)
    .join('');
  const signedHeaders = signedHeadersList.join(';');
  const payloadHash = 'UNSIGNED-PAYLOAD';

  const canonicalRequest = [method, canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(encoder.encode(canonicalRequest))].join('\n');
  const signature = hex(await hmac(await signingKey(cfg.secret, date, cfg.region), encoder.encode(stringToSign)));
  url.searchParams.set('X-Amz-Signature', signature);
  return url.toString();
}

// Petición firmada con cabecera Authorization (HEAD para verificar, DELETE para retirar).
export async function b2VideoRequest(env, method, key) {
  if (!['HEAD', 'DELETE'].includes(method)) throw new Error('b2_invalid_method');
  if (!isValidVideoKey(key)) throw new Error('b2_invalid_object_key');
  const cfg = videoB2Config(env);
  if (!cfg) throw new Error('b2_not_configured');

  const { amzDate, date } = amzDates();
  const scope = signingScope(date, cfg.region);
  const path = `/${awsEncode(cfg.bucket)}/${encodeKey(key)}`;
  const url = new URL(cfg.endpoint + path);
  const payloadHash = await sha256(new Uint8Array());

  const headers = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate
  };
  const signedNames = ['host', ...Object.keys(headers)].sort();
  const canonicalHeaders = signedNames.map(name => `${name}:${name === 'host' ? url.host : headers[name].trim()}\n`).join('');
  const signedHeaders = signedNames.join(';');
  const canonicalRequest = [method, path, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(encoder.encode(canonicalRequest))].join('\n');
  const signature = hex(await hmac(await signingKey(cfg.secret, date, cfg.region), encoder.encode(stringToSign)));
  headers.Authorization = `AWS4-HMAC-SHA256 Credential=${cfg.keyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(url, { method, headers, signal: AbortSignal.timeout(15000) });
}

// Genera una clave de objeto aleatoria y no predecible dentro de videos/<userId>/.
export function newVideoKey(userId) {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const random = hex(bytes);
  const safeUser = String(userId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'user';
  return { prefix: `videos/${safeUser}/`, random };
}
