/**
 * Client minimal pour l'API REST de RouterOS 7 (/rest).
 * Le service "www" (HTTP) doit être activé sur le routeur.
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

async function listActive(zone) {
  return request(zone, 'GET', '/ip/hotspot/active');
}

module.exports = { ping, createHotspotUser, removeHotspotUser, disconnectUser, listActive };
