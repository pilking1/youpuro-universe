import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { b2Request } from '../functions/api/account/_b2.js';

// Credenciales públicas de ejemplo de la documentación de AWS.
const ID = 'AKIAIOSFODNN7EXAMPLE';
const SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
const sha = v => createHash('sha256').update(v).digest('hex');
const mac = (k, v) => createHmac('sha256', k).update(v).digest();

const env = {
  B2_KEY_ID: ID, B2_APPLICATION_KEY: SECRET, B2_BUCKET_NAME: 'youpuro-avatars',
  B2_REGION: 'us-east-005', B2_S3_ENDPOINT: 'https://s3.us-east-005.backblazeb2.com'
};

// Firmas obtenidas con curl 8.5.0 (--aws-sigv4), una implementación ajena a este código.
const CASES = [
  { method: 'PUT', body: new TextEncoder().encode('avatar-test'), mime: 'image/png',
    signed: 'content-type;host;x-amz-content-sha256;x-amz-date',
    signature: '839e75b95c9b5c72f43e41a1b166e9be42a26496baaec0ae048a7031f9e29d3a' },
  { method: 'GET', signed: 'host;x-amz-content-sha256;x-amz-date',
    signature: 'acebf38eaae22121795a67b390c6477fca973c5649fc5573265d0503e872d6ea' },
  { method: 'DELETE', signed: 'host;x-amz-content-sha256;x-amz-date',
    signature: 'd0a3e7c080cfdc69f8ecaab524dfc275dfd848f1647b96557ac478620ce0e6ca' }
];

for (const c of CASES) {
  test(`${c.method}: la firma coincide con la de curl`, async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2013-05-24T00:00:00Z') });
    let auth;
    let sent;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      auth = init.headers.Authorization;
      sent = init;
      return new Response();
    });
    await b2Request(env, c.method, 'avatars/abc/x.png', c.body, c.mime);

    if (c.method === 'DELETE') {
      assert.equal(sent.body, undefined);
      assert.equal(sent.headers['content-type'], undefined);
      assert.equal(sent.headers['x-amz-content-sha256'],
        'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    }

    assert.equal(auth,
      `AWS4-HMAC-SHA256 Credential=${ID}/20130524/us-east-005/s3/aws4_request, ` +
      `SignedHeaders=${c.signed}, Signature=${c.signature}`);
  });
}

// Comprueba el formato del canonical request (incluida la línea en blanco) con los
// vectores publicados por AWS. No ejecuta b2Request, que no admite Range ni Date.
test('vectores oficiales de AWS S3: GET y PUT', () => {
  const empty = sha('');
  const body = sha('Welcome to Amazon S3.');
  const sign = canonical => {
    const key = ['20130524', 'us-east-1', 's3', 'aws4_request'].reduce(mac, `AWS4${SECRET}`);
    return mac(key, `AWS4-HMAC-SHA256\n20130524T000000Z\n20130524/us-east-1/s3/aws4_request\n${sha(canonical)}`).toString('hex');
  };
  assert.equal(sign(
    `GET\n/test.txt\n\nhost:examplebucket.s3.amazonaws.com\nrange:bytes=0-9\nx-amz-content-sha256:${empty}\nx-amz-date:20130524T000000Z\n\nhost;range;x-amz-content-sha256;x-amz-date\n${empty}`
  ), 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  assert.equal(sign(
    `PUT\n/test%24file.text\n\ndate:Fri, 24 May 2013 00:00:00 GMT\nhost:examplebucket.s3.amazonaws.com\nx-amz-content-sha256:${body}\nx-amz-date:20130524T000000Z\nx-amz-storage-class:REDUCED_REDUNDANCY\n\ndate;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class\n${body}`
  ), '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd');
});
