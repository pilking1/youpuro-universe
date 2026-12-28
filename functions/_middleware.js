// Middleware global de indexación.
//
// Garantiza una cabecera X-Robots-Tag coherente en todas las respuestas
// HTML del sitio (estáticas y generadas por Functions), para que ningún
// bot dependa de encontrar la meta etiqueta correcta en cada página:
//   - Páginas públicas: index, follow.
//   - Zonas privadas (/admin, cuenta suspendida, 404): noindex, nofollow.
// Las respuestas de API y assets no se tocan. Si una Function ya fijó su
// propia política (p. ej. el 404 de una cuenta suspendida), se respeta.

import { robotsForPath } from './_lib/seo.js';
import { attachTursoDatabase, TursoConfigurationError } from './_lib/turso.js';

function databaseConfigurationError(error) {
  const missingTurso = error instanceof TursoConfigurationError;
  return new Response(JSON.stringify({
    ok: false,
    error: missingTurso ? 'turso_config_missing' : 'database_config_error',
    message: missingTurso
      ? 'Turso está seleccionado, pero faltan sus credenciales de staging.'
      : 'No se pudo configurar el proveedor de base de datos.'
  }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

export async function onRequest(context) {
  const { request, next } = context;
  // D1 sigue siendo el proveedor predeterminado. Turso solo puede reemplazarlo
  // cuando el entorno lo selecciona explícitamente con DB_PROVIDER=turso.
  try {
    attachTursoDatabase(context.env);
  } catch (error) {
    console.error(`[db] configuración inválida: ${error?.code || error?.name || 'Error'}`);
    return databaseConfigurationError(error);
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return next();

  const response = await next();
  const pathname = new URL(request.url).pathname;
  const policy = robotsForPath(pathname);
  if (!policy) return response;

  const type = response.headers.get('Content-Type') || '';
  if (!type.includes('text/html') && !type.includes('application/xhtml+xml')) return response;
  if (response.headers.has('X-Robots-Tag')) return response;

  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', policy);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
