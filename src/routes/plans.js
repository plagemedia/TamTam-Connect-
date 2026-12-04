const express = require('express');
const db = require('../db');
const { requireAdmin } = require('../auth');

const router = express.Router();

const LIST_SQL = `
  SELECT p.*, z.name AS zone_name, z.ssid
  FROM plans p
  LEFT JOIN zones z ON z.id = p.zone_id
  ORDER BY z.name, p.price_fcfa
`;

function shape(plan) {
  return { ...plan, is_active: Boolean(plan.is_active) };
}

router.get('/', (req, res) => {
  res.json({ plans: db.prepare(LIST_SQL).all().map(shape) });
});

router.post('/', requireAdmin, (req, res) => {
  const { zone_id, name, price_fcfa, duration_hours, speed_mbps, router_profile, description, is_active } = req.body || {};
  if (!zone_id || !name || !price_fcfa || !duration_hours) {
    return res.status(400).json({ error: 'missing_fields' });
  }
  if (!db.prepare('SELECT 1 FROM zones WHERE id = ?').get(zone_id)) {
    return res.status(400).json({ error: 'unknown_zone' });
  }

  const info = db.prepare(
    `INSERT INTO plans (zone_id, name, price_fcfa, duration_hours, speed_mbps, router_profile, description, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    Number(zone_id),
    String(name).trim(),
    Number(price_fcfa),
    Number(duration_hours),
    Number(speed_mbps) || null,
    router_profile || 'default',
    description || null,
    is_active === false ? 0 : 1
  );

  res.status(201).json({ plan: shape(db.prepare(`${LIST_SQL.replace('ORDER BY z.name, p.price_fcfa', 'WHERE p.id = ?')}`).get(info.lastInsertRowid)) });
});

router.put('/:id', requireAdmin, (req, res) => {
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(req.params.id);
  if (!plan) return res.status(404).json({ error: 'not_found' });

  const { zone_id, name, price_fcfa, duration_hours, speed_mbps, router_profile, description, is_active } = req.body || {};

  db.prepare(
    `UPDATE plans SET zone_id = ?, name = ?, price_fcfa = ?, duration_hours = ?, speed_mbps = ?,
       router_profile = ?, description = ?, is_active = ? WHERE id = ?`
  ).run(
    Number(zone_id) || plan.zone_id,
    name ? String(name).trim() : plan.name,
    Number(price_fcfa) || plan.price_fcfa,
    Number(duration_hours) || plan.duration_hours,
    speed_mbps === undefined ? plan.speed_mbps : (Number(speed_mbps) || null),
    router_profile === undefined ? plan.router_profile : (router_profile || 'default'),
    description === undefined ? plan.description : description,
    is_active === undefined ? plan.is_active : (is_active ? 1 : 0),
    plan.id
  );

  res.json({ plan: shape(db.prepare(LIST_SQL.replace('ORDER BY z.name, p.price_fcfa', 'WHERE p.id = ?')).get(plan.id)) });
});

router.delete('/:id', requireAdmin, (req, res) => {
  const info = db.prepare('DELETE FROM plans WHERE id = ?').run(req.params.id);
  if (!info.changes) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

module.exports = router;
