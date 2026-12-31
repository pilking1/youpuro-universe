import { isMain, own, requireMarker, safeError, stagingClient } from './common.mjs';

async function smoke(client) {
  const table = `_smoke_${Date.now()}`;
  const tx = await client.transaction('write');
  const check = (ok, step) => {
    if (!ok) throw Object.assign(new Error(step), { code: `comprobación ${step}` });
    console.log(`OK: ${step}`);
  };
  try {
    await tx.execute(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, v TEXT NOT NULL)`);
    const read = () => tx.execute(`SELECT v FROM ${table} WHERE id = 1`);
    await tx.execute({ sql: `INSERT INTO ${table} (id, v) VALUES (?, ?)`, args: [1, 'a'] });
    check((await read()).rows[0]?.v === 'a', 'escritura y lectura');
    await tx.execute({ sql: `UPDATE ${table} SET v = ? WHERE id = 1`, args: ['b'] });
    check((await read()).rows[0]?.v === 'b', 'actualización');
    await tx.execute(`DELETE FROM ${table} WHERE id = 1`);
    check((await read()).rows.length === 0, 'eliminación');
    await tx.rollback();
    const left = await client.execute({ sql: 'SELECT name FROM sqlite_master WHERE name = ?', args: [table] });
    check(left.rows.length === 0, 'rollback sin restos');
  } finally {
    tx.close();
  }
}

if (isMain(import.meta)) {
  try {
    if (!process.argv.includes('--write')) throw own('Esta prueba escribe: necesita autorización y --write.');
    const client = await stagingClient();
    await requireMarker(client);
    await smoke(client);
  }
  catch (error) { console.error(`FALLO: ${safeError(error)}`); process.exitCode = 1; }
}
