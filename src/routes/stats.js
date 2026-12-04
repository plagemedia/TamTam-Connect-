const express = require('express');
const db = require('../db');
const service = require('../tickets-service');

const router = express.Router();

router.get('/', (req, res) => {
  service.expireStale();

  const today = db.prepare(
    "SELECT COUNT(*) AS tickets, COALESCE(SUM(price_fcfa), 0) AS revenue FROM tickets WHERE date(created_at) = date('now') AND status <> 'unused'"
  ).get();
  const activeSessions = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE status = 'active'").get().n;
  const zones = db.prepare('SELECT COUNT(*) AS n FROM zones WHERE is_active = 1').get().n;
  const plans = db.prepare('SELECT COUNT(*) AS n FROM plans WHERE is_active = 1').get().n;
  const recent = db.prepare(
    `SELECT t.*, p.name AS plan_name, z.name AS zone_name
     FROM tickets t
     LEFT JOIN plans p ON p.id = t.plan_id
     LEFT JOIN zones z ON z.id = t.zone_id
     ORDER BY t.id DESC LIMIT 6`
  ).all();

  res.json({ today, activeSessions, zones, plans, recent });
});

module.exports = router;
