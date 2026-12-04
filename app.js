/**
 * Application Express : middlewares, routes et gestion des erreurs.
 *
 * Le fichier ne démarre aucun serveur — c'est le rôle de `index.js`. Il peut
 * donc être requis par des tests ou par un outil externe sans ouvrir de port.
 */
const path = require('path');
const express = require('express');
const cookieSession = require('cookie-session');

require('./src/db');
const { resolveActor, requireStaff, requireAdmin } = require('./src/auth');
const { appConfig } = require('./src/config');

const config = appConfig();
const app = express();

app.disable('x-powered-by');
// Le portail est servi derrière le proxy de prévisualisation / un reverse proxy.
app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));
app.use(cookieSession({
  name: config.session.name,
  keys: [config.session.secret || 'tamtam-dev-secret'],
  httpOnly: true,
  sameSite: 'lax',
  maxAge: config.session.maxAgeMs,
}));

// Résout l'acteur (personnel du portail ou utilisateur final) sur toutes les routes API.
app.use('/api', resolveActor);

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/public', require('./src/routes/public'));
app.use('/api/zones', requireStaff, require('./src/routes/zones'));
app.use('/api/plans', requireStaff, require('./src/routes/plans'));
app.use('/api/tickets', requireStaff, require('./src/routes/tickets'));
app.use('/api/sessions', requireStaff, require('./src/routes/sessions'));
app.use('/api/stats', requireStaff, require('./src/routes/stats'));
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

module.exports = app;
