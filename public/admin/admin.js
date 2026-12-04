const state = {
  user: null,
  view: 'dashboard',
  ticketFilter: 'all',
  sessionFilter: 'active',
  routerZoneId: null,
  zones: [],
  plans: [],
};

const ERROR_LABELS = {
  unauthorized: 'Session expirée, reconnectez-vous.',
  forbidden: 'Action réservée aux administrateurs.',
  invalid_credentials: 'Email ou mot de passe incorrect.',
  missing_credentials: 'Renseignez votre email et votre mot de passe.',
  name_and_ssid_required: 'Le nom et le SSID sont obligatoires.',
  missing_fields: 'Remplissez tous les champs obligatoires.',
  unknown_zone: 'Zone inconnue.',
  unknown_plan: 'Forfait inconnu.',
  password_too_short: 'Le mot de passe doit contenir au moins 8 caractères.',
  invalid_role: 'Rôle invalide.',
  email_already_used: 'Cet email est déjà utilisé.',
  cannot_delete_self: 'Vous ne pouvez pas supprimer votre propre compte.',
  ticket_not_available: 'Ce ticket n’est plus disponible.',
  session_not_active: 'Cette session est déjà terminée.',
  invalid_phone: 'Numéro de téléphone invalide.',
  invalid_current_password: 'Mot de passe actuel incorrect.',
  ticket_already_used: 'Ce ticket a déjà été utilisé.',
  ticket_expired: 'Ce ticket a expiré.',
  ticket_revoked: 'Ce ticket a été révoqué.',
  plan_missing: 'Le forfait de ce ticket est introuvable.',
  plan_inactive: 'Le forfait de ce ticket n’est plus actif.',
  zone_inactive: 'La zone de ce ticket n’est plus active.',
  unknown_ticket: 'Code de ticket inconnu.',
  missing_code: 'Saisissez un code de ticket.',
  router_not_configured: 'Aucun routeur configuré pour cette zone.',
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
));

const fmtMoney = (value) => `${new Intl.NumberFormat('fr-FR').format(Number(value) || 0)} FCFA`;
const fmtNumber = (value) => new Intl.NumberFormat('fr-FR').format(Number(value) || 0);
const fmtDuration = (hours) => (hours % 24 === 0 ? `${hours / 24} j` : `${hours} h`);

function fmtDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

const label = (error) => ERROR_LABELS[error && error.message] || 'Une erreur est survenue.';

async function api(path, options = {}) {
  const config = {
    ...options,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  };
  const response = await fetch(path, config);
  let data = null;
  try { data = await response.json(); } catch { data = null; }

  if (!response.ok) {
    if (response.status === 401 && state.user) {
      state.user = null;
      showLogin();
    }
    throw new Error((data && data.error) || `http_${response.status}`);
  }
  return data;
}

/* ------------------------------------------------------------------ Coquille */

function showLogin() {
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#login-error').hidden = true;
  setTimeout(() => $('#login-email').focus(), 60);
}

function showApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#user-name').textContent = state.user.name;
  $('#user-role').textContent = state.user.role === 'admin' ? 'Administrateur' : 'Opérateur';
  $$('[data-admin-only]').forEach((element) => {
    element.hidden = state.user.role !== 'admin';
  });
  navigate('dashboard');
}

let toastTimer;
function toast(message, isError = false) {
  const element = $('#toast');
  element.textContent = message;
  element.className = `toast${isError ? ' toast--error' : ''}`;
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.hidden = true; }, 3600);
}

/* --------------------------------------------------------------- Modales */

function openModal({ title, body, submitLabel = 'Enregistrer', onSubmit }) {
  const dialog = $('#modal');
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = body;
  $('#modal-error').hidden = true;
  $('#modal-submit').textContent = submitLabel;
  $('#modal-submit').disabled = false;

  $('#modal-form').onsubmit = async (event) => {
    event.preventDefault();
    const submit = $('#modal-submit');
    submit.disabled = true;
    try {
      await onSubmit(new FormData(event.target));
      dialog.close();
    } catch (error) {
      const element = $('#modal-error');
      element.textContent = label(error);
      element.hidden = false;
    } finally {
      submit.disabled = false;
    }
  };

  dialog.showModal();
}

function confirmAction({ title, text, okLabel = 'Confirmer' }) {
  return new Promise((resolve) => {
    const dialog = $('#confirm');
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    $('#confirm-ok').textContent = okLabel;
    $('#confirm-form').onsubmit = (event) => {
      event.preventDefault();
      dialog.close();
      done(true);
    };
    $('#confirm-cancel').onclick = () => {
      dialog.close();
      done(false);
    };
    dialog.onclose = () => done(false);

    dialog.showModal();
  });
}

