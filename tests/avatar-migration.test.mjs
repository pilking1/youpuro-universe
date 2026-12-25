import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

test('0009 se aplica sobre las migraciones reales sin romper la protección del owner', () => {
  const dir = new URL('../migrations/', import.meta.url);
  const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  const apply = f => db.exec(readFileSync(new URL(f, dir), 'utf8'));
  files.filter(f => f < '0009').forEach(apply);
  const add = db.prepare('INSERT INTO yu_accounts(id,username,password_hash,recovery_hash,created_at,username_normalized) VALUES(?,?,?,?,1,?)');
  add.run('o', 'DuenoPrueba', 'h-o', 'r', 'duenoprueba');
  add.run('u', 'UsuarioPrueba', 'h-u', 'r', 'usuarioprueba');
  db.exec("INSERT INTO yu_account_roles(user_id,role,granted_by,created_at) VALUES('o','owner',NULL,1)");

  files.filter(f => f >= '0009').forEach(apply);
  for (const id of ['o', 'u']) {
    db.prepare('UPDATE yu_accounts SET avatar_url=? WHERE id=?').run('https://example.invalid/a.png', id);
  }
  assert.equal(db.prepare("SELECT password_hash FROM yu_accounts WHERE id='o'").get().password_hash, 'h-o');
  assert.throws(() => db.exec("DELETE FROM yu_accounts WHERE id='o'"), /owner_protected/);
  assert.throws(() => db.exec("UPDATE yu_accounts SET username='Otro' WHERE id='o'"), /owner_protected/);
});
