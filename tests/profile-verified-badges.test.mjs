import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('profile UI renders author badges for posts and comments from account verification metadata', () => {
  const source = fs.readFileSync(new URL('../js/profile.js', import.meta.url), 'utf8');
  assert.match(source, /function verificationBadge\(username, verified/);
  assert.match(source, /verificationBadge\(profile\.username, !!profile\.verified/);
  assert.match(source, /verificationBadge\(item\.username, !!item\.verified/);
  assert.match(source, /role === "owner"/);
  assert.match(source, /isCharacter/);
});

test('comment API includes role and character verification metadata in one query', () => {
  const source = fs.readFileSync(new URL('../functions/api/account/profile-social.js', import.meta.url), 'utf8');
  assert.match(source, /COALESCE\(r\.role, 'user'\) AS role/);
  assert.match(source, /AS is_character/);
  assert.match(source, /verified: c\.role === "owner" \|\| !!c\.is_character/);
});

test('server-rendered profile posts use account metadata for verification', () => {
  const source = fs.readFileSync(new URL('../functions/perfil/[usuario].js', import.meta.url), 'utf8');
  assert.match(source, /const verified = account\.role === 'owner' \|\| !!account\.is_character/);
  assert.match(source, /@\$\{esc\(account\.username\)\}\$\{verified \? verifiedBadge : ""\}/);
});