/* ------------------------------------------------------------------- Vues */

const VIEWS = {
  dashboard: { title: 'Tableau de bord', render: viewDashboard },
  zones: { title: 'Zones Wi-Fi', render: viewZones },
  plans: { title: 'Forfaits', render: viewPlans },
  tickets: { title: 'Tickets', render: viewTickets },
  sessions: { title: 'Sessions', render: viewSessions },
  users: { title: 'Utilisateurs', render: viewUsers },
};

async function navigate(view) {
  const entry = VIEWS[view] || VIEWS.dashboard;
  state.view = view;
  $$('#nav button').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.view === view);
  });
  $('#view-title').textContent = entry.title;
  $('#view').innerHTML = '<p class="loading">Chargement…</p>';

  try {
    await entry.render();
  } catch (error) {
    $('#view').innerHTML = `<div class="panel"><p class="error">${esc(label(error))}</p></div>`;
  }
}

function stat(title, value, hint) {
  return `
    <div class="stat">
      <div class="stat__label">${esc(title)}</div>
      <div class="stat__value">${esc(value)}</div>
      <div class="stat__hint">${esc(hint)}</div>
    </div>`;
}

function statusTag(status) {
  const map = {
    unused: ['Disponible', 'tag--accent'],
    active: ['Actif', 'tag--ok'],
    expired: ['Expiré', 'tag--warn'],
    revoked: ['Révoqué', 'tag--bad'],
    ended: ['Terminée', ''],
  };
  const [text, className] = map[status] || [status, ''];
  return `<span class="tag ${className}">${esc(text)}</span>`;
}

/* Tableau de bord */
async function viewDashboard() {
  const [data, active] = await Promise.all([
    api('/api/stats'),
    api('/api/tickets?status=active&limit=5'),
  ]);

  $('#view').innerHTML = `
    <div class="stat-grid">
      ${stat('Revenu du jour', fmtMoney(data.today.revenue), `${data.today.tickets} ticket(s) vendu(s)`)}
      ${stat('Sessions actives', fmtNumber(data.activeSessions), 'clients connectés')}
      ${stat('Zones actives', fmtNumber(data.zones), 'hotspots en service')}
      ${stat('Forfaits actifs', fmtNumber(data.plans), 'au catalogue')}
    </div>
    <div class="panel">
      <div class="panel__head">
        <h2>Tickets actifs</h2>
        <a class="link" href="#" data-goto="tickets">Gérer →</a>
      </div>
      <div class="table-wrap">${ticketsTable(active.tickets, true)}</div>
    </div>
    <div class="panel">
      <div class="panel__head">
        <h2>Derniers tickets</h2>
        <a class="link" href="#" data-goto="tickets">Tout voir →</a>
      </div>
      <div class="table-wrap">${ticketsTable(data.recent, true)}</div>
    </div>`;

  $$('[data-goto]').forEach((element) => {
    element.addEventListener('click', (event) => {
      event.preventDefault();
      navigate(element.dataset.goto);
    });
  });
}

