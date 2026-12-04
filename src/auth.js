function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

function requireAdmin(req, res, next) {
  const user = req.session && req.session.user;
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  if (user.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  next();
}

module.exports = { requireAuth, requireAdmin };
