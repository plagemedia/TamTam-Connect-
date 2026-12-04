/**
 * Middleware de rôles du portail.
 *
 * Deux familles d'acteurs :
 *  - `staff`     : administrateurs (`admin`) et opérateurs (`operator`) connectés
 *                  à l'espace de gestion via une session cookie.
 *  - `end_user`  : utilisateur final du hotspot, visiteur du portail captif sans
 *                  compte (il s'authentifie auprès du routeur avec son ticket).
 */
const db = require('./db');

const ROLES = Object.freeze({
  ADMIN: 'admin',
  OPERATOR: 'operator',
  END_USER: 'end_user',
});

const STAFF_ROLES = [ROLES.ADMIN, ROLES.OPERATOR];

function isStaff(user) {
  return Boolean(user) && STAFF_ROLES.includes(user.role);
}

/**
 * Résout l'acteur de chaque requête API : recharge le compte depuis la base
 * (un rôle modifié ou un compte supprimé prend effet immédiatement) et purge
 * les sessions devenues invalides. Ne bloque jamais : les routes décident.
 */
function resolveActor(req, res, next) {
  req.actor = { kind: 'end_user', role: ROLES.END_USER, user: null };

  const sessionUser = req.session && req.session.user;
  if (!sessionUser || !sessionUser.id) return next();

  const user = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(sessionUser.id);
  if (!isStaff(user)) {
    req.session = null;
    return next();
  }

  req.session.user = user;
  req.actor = { kind: 'staff', role: user.role, user };
  return next();
}

/** Exige un membre du personnel connecté (administrateur ou opérateur). */
function requireAuth(req, res, next) {
  if (!req.actor || req.actor.kind !== 'staff') {
    return res.status(401).json({ error: 'unauthorized' });
  }
  return next();
}

/** Fabrique un garde qui n'autorise que les rôles fournis. */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.actor || req.actor.kind !== 'staff') {
      return res.status(401).json({ error: 'unauthorized' });
    }
    if (!roles.includes(req.actor.role)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    return next();
  };
}

const requireAdmin = requireRole(ROLES.ADMIN);
const requireOperator = requireRole(ROLES.OPERATOR);
const requireStaff = requireRole(...STAFF_ROLES);

module.exports = {
  ROLES,
  STAFF_ROLES,
  isStaff,
  resolveActor,
  requireAuth,
  requireRole,
  requireAdmin,
  requireOperator,
  requireStaff,
};