/* Zones */
async function viewZones() {
  const { zones } = await api('/api/zones');
  state.zones = zones;
  const isAdmin = state.user.role === 'admin';

  $('#view').innerHTML = `
    <div class="panel">
      <div class="panel__head">
        <h2>Zones Wi-Fi</h2>
        ${isAdmin ? '<div class="panel__actions"><button class="btn btn--primary btn--sm" data-action="new-zone">Nouvelle zone</button></div>' : ''}
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr><th>Zone</th><th>SSID</th><th>Emplacement</th><th>Routeur</th><th>Sessions</th><th>Forfaits</th><th></th></tr>
          </thead>
          <tbody>
            ${zones.length ? zones.map(zoneRow).join('') : '<tr><td colspan="7" class="empty">Aucune zone pour le moment.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
}

function zoneRow(zone) {
  const isAdmin = state.user.role === 'admin';
  const router = zone.configured
    ? `<span class="mono">${esc(zone.router_host)}:${esc(zone.router_port)}</span>`
    : '<span class="tag">non configuré</span>';

  return `
    <tr>
      <td><strong>${esc(zone.name)}</strong>${zone.is_active ? '' : ' <span class="tag tag--warn">inactive</span>'}</td>
      <td class="mono">${esc(zone.ssid)}</td>
      <td class="muted">${esc(zone.location || '—')}</td>
      <td>${router}</td>
      <td>${fmtNumber(zone.active_sessions)}</td>
      <td>${fmtNumber(zone.plans_count)}</td>
      <td>
        <div class="row-actions">
          <button class="btn btn--ghost btn--sm" data-action="zone-test" data-id="${zone.id}">Tester</button>
          ${isAdmin ? `<button class="btn btn--ghost btn--sm" data-action="zone-edit" data-id="${zone.id}">Modifier</button>
          <button class="btn btn--ghost btn--sm" data-action="zone-delete" data-id="${zone.id}">Supprimer</button>` : ''}
        </div>
      </td>
    </tr>`;
}

function zoneForm(zone = {}) {
  return `
    <div class="field">
      <label for="zone-name">Nom de la zone</label>
      <input id="zone-name" name="name" value="${esc(zone.name || '')}" required />
    </div>
    <div class="form-grid">
      <div class="field">
        <label for="zone-ssid">SSID</label>
        <input id="zone-ssid" name="ssid" value="${esc(zone.ssid || '')}" required />
      </div>
      <div class="field">
        <label for="zone-location">Emplacement</label>
        <input id="zone-location" name="location" value="${esc(zone.location || '')}" />
      </div>
    </div>
    <div class="form-grid">
      <div class="field">
        <label for="zone-host">Adresse du routeur</label>
        <input id="zone-host" name="router_host" placeholder="192.168.88.1" value="${esc(zone.router_host || '')}" />
      </div>
      <div class="field">
        <label for="zone-port">Port REST</label>
        <input id="zone-port" name="router_port" type="number" min="1" max="65535" value="${zone.router_port || 80}" />
      </div>
    </div>
    <div class="form-grid">
      <div class="field">
        <label for="zone-user">Utilisateur routeur</label>
        <input id="zone-user" name="router_user" autocomplete="off" value="${esc(zone.router_user || '')}" />
      </div>
      <div class="field">
        <label for="zone-password">Mot de passe routeur</label>
        <input id="zone-password" name="router_password" type="password" autocomplete="new-password"
          placeholder="${zone.has_router_password ? 'laisser vide pour conserver' : ''}" />
      </div>
    </div>
    <div class="field--check">
      <input id="zone-active" type="checkbox" name="is_active" ${zone.is_active === false ? '' : 'checked'} />
      <label for="zone-active">Zone active</label>
    </div>`;
}

function openZone(zone) {
  openModal({
    title: zone ? 'Modifier la zone' : 'Nouvelle zone',
    body: zoneForm(zone || {}),
    submitLabel: zone ? 'Enregistrer' : 'Créer la zone',
    onSubmit: async (form) => {
      const payload = {
        name: form.get('name'),
        ssid: form.get('ssid'),
        location: form.get('location'),
        router_host: form.get('router_host'),
        router_port: Number(form.get('router_port')) || 80,
        router_user: form.get('router_user'),
        router_password: form.get('router_password'),
        is_active: form.get('is_active') === 'on',
      };
      if (zone) {
        await api(`/api/zones/${zone.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/api/zones', { method: 'POST', body: JSON.stringify(payload) });
      }
      toast(zone ? 'Zone mise à jour.' : 'Zone créée.');
      navigate('zones');
    },
  });
}

