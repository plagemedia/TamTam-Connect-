const crypto = require('crypto');
const db = require('./db');
const sessionService = require('./session-service');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_BATCH = 100;

const TICKET_SQL = `
  SELECT t.*, p.name AS plan_name, p.duration_hours, p.speed_mbps, p.router_profile,
         p.is_active AS plan_active, z.name AS zone_name, z.ssid, z.is_active AS zone_active
  FROM tickets t
  LEFT JOIN plans p ON p.id = t.plan_id
  LEFT JOIN zones z ON z.id = t.zone_id
`;

function normalizeCode(value) {
  return String(value || '').trim().toUpperCase();
}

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
  return db.prepare(`${TICKET_SQL} WHERE t.id = ?`).get(id);
}

function getTicketByCode(code) {
  return db.prepare(`${TICKET_SQL} WHERE t.code = ?`).get(normalizeCode(code));
}

/** Crée un ticket rattaché à un forfait (prix et zone repris du forfait). */
function createTicket({ plan, phone, createdBy }) {
  const code = uniqueCode();
  const info = db.prepare(
    'INSERT INTO tickets (code, plan_id, zone_id, price_fcfa, phone, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(code, plan.id, plan.zone_id, plan.price_fcfa, phone || null, 'unused', createdBy || null);
  return getTicket(info.lastInsertRowid);
}

/** Crée un lot de tickets pour un forfait actif, en une seule transaction. */
function createTickets({ planId, quantity = 1, phone, createdBy }) {
  const plan = db.prepare('SELECT * FROM plans WHERE id = ? AND is_active = 1').get(planId);
  if (!plan) return { ok: false, error: 'unknown_plan' };

  const count = Math.min(Math.max(Number(quantity) || 1, 1), MAX_BATCH);
  const insert = db.transaction(() => {
    const tickets = [];
    for (let i = 0; i < count; i += 1) {
      tickets.push(createTicket({ plan, phone, createdBy }));
    }
    return tickets;
  });

  return { ok: true, tickets: insert() };
}

/** Vérifie qu'un ticket est utilisable et que son forfait et sa zone sont actifs. */
function validateTicket(code) {
  expireStale();
  const ticket = getTicketByCode(code);
  if (!ticket) return { ok: false, error: 'unknown_ticket' };

  if (ticket.status === 'active') return { ok: false, error: 'ticket_already_used', ticket };
  if (ticket.status === 'expired') return { ok: false, error: 'ticket_expired', ticket };
  if (ticket.status === 'revoked') return { ok: false, error: 'ticket_revoked', ticket };
  if (ticket.status !== 'unused') return { ok: false, error: 'ticket_not_available', ticket };
  if (!ticket.plan_id) return { ok: false, error: 'plan_missing', ticket };
  if (!ticket.plan_active) return { ok: false, error: 'plan_inactive', ticket };
  if (!ticket.zone_active) return { ok: false, error: 'zone_inactive', ticket };

  return { ok: true, ticket };
}

/**
 * Marque un ticket comme utilisé (statut `active`) et calcule son expiration
 * à partir de la durée du forfait. Le filtre `status = 'unused'` rend
 * l'opération atomique : un second appel ne peut pas réutiliser le ticket.
 */
function markTicketUsed(ticket, { clientIp } = {}) {
  const now = new Date();
  const hours = Number(ticket.duration_hours) || 24;
  const expiresAt = new Date(now.getTime() + hours * 3600 * 1000).toISOString();
  const info = db.prepare(
    "UPDATE tickets SET status = 'active', activated_at = ?, expires_at = ? WHERE id = ? AND status = 'unused'"
  ).run(now.toISOString(), expiresAt, ticket.id);
  if (!info.changes) return null;
  return getTicket(ticket.id);
}

/** Valide puis marque le ticket comme utilisé, et ouvre la session client. */
async function useTicket(code, { clientIp } = {}) {
  const check = validateTicket(code);
  if (!check.ok) return check;

  const used = markTicketUsed(check.ticket, { clientIp });
  if (!used) return { ok: false, error: 'ticket_already_used', ticket: getTicketByCode(code) };

  const { sessionId, router } = await sessionService.startSession(used, { clientIp });
  return { ok: true, ticket: getTicket(used.id), sessionId, router };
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

module.exports = {
  expireStale,
  getTicket,
  getTicketByCode,
  normalizeCode,
  createTicket,
  createTickets,
  validateTicket,
  markTicketUsed,
  useTicket,
  revokeTicket,
  uniqueCode,
};
