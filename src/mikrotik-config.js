/**
 * Configuration de connexion aux routeurs MikroTik.
 *
 * Deux sources, dans cet ordre de priorité :
 *  1. la zone enregistrée en base (Zones → Modifier dans l'administration) ;
 *  2. les variables d'environnement MIKROTIK_* (voir .env.example), utiles pour
 *     tester un routeur réel sans enregistrer ses identifiants en base.
 *
 * Aucun identifiant n'est stocké dans ce fichier.
 */
const DEFAULTS = {
  host: process.env.MIKROTIK_HOST || '',
  port: Number(process.env.MIKROTIK_PORT) || 80,
  protocol: process.env.MIKROTIK_PROTOCOL === 'https' ? 'https' : 'http',
  user: process.env.MIKROTIK_USER || '',
  password: process.env.MIKROTIK_PASSWORD || '',
  timeoutMs: Number(process.env.MIKROTIK_TIMEOUT_MS) || 6000,
};

function routerSettings(zone = {}) {
  const zoneHost = zone && zone.router_host;
  return {
    protocol: DEFAULTS.protocol,
    host: zoneHost || DEFAULTS.host,
    port: zoneHost ? Number(zone.router_port) || DEFAULTS.port : DEFAULTS.port,
    user: (zone && zone.router_user) || DEFAULTS.user,
    password: (zone && zone.router_password) || DEFAULTS.password,
    timeoutMs: DEFAULTS.timeoutMs,
  };
}

function isConfigured(zone) {
  return Boolean(routerSettings(zone).host);
}

module.exports = { DEFAULTS, routerSettings, isConfigured };
