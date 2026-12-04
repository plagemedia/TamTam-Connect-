const express = require('express');
const db = require('../db');
const mikrotik = require('../mikrotik');
const routerConfig = require('../mikrotik-config');
const service = require('../session-service');
const ticketsService = require('../tickets-service');

const router = express.Router();

router.get('/', (req, res) => {
  ticketsService.expireStale();
  const sessions = service.listSessions({
    status: req.query.status,
    limit: req.query.limit,
  });
  res.json({ sessions });
});

// Sessions actives directement sur le routeur de la zone (lecture live).
router.get('/router', async (req, res) => {
  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(req.query.zone_id);
  if (!zone) return res.status(404).json({ error: 'unknown_zone' });

  const result = await mikrotik.listActive(zone);
  res.json({
    zone: { id: zone.id, name: zone.name, configured: routerConfig.isConfigured(zone) },
    ...result,
  });
});

// Déconnecte un client du routeur puis clôture sa session locale.
router.post('/router/disconnect', async (req, res) => {
  const { zone_id, id, user } = req.body || {};
  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(zone_id);
  if (!zone) return res.status(404).json({ error: 'unknown_zone' });

  const result = await mikrotik.disconnectActive(zone, id);
  if (!result.configured) return res.status(400).json({ error: 'router_not_configured' });
  if (!result.ok) return res.json({ ...result, ended: 0 });

  let ended = 0;
  if (user) {
    const ticket = db.prepare('SELECT * FROM tickets WHERE code = ?').get(String(user).trim().toUpperCase());
    if (ticket) {
      const now = new Date().toISOString();
      ended = db.prepare(
        "UPDATE sessions SET status = 'ended', ended_at = ? WHERE ticket_id = ? AND status = 'active'"
      ).run(now, ticket.id).changes;
      if (ended) {
        db.prepare("UPDATE tickets SET status = 'expired' WHERE id = ? AND status = 'active'").run(ticket.id);
      }
    }
  }

  res.json({ ...result, ended });
});

router.get('/:id/status', async (req, res) => {
  const result = await service.getStatus(Number(req.params.id));
  if (!result) return res.status(404).json({ error: 'not_found' });
  res.json(result);
});

router.post('/:id/end', async (req, res) => {
  const result = await service.endSession(Number(req.params.id));
  if (!result) return res.status(404).json({ error: 'not_found' });
  if (result.alreadyEnded) return res.status(400).json({ error: 'session_not_active' });
  res.json(result);
});

module.exports = router;