/* Forfaits */
async function viewPlans() {
  const [{ plans }, { zones }] = await Promise.all([api('/api/plans'), api('/api/zones')]);
  state.plans = plans;
  state.zones = zones;
  const isAdmin = state.user.role === 'admin';

  $('#view').innerHTML = `
    <div class="panel">
      <div class="panel__head">
        <h2>Forfaits</h2>
        ${isAdmin ? '<div class="panel__actions"><button class="btn btn--primary btn--sm" data-action="new-plan">Nouveau forfait</button></div>' : ''}
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr><th>Forfait</th><th>Zone</th><th>Prix</th><th>Durée</th><th>Débit</th><th>Profil routeur</th><th>État</th><th></th></tr>
          </thead>
          <tbody>
            ${plans.length ? plans.map(planRow).join('') : '<tr><td colspan="8" class="empty">Aucun forfait pour le moment.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
}

function planRow(plan) {
  const isAdmin = state.user.role === 'admin';
  return `
    <tr>
      <td><strong>${esc(plan.name)}</strong></td>
      <td class="muted">${esc(plan.zone_name || '—')}</td>
      <td>${fmtMoney(plan.price_fcfa)}</td>
      <td>${fmtDuration(plan.duration_hours)}</td>
      <td>${plan.speed_mbps ? `${esc(plan.speed_mbps)} Mbps` : '—'}</td>
      <td class="mono">${esc(plan.router_profile || 'default')}</td>
      <td>${plan.is_active ? '<span class="tag tag--ok">actif</span>' : '<span class="tag tag--warn">inactif</span>'}</td>
      <td>
        <div class="row-actions">
          ${isAdmin ? `<button class="btn btn--ghost btn--sm" data-action="plan-edit" data-id="${plan.id}">Modifier</button>
          <button class="btn btn--ghost btn--sm" data-action="plan-delete" data-id="${plan.id}">Supprimer</button>` : ''}
        </div>
      </td>
    </tr>`;
}

function planForm(plan = {}) {
  const options = state.zones
    .map((zone) => `<option value="${zone.id}" ${Number(plan.zone_id) === zone.id ? 'selected' : ''}>${esc(zone.name)}</option>`)
    .join('');

  return `
    <div class="field">
      <label for="plan-zone">Zone</label>
      <select id="plan-zone" name="zone_id" required>${options}</select>
    </div>
    <div class="field">
      <label for="plan-name">Nom du forfait</label>
      <input id="plan-name" name="name" value="${esc(plan.name || '')}" required />
    </div>
    <div class="form-grid">
      <div class="field">
        <label for="plan-price">Prix (FCFA)</label>
        <input id="plan-price" name="price_fcfa" type="number" min="0" value="${plan.price_fcfa || ''}" required />
      </div>
      <div class="field">
        <label for="plan-duration">Durée (heures)</label>
        <input id="plan-duration" name="duration_hours" type="number" min="1" value="${plan.duration_hours || ''}" required />
      </div>
    </div>
    <div class="form-grid">
      <div class="field">
        <label for="plan-speed">Débit (Mbps)</label>
        <input id="plan-speed" name="speed_mbps" type="number" min="1" value="${plan.speed_mbps || ''}" />
      </div>
      <div class="field">
        <label for="plan-profile">Profil routeur</label>
        <input id="plan-profile" name="router_profile" value="${esc(plan.router_profile || 'default')}" />
      </div>
    </div>
    <div class="field">
      <label for="plan-description">Description (séparer les arguments par •)</label>
      <textarea id="plan-description" name="description">${esc(plan.description || '')}</textarea>
    </div>
    <div class="field--check">
      <input id="plan-active" type="checkbox" name="is_active" ${plan.is_active === false ? '' : 'checked'} />
      <label for="plan-active">Forfait actif</label>
    </div>`;
}

function openPlan(plan) {
  openModal({
    title: plan ? 'Modifier le forfait' : 'Nouveau forfait',
    body: planForm(plan || {}),
    submitLabel: plan ? 'Enregistrer' : 'Créer le forfait',
    onSubmit: async (form) => {
      const payload = {
        zone_id: Number(form.get('zone_id')),
        name: form.get('name'),
        price_fcfa: Number(form.get('price_fcfa')),
        duration_hours: Number(form.get('duration_hours')),
        speed_mbps: Number(form.get('speed_mbps')) || null,
        router_profile: form.get('router_profile'),
        description: form.get('description'),
        is_active: form.get('is_active') === 'on',
      };
      if (plan) {
        await api(`/api/plans/${plan.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/api/plans', { method: 'POST', body: JSON.stringify(payload) });
      }
      toast(plan ? 'Forfait mis à jour.' : 'Forfait créé.');
      navigate('plans');
    },
  });
}

/* Tickets */
async function viewTickets() {
  const [{ plans }, { tickets }] = await Promise.all([
    api('/api/plans'),
    api(`/api/tickets?status=${state.ticketFilter}`),
  ]);
  state.plans = plans;

  $('#view').innerHTML = `
    <div class="panel">
      <div class="panel__head">
        <h2>Tickets</h2>
        <div class="panel__actions">
          <select class="select" id="ticket-filter" aria-label="Filtrer par statut">
            <option value="all" ${state.ticketFilter === 'all' ? 'selected' : ''}>Tous les statuts</option>
            <option value="unused" ${state.ticketFilter === 'unused' ? 'selected' : ''}>Disponibles</option>
            <option value="active" ${state.ticketFilter === 'active' ? 'selected' : ''}>Actifs</option>
            <option value="expired" ${state.ticketFilter === 'expired' ? 'selected' : ''}>Expirés</option>
            <option value="revoked" ${state.ticketFilter === 'revoked' ? 'selected' : ''}>Révoqués</option>
          </select>
          <button class="btn btn--primary btn--sm" data-action="new-ticket">Générer des tickets</button>
        </div>
      </div>
      <div class="table-wrap">${ticketsTable(tickets)}</div>
    </div>`;

  $('#ticket-filter').addEventListener('change', (event) => {
    state.ticketFilter = event.target.value;
    navigate('tickets');
  });
}

