// Proveedor de vistas, estrellas, likes y guardados.
//
// PARATI_DB sigue siendo D1 para todo lo demás. Las tablas de interacciones
// viven en UNA sola base a la vez (nunca hay escritura doble):
//   INTERACTIONS_PROVIDER=d1 (por defecto) -> PARATI_DB
//   INTERACTIONS_PROVIDER=turso            -> Turso (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN)
// INTERACTIONS_FROZEN=true detiene las escrituras mientras se copian los datos.
//
// Si Turso está seleccionado y mal configurado, fallan solo las operaciones de
// interacciones: no se vuelve a D1 en silencio ni se cae el resto del sitio.

import { createTursoD1Adapter, TursoConfigurationError } from './turso.js';

const adapters = new WeakMap();

export function interactionsDb(env) {
  const provider = String(env?.INTERACTIONS_PROVIDER || 'd1').trim().toLowerCase();
  if (provider === 'd1') return env?.PARATI_DB;
  if (provider !== 'turso') throw new TursoConfigurationError('INTERACTIONS_PROVIDER debe ser d1 o turso.');
  // INTERACTIONS_DB permite inyectar una base en las pruebas.
  if (env.INTERACTIONS_DB) return env.INTERACTIONS_DB;
  let adapter = adapters.get(env);
  if (!adapter) {
    if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) throw new TursoConfigurationError();
    adapter = createTursoD1Adapter({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN });
    adapters.set(env, adapter);
  }
  return adapter;
}

export function interactionsFrozen(env) {
  return String(env?.INTERACTIONS_FROZEN || '').trim().toLowerCase() === 'true';
}

export const FROZEN_CODE = 'interactions_maintenance';
export const FROZEN_MESSAGE = 'Estamos haciendo mantenimiento. Las reacciones vuelven en unos minutos.';
