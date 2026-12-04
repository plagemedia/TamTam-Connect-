const express = require('express');
const db = require('../db');
const service = require('../tickets-service');
const sessionService = require('../session-service');

const router = express.Router();

router.get('/plans', (req, res) => {
  const zone = db.prepare('SELECT * FROM zones WHERE is_active = 1 ORDER BY id LIMIT 1').get();
  const plans = zone
    ? db.prepare('SELECT * FROM plans WHERE is_active = 1 AND zone_id = ? ORDER BY price_fcfa').all(zone.id)
    : [];

  res.json({
    zone: zone ? { id: zone.id, name: zone.name, ssid: zone.ssid, location: zone.location } : null,
    plans: plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      price_fcfa: plan.price_fcfa,
      duration_hours: plan.duration_hours,
      speed_mbps: plan.speed_mbps,
      description: plan.description,
    })),
  });
});

// Statut d'une session pour l'utilisateur final, identifié par son code de ticket.
router.get('/session/:code', async (req, res) => {
  service.expireStale();
  const code = String(req.params.code || '').trim().toUpperCase();
  const ticket = db.prepare('SELECT * FROM tickets WHERE code = ?').get(code);
  if (!ticket) return res.status(404).json({ error: 'unknown_ticket' });

  const session = db.prepare('SELECT * FROM sessions WHERE ticket_id = ? ORDER BY id DESC LIMIT 1').get(ticket.id);
  let current = session ? sessionService.getSession(session.id) : null;
  let router = { configured: false };

  if (session && session.status === 'active') {
    const result = await sessionService.getStatus(session.id);
    current = result.session;
    router = result.router;
  }

  const plan = ticket.plan_id
    ? db.prepare('SELECT name FROM plans WHERE id = ?').get(ticket.plan_id)
    : null;

  res.json({
    code: ticket.code,
    status: ticket.status,
    expires_at: ticket.expires_at,
    plan_name: plan ? plan.name : null,
    session: current ? {
      status: current.status,
      started_at: current.started_at,
      ended_at: current.ended_at,
      data_used_mb: current.data_used_mb,
    } : null,
    router: {
      configured: Boolean(router.configured),
      ok: Boolean(router.ok),
      online: Boolean(router.online),
      error: router.error || null,
      data_used_mb: router.data_used_mb ?? null,
      uptime: router.uptime || null,
    },
  });
});

router.post('/purchase', async (req, res) => {
  const { plan_id, phone } = req.body || {};
  const plan = db.prepare('SELECT * FROM plans WHERE id = ? AND is_active = 1').get(plan_id);
  if (!plan) return res.status(400).json({ error: 'unknown_plan' });

  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 8) return res.status(400).json({ error: 'invalid_phone' });

  const ticket = service.createTicket({ plan, phone: String(phone).trim() });
  const activation = await service.useTicket(ticket.code, { clientIp: req.ip });
  if (!activation.ok) return res.status(400).json({ error: activation.error });
  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(plan.zone_id);

  res.status(201).json({
    code: activation.ticket.code,
    expires_at: activation.ticket.expires_at,
    duration_hours: plan.duration_hours,
    price_fcfa: plan.price_fcfa,
    plan_name: plan.name,
    zone: zone ? { name: zone.name, ssid: zone.ssid } : null,
    router: {
      configured: Boolean(activation.router.configured),
      ok: Boolean(activation.router.ok),
      error: activation.router.error || null,
    },
  });
});

module.exports = router;
