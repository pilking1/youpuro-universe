// Bridge compatible con rutas históricas: PARATI_DB sigue siendo D1 para
// cuentas, historial, preferencias, posts y uploads. Solo las cinco tablas
// allowlisted de interacciones pueden llegar al proveedor seleccionado.
import { getReactionsDb, TURSO_TABLES } from './turso.js';

export { TURSO_TABLES };
export const interactionsDb = env => getReactionsDb(env);

export function interactionsFrozen(env) {
  return String(env?.INTERACTIONS_FROZEN || '').trim().toLowerCase() === 'true';
}

export const FROZEN_CODE = 'interactions_maintenance';
export const FROZEN_MESSAGE = 'Estamos haciendo mantenimiento. Las reacciones vuelven en unos minutos.';
