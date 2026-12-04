const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'tamtam.sqlite');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Schéma initial versionné dans src/schema.sql.
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

// Colonnes ajoutées après la première version du schéma (bases déjà créées).
const SESSION_COLUMNS = {
  router_status: 'TEXT',
  last_synced_at: 'TEXT',
};

function addMissingColumns(table, columns) {
  const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
}

addMissingColumns('sessions', SESSION_COLUMNS);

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
