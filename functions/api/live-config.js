// GET /api/live-config  ->  { "live": false }
// El cliente consulta esto una vez al cargar. Con LIVE_ENABLED ausente o distinto de "true"
// el sistema anterior (sondeo cada 8 s) sigue funcionando exactamente igual.
import { isLiveEnabled } from '../_lib/views.js';

export async function onRequestGet({ env }) {
  return new Response(JSON.stringify({ live: isLiveEnabled(env) }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
