/**
 * Configuration de connexion aux routeurs MikroTik.
 *
 * Deux sources, dans cet ordre de priorité :
 *  1. la zone enregistrée en base (Zones → Modifier dans l'administration) ;
 *  2. les variables d'environnement MIKROTIK_* (voir .env.example), utiles pour
 *     tester un routeur réel sans enregistrer ses identifiants en base.
 *
 * Les variables sont lues à chaque appel : `index.js` charge `.env` avant le
 * démarrage, et une valeur modifiée est prise en compte sans redémarrage du
 * module. Aucun identifiant n'est stocké dans ce fichier.
 */
const { readString, readNumber, readPort } = require('./config');

/**
 * Analyse une adresse de routeur : accepte « 192.168.88.1 », « 192.168.88.1:80 »,
 * « http://routeur.local » ou une URL complète « https://host:443/rest ».
 */
function parseHost(raw) {
  const value = String(raw || '').trim();
  if (!value) return { host: '', port: null, protocol: null };

  const match = value.match(/^(?:([a-z][a-z0-9+.-]*):\/\/)?([^/]+)(?:\/.*)?$/i);
  if (!match) return { host: value, port: null, protocol: null };

  const [, scheme, authority] = match;
  const [host, port] = authority.split(':');
  const parsedPort = Number(port);
  return {
    host: host.trim(),
    port: Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : null,
    protocol: scheme ? scheme.toLowerCase() : null,
  };
}

/** Configuration issue des variables d'environnement (valeurs par défaut). */
function envSettings() {
  const parsed = parseHost(readString('MIKROTIK_HOST'));
  const protocol = (readString('MIKROTIK_PROTOCOL') || parsed.protocol || 'http').toLowerCase() === 'https'
    ? 'https'
    : 'http';

  return {
    protocol,
    host: parsed.host,
    port: readPort('MIKROTIK_PORT', parsed.port || (protocol === 'https' ? 443 : 80)),
    user: readString('MIKROTIK_USER'),
    // Le mot de passe n'est pas nettoyé : un espace peut être significatif.
    password: process.env.MIKROTIK_PASSWORD || '',
    timeoutMs: readNumber('MIKROTIK_TIMEOUT_MS', 6000),
  };
}

/** Paramètres effectifs : la zone l'emporte, sinon la configuration .env. */
function routerSettings(zone = {}) {
  const defaults = envSettings();
  const zoneHost = zone && zone.router_host ? String(zone.router_host).trim() : '';
  if (!zoneHost) return defaults;

  const parsed = parseHost(zoneHost);
  return {
    protocol: defaults.protocol,
    host: parsed.host,
    port: Number(zone.router_port) || parsed.port || defaults.port,
    user: (zone && zone.router_user) || defaults.user,
    password: (zone && zone.router_password) || defaults.password,
    timeoutMs: defaults.timeoutMs,
  };
}

/** Vrai dès qu'un routeur (zone ou .env) est renseigné. */
function isConfigured(zone) {
  return Boolean(routerSettings(zone).host);
}

/** Variables MIKROTIK_* manquantes pour une connexion complète. */
function missingSettings(zone) {
  const settings = routerSettings(zone);
  const missing = [];
  if (!settings.host) missing.push('MIKROTIK_HOST');
  if (!settings.user) missing.push('MIKROTIK_USER');
  if (!settings.password) missing.push('MIKROTIK_PASSWORD');
  return missing;
}

/** Informations de connexion sans le mot de passe (journaux, diagnostic). */
function connectionInfo(zone) {
  const settings = routerSettings(zone);
  return {
    configured: Boolean(settings.host),
    protocol: settings.protocol,
    host: settings.host,
    port: settings.port,
    user: settings.user || null,
    missing: missingSettings(zone),
  };
}

module.exports = {
  parseHost,
  envSettings,
  routerSettings,
  isConfigured,
  missingSettings,
  connectionInfo,
};
