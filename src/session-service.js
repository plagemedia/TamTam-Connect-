/**
 * Gestion des sessions utilisateurs : ouverture, clôture et synchronisation
 * du statut avec le routeur MikroTik de la zone.
 */
const db = require('./db');
const mikrotik = require('./mikrotik');

const LIST_SQL = `
  SELECT s.*, t.code AS ticket_code, t.phone, p.name AS plan_name, z.name AS zone_name, z.ssid
  FROM sessions s
  LEFT JOIN tickets t ON t.id = s.ticket_id
  LEFT JOIN plans p ON p.id = t.plan_id
  LEFT JOIN zones z ON z.id = s.zone_id
`;

function getSession(id) {
  return db.prepare(`${LIST_SQL} WHERE s.id = ?`).get(id);
}

function listSessions({ status, limit = 100 } = {}) {
  const max = Math.min(Number(limit) || 100, 500);
  if (status && status !== 'all') {
    return db.prepare(`${LIST_SQL} WHERE s.status = ? ORDER BY s.id DESC LIMIT ?`).all(status, max);
  }
  return db.prepare(`${LIST_SQL} ORDER BY s.id DESC LIMIT ?`).all(max);
}

function createSessionRecord({ ticketId, zoneId, clientIp, clientMac }) {
  const info = db.prepare(
    "INSERT INTO sessions (ticket_id, zone_id, client_ip, client_mac, status) VALUES (?, ?, ?, ?, 'active')"
  ).run(ticketId || null, zoneId || null, clientIp || null, clientMac || null);
  return info.lastInsertRowid;
}

/** Ouvre la session locale puis autorise l'utilisateur sur le routeur. */
async function startSession(ticket, { clientIp, clientMac } = {}) {
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(ticket.plan_id);
  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(ticket.zone_id);

  const sessionId = createSessionRecord({
    ticketId: ticket.id,
    zoneId: ticket.zone_id,
    clientIp,
    clientMac,
  });

  const router = await mikrotik.sendSessionCommand(zone, 'authorize', {
    code: ticket.code,
    profile: plan ? plan.router_profile : 'default',
  });

  return { sessionId, router };
}

/** Clôture une session active et déconnecte le client du routeur. */
async function endSession(sessionId) {
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
  if (!session) return null;
  if (session.status !== 'active') {
    return { session: getSession(session.id), router: { configured: false }, alreadyEnded: true };
  }

  db.prepare("UPDATE sessions SET status = 'ended', ended_at = ? WHERE id = ?")
    .run(new Date().toISOString(), session.id);

  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(session.ticket_id);
  if (ticket && ticket.status === 'active') {
    db.prepare("UPDATE tickets SET status = 'expired' WHERE id = ?").run(ticket.id);
  }

  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(session.zone_id);
  let router = { configured: false };
  if (ticket && mikrotik.isConfigured(zone)) {
    router = await mikrotik.sendSessionCommand(zone, 'disconnect', { code: ticket.code });
  }

  return { session: getSession(session.id), router };
}

/** Interroge le routeur et enregistre le statut live de la session. */
async function getStatus(sessionId) {
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
  if (!session) return null;

  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(session.ticket_id);
  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(session.zone_id);
  const router = await mikrotik.sendSessionCommand(zone, 'status', { code: ticket && ticket.code });

  const now = new Date().toISOString();
  if (router.ok && router.online) {
    db.prepare(
      `UPDATE sessions SET client_ip = COALESCE(?, client_ip), client_mac = COALESCE(?, client_mac),
         data_used_mb = ?, router_status = 'online', last_synced_at = ? WHERE id = ?`
    ).run(router.address || null, router.mac || null, router.data_used_mb || 0, now, session.id);
  } else if (router.ok) {
    db.prepare("UPDATE sessions SET router_status = 'offline', last_synced_at = ? WHERE id = ?")
      .run(now, session.id);
  }

  return { session: getSession(session.id), router };
}

module.exports = { getSession, listSessions, startSession, endSession, getStatus };
