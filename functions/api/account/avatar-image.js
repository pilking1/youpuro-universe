import { json } from '../_account.js';
import { b2Request } from './_b2.js';

const MIME_TYPES = Object.freeze({
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp'
});

export async function onRequestGet({ request, env }) {
  const db = env?.PARATI_DB;

  if (!db) {
    return json({ error: 'Servicio no disponible.' }, 503);
  }

  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    const version = url.searchParams.get('v');

    if (
      !id ||
      id.length > 128 ||
      !version ||
      !/^[a-f0-9-]{20,80}\.(jpg|png|webp)$/.test(version)
    ) {
      return new Response('No encontrado.', { status: 404 });
    }

    const row = await db.prepare(
      'SELECT avatar_url FROM yu_accounts WHERE id = ? LIMIT 1'
    ).bind(id).first();

    if (
      !row?.avatar_url ||
      !row.avatar_url.startsWith('b2:avatars/')
    ) {
      return new Response('No encontrado.', { status: 404 });
    }

    const key = row.avatar_url.slice(3);
    const storedVersion = key.split('/').pop();

    if (
      storedVersion !== version ||
      !/^avatars\/[a-f0-9]{24}\/[a-f0-9-]{20,80}\.(jpg|png|webp)$/.test(key)
    ) {
      return new Response('No encontrado.', { status: 404 });
    }

    const extension = version.split('.').pop();
    const mime = MIME_TYPES[extension];

    const result = await b2Request(env, 'GET', key);

    if (!result.ok) {
      return new Response('Imagen no disponible.', {
        status: result.status === 404 ? 404 : 502
      });
    }

    return new Response(result.body, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=600'
      }
    });

  } catch (error) {
    return new Response('No se pudo cargar la imagen.', {
      status: 502
    });
  }
}
