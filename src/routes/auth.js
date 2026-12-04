const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');

const router = express.Router();

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'missing_credentials' });

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim().toLowerCase());
  if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'invalid_credentials' });
  }

  req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role };
  res.json({ user: req.session.user });
});

router.post('/logout', (req, res) => {
  req.session = null;
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  res.json({ user: (req.session && req.session.user) || null });
});

router.post('/password', (req, res) => {
  const session = req.session && req.session.user;
  if (!session) return res.status(401).json({ error: 'unauthorized' });

  const { current_password, new_password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.id);
  if (!user || !bcrypt.compareSync(String(current_password || ''), user.password_hash)) {
    return res.status(400).json({ error: 'invalid_current_password' });
  }
  if (String(new_password || '').length < 8) {
    return res.status(400).json({ error: 'password_too_short' });
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
    .run(bcrypt.hashSync(String(new_password), 10), user.id);
  res.json({ ok: true });
});

module.exports = router;
