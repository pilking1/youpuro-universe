import test from 'node:test';
import assert from 'node:assert/strict';
import { manageable, canBanRole, maxBanDays, canBanPermanently } from '../functions/api/admin.js';

test('owner can grant or revoke admin and moderator roles, never owner role',()=>{
  assert.equal(manageable('owner','admin'),true);
  assert.equal(manageable('owner','moderator'),true);
  assert.equal(manageable('owner','owner'),false);
  assert.equal(manageable('owner','user'),false);
});

test('admin can only grant or revoke moderator role',()=>{
  assert.equal(manageable('admin','moderator'),true);
  assert.equal(manageable('admin','admin'),false);
  assert.equal(manageable('admin','owner'),false);
  assert.equal(manageable('moderator','moderator'),false);
});

test('moderators can suspend only normal users',()=>{
  assert.equal(canBanRole('moderator','user'),true);
  assert.equal(canBanRole('moderator','moderator'),false);
  assert.equal(canBanRole('moderator','admin'),false);
  assert.equal(canBanRole('moderator','owner'),false);
});

test('admins can suspend users and moderators, but not admins or owner',()=>{
  assert.equal(canBanRole('admin','user'),true);
  assert.equal(canBanRole('admin','moderator'),true);
  assert.equal(canBanRole('admin','admin'),false);
  assert.equal(canBanRole('admin','owner'),false);
});

test('owner can suspend any role except owner',()=>{
  assert.equal(canBanRole('owner','user'),true);
  assert.equal(canBanRole('owner','moderator'),true);
  assert.equal(canBanRole('owner','admin'),true);
  assert.equal(canBanRole('owner','owner'),false);
});

test('moderators are limited to seven days; admin and owner to one year',()=>{
  assert.equal(maxBanDays('moderator'),7);
  assert.equal(maxBanDays('admin'),365);
  assert.equal(maxBanDays('owner'),365);
  assert.equal(maxBanDays('user'),0);
});

test('only owner and admins can impose permanent suspensions',()=>{
  assert.equal(canBanPermanently('owner'),true);
  assert.equal(canBanPermanently('admin'),true);
  assert.equal(canBanPermanently('moderator'),false);
  assert.equal(canBanPermanently('user'),false);
});
