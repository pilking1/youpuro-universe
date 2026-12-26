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


// ---------------------------------------------------------------------------
// Duración fiable en servidor (nunca se acepta la duración declarada por el
// cliente). Método: se lee el objeto ya subido a B2 y se analizan sus
// metadatos de contenedor.
//
// - MP4/MOV: se busca la caja `mvhd` en el moov (versiones 0 y 1) y se
//   calcula duration/timescale. Si no aparece en la muestra inicial, se
//   pide una segunda muestra con Range desde el final (el moov de muchos
//   archivos va al final) antes de rechazar.
// - WebM: se busca el elemento Duration (ID 0x4489, float 64/32 bits) dentro
//   del cluster de Info (ID 0x1549A966); la duración en ms es
//   Duration * TimestampScale (defecto 1.000.000 ns = 1 ms).
//
// Devuelve la duración en segundos, o null si no se puede determinar con
// certeza. Quien llama debe RECHAZAR cuando devuelve null: sin duración
// comprobada no hay publicación.
// ---------------------------------------------------------------------------

const VIDEO_SAMPLE_BYTES = 2 * 1024 * 1024;

function u32be(bytes, offset) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function readMvhdDuration(bytes) {
  // Busca la firma 'mvhd' y lee timescale+duration según la versión.
  for (let i = 0; i + 4 < bytes.length; i++) {
    if (bytes[i] === 0x6d && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x68 && bytes[i + 3] === 0x64) {
      const version = bytes[i + 4];
      let timescale, duration;
      if (version === 1) {
        // version(1) flags(3) creation(8) modification(8) timescale(4) duration(8)
        timescale = u32be(bytes, i + 4 + 1 + 3 + 8 + 8);
        const hi = u32be(bytes, i + 4 + 1 + 3 + 8 + 8 + 4);
        const lo = u32be(bytes, i + 4 + 1 + 3 + 8 + 8 + 8);
        duration = hi * 4294967296 + lo;
      } else {
        // version(1) flags(3) creation(4) modification(4) timescale(4) duration(4)
        timescale = u32be(bytes, i + 4 + 1 + 3 + 4 + 4);
        duration = u32be(bytes, i + 4 + 1 + 3 + 4 + 4 + 4);
      }
      if (timescale > 0 && Number.isFinite(duration)) return duration / timescale;
      return null;
    }
  }
  return null;
}

function readWebmDuration(bytes) {
  // TimestampScale (ID 0x2AD7B1), defecto 1.000.000 (ns por unidad = 1 ms).
  let scale = 1000000;
  for (let i = 0; i + 4 <= bytes.length; i++) {
    if (bytes[i] === 0x2a && bytes[i + 1] === 0xd7 && bytes[i + 2] === 0xb1) {
      const sizeByte = bytes[i + 3];
      const size = sizeByte & 0x7f;
      if (size >= 1 && size <= 8 && i + 4 + size <= bytes.length) {
        let value = 0;
        for (let j = 0; j < size; j++) value = value * 256 + bytes[i + 4 + j];
        if (value > 0) scale = value;
      }
      break;
    }
  }
  // Duration (ID 0x4489): float de 64 bits (size 8) o 32 bits (size 4).
  for (let i = 0; i + 3 <= bytes.length; i++) {
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89) {
      const sizeByte = bytes[i + 2];
      const size = sizeByte & 0x7f;
      const view = new DataView(bytes.buffer, bytes.byteOffset + i + 3, Math.min(size, bytes.length - (i + 3)));
      let units = null;
      if (size === 8 && view.byteLength >= 8) units = view.getFloat64(0, false);
      else if (size === 4 && view.byteLength >= 4) units = view.getFloat32(0, false);
      if (units !== null && Number.isFinite(units) && units >= 0) {
        return (units * scale) / 1e9;
      }
      return null;
    }
  }
  return null;
}

export function parseVideoDurationSeconds(bytes, ext) {
  if (!bytes || bytes.length < 8) return null;
  if (ext === 'webm') return readWebmDuration(bytes);
  return readMvhdDuration(bytes);
}

// Lee muestras firmadas del objeto en B2 (inicio y, si hace falta, final)
// y devuelve la duración comprobada en segundos, o null si no se puede
// determinar. Nunca devuelve un valor declarado por el cliente.
export async function readVerifiedVideoDuration(env, objectKey) {
  const ext = videoExtension(objectKey);
  if (!ext) return null;
  const cfg = videoB2Config(env);
  if (!cfg) return null;

  async function signedGet(range) {
    const url = await presignVideoUrl(env, 'GET', objectKey, { expiresSeconds: 300 });
    const response = await fetch(url, { headers: { Range: range }, signal: AbortSignal.timeout(15000) });
    if (!response.ok && response.status !== 206) return null;
    const buffer = await response.arrayBuffer();
    return new Uint8Array(buffer);
  }

  const headSample = await signedGet(`bytes=0-${VIDEO_SAMPLE_BYTES - 1}`);
  if (!headSample) return null;
  const fromHead = parseVideoDurationSeconds(headSample, ext);
  if (fromHead !== null) return fromHead;

  // El moov (MP4/MOV) o la Info (WebM) pueden estar al final del archivo:
  // se pide la última muestra antes de darlo por ilegible.
  const head = await b2VideoRequest(env, 'HEAD', objectKey);
  const total = Number(head.headers.get('content-length'));
  if (!Number.isFinite(total) || total <= VIDEO_SAMPLE_BYTES) return null;
  const tailSample = await signedGet(`bytes=${total - VIDEO_SAMPLE_BYTES}-${total - 1}`);
  if (!tailSample) return null;
  return parseVideoDurationSeconds(tailSample, ext);
}
