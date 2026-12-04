#!/usr/bin/env node
/**
 * Point d'entrée de la plateforme Tam-Tam Connect.
 *
 * 1. Charge `.env` (s'il existe) avant tout autre module, car `src/db.js` et
 *    `src/mikrotik-config.js` lisent leurs variables au chargement.
 * 2. Valide la configuration indispensable (port, secret de session, base).
 * 3. Démarre le serveur HTTP puis vérifie, sans bloquer le démarrage, la
 *    connexion au routeur MikroTik défini par MIKROTIK_* dans `.env`.
 */
const { loadEnvFile, appConfig, assertConfig } = require('./src/config');

const envLoaded = loadEnvFile();
// Requis après le chargement de `.env` : la configuration MikroTik lit les
// variables MIKROTIK_* au moment de la connexion, jamais avant.
const routerConfig = require('./src/mikrotik-config');
const config = assertConfig(appConfig());

if (envLoaded) console.log('[config] variables chargées depuis .env');
if (!process.env.ADMIN_PASSWORD) {
  console.warn('[config] ADMIN_PASSWORD absent : le mot de passe par défaut sera utilisé à la création du compte administrateur.');
}

// Une configuration partielle (hôte sans identifiants, par exemple) est
// signalée avant toute tentative de connexion : le routeur n'est jamais
// contacté avec des identifiants incomplets.
const routerEnv = routerConfig.connectionInfo();
if (routerEnv.configured && routerEnv.missing.length) {
  console.warn(`[mikrotik] configuration incomplète : ${routerEnv.missing.join(', ')} absent(s) — connexion au routeur refusée.`);
}

const app = require('./app');
const mikrotik = require('./src/mikrotik');

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`Tam-Tam Connect — plateforme disponible sur http://0.0.0.0:${config.port}`);
  verifyRouter();
});

/** Vérifie la configuration routeur une seule fois, après l'ouverture du port. */
async function verifyRouter() {
  const result = await mikrotik.verifyConnection();
  if (result.ok) {
    console.log(`[mikrotik] connecté à ${result.host}:${result.port} (RouterOS ${result.version || 'version inconnue'})`);
  } else if (!result.configured) {
    console.log(`[mikrotik] aucun routeur par défaut — ${result.error}`);
  } else {
    console.warn(`[mikrotik] connexion impossible (${result.host}:${result.port}) — ${result.error}`);
  }
}

// Arrêt propre : libère le port avant que `node --watch` ne relance le serveur.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
