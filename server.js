const path = require('path');
const express = require('express');
const cookieSession = require('cookie-session');

require('./src/db');
const { requireAuth, requireAdmin } = require('./src/auth');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));
app.use(cookieSession({
  name: 'tamtam.sid',
  keys: [process.env.SESSION_SECRET || 'tamtam-dev-secret'],
  httpOnly: true,
  sameSite: 'lax',
  maxAge: 12 * 60 * 60 * 1000,
}));

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/public', require('./src/routes/public'));
app.use('/api/zones', requireAuth, require('./src/routes/zones'));
app.use('/api/plans', requireAuth, require('./src/routes/plans'));
app.use('/api/tickets', requireAuth, require('./src/routes/tickets'));
app.use('/api/sessions', requireAuth, require('./src/routes/sessions'));
app.use('/api/stats', requireAuth, require('./src/routes/stats'));
app.use('/api/users', requireAdmin, require('./src/routes/users'));

const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));
app.get('/admin', (req, res) => res.sendFile(path.join(publicDir, 'admin', 'index.html')));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'not_found' });
  res.redirect('/');
});

app.use((err, req, res, next) => {
  console.error('[error]', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'server_error' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Tam-Tam Connect — plateforme disponible sur http://0.0.0.0:${PORT}`);
});
