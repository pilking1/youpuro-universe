#!/usr/bin/env node
// Copia vistas, estrellas, likes y guardados desde exportaciones de D1 a Turso.
// Sin --aplicar no se conecta a ninguna parte: solo lee y cuenta.
//
//   node scripts/migrar-interacciones.mjs export/*.sql
//   TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... node scripts/migrar-interacciones.mjs export/*.sql --aplicar
//
// --reanudar  permite continuar una copia interrumpida (destino no vacío).
//             Nunca usarlo después de haber activado Turso: recuperaría reacciones borradas.

import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const TABLES = {
  parati_reactions: ['image_id', 'reaction', 'visitor_hash', 'created_at'],
  parati_views: ['id', 'event_id', 'content_type', 'image_id', 'visitor_hash', 'created_at'],
  yu_text_visor_stars: ['post_id', 'visitor_hash', 'created_at'],
  yu_profile_stars: ['post_id', 'user_id'],
  yu_video_visor_reactions: ['post_id', 'visitor_hash', 'reaction', 'created_at']
};

export const SCHEMA = readFileSync(new URL('../migrations/turso/0001_interacciones.sql', import.meta.url), 'utf8');

export function loadExports(sqlTexts) {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  for (const sql of sqlTexts) db.exec(sql);
  const data = {};
  for (const [table, columns] of Object.entries(TABLES)) {
    data[table] = db.prepare(`SELECT ${columns.join(', ')} FROM ${table}`).all().map(row => columns.map(c => row[c]));
  }
  db.close();
  return data;
}

const key = values => JSON.stringify(values.map(v => (typeof v === 'bigint' ? Number(v) : v)));

export async function migrate(client, data, { resume = false, chunk = 100 } = {}) {
  await client.executeMultiple(SCHEMA);
  if (!resume) {
    for (const table of Object.keys(TABLES)) {
      const { rows } = await client.execute(`SELECT COUNT(*) AS n FROM ${table}`);
      if (Number(rows[0].n) > 0) throw new Error(`El destino ya tiene filas en ${table}. No se copió nada.`);
    }
  }
  const report = {};
  for (const [table, columns] of Object.entries(TABLES)) {
    const rows = data[table];
    const sql = `INSERT OR IGNORE INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
    for (let i = 0; i < rows.length; i += chunk) {
      await client.batch(rows.slice(i, i + chunk).map(args => ({ sql, args })), 'write');
    }
    // Verificación fila a fila, no solo por total.
    const copied = await client.execute(`SELECT ${columns.join(', ')} FROM ${table}`);
    const target = new Set(copied.rows.map(row => key(columns.map(c => row[c]))));
    const missing = rows.filter(row => !target.has(key(row))).length;
    const extra = copied.rows.length - (rows.length - missing);
    report[table] = { origen: rows.length, destino: copied.rows.length, faltan: missing, sobran: extra, ok: !missing && !extra };
  }
  return report;
}

async function main(argv) {
  const files = argv.filter(a => !a.startsWith('--'));
  if (!files.length) throw new Error('Indica los archivos .sql exportados de D1.');
  const data = loadExports(files.map(f => readFileSync(f, 'utf8')));
  console.table(Object.fromEntries(Object.entries(data).map(([t, r]) => [t, { filas: r.length }])));
  if (!argv.includes('--aplicar')) return console.log('Simulación: no se escribió nada.');
  const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: authToken } = process.env;
  if (!url || !authToken) throw new Error('Faltan TURSO_DATABASE_URL y TURSO_AUTH_TOKEN.');
  const { createClient } = await import('@libsql/client');
  const client = createClient({ url, authToken });
  console.log('Destino:', new URL(url).host);
  const report = await migrate(client, data, { resume: argv.includes('--reanudar') });
  console.table(report);
  if (Object.values(report).some(r => !r.ok)) throw new Error('La verificación falló. No actives Turso.');
  console.log('Copia verificada.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
