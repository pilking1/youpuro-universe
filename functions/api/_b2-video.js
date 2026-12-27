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

function u32be(bytes, offset) {
  if (offset < 0 || offset + 4 > bytes.length) return null;
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function u64be(bytes, offset) {
  if (offset < 0 || offset + 8 > bytes.length) return null;
  const hi = u32be(bytes, offset), lo = u32be(bytes, offset + 4);
  return hi === null || lo === null ? null : hi * 4294967296 + lo;
}

function mp4Boxes(bytes, start, end) {
  const boxes = [];
  let offset = start;
  while (offset < end) {
    if (offset + 8 > end) return null;
    const size32 = u32be(bytes, offset);
    if (size32 === null) return null;
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    let header = 8, size = size32;
    if (size32 === 1) {
      size = u64be(bytes, offset + 8);
      header = 16;
    } else if (size32 === 0) {
      return null; // no se acepta una caja abierta en una muestra acotada
    }
    if (size === null || size < header || offset + size > end) return null;
    boxes.push({ type, start: offset, dataStart: offset + header, end: offset + size });
    offset += size;
  }
  return offset === end ? boxes : null;
}

function readMvhdDuration(bytes) {
  const top = mp4Boxes(bytes, 0, bytes.length);
  if (!top) return null;
  const moov = top.find(box => box.type === 'moov');
  if (!moov) return null;
  const children = mp4Boxes(bytes, moov.dataStart, moov.end);
  const mvhd = children?.find(box => box.type === 'mvhd');
  if (!mvhd) return null;
  const payload = mvhd.end - mvhd.dataStart;
  const version = bytes[mvhd.dataStart];
  if (version === 0 && payload !== 100) return null;
  if (version === 1 && payload !== 112) return null;
  if (version !== 0 && version !== 1) return null;
  const base = mvhd.dataStart + 4;
  const timescaleOffset = version === 0 ? base + 8 : base + 16;
  const durationOffset = timescaleOffset + 4;
  const timescale = u32be(bytes, timescaleOffset);
  const duration = version === 0 ? u32be(bytes, durationOffset) : u64be(bytes, durationOffset);
  if (!timescale || duration === null || !Number.isSafeInteger(duration) || duration < 0) return null;
  const seconds = duration / timescale;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

function ebmlVint(bytes, offset, forId = false) {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  let width = 1;
  while (width <= 8 && !(first & (1 << (8 - width)))) width++;
  if (width > 8 || offset + width > bytes.length) return null;
  let value = forId ? first : first & ((1 << (8 - width)) - 1);
  for (let i = 1; i < width; i++) value = value * 256 + bytes[offset + i];
  if (!forId && value === (2 ** (7 * width)) - 1) return { width, value: null };
  return { width, value };
}

function validEbmlRegion(bytes, start, end) {
  let offset = start;
  while (offset < end) {
    const id = ebmlVint(bytes, offset, true);
    if (!id) return false;
    const size = ebmlVint(bytes, offset + id.width, false);
    if (!size || size.value === null) return false;
    const dataStart = offset + id.width + size.width;
    if (dataStart + size.value > end) return false;
    offset = dataStart + size.value;
  }
  return offset === end;
}

function readWebmDuration(bytes) {
  const ebml = ebmlVint(bytes, 0, true);
  if (!ebml || ebml.value !== 0x1a45dfa3) return null;
  const ebmlSize = ebmlVint(bytes, ebml.width, false);
  if (!ebmlSize || ebmlSize.value === null) return null;
  const ebmlDataStart = ebml.width + ebmlSize.width;
  const segmentOffset = ebmlDataStart + ebmlSize.value;
  if (!validEbmlRegion(bytes, ebmlDataStart, segmentOffset)) return null;
  if (segmentOffset >= bytes.length) return null;
  const segment = ebmlVint(bytes, segmentOffset, true);
  if (!segment || segment.value !== 0x18538067) return null;
  const segmentSize = ebmlVint(bytes, segmentOffset + segment.width, false);
  if (!segmentSize || segmentSize.value === null) return null;
  const segmentStart = segmentOffset + segment.width + segmentSize.width;
  const segmentEnd = segmentStart + segmentSize.value;
  if (segmentEnd > bytes.length) return null;
  let offset = segmentStart, scale = 1000000, durationUnits = null;
  while (offset < segmentEnd) {
    const id = ebmlVint(bytes, offset, true);
    if (!id) return null;
    const size = ebmlVint(bytes, offset + id.width, false);
    if (!size || size.value === null) return null;
    const dataStart = offset + id.width + size.width, dataEnd = dataStart + size.value;
    if (dataEnd > segmentEnd) return null;
    if (id.value === 0x1549a966) {
      let inner = dataStart;
      while (inner < dataEnd) {
        const innerId = ebmlVint(bytes, inner, true);
        if (!innerId) return null;
        const innerSize = ebmlVint(bytes, inner + innerId.width, false);
        if (!innerSize || innerSize.value === null) return null;
        const innerStart = inner + innerId.width + innerSize.width;
        const innerEnd = innerStart + innerSize.value;
        if (innerEnd > dataEnd) return null;
        if (innerId.value === 0x2ad7b1 && innerSize.value >= 1 && innerSize.value <= 8) {
          let value = 0;
          for (let i = innerStart; i < innerEnd; i++) value = value * 256 + bytes[i];
          if (!value) return null;
          scale = value;
        } else if (innerId.value === 0x4489 && (innerSize.value === 4 || innerSize.value === 8)) {
          const view = new DataView(bytes.buffer, bytes.byteOffset + innerStart, innerSize.value);
          durationUnits = innerSize.value === 8 ? view.getFloat64(0, false) : view.getFloat32(0, false);
        }
        inner = innerEnd;
      }
    }
    offset = dataEnd;
  }
  if (durationUnits === null || !Number.isFinite(durationUnits) || durationUnits < 0) return null;
  const seconds = durationUnits * scale / 1e9;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

export function parseVideoDurationSeconds(bytes, ext) {
  if (!bytes || bytes.length < 8) return null;
  if (ext === 'webm') return readWebmDuration(bytes);
  return readMvhdDuration(bytes);
}

// Lee el objeto completo firmado en B2 (el tamaño ya está limitado a 50 MB
// por HEAD) y devuelve la duración comprobada en segundos. Analizar el objeto
// completo evita aceptar un mvhd/Duration dentro de un fragmento truncado.
export async function readVerifiedVideoDuration(env, objectKey) {
  const ext = videoExtension(objectKey);
  if (!ext) return null;
  const cfg = videoB2Config(env);
  if (!cfg) return null;

  const head = await b2VideoRequest(env, 'HEAD', objectKey);
  const total = Number(head.headers.get('content-length'));
  if (!head.ok || !Number.isSafeInteger(total) || total < 1 || total > VIDEO_MAX_BYTES) return null;

  async function signedGet(range) {
    const url = await presignVideoUrl(env, 'GET', objectKey, { expiresSeconds: 300 });
    const response = await fetch(url, { headers: { Range: range }, signal: AbortSignal.timeout(15000) });
    if (!response.ok && response.status !== 206) return null;
    const buffer = await response.arrayBuffer();
    return new Uint8Array(buffer);
  }

  const completeObject = await signedGet(`bytes=0-${total - 1}`);
  if (!completeObject || completeObject.length !== total) return null;
  return parseVideoDurationSeconds(completeObject, ext);
}
