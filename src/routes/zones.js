const express = require('express');
const db = require('../db');
const mikrotik = require('../mikrotik');
const routerConfig = require('../mikrotik-config');
const { requireAdmin } = require('../auth');

const router = express.Router();

function shape(zone) {
  return {
    id: zone.id,
    name: zone.name,
    ssid: zone.ssid,
    location: zone.location,
    router_host: zone.router_host,
    router_port: zone.router_port,
    router_user: zone.router_user,
    has_router_password: Boolean(zone.router_password),
    is_active: Boolean(zone.is_active),
    plans_count: zone.plans_count,
    active_sessions: zone.active_sessions,
    configured: routerConfig.isConfigured(zone),
  };
}

const LIST_SQL = `
  SELECT z.*,
    (SELECT COUNT(*) FROM plans p WHERE p.zone_id = z.id) AS plans_count,
    (SELECT COUNT(*) FROM sessions s WHERE s.zone_id = z.id AND s.status = 'active') AS active_sessions
  FROM zones z
  ORDER BY z.name
`;

router.get('/', (req, res) => {
  res.json({ zones: db.prepare(LIST_SQL).all().map(shape) });
});

router.post('/', requireAdmin, (req, res) => {
  const { name, ssid, location, router_host, router_port, router_user, router_password, is_active } = req.body || {};
  if (!name || !ssid) return res.status(400).json({ error: 'name_and_ssid_required' });

  const info = db.prepare(
    `INSERT INTO zones (name, ssid, location, router_host, router_port, router_user, router_password, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    String(name).trim(),
    String(ssid).trim(),
    location || null,
    router_host || null,
    Number(router_port) || 80,
    router_user || null,
    router_password || null,
    is_active === false ? 0 : 1
  );

  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ zone: shape({ ...zone, plans_count: 0, active_sessions: 0 }) });
});

router.put('/:id', requireAdmin, (req, res) => {
  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(req.params.id);
  if (!zone) return res.status(404).json({ error: 'not_found' });

  const { name, ssid, location, router_host, router_port, router_user, router_password, is_active } = req.body || {};
  const password = router_password === undefined || router_password === '' ? zone.router_password : router_password;

  db.prepare(
    `UPDATE zones SET name = ?, ssid = ?, location = ?, router_host = ?, router_port = ?,
       router_user = ?, router_password = ?, is_active = ? WHERE id = ?`
  ).run(
    name ? String(name).trim() : zone.name,
    ssid ? String(ssid).trim() : zone.ssid,
    location === undefined ? zone.location : location,
    router_host === undefined ? zone.router_host : (router_host || null),
    Number(router_port) || zone.router_port,
    router_user === undefined ? zone.router_user : (router_user || null),
    password || null,
    is_active === undefined ? zone.is_active : (is_active ? 1 : 0),
    zone.id
  );

  res.json({ zone: shape(db.prepare('SELECT * FROM zones WHERE id = ?').get(zone.id)) });
});

router.delete('/:id', requireAdmin, (req, res) => {
  const info = db.prepare('DELETE FROM zones WHERE id = ?').run(req.params.id);
  if (!info.changes) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

router.post('/:id/test', async (req, res) => {
  const zone = db.prepare('SELECT * FROM zones WHERE id = ?').get(req.params.id);
  if (!zone) return res.status(404).json({ error: 'not_found' });
  res.json(await mikrotik.verifyConnection(zone));
});

module.exports = router;
