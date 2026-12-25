const encoder = new TextEncoder();

function hex(bytes) {
  return [...new Uint8Array(bytes)]
    .map(x => x.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256(value) {
  return hex(await crypto.subtle.digest('SHA-256', value));
}

async function hmac(key, value) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return new Uint8Array(
    await crypto.subtle.sign('HMAC', cryptoKey, value)
  );
}

function awsEncode(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, c =>
    '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

export async function b2Request(env, method, key, body, mime) {
  if (!['GET', 'PUT', 'DELETE'].includes(method)) {
    throw new Error('b2_invalid_method');
  }

  if (method !== 'PUT' && (body != null || mime != null)) {
    throw new Error('b2_invalid_request_body');
  }

  const region = env.B2_REGION;
  const bucket = env.B2_BUCKET_NAME;
  const keyId = env.B2_KEY_ID;
  const secret = env.B2_APPLICATION_KEY;

  if (!region || !bucket || !keyId || !secret || !env.B2_S3_ENDPOINT) {
    throw new Error('b2_not_configured');
  }

  const endpoint = new URL(env.B2_S3_ENDPOINT);

  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    (endpoint.pathname !== '/' && endpoint.pathname !== '')
  ) {
    throw new Error('b2_invalid_endpoint');
  }

  if (!/^[a-z0-9-]+$/.test(bucket) ||
      !/^[a-z0-9-]+$/.test(region) ||
      !/^[A-Za-z0-9]+$/.test(keyId)) {
    throw new Error('b2_invalid_configuration');
  }

  if (!/^[a-zA-Z0-9/_-]+\.(jpg|png|webp)$/.test(key)) {
    throw new Error('b2_invalid_object_key');
  }

  const encodedKey = key.split('/').map(awsEncode).join('/');
  const path = `/${awsEncode(bucket)}/${encodedKey}`;
  const url = new URL(endpoint.origin + path);

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const payload = body || new Uint8Array();
  const payloadHash = await sha256(payload);

  const headers = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate
  };

  if (mime) headers['content-type'] = mime;

  const signedNames = ['host', ...Object.keys(headers)].sort();
  const canonicalHeaders = signedNames.map(name => {
    const value = name === 'host' ? url.host : headers[name];
    return `${name}:${value.trim()}\n`;
  }).join('');

  const signedHeaders = signedNames.join(';');

  const canonicalRequest = [
    method,
    url.pathname,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join('\n');

  const scope = `${date}/${region}/s3/aws4_request`;

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    await sha256(encoder.encode(canonicalRequest))
  ].join('\n');

  const kDate = await hmac(
    encoder.encode(`AWS4${secret}`),
    encoder.encode(date)
  );
  const kRegion = await hmac(kDate, encoder.encode(region));
  const kService = await hmac(kRegion, encoder.encode('s3'));
  const kSigning = await hmac(kService, encoder.encode('aws4_request'));
  const signature = hex(
    await hmac(kSigning, encoder.encode(stringToSign))
  );

  headers.Authorization =
    `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(url, {
    method,
    headers,
    body: method === 'PUT' ? payload : undefined,
    signal: AbortSignal.timeout(15000)
  });
}
