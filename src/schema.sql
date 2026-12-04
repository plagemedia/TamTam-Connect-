-- Schéma initial de la plateforme Tam-Tam Connect (SQLite).
-- Comptes du portail, zones Wi-Fi, forfaits, tickets et sessions clients.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- Personnel du portail : administrateurs et opérateurs.
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'operator' CHECK (role IN ('admin', 'operator')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Zones hotspot et paramètres de connexion au routeur MikroTik.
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Forfaits vendus sur le portail captif.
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Tickets prépayés : un ticket activé devient une session client.
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL,
  price_fcfa INTEGER NOT NULL DEFAULT 0,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'unused'
    CHECK (status IN ('unused', 'active', 'expired', 'revoked')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  activated_at TEXT,
  expires_at TEXT
);

-- Sessions utilisateurs : suivi local et statut synchronisé avec le routeur.
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
  zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL,
  client_ip TEXT,
  client_mac TEXT,
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ended_at TEXT,
  data_used_mb REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  router_status TEXT,
  last_synced_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_zone ON tickets(zone_id);
CREATE INDEX IF NOT EXISTS idx_plans_zone ON plans(zone_id);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_sessions_ticket ON sessions(ticket_id);
CREATE INDEX IF NOT EXISTS idx_sessions_zone ON sessions(zone_id);

PRAGMA user_version = 1;
