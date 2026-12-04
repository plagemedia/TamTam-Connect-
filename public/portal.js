const state = { plans: [], selectedId: null, zone: null, busy: false };

const fmtPrice = (value) => new Intl.NumberFormat('fr-FR').format(Number(value) || 0);
const fmtDuration = (hours) => (hours % 24 === 0 ? `${hours / 24} jour${hours / 24 > 1 ? 's' : ''}` : `${hours} heures`);

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
  ));
}

function cardHtml(plan) {
  const features = (plan.description || '').split('•').map((part) => part.trim()).filter(Boolean);
  return `
    <article class="card" data-card="${plan.id}">
      <span class="card__tag">${esc(plan.name)}</span>
      <p class="card__price">${fmtPrice(plan.price_fcfa)}<span>FCFA</span></p>
      <p class="card__duration">${fmtDuration(plan.duration_hours)} d'accès</p>
      <ul class="card__features">${features.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
      <button class="btn btn--ghost card__cta" type="button" data-plan="${plan.id}">Choisir ce forfait</button>
    </article>`;
}

function renderPlans() {
  const grid = document.getElementById('plans');

  if (!state.plans.length) {
    grid.innerHTML = '<p class="plans-empty">Aucun forfait disponible pour le moment.</p>';
    return;
  }

  grid.innerHTML = state.plans.map(cardHtml).join('');
  grid.querySelectorAll('[data-plan]').forEach((button) => {
    button.addEventListener('click', () => selectPlan(Number(button.dataset.plan)));
  });

  const preferred = state.plans[Math.min(1, state.plans.length - 1)];
  selectPlan(preferred.id);

  document.getElementById('zone-plans').textContent = state.plans
    .map((plan) => `${fmtPrice(plan.price_fcfa)} F`)
    .join(' · ');
}

function selectPlan(planId) {
  state.selectedId = planId;
  document.querySelectorAll('[data-card]').forEach((card) => {
    card.classList.toggle('selected', Number(card.dataset.card) === planId);
  });

  const plan = state.plans.find((item) => item.id === planId);
  const summary = document.getElementById('summary');
  if (!plan) {
    summary.textContent = 'Aucun forfait sélectionné.';
    return;
  }

  const speed = plan.speed_mbps ? `Vitesse : jusqu'à ${plan.speed_mbps} Mbps. ` : '';
  summary.textContent = `Forfait ${plan.name} (${fmtPrice(plan.price_fcfa)} FCFA) — ${fmtDuration(plan.duration_hours)}. ${speed}Entrez votre numéro et appuyez sur Payer.`;
  hideResult();
}

function hideResult() {
  const result = document.getElementById('result');
  result.hidden = true;
  result.innerHTML = '';
}

function showError(message) {
  const error = document.getElementById('form-error');
  error.textContent = message;
  error.hidden = !message;
}

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

function showResult(data) {
  const result = document.getElementById('result');
  const routerWarning = data.router && data.router.configured && !data.router.ok
    ? `<p class="result__warn">Le code est enregistré, mais le routeur n'a pas pu être mis à jour : ${esc(data.router.error || 'erreur inconnue')}</p>`
    : '';

  result.innerHTML = `
    <div class="result__head">
      <span class="result__check" aria-hidden="true">✓</span>
      <div>
        <div class="result__title">Paiement confirmé</div>
        <div class="result__sub">${esc(data.plan_name)} — ${fmtPrice(data.price_fcfa)} FCFA · ${fmtDuration(data.duration_hours)}</div>
      </div>
    </div>
    <div class="result__code-label">Votre code d'accès</div>
    <div class="result__code">
      <span>${esc(data.code)}</span>
      <button class="result__copy" type="button" data-copy="${esc(data.code)}">Copier</button>
    </div>
    <p class="result__hint">Connectez-vous au réseau <strong>${esc(data.zone ? data.zone.ssid : '')}</strong> et saisissez ce code sur la page de connexion. Valable jusqu'au ${formatDate(data.expires_at)}.</p>
    ${routerWarning}`;

  result.hidden = false;
  result.scrollIntoView({ behavior: 'smooth', block: 'center' });

  const copyButton = result.querySelector('[data-copy]');
  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(copyButton.dataset.copy);
      copyButton.textContent = 'Copié';
      setTimeout(() => { copyButton.textContent = 'Copier'; }, 1500);
    } catch {
      copyButton.textContent = 'Copie impossible';
    }
  });
}

async function payNow() {
  if (state.busy) return;

  const input = document.getElementById('phone');
  const button = document.getElementById('pay-button');
  const phone = input.value.trim();
  showError('');

  if (!state.selectedId) {
    showError('Choisissez un forfait avant de payer.');
    return;
  }
  if (phone.replace(/\D/g, '').length < 8) {
    showError('Entrez un numéro Mobile Money valide.');
    return;
  }

  state.busy = true;
  button.disabled = true;
  button.textContent = 'Paiement…';

  try {
    const response = await fetch('/api/public/purchase', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ plan_id: state.selectedId, phone }),
    });
    const data = await response.json();
    if (!response.ok) {
      showError(data.error === 'invalid_phone' ? 'Numéro invalide.' : 'Le paiement a échoué. Réessayez.');
      return;
    }
    showResult(data);
    input.value = '';
  } catch {
    showError('Connexion impossible. Vérifiez votre réseau et réessayez.');
  } finally {
    state.busy = false;
    button.disabled = false;
    button.textContent = 'Payer';
  }
}

async function loadPlans() {
  try {
    const response = await fetch('/api/public/plans');
    if (!response.ok) throw new Error('http');
    const data = await response.json();
    state.plans = data.plans || [];
    state.zone = data.zone;

    if (state.zone) {
      document.getElementById('zone-ssid').textContent = state.zone.ssid;
      document.title = `${state.zone.name} — Portail captif`;
    }
    renderPlans();
  } catch {
    document.getElementById('plans').innerHTML =
      '<p class="plans-empty">Impossible de charger les forfaits. Rafraîchissez la page ou contactez le support.</p>';
  }
}

document.getElementById('pay-button').addEventListener('click', payNow);
document.getElementById('phone').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') payNow();
});

document.querySelectorAll('[data-service]').forEach((button) => {
  button.addEventListener('click', () => {
    if (!state.selectedId) {
      window.alert('Sélectionnez d\'abord un forfait.');
      return;
    }
    window.alert('Ce service sera disponible après activation de votre forfait.');
  });
});

loadPlans();
