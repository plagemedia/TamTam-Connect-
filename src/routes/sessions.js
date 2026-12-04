const express = require('express');
const db = require('../db');
const mikrotik = require('../mikrotik');
const service = require('../tickets-service');

const router = express.Router();

const LIST_SQL = `
  SELECT s.*, t.code AS ticket_code, t.phone, p.name AS plan_name, z.name AS zone_name, z.ssid
  FROM sessions s
  LEFT JOIN tickets t ON t.id = s.ticket_id
  LEFT JOIN plans p ON p.id = t.plan_id
  LEFT JOIN zones z ON z.id = s.zone_id
`;

router.get('/', (req, res) => {
  service.expireStale();
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const status = req.query.status;
  const rows = status && status !== 'all'
    ? db.prepare(`${LIST_SQL} WHERE s.status = ? ORDER BY s.id DESC LIMIT ?`).all(status, limit)
    : db.prepare(`${LIST_SQL} ORDER BY s.id DESC LIMIT ?`).all(limit);
  res.json({ sessions: rows });
});

router.post('/:id/end', async (req, res) => {
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(req.params.id);
  if (!session) return res.status(404).json({ error: 'not_found' });
  if (session.status !== 'active') return res.status(400).json({ error: 'session_not_active' });

  db.prepare("UPDATE sessions SET status = 'ended', ended_at = ? WHERE id = ?")
    .run(new Date().toISOString(), session.id);

  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(session.ticket_id);
  if (ticket && ticket.status === 'active') {
    db.prepare("UPDATE tickets SET status = 'expired' WHERE id = ?").run(ticket.id);
  }

  let router = { configured: false };
  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(session.zone_id);
  if (ticket && zone && zone.router_host) {
    router = await mikrotik.disconnectUser(zone, ticket.code);
  }

  res.json({ session: db.prepare(`${LIST_SQL} WHERE s.id = ?`).get(session.id), router });
});

module.exports = router;