function ticketsTable(tickets, compact = false) {
  if (!tickets.length) {
    return '<table class="table"><tbody><tr><td class="empty">Aucun ticket.</td></tr></tbody></table>';
  }

  const rows = tickets.map((ticket) => {
    const actions = compact ? '' : `
      <td>
        <div class="row-actions">
          <button class="btn btn--ghost btn--sm" data-action="ticket-copy" data-code="${esc(ticket.code)}">Copier</button>
          ${ticket.status === 'unused' ? `<button class="btn btn--ghost btn--sm" data-action="ticket-activate" data-id="${ticket.id}">Activer</button>` : ''}
          ${ticket.status === 'unused' || ticket.status === 'active'
            ? `<button class="btn btn--ghost btn--sm" data-action="ticket-revoke" data-id="${ticket.id}">Révoquer</button>`
            : ''}
          ${state.user.role === 'admin'
            ? `<button class="btn btn--ghost btn--sm" data-action="ticket-delete" data-id="${ticket.id}">Supprimer</button>`
            : ''}
        </div>
      </td>`;

    return `
      <tr>
        <td class="mono">${esc(ticket.code)}</td>
        <td>${esc(ticket.plan_name || '—')}</td>
        <td class="muted">${esc(ticket.zone_name || '—')}</td>
        <td class="muted">${esc(ticket.phone || '—')}</td>
        <td>${statusTag(ticket.status)}</td>
        <td class="muted">${fmtDate(ticket.created_at)}</td>
        <td class="muted">${fmtDate(ticket.expires_at)}</td>
        ${actions}
      </tr>`;
  }).join('');

  return `
    <table class="table">
      <thead>
        <tr><th>Code</th><th>Forfait</th><th>Zone</th><th>Téléphone</th><th>Statut</th><th>Créé le</th><th>Expire le</th>${compact ? '' : '<th></th>'}</tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function openTicketGenerator() {
  if (!state.plans.length) {
    toast('Créez d’abord un forfait.', true);
    return;
  }

  const options = state.plans
    .filter((plan) => plan.is_active)
    .map((plan) => `<option value="${plan.id}">${esc(plan.name)} — ${fmtMoney(plan.price_fcfa)}</option>`)
    .join('');

  openModal({
    title: 'Générer des tickets',
    body: `
      <div class="field">
        <label for="ticket-plan">Forfait</label>
        <select id="ticket-plan" name="plan_id" required>${options}</select>
      </div>
      <div class="form-grid">
        <div class="field">
          <label for="ticket-quantity">Quantité</label>
          <input id="ticket-quantity" name="quantity" type="number" min="1" max="100" value="10" required />
        </div>
        <div class="field">
          <label for="ticket-phone">Téléphone (optionnel)</label>
          <input id="ticket-phone" name="phone" type="tel" />
        </div>
      </div>`,
    submitLabel: 'Générer',
    onSubmit: async (form) => {
      const data = await api('/api/tickets', {
        method: 'POST',
        body: JSON.stringify({
          plan_id: Number(form.get('plan_id')),
          quantity: Number(form.get('quantity')),
          phone: form.get('phone') || null,
        }),
      });
      toast(`${data.tickets.length} ticket(s) généré(s).`);
      navigate('tickets');
    },
  });
}

/* Sessions */
async function viewSessions() {
  const [{ sessions }, { zones }] = await Promise.all([
    api(`/api/sessions?status=${state.sessionFilter}`),
    api('/api/zones'),
  ]);
  state.zones = zones;

  if (!zones.some((zone) => zone.id === state.routerZoneId)) {
    state.routerZoneId = zones.length ? zones[0].id : null;
  }

  const zoneOptions = zones
    .map((zone) => `<option value="${zone.id}" ${zone.id === state.routerZoneId ? 'selected' : ''}>${esc(zone.name)}</option>`)
    .join('');

  $('#view').innerHTML = `
    <div class="panel">
      <div class="panel__head">
        <h2>Sessions clients</h2>
        <div class="panel__actions">
          <select class="select" id="session-filter" aria-label="Filtrer les sessions">
            <option value="active" ${state.sessionFilter === 'active' ? 'selected' : ''}>Actives</option>
            <option value="ended" ${state.sessionFilter === 'ended' ? 'selected' : ''}>Terminées</option>
            <option value="all" ${state.sessionFilter === 'all' ? 'selected' : ''}>Toutes</option>
          </select>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr><th>Client</th><th>Code</th><th>Forfait</th><th>Zone</th><th>Début</th><th>Fin</th><th>Statut</th><th></th></tr>
          </thead>
          <tbody>
            ${sessions.length ? sessions.map(sessionRow).join('') : '<tr><td colspan="8" class="empty">Aucune session.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
    <div class="panel">
      <div class="panel__head">
        <h2>Sessions MikroTik</h2>
        <div class="panel__actions">
          ${zones.length ? `<select class="select" id="router-zone" aria-label="Zone du routeur">${zoneOptions}</select>` : ''}
          <button class="btn btn--ghost btn--sm" data-action="router-refresh">Actualiser</button>
        </div>
      </div>
      <div id="router-sessions"><p class="loading">Chargement…</p></div>
    </div>`;

  $('#session-filter').addEventListener('change', (event) => {
    state.sessionFilter = event.target.value;
    navigate('sessions');
  });

  const zoneSelect = $('#router-zone');
  if (zoneSelect) {
    zoneSelect.addEventListener('change', (event) => {
      state.routerZoneId = Number(event.target.value);
      loadRouterSessions(state.routerZoneId);
    });
  }

  if (state.routerZoneId) loadRouterSessions(state.routerZoneId);
  else $('#router-sessions').innerHTML = '<p class="loading">Aucune zone configurée.</p>';
}

async function loadRouterSessions(zoneId) {
  const box = $('#router-sessions');
  if (!box) return;
  box.innerHTML = '<p class="loading">Interrogation du routeur…</p>';

  try {
    const data = await api(`/api/sessions/router?zone_id=${zoneId}`);
    if (!data.configured) {
      box.innerHTML = '<p class="loading">Aucun routeur configuré pour cette zone.</p>';
      return;
    }
    if (!data.ok) {
      box.innerHTML = `<p class="error">${esc(data.error || 'Routeur injoignable.')}</p>`;
      return;
    }
    box.innerHTML = routerSessionsTable(data.sessions, zoneId);
  } catch (error) {
    box.innerHTML = `<p class="error">${esc(label(error))}</p>`;
  }
}

function routerSessionsTable(sessions, zoneId) {
  if (!sessions.length) {
    return '<table class="table"><tbody><tr><td class="empty">Aucun client connecté sur le routeur.</td></tr></tbody></table>';
  }

  const rows = sessions.map((session) => `
    <tr>
      <td class="mono">${esc(session.user || '—')}</td>
      <td class="mono">${esc(session.address || '—')}</td>
      <td class="mono">${esc(session.mac || '—')}</td>
      <td class="muted">${esc(session.profile || '—')}</td>
      <td class="muted">${esc(session.uptime || '—')}</td>
      <td>${fmtNumber(session.data_used_mb)} Mo</td>
      <td>
        <button class="btn btn--ghost btn--sm" data-action="router-disconnect"
          data-zone="${zoneId}" data-id="${esc(session.id)}" data-user="${esc(session.user)}">Déconnecter</button>
      </td>
    </tr>`).join('');

  return `
    <table class="table">
      <thead><tr><th>Utilisateur</th><th>Adresse</th><th>MAC</th><th>Profil</th><th>Temps</th><th>Données</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function sessionRow(session) {
  return `
    <tr>
      <td class="mono">${esc(session.client_ip || '—')}</td>
      <td class="mono">${esc(session.ticket_code || '—')}</td>
      <td>${esc(session.plan_name || '—')}</td>
      <td class="muted">${esc(session.zone_name || '—')}</td>
      <td class="muted">${fmtDate(session.started_at)}</td>
      <td class="muted">${fmtDate(session.ended_at)}</td>
      <td>${statusTag(session.status)}</td>
      <td>
        <div class="row-actions">
          ${session.status === 'active'
            ? `<button class="btn btn--ghost btn--sm" data-action="session-status" data-id="${session.id}">Statut</button>
               <button class="btn btn--ghost btn--sm" data-action="session-end" data-id="${session.id}">Terminer</button>`
            : ''}
        </div>
      </td>
    </tr>`;
}

/* Utilisateurs */
async function viewUsers() {
  if (state.user.role !== 'admin') {
    $('#view').innerHTML = '<div class="panel"><p class="error">Accès réservé aux administrateurs.</p></div>';
    return;
  }

  const { users } = await api('/api/users');
  $('#view').innerHTML = `
    <div class="panel">
      <div class="panel__head">
        <h2>Utilisateurs</h2>
        <div class="panel__actions">
          <button class="btn btn--primary btn--sm" data-action="new-user">Nouvel utilisateur</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Nom</th><th>Email</th><th>Rôle</th><th>Créé le</th><th></th></tr></thead>
          <tbody>
            ${users.map((user) => `
              <tr>
                <td><strong>${esc(user.name)}</strong>${user.id === state.user.id ? ' <span class="tag">vous</span>' : ''}</td>
                <td class="muted">${esc(user.email)}</td>
                <td>${user.role === 'admin' ? '<span class="tag tag--accent">Administrateur</span>' : '<span class="tag">Opérateur</span>'}</td>
                <td class="muted">${fmtDate(user.created_at)}</td>
                <td>
                  ${user.id === state.user.id ? '' : `<button class="btn btn--ghost btn--sm" data-action="user-delete" data-id="${user.id}">Supprimer</button>`}
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
}

function openUser() {
  openModal({
    title: 'Nouvel utilisateur',
    body: `
      <div class="field">
        <label for="user-name">Nom</label>
        <input id="user-name" name="name" required />
      </div>
      <div class="field">
        <label for="user-email">Email</label>
        <input id="user-email" name="email" type="email" autocomplete="off" required />
      </div>
      <div class="form-grid">
        <div class="field">
          <label for="user-password">Mot de passe</label>
          <input id="user-password" name="password" type="password" minlength="8" autocomplete="new-password" required />
        </div>
        <div class="field">
          <label for="user-role">Rôle</label>
          <select id="user-role" name="role">
            <option value="operator">Opérateur</option>
            <option value="admin">Administrateur</option>
          </select>
        </div>
      </div>`,
    submitLabel: 'Créer le compte',
    onSubmit: async (form) => {
      await api('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          name: form.get('name'),
          email: form.get('email'),
          password: form.get('password'),
          role: form.get('role'),
        }),
      });
      toast('Compte créé.');
      navigate('users');
    },
  });
}

