/**
 * Chargement et validation des variables d'environnement.
 *
 * Les valeurs sont lues à l'appel (jamais figées à l'import) : `index.js`
 * charge le fichier `.env` avant de démarrer le serveur, et les modules
 * peuvent être requis dans n'importe quel ordre.
 *
 * Node >= 22 expose `process.loadEnvFile`, ce qui évite une dépendance dotenv.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ENV_FILE = process.env.ENV_FILE || path.join(ROOT, '.env');

/** Charge le fichier `.env` s'il existe. Retourne true quand il a été lu. */
function loadEnvFile(file = ENV_FILE) {
  if (!fs.existsSync(file)) return false;
  if (typeof process.loadEnvFile !== 'function') {
    throw new Error('process.loadEnvFile indisponible : Node.js 22 ou plus est requis.');
  }
  process.loadEnvFile(file);
  return true;
}

/** Lit une variable texte, sans espaces superflus, avec valeur par défaut. */
function readString(name, fallback = '') {
  const value = process.env[name];
  if (value === undefined || value === null) return fallback;
  return String(value).trim();
}

/** Lit un nombre strictement positif, sinon retourne la valeur par défaut. */
function readNumber(name, fallback) {
  const value = Number(readString(name));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Lit un port TCP valide, sinon retourne la valeur par défaut. */
function readPort(name, fallback) {
  const port = readNumber(name, fallback);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : fallback;
}

/** Configuration générale de l'application. */
function appConfig() {
  return {
    port: readPort('PORT', 3000),
    nodeEnv: readString('NODE_ENV', 'development'),
    dbPath: readString('DB_PATH', path.join(ROOT, 'data', 'tamtam.sqlite')),
    session: {
      name: readString('SESSION_COOKIE_NAME', 'tamtam.sid'),
      secret: readString('SESSION_SECRET'),
      maxAgeMs: readNumber('SESSION_MAX_AGE_MS', 12 * 60 * 60 * 1000),
    },
  };
}

/**
 * Vérifie les variables indispensables au démarrage et lève une erreur
 * explicite : un message clair vaut mieux qu'un plantage silencieux.
 */
function assertConfig(config = appConfig()) {
  if (!config.session.secret) {
    if (config.nodeEnv === 'production') {
      throw new Error(
        "SESSION_SECRET est requis en production. Renseignez-le dans .env (voir .env.example) ou dans les secrets de l'environnement."
      );
    }
    console.warn(
      "[config] SESSION_SECRET absent : secret de développement utilisé. Renseignez SESSION_SECRET dans .env pour des sessions stables et sûres."
    );
  } else if (config.session.secret.length < 16) {
    throw new Error('SESSION_SECRET doit contenir au moins 16 caractères.');
  }
  return config;
}

module.exports = {
  ROOT,
  ENV_FILE,
  loadEnvFile,
  appConfig,
  assertConfig,
  readString,
  readNumber,
  readPort,
};
