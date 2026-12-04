/**
 * Tests unitaires du middleware de rôles (src/auth.js).
 *
 * Vérifie qu'une route d'administration refuse les visiteurs anonymes et les
 * comptes non autorisés, et que resolveActor recharge le rôle réel depuis la
 * base. Une base SQLite temporaire isole le test des données de l'application.
 */
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dbPath = path.join(os.tmpdir(), `tamtam-auth-${process.pid}.sqlite`);
process.env.DB_PATH = dbPath;

const db = require('../src/db');
const auth = require('../src/auth');

after(() => {
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(dbPath + suffix); } catch { /* fichier déjà supprimé */ }
  }
});

/** Exécute un middleware avec un acteur donné et capture sa réponse. */
function invoke(middleware, actor) {
  const req = { actor };
  let statusCode = null;
  let body = null;
  let nextCalled = false;

  const res = {
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; return this; },
  };

  middleware(req, res, () => { nextCalled = true; });
  return { statusCode, body, nextCalled };
}

function createUser(role) {
  const email = `${role}-${Date.now()}-${Math.random().toString(36).slice(2)}@test.local`;
  const info = db.prepare(
    "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, 'test', ?)"
  ).run(`Test ${role}`, email, role);
  return db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(info.lastInsertRowid);
}

const endUser = { kind: 'end_user', role: 'end_user', user: null };
const operator = { kind: 'staff', role: 'operator', user: { id: 2, role: 'operator' } };
const admin = { kind: 'staff', role: 'admin', user: { id: 1, role: 'admin' } };

test('requireAuth refuse un visiteur anonyme', () => {
  const result = invoke(auth.requireAuth, endUser);
  assert.equal(result.statusCode, 401);
  assert.equal(result.nextCalled, false);
  assert.deepEqual(result.body, { error: 'unauthorized' });
});

test('requireAuth laisse passer un opérateur connecté', () => {
  const result = invoke(auth.requireAuth, operator);
  assert.equal(result.statusCode, null);
  assert.equal(result.nextCalled, true);
});

test('requireAdmin refuse un opérateur', () => {
  const result = invoke(auth.requireAdmin, operator);
  assert.equal(result.statusCode, 403);
  assert.equal(result.nextCalled, false);
  assert.deepEqual(result.body, { error: 'forbidden' });
});

test('requireAdmin refuse un visiteur anonyme', () => {
  const result = invoke(auth.requireAdmin, endUser);
  assert.equal(result.statusCode, 401);
  assert.equal(result.nextCalled, false);
});

test('requireAdmin laisse passer un administrateur', () => {
  const result = invoke(auth.requireAdmin, admin);
  assert.equal(result.statusCode, null);
  assert.equal(result.nextCalled, true);
});

test('requireStaff autorise les deux rôles du personnel', () => {
  assert.equal(invoke(auth.requireStaff, admin).nextCalled, true);
  assert.equal(invoke(auth.requireStaff, operator).nextCalled, true);
  assert.equal(invoke(auth.requireStaff, endUser).statusCode, 401);
});

test('requireOperator est réservé aux opérateurs', () => {
  assert.equal(invoke(auth.requireOperator, operator).nextCalled, true);
  assert.equal(invoke(auth.requireOperator, admin).statusCode, 403);
  assert.equal(invoke(auth.requireOperator, endUser).statusCode, 401);
});

test('resolveActor recharge le rôle réel depuis la base', () => {
  const account = createUser('admin');
  const req = { session: { user: { id: account.id, role: 'operator' } } };
  let resolved = false;

  auth.resolveActor(req, {}, () => { resolved = true; });

  assert.equal(resolved, true);
  assert.equal(req.actor.kind, 'staff');
  assert.equal(req.actor.role, 'admin');
  assert.equal(req.session.user.role, 'admin');
});

test('resolveActor purge une session dont le compte a disparu', () => {
  const req = { session: { user: { id: 999999 } } };
  auth.resolveActor(req, {}, () => {});

  assert.equal(req.actor.kind, 'end_user');
  assert.equal(req.actor.user, null);
  assert.equal(req.session, null);
});

test('une session opérateur est bloquée sur une route admin', () => {
  const account = createUser('operator');
  const req = { session: { user: { id: account.id } } };

  auth.resolveActor(req, {}, () => {});
  assert.equal(req.actor.role, 'operator');

  const result = invoke(auth.requireAdmin, req.actor);
  assert.equal(result.statusCode, 403);
  assert.equal(result.nextCalled, false);
});
