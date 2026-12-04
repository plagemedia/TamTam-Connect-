const crypto = require('crypto');
const db = require('./db');
const mikrotik = require('./mikrotik');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomBlock(length) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

function uniqueCode() {
  let code;
  do {
    code = `TT-${randomBlock(4)}-${randomBlock(4)}`;
  } while (db.prepare('SELECT 1 FROM tickets WHERE code = ?').get(code));
  return code;
}

function expireStale() {
  const now = new Date().toISOString();
  db.prepare("UPDATE tickets SET status = 'expired' WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at < ?").run(now);
  db.prepare(
    "UPDATE sessions SET status = 'ended', ended_at = ? WHERE status = 'active' AND ticket_id IN (SELECT id FROM tickets WHERE status = 'expired')"
  ).run(now);
}

function getTicket(id) {
  return db.prepare(
    `SELECT t.*, p.name AS plan_name, p.duration_hours, p.speed_mbps, z.name AS zone_name, z.ssid
     FROM tickets t
     LEFT JOIN plans p ON p.id = t.plan_id
     LEFT JOIN zones z ON z.id = t.zone_id
     WHERE t.id = ?`
  ).get(id);
}

function createTicket({ plan, phone, createdBy }) {
  const code = uniqueCode();
  const info = db.prepare(
    'INSERT INTO tickets (code, plan_id, zone_id, price_fcfa, phone, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(code, plan.id, plan.zone_id, plan.price_fcfa, phone || null, 'unused', createdBy || null);
  return getTicket(info.lastInsertRowid);
}

async function activateTicket(ticket, { clientIp } = {}) {
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(ticket.plan_id);
  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(ticket.zone_id);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (plan ? plan.duration_hours : 24) * 3600 * 1000).toISOString();

  db.prepare("UPDATE tickets SET status = 'active', activated_at = ?, expires_at = ? WHERE id = ?")
    .run(now.toISOString(), expiresAt, ticket.id);
  const session = db.prepare("INSERT INTO sessions (ticket_id, zone_id, client_ip, status) VALUES (?, ?, ?, 'active')")
    .run(ticket.id, ticket.zone_id, clientIp || null);

  let router = { configured: false };
  if (zone && zone.router_host) {
    router = await mikrotik.createHotspotUser(zone, { code: ticket.code, profile: plan && plan.router_profile });
  }

  return { ticket: getTicket(ticket.id), sessionId: session.lastInsertRowid, router };
}

function revokeTicket(ticketId) {
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId);
  if (!ticket) return null;
  db.prepare("UPDATE tickets SET status = 'revoked' WHERE id = ?").run(ticketId);
  db.prepare("UPDATE sessions SET status = 'ended', ended_at = ? WHERE ticket_id = ? AND status = 'active'")
    .run(new Date().toISOString(), ticketId);
  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(ticket.zone_id);
  return { ticket: getTicket(ticketId), zone };
}

module.exports = { expireStale, getTicket, createTicket, activateTicket, revokeTicket, uniqueCode };
