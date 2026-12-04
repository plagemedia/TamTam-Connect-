const express = require('express');
const db = require('../db');
const mikrotik = require('../mikrotik');
const service = require('../tickets-service');
const { requireAdmin } = require('../auth');

const router = express.Router();

const LIST_SQL = `
  SELECT t.*, p.name AS plan_name, p.duration_hours, p.speed_mbps, z.name AS zone_name, z.ssid
  FROM tickets t
  LEFT JOIN plans p ON p.id = t.plan_id
  LEFT JOIN zones z ON z.id = t.zone_id
`;

router.get('/', (req, res) => {
  service.expireStale();
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const status = req.query.status;
  const rows = status && status !== 'all'
    ? db.prepare(`${LIST_SQL} WHERE t.status = ? ORDER BY t.id DESC LIMIT ?`).all(status, limit)
    : db.prepare(`${LIST_SQL} ORDER BY t.id DESC LIMIT ?`).all(limit);
  res.json({ tickets: rows });
});

router.post('/', (req, res) => {
  const { plan_id, quantity, phone } = req.body || {};
  const result = service.createTickets({
    planId: plan_id,
    quantity,
    phone,
    createdBy: req.actor.user.id,
  });
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.status(201).json({ tickets: result.tickets });
});

// Valide un code sans le consommer.
router.post('/validate', (req, res) => {
  const { code } = req.body || {};
  if (!code) return res.status(400).json({ error: 'missing_code' });

  const result = service.validateTicket(code);
  if (!result.ok) {
    const status = result.error === 'unknown_ticket' ? 404 : 400;
    return res.status(status).json({ error: result.error, ticket: result.ticket || null });
  }
  res.json({ ok: true, ticket: result.ticket });
});

// Valide puis marque le ticket comme utilisé (activation au guichet).
router.post('/use', async (req, res) => {
  const { code } = req.body || {};
  if (!code) return res.status(400).json({ error: 'missing_code' });

  const result = await service.useTicket(code, { clientIp: req.ip });
  if (!result.ok) {
    const status = result.error === 'unknown_ticket' ? 404 : 400;
    return res.status(status).json({ error: result.error, ticket: result.ticket || null });
  }
  res.json(result);
});

router.post('/:id/activate', async (req, res) => {
  const ticket = service.getTicket(Number(req.params.id));
  if (!ticket) return res.status(404).json({ error: 'not_found' });

  const result = await service.useTicket(ticket.code, { clientIp: req.ip });
  if (!result.ok) return res.status(400).json({ error: result.error, ticket: result.ticket || null });
  res.json(result);
});

router.post('/:id/revoke', async (req, res) => {
  const revoked = service.revokeTicket(Number(req.params.id));
  if (!revoked) return res.status(404).json({ error: 'not_found' });

  let router = { configured: false };
  if (revoked.zone && mikrotik.isConfigured(revoked.zone)) {
    router = await mikrotik.sendSessionCommand(revoked.zone, 'remove', { code: revoked.ticket.code });
    await mikrotik.sendSessionCommand(revoked.zone, 'disconnect', { code: revoked.ticket.code });
  }
  res.json({ ticket: revoked.ticket, router });
});

router.delete('/:id', requireAdmin, async (req, res) => {
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'not_found' });

  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(ticket.zone_id);
  db.prepare('DELETE FROM tickets WHERE id = ?').run(ticket.id);

  let router = { configured: false };
  if (zone && mikrotik.isConfigured(zone)) {
    router = await mikrotik.sendSessionCommand(zone, 'remove', { code: ticket.code });
    await mikrotik.sendSessionCommand(zone, 'disconnect', { code: ticket.code });
  }

  res.json({ ok: true, router });
});

module.exports = router;
