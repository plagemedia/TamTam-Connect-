/* Portail captif Tam-Tam Hotspot G-B — interactions. */
(() => {
  const plans = JSON.parse(document.getElementById('plans-data').textContent || '[]');
  const state = { selectedId: null, lastCode: null, busy: false };

  const $ = (id) => document.getElementById(id);
  const STATUS_LABELS = { unused: 'Pas encore activé', active: 'Actif', expired: 'Expiré', revoked: 'Révoqué' };

  const fmtPrice = (value) => new Intl.NumberFormat('fr-FR').format(Number(value) || 0);
  const fmtDate = (iso) => {
    if (!iso) return '—';
    const date = new Date(iso);
    return Number.isNaN(date.getTime())
      ? '—'
      : date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  };
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
  ));

  let toastTimer;
  function toast(message) {
    const element = $('toast');
    element.textContent = message;
    element.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('is-visible'), 3200);
  }

  /* ---------- Sélection du forfait ---------- */

  function selectPlan(planId) {
    state.selectedId = planId;
    document.querySelectorAll('[data-card]').forEach((card) => {
      const selected = Number(card.dataset.card) === planId;
      card.classList.toggle('is-selected', selected);
      const cta = card.querySelector('[data-plan]');
      if (cta) {
        cta.textContent = selected ? 'Sélectionné ✓' : 'Choisir ce forfait';
        cta.setAttribute('aria-pressed', String(selected));
      }
    });

    const plan = plans.find((item) => item.id === planId);
    if (!plan) return;
    $('selection-name').textContent = plan.name;
    $('selection-meta').textContent = `${plan.duration} · ${plan.price} FCFA`;
    $('pay-amount').textContent = `${plan.price} F`;
  }

  /* ---------- Paiement ---------- */

  function showError(message) {
    const error = $('form-error');
    error.textContent = message;
    error.hidden = !message;
  }

  function showResult(data) {
    state.lastCode = data.code;
    $('result-code').textContent = data.code;
    $('result-plan').textContent = [data.plan_name, `${fmtPrice(data.price_fcfa)} FCFA`]
      .filter(Boolean)
      .join(' · ');
    $('result-ssid').textContent = data.zone ? data.zone.ssid : 'TamTam_GB';
    $('result-expires').textContent = fmtDate(data.expires_at);
    $('copy-button').textContent = 'Copier';

    const warn = $('result-warn');
    const router = data.router || {};
    if (router.configured && !router.ok) {
      warn.textContent = `Le code est enregistré, mais le routeur n’a pas pu être mis à jour : ${router.error || 'erreur inconnue'}.`;
      warn.hidden = false;
    } else {
      warn.hidden = true;
      warn.textContent = '';
    }

    const result = $('result');
    result.hidden = false;
    result.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function payNow(event) {
    event.preventDefault();
    if (state.busy) return;

    const phone = $('phone').value.trim();
    showError('');

    if (!state.selectedId) {
      showError('Choisissez un forfait avant de payer.');
      return;
    }
    if (phone.replace(/\D/g, '').length < 8) {
      showError('Entrez un numéro Mobile Money valide (8 chiffres minimum).');
      return;
    }

    const button = $('pay-button');
    const label = button.querySelector('span');
    const original = label.textContent;
    state.busy = true;
    button.disabled = true;
    label.textContent = 'Paiement en cours…';

    try {
      const response = await fetch('/api/public/purchase', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ plan_id: state.selectedId, phone }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        showError(data.error === 'invalid_phone'
          ? 'Ce numéro semble invalide. Vérifiez-le et réessayez.'
          : 'Le paiement a échoué. Réessayez dans un instant.');
        return;
      }

      showResult(data);
      $('phone').value = '';
    } catch {
      showError('Connexion impossible. Vérifiez votre réseau et réessayez.');
    } finally {
      state.busy = false;
      button.disabled = false;
      label.textContent = original;
    }
  }

  /* ---------- Suivi d'un ticket ---------- */

  async function checkStatus(event) {
    event.preventDefault();
    const code = $('status-code').value.trim().toUpperCase();
    const box = $('status-result');
    if (!code) return;

    box.hidden = false;
    box.innerHTML = '<p class="lookup__hint">Vérification…</p>';

    try {
      const response = await fetch(`/api/public/session/${encodeURIComponent(code)}`);
      if (response.status === 404) {
        box.innerHTML = '<p class="lookup__hint">Aucun ticket ne correspond à ce code.</p>';
        return;
      }
      if (!response.ok) {
        box.innerHTML = '<p class="lookup__hint">Vérification impossible pour le moment.</p>';
        return;
      }

      const data = await response.json();
      const rows = [
        ['Statut', STATUS_LABELS[data.status] || data.status],
        ['Forfait', data.plan_name || '—'],
        ['Valable jusqu’au', fmtDate(data.expires_at)],
      ];
      if (data.session) rows.push(['Session', data.session.status === 'active' ? 'En cours' : 'Terminée']);
      if (data.router && data.router.configured && data.router.ok) {
        rows.push(['Routeur', data.router.online ? 'Client en ligne' : 'Client hors ligne']);
      }

      box.innerHTML = rows
        .map(([label, value]) => `<div class="lookup__row"><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`)
        .join('');
    } catch {
      box.innerHTML = '<p class="lookup__hint">Connexion impossible. Réessayez.</p>';
    }
  }

  /* ---------- Écouteurs ---------- */

  document.querySelectorAll('[data-plan]').forEach((button) => {
    button.addEventListener('click', () => selectPlan(Number(button.dataset.plan)));
  });

  $('pay-form').addEventListener('submit', payNow);
  $('status-form').addEventListener('submit', checkStatus);

  $('copy-button').addEventListener('click', async () => {
    if (!state.lastCode) return;
    const button = $('copy-button');
    try {
      await navigator.clipboard.writeText(state.lastCode);
      button.textContent = 'Copié ✓';
    } catch {
      button.textContent = 'Copie impossible';
    }
    setTimeout(() => { button.textContent = 'Copier'; }, 1800);
  });

  document.querySelectorAll('[data-service]').forEach((button) => {
    button.addEventListener('click', () => {
      toast(state.selectedId
        ? 'Ce service sera disponible après activation de votre forfait.'
        : 'Sélectionnez d’abord un forfait.');
    });
  });

  if (plans.length) selectPlan(plans[Math.min(1, plans.length - 1)].id);
})();