/* --------------------------------------------------------------- Actions */

function routerToast(router, message) {
  if (router && router.configured && !router.ok) {
    toast(`${message} — routeur : ${router.error}`, true);
  } else if (router && router.configured && router.ok) {
    toast(`${message} — routeur mis à jour.`);
  } else {
    toast(message);
  }
}

$('#view').addEventListener('click', async (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const { action, id } = target.dataset;

  try {
    switch (action) {
      case 'new-zone':
        return openZone(null);

      case 'zone-edit':
        return openZone(state.zones.find((zone) => zone.id === Number(id)));

      case 'zone-delete': {
        const zone = state.zones.find((item) => item.id === Number(id));
        const confirmed = await confirmAction({
          title: 'Supprimer la zone',
          text: `La zone « ${zone.name} », ses forfaits et ses tickets seront définitivement supprimés.`,
          okLabel: 'Supprimer',
        });
        if (!confirmed) return;
        await api(`/api/zones/${id}`, { method: 'DELETE' });
        toast('Zone supprimée.');
        return navigate('zones');
      }

      case 'zone-test': {
        const result = await api(`/api/zones/${id}/test`, { method: 'POST' });
        if (!result.configured) return toast('Aucun routeur configuré pour cette zone.', true);
        if (!result.ok) return toast(`Routeur injoignable : ${result.error}`, true);
        return toast(`Routeur joignable${result.board ? ` — ${result.board}` : ''}${result.version ? ` (RouterOS ${result.version})` : ''}.`);
      }

      case 'new-plan':
        return openPlan(null);

      case 'plan-edit':
        return openPlan(state.plans.find((plan) => plan.id === Number(id)));

      case 'plan-delete': {
        const plan = state.plans.find((item) => item.id === Number(id));
        const confirmed = await confirmAction({
          title: 'Supprimer le forfait',
          text: `Le forfait « ${plan.name} » sera supprimé. Les tickets existants restent valables.`,
          okLabel: 'Supprimer',
        });
        if (!confirmed) return;
        await api(`/api/plans/${id}`, { method: 'DELETE' });
        toast('Forfait supprimé.');
        return navigate('plans');
      }

      case 'new-ticket':
        return openTicketGenerator();

      case 'ticket-copy':
        await navigator.clipboard.writeText(target.dataset.code);
        return toast('Code copié.');

      case 'ticket-activate': {
        const result = await api(`/api/tickets/${id}/activate`, { method: 'POST' });
        routerToast(result.router, 'Ticket activé.');
        return navigate('tickets');
      }

      case 'ticket-revoke': {
        const confirmed = await confirmAction({
          title: 'Révoquer le ticket',
          text: 'Le client sera déconnecté et le code ne pourra plus être utilisé.',
          okLabel: 'Révoquer',
        });
        if (!confirmed) return;
        const result = await api(`/api/tickets/${id}/revoke`, { method: 'POST' });
        routerToast(result.router, 'Ticket révoqué.');
        return navigate('tickets');
      }

      case 'ticket-delete': {
        const confirmed = await confirmAction({
          title: 'Supprimer le ticket',
          text: 'Le ticket et sa session seront définitivement supprimés.',
          okLabel: 'Supprimer',
        });
        if (!confirmed) return;
        const result = await api(`/api/tickets/${id}`, { method: 'DELETE' });
        routerToast(result.router, 'Ticket supprimé.');
        return navigate('tickets');
      }

      case 'session-status': {
        const result = await api(`/api/sessions/${id}/status`);
        const router = result.router || {};
        if (!router.configured) return toast('Aucun routeur configuré pour cette zone.', true);
        if (!router.ok) return toast(`Statut indisponible : ${router.error}`, true);
        if (!router.online) return toast('Client hors ligne sur le routeur.');
        return toast(`En ligne — ${fmtNumber(router.data_used_mb)} Mo consommés${router.uptime ? ` • ${router.uptime}` : ''}.`);
      }

      case 'session-end': {
        const confirmed = await confirmAction({
          title: 'Terminer la session',
          text: 'Le client sera déconnecté du hotspot.',
          okLabel: 'Terminer',
        });
        if (!confirmed) return;
        const result = await api(`/api/sessions/${id}/end`, { method: 'POST' });
        routerToast(result.router, 'Session terminée.');
        return navigate('sessions');
      }

      case 'router-refresh':
        if (!state.routerZoneId) return toast('Aucune zone configurée.', true);
        return loadRouterSessions(state.routerZoneId);

      case 'router-disconnect': {
        const zoneId = Number(target.dataset.zone);
        const user = target.dataset.user;
        const confirmed = await confirmAction({
          title: 'Déconnecter la session',
          text: `Le client « ${user} » sera déconnecté du routeur.`,
          okLabel: 'Déconnecter',
        });
        if (!confirmed) return;
        const result = await api('/api/sessions/router/disconnect', {
          method: 'POST',
          body: JSON.stringify({ zone_id: zoneId, id: target.dataset.id, user }),
        });
        if (!result.ok) return toast(`Déconnexion impossible : ${result.error}`, true);
        toast(result.ended ? 'Session déconnectée et clôturée.' : 'Session routeur déconnectée.');
        return loadRouterSessions(zoneId);
      }

      case 'new-user':
        return openUser();

      case 'user-delete': {
        const confirmed = await confirmAction({
          title: 'Supprimer le compte',
          text: 'Ce compte ne pourra plus se connecter à l’administration.',
          okLabel: 'Supprimer',
        });
        if (!confirmed) return;
        await api(`/api/users/${id}`, { method: 'DELETE' });
        toast('Compte supprimé.');
        return navigate('users');
      }

      default:
        return undefined;
    }
  } catch (error) {
    toast(label(error), true);
  }
});

