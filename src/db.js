const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'tamtam.sqlite');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'operator',
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );

  CREATE TABLE IF NOT EXISTS zones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    ssid TEXT NOT NULL,
    location TEXT,
    router_host TEXT,
    router_port INTEGER NOT NULL DEFAULT 80,
    router_user TEXT,
    router_password TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );

  CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    zone_id INTEGER NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    price_fcfa INTEGER NOT NULL,
    duration_hours INTEGER NOT NULL,
    speed_mbps INTEGER,
    router_profile TEXT NOT NULL DEFAULT 'default',
    description TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
    zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL,
    price_fcfa INTEGER NOT NULL DEFAULT 0,
    phone TEXT,
    status TEXT NOT NULL DEFAULT 'unused',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    activated_at TEXT,
    expires_at TEXT
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
    zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL,
    client_ip TEXT,
    client_mac TEXT,
    started_at TEXT NOT NULL DEFAULT ${NOW},
    ended_at TEXT,
    data_used_mb REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active'
  );

  CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
  CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
`);

function seed() {
  const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (users === 0) {
    const email = (process.env.ADMIN_EMAIL || 'admin@tamtam.ci').trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || 'TamTam2026!';
    db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run('Administrateur', email, bcrypt.hashSync(password, 10), 'admin');
    console.log(`[seed] compte administrateur créé : ${email}`);
  }

  const zones = db.prepare('SELECT COUNT(*) AS n FROM zones').get().n;
  if (zones === 0) {
    const zone = db.prepare('INSERT INTO zones (name, ssid, location) VALUES (?, ?, ?)')
      .run('Hotspot Grand-Bassam', 'TamTam_GB', 'Grand-Bassam, Côte d’Ivoire');
    const insertPlan = db.prepare(
      'INSERT INTO plans (zone_id, name, price_fcfa, duration_hours, speed_mbps, description) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertPlan.run(zone.lastInsertRowid, 'Court séjour', 200, 24, 5, "Jusqu'à 5 Mbps • Navigation et messagerie");
    insertPlan.run(zone.lastInsertRowid, 'Meilleur rapport', 500, 72, 10, "Jusqu'à 10 Mbps • Streaming léger et visio");
    insertPlan.run(zone.lastInsertRowid, 'Usage intensif', 1000, 168, 20, '10 à 20 Mbps selon couverture • Streaming HD et téléchargements');
  }
}

seed();

module.exports = db;
