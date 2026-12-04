/**
 * Client minimal pour l'API REST de RouterOS 7 (/rest).
 * Le service "www" (HTTP) doit être activé sur le routeur.
 *
 * Ce module est le point d'entrée unique pour piloter une session hotspot :
 * autorisation, déconnexion, suppression et récupération du statut.
 */
const TIMEOUT_MS = 6000;

function endpoint(zone) {
  const port = zone.router_port || 80;
  return `http://${zone.router_host}:${port}/rest`;
}

async function request(zone, method, path, body) {
  if (!zone || !zone.router_host) {
    return { ok: false, configured: false, error: 'Aucun routeur configuré pour cette zone.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const credentials = Buffer.from(`${zone.router_user || ''}:${zone.router_password || ''}`).toString('base64');

  try {
    const response = await fetch(endpoint(zone) + path, {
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

/** Statut live d'une session : en ligne, adresse, MAC, temps de connexion, volume. */
async function getSessionStatus(zone, code) {
  if (!code) {
    return { ok: false, configured: Boolean(zone && zone.router_host), online: false, error: 'Code de ticket manquant.' };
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
  remove: (zone, payload) => removeHotspotUser(zone, payload.code),
  status: (zone, payload) => getSessionStatus(zone, payload.code),
};

/** Envoie une commande de session au routeur de la zone. */
async function sendSessionCommand(zone, command, payload = {}) {
  const handler = SESSION_COMMANDS[command];
  if (!handler) {
    return { ok: false, configured: Boolean(zone && zone.router_host), error: `Commande de session inconnue : ${command}` };
  }
  return handler(zone, payload);
}

module.exports = {
  ping,
  createHotspotUser,
  removeHotspotUser,
  disconnectUser,
  getSessionStatus,
  listActive,
  sendSessionCommand,
};
