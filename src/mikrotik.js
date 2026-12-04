/**
 * Client minimal pour l'API REST de RouterOS 7 (/rest).
 * Le service "www" (HTTP) doit être activé sur le routeur.
 *
 * Ce module est le point d'entrée unique pour piloter une session hotspot :
 * autorisation, déconnexion, suppression et récupération du statut.
 *
 * Les paramètres de connexion viennent de la zone puis, à défaut, de la
 * configuration MIKROTIK_* (voir src/mikrotik-config.js et .env.example).
 */
const routerConfig = require('./mikrotik-config');

function endpoint(settings) {
  return `${settings.protocol}://${settings.host}:${settings.port}/rest`;
}

async function request(zone, method, path, body) {
  const settings = routerConfig.routerSettings(zone);
  if (!settings.host) {
    return { ok: false, configured: false, error: 'Aucun routeur configuré pour cette zone (MIKROTIK_HOST ou zone).' };
  }
  if (!settings.user || !settings.password) {
    const missing = routerConfig.missingSettings(zone);
    return { ok: false, configured: false, error: `Identifiants routeur manquants : ${missing.join(', ')}.` };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
  const credentials = Buffer.from(`${settings.user}:${settings.password}`).toString('base64');

  try {
    const response = await fetch(endpoint(settings) + path, {
      method,
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Basic ${credentials}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = text; }
    }
    if (!response.ok) {
      const detail = data && (data.detail || data.error || data.message);
      return { ok: false, configured: true, status: response.status, error: detail || `HTTP ${response.status}` };
    }
    return { ok: true, configured: true, data };
  } catch (error) {
    const message = error.name === 'AbortError' ? 'Délai dépassé (routeur injoignable).' : error.message;
    return { ok: false, configured: true, error: message };
  } finally {
    clearTimeout(timer);
  }
}

async function ping(zone) {
  const result = await request(zone, 'GET', '/system/resource');
  if (!result.ok) return result;
  const info = result.data || {};
  return { ok: true, configured: true, board: info['board-name'], version: info.version, uptime: info.uptime };
}

/**
 * Initialise le client avec la configuration `.env` (ou celle de la zone) et
 * vérifie la connexion réelle au routeur. Appelé au démarrage par `index.js`
 * sans bloquer l'ouverture du port, et par la route de test d'une zone.
 */
async function verifyConnection(zone) {
  const info = routerConfig.connectionInfo(zone);
  if (!info.configured) {
    return { ok: false, configured: false, ...info, error: 'Aucun routeur par défaut : MIKROTIK_HOST est vide.' };
  }
  if (info.missing.length) {
    return {
      ok: false,
      configured: false,
      ...info,
      error: `Identifiants routeur manquants : ${info.missing.join(', ')}.`,
    };
  }

  const result = await ping(zone);
  return { ...result, host: info.host, port: info.port, protocol: info.protocol };
}

/** Normalise une entrée `/ip/hotspot/active` en statut de session lisible. */
function normalizeActive(entry) {
  const bytesIn = Number(entry['bytes-in']) || 0;
  const bytesOut = Number(entry['bytes-out']) || 0;
  return {
    id: entry['.id'],
    user: entry.user,
    address: entry.address,
    mac: entry['mac-address'],
    profile: entry.profile,
    uptime: entry.uptime,
    idle_time: entry['idle-time'],
    bytes_in: bytesIn,
    bytes_out: bytesOut,
    data_used_mb: Math.round(((bytesIn + bytesOut) / 1048576) * 100) / 100,
  };
}

async function createHotspotUser(zone, { code, profile }) {
  return request(zone, 'PUT', '/ip/hotspot/user', {
    name: code,
    password: code,
    profile: profile || 'default',
  });
}

async function removeHotspotUser(zone, code) {
  const found = await request(zone, 'GET', `/ip/hotspot/user?name=${encodeURIComponent(code)}`);
  if (!found.ok) return found;
  const entry = Array.isArray(found.data) ? found.data[0] : null;
  if (!entry) return { ok: true, configured: true, skipped: true };
  return request(zone, 'POST', '/ip/hotspot/user/remove', { '.id': entry['.id'] });
}

async function disconnectUser(zone, code) {
  const found = await request(zone, 'GET', `/ip/hotspot/active?user=${encodeURIComponent(code)}`);
  if (!found.ok) return found;
  const entry = Array.isArray(found.data) ? found.data[0] : null;
  if (!entry) return { ok: true, configured: true, skipped: true };
  return request(zone, 'POST', '/ip/hotspot/active/remove', { '.id': entry['.id'] });
}

/** Coupe une session active du routeur à partir de son identifiant `.id`. */
async function disconnectActive(zone, id) {
  if (!id) {
    return { ok: false, configured: routerConfig.isConfigured(zone), error: 'Session routeur manquante.' };
  }
  return request(zone, 'POST', '/ip/hotspot/active/remove', { '.id': id });
}

/** Statut live d'une session : en ligne, adresse, MAC, temps de connexion, volume. */
async function getSessionStatus(zone, code) {
  if (!code) {
    return { ok: false, configured: routerConfig.isConfigured(zone), online: false, error: 'Code de ticket manquant.' };
  }
  const found = await request(zone, 'GET', `/ip/hotspot/active?user=${encodeURIComponent(code)}`);
  if (!found.ok) return { ...found, online: false };

  const entries = Array.isArray(found.data) ? found.data : [];
  const entry = entries.find((item) => item.user === code) || entries[0] || null;
  if (!entry) return { ok: true, configured: true, online: false };
  return { ok: true, configured: true, online: true, ...normalizeActive(entry) };
}

async function listActive(zone) {
  const result = await request(zone, 'GET', '/ip/hotspot/active');
  if (!result.ok) return result;
  const entries = Array.isArray(result.data) ? result.data : [];
  return { ok: true, configured: true, sessions: entries.map(normalizeActive) };
}

const SESSION_COMMANDS = {
  authorize: (zone, payload) => createHotspotUser(zone, payload),
  disconnect: (zone, payload) => disconnectUser(zone, payload.code),
  disconnect_active: (zone, payload) => disconnectActive(zone, payload.id),
  remove: (zone, payload) => removeHotspotUser(zone, payload.code),
  status: (zone, payload) => getSessionStatus(zone, payload.code),
};

/** Envoie une commande de session au routeur de la zone. */
async function sendSessionCommand(zone, command, payload = {}) {
  const handler = SESSION_COMMANDS[command];
  if (!handler) {
    return { ok: false, configured: routerConfig.isConfigured(zone), error: `Commande de session inconnue : ${command}` };
  }
  return handler(zone, payload);
}

// Test manuel de la connexion : `node src/mikrotik.js` (ou `npm run test:router`).
// Charge `.env`, puis vérifie le routeur configuré sans démarrer l'application.
// Le mot de passe n'est jamais affiché ; le code de sortie vaut 1 en cas d'échec.
if (require.main === module) {
  require('./config').loadEnvFile();
  const info = routerConfig.connectionInfo();
  console.log(`[mikrotik] test de connexion ${info.protocol}://${info.host || '(hôte non configuré)'}:${info.port}`);
  if (info.missing.length) {
    console.error(`[mikrotik] variables manquantes dans .env : ${info.missing.join(', ')}`);
  }
  verifyConnection().then((result) => {
    if (result.ok) {
      console.log(`[mikrotik] OK — RouterOS ${result.version || 'version inconnue'} (${result.board || 'carte inconnue'}) sur ${result.host}:${result.port}`);
      process.exitCode = 0;
      return;
    }
    console.error(`[mikrotik] ÉCHEC — ${result.error}`);
    process.exitCode = 1;
  });
}

module.exports = {
  ping,
  verifyConnection,
  isConfigured: routerConfig.isConfigured,
  connectionInfo: routerConfig.connectionInfo,
  createHotspotUser,
  removeHotspotUser,
  disconnectUser,
  disconnectActive,
  getSessionStatus,
  listActive,
  sendSessionCommand,
};
