const express = require('express');
const db = require('../db');
const service = require('../tickets-service');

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

router.post('/purchase', async (req, res) => {
  const { plan_id, phone } = req.body || {};
  const plan = db.prepare('SELECT * FROM plans WHERE id = ? AND is_active = 1').get(plan_id);
  if (!plan) return res.status(400).json({ error: 'unknown_plan' });

  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 8) return res.status(400).json({ error: 'invalid_phone' });

  const ticket = service.createTicket({ plan, phone: String(phone).trim() });
  const activation = await service.activateTicket(ticket, { clientIp: req.ip });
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