/* -------------------------------------------------------------- Démarrage */

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const error = $('#login-error');
  error.hidden = true;

  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
    });
    state.user = data.user;
    event.target.reset();
    showApp();
  } catch (err) {
    error.textContent = label(err);
    error.hidden = false;
  }
});

$('#change-password').addEventListener('click', () => {
  openModal({
    title: 'Changer mon mot de passe',
    body: `
      <div class="field">
        <label for="current-password">Mot de passe actuel</label>
        <input id="current-password" name="current_password" type="password" autocomplete="current-password" required />
      </div>
      <div class="field">
        <label for="new-password">Nouveau mot de passe</label>
        <input id="new-password" name="new_password" type="password" minlength="8" autocomplete="new-password" required />
      </div>`,
    submitLabel: 'Mettre à jour',
    onSubmit: async (form) => {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: form.get('current_password'),
          new_password: form.get('new_password'),
        }),
      });
      toast('Mot de passe mis à jour.');
    },
  });
});

$('#logout').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  state.user = null;
  showLogin();
});

$('#nav').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-view]');
  if (!button) return;
  navigate(button.dataset.view);
});

(async function boot() {
  try {
    const data = await api('/api/auth/me');
    if (data.user) {
      state.user = data.user;
      showApp();
      return;
    }
  } catch { /* ignore */ }
  showLogin();
})();
