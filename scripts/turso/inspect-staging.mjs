// Inspección puntual de staging: solo SELECT sobre sqlite_master, ledger y conteos agregados.
// No lee filas de cuentas ni escribe, aplica migraciones o ejecuta smoke tests.
import { isMain, LEDGER, safeError, stagingClient } from './common.mjs';

const INTERACTION_TABLES = [
  'parati_views',
  'parati_reactions',
  'yu_text_visor_stars',
  'yu_video_visor_reactions',
  'yu_profile_stars'
];

export async function inspectStaging(client, { log = console.log } = {}) {
  const { rows: objects } = await client.execute(`
    SELECT type, name, tbl_name, sql
    FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'
      AND type IN ('table', 'index')
    ORDER BY type, name
  `);
  const tables = objects.filter(row => row.type === 'table');
  const ledgerExists = tables.some(row => row.name === LEDGER);
  const ledger = ledgerExists
    ? (await client.execute(`SELECT name, sha256 FROM ${LEDGER} ORDER BY name`)).rows
    : [];

  const counts = {};
  for (const table of INTERACTION_TABLES) {
    if (!tables.some(row => row.name === table)) {
      counts[table] = null;
      continue;
    }
    const result = await client.execute(`SELECT COUNT(*) AS count FROM ${table}`);
    counts[table] = Number(result.rows[0]?.count ?? 0);
  }
  const totalInteractions = Object.values(counts).reduce((sum, count) => sum + (count ?? 0), 0);

  log(`TABLES ${JSON.stringify(tables.map(row => row.name))}`);
  log(`LEDGER ${JSON.stringify(ledger)}`);
  log(`INTERACTION_COUNTS ${JSON.stringify(counts)}`);
  log(`INTERACTION_TOTAL ${totalInteractions}`);
  for (const row of objects) {
    if (row.type === 'table' || row.tbl_name.startsWith('yu_') || row.tbl_name.startsWith('parati_')) {
      log(`SCHEMA ${JSON.stringify({ type: row.type, name: row.name, table: row.tbl_name, sql: row.sql })}`);
    }
  }
  return { tables: tables.map(row => row.name), ledger, objects, counts, totalInteractions };
}

if (isMain(import.meta)) {
  try {
    await inspectStaging(await stagingClient());
  } catch (error) {
    console.error(`FALLO: ${safeError(error)}`);
    process.exitCode = 1;
  }
}
