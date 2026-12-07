(function () {
  if (window.__escaRendererLoaded) return;
  window.__escaRendererLoaded = true;

  try { if (localStorage.getItem('esca_theme') === 'sombre') document.documentElement.dataset.theme = 'dark'; } catch (e) { /* ignoré */ }
  document.querySelectorAll('img[data-hide-error]').forEach((img) => {
    const hide = () => { img.style.display = 'none'; };
    img.addEventListener('error', hide);
    if (img.complete && img.naturalWidth === 0) hide();
  });

  const $ = (id) => { const el = document.getElementById(id); if (el) return el; console.warn('Élément manquant : #' + id); return document.createElement('div'); };
  const api = window.api;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const today = () => new Date().toLocaleDateString('en-CA');
  const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  const ar = (n) => Number(n || 0).toLocaleString('fr-FR') + ' Ar';
  const list = (x) => (Array.isArray(x) ? x : []);
  const anneeScolaire = () => { const y = new Date().getFullYear(); return `${y}-${y + 1}`; };
  const initials = (nom, prenom) => (((prenom || '')[0] || '') + ((nom || '')[0] || '')).toUpperCase();

  function relDate(d) {
    if (!d) return '';
    const n = daysBetween(d, today());
    if (n === 0) return "aujourd'hui";
    if (n === 1) return 'hier';
    if (n > 1 && n <= 14) return `il y a ${n} jours`;
    return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  }

  const state = {
    params: {}, page: 'dashboard', filter: 'tous', rows: {}, planData: [], hl: null,
    reader: null, pickExId: null, retourCtx: null, exLivreId: null, ficheId: null,
    tabEleve: 'eleve-existant', tabLivre: 'livre-existant', alerts: null,
    tempPhotoPath: null
  };

  const ICONS = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M7 12h10"/>',
    loans: '<path d="M4 8h14m0 0l-4-4m4 4l-4 4"/><path d="M20 16H6m0 0l4-4m-4 4l4 4"/>',
    map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 1.8L21.5 18.5l-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/>',
    printer: '<path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7z"/>',
    download: '<path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14"/>',
    upload: '<path d="M12 16V5m0 0l-4 4m4-4l4 4M5 20h14"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    send: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14h2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
    percent: '<path d="M19 5L5 19"/><circle cx="7" cy="7" r="2"/><circle cx="17" cy="17" r="2"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  function paintIcons(root = document) {
    root.querySelectorAll('[data-icon]').forEach((el) => {
      if (el.querySelector(':scope > svg')) return;
      el.insertAdjacentHTML('afterbegin', svg(el.dataset.icon));
    });
  }

  function toast(msg, type = '') {
    const el = document.createElement('div');
    el.className = 'toast-item ' + type;
    el.textContent = msg;
    $('toast').appendChild(el);
    setTimeout(() => el.remove(), type === 'err' ? 6000 : 3500);
  }

  function ok(res, successMsg) {
    if (res && res.ok === false) { toast(res.error || 'Erreur', 'err'); return false; }
    if (successMsg) toast(successMsg);
    return true;
  }

  let audioCtx = null;
  function beep(good = true) {
    if (state.params.son === '0') return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      const t = audioCtx.currentTime;
      o.type = 'sine';
      o.frequency.value = good ? 880 : 220;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.15, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (good ? 0.14 : 0.32));
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t); o.stop(t + (good ? 0.16 : 0.34));
    } catch (e) { /* pas d'audio disponible */ }
  }

  function countUp(el, target, fmt = (n) => String(n)) {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !target || typeof requestAnimationFrame !== 'function') { el.textContent = fmt(target || 0); return; }
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / 700);
      el.textContent = fmt(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  const openModal = (id) => $(id).classList.add('active');
  const closeModal = (id) => $(id).classList.remove('active');

  function applyTheme(t) {
    document.documentElement.dataset.theme = t === 'sombre' ? 'dark' : 'light';
    try { localStorage.setItem('esca_theme', t === 'sombre' ? 'sombre' : 'clair'); } catch (e) { /* ignoré */ }
    $('theme-btn').innerHTML = svg(t === 'sombre' ? 'sun' : 'moon');
  }
  $('theme-btn').addEventListener('click', async () => {
    const t = state.params.theme === 'sombre' ? 'clair' : 'sombre';
    state.params.theme = t;
    applyTheme(t);
    await api.setParams({ theme: t });
  });

  function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
  }

  function tickClock() {
    const d = new Date();
    $('clock-time').textContent = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const date = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    $('clock-date').textContent = date;
    $('top-greeting').textContent = `${greeting()} · ${date}`;
  }

  const loaders = {
    dashboard: () => loadStats(),
    scan: () => { renderReader(); $('scan-input').focus(); },
    emprunts: () => { loadEmprunts($('search-emprunt').value); loadPenalites(); },
    eleves: () => loadEleves($('search-eleve').value),
    livres: () => loadLivres($('search-livre').value),
    historique: () => loadHistory($('search-histo').value),
    parametres: () => loadParams(),
    assistant: () => $('ia-input').focus()
  };

  function go(page) {
    state.page = page;
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
    document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + page));
    $('bell-panel').hidden = true;
    if (loaders[page]) loaders[page]();
    loadAlerts();
  }
  document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => go(b.dataset.page)));
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  const refresh = () => { if (loaders[state.page]) loaders[state.page](); loadAlerts(); };

  async function loadStats() {
    const s = await api.dbStats();
    if (!s || s.ok === false) return;

    $('hero-title').textContent = `${greeting()} !`;
    const parts = [];
    if (s.enRetard) parts.push(`${s.enRetard} livre${s.enRetard > 1 ? 's' : ''} en retard`);
    if (s.nbBientot) parts.push(`${s.nbBientot} à rendre d'ici 2 jours`);
    if (s.penalitesDues) parts.push(`${ar(s.penalitesDues)} de pénalités à encaisser`);
    $('hero-sub').textContent = parts.length ? parts.join(' · ') : 'Tout est en ordre : aucun retard à signaler.';

    const kpi = (icon, label, id, cls = '') => `<div class="card kpi ${cls}"><div class="kpi-ico">${svg(icon)}</div>
      <div><div class="card-label">${label}</div><div class="card-value" id="${id}">0</div></div></div>`;
    $('dash-cards').innerHTML =
      kpi('users', 'Élèves', 'k-eleves') + kpi('book', 'Titres au catalogue', 'k-livres') +
      kpi('layers', 'Exemplaires disponibles', 'k-dispo') + kpi('loans', 'Emprunts en cours', 'k-cours') +
      kpi('alert', 'Livres en retard', 'k-retard', s.enRetard ? 'alert' : '') + kpi('wallet', 'Pénalités à encaisser', 'k-pen', s.penalitesDues ? 'alert' : '') +
      kpi('check', 'Pénalités encaissées', 'k-pay') + kpi('percent', 'Taux de sortie', 'k-taux');
    countUp($('k-eleves'), s.eleves);
    countUp($('k-livres'), s.livres);
    countUp($('k-dispo'), s.disponibles, (n) => `${n} / ${s.exemplaires}`);
    countUp($('k-cours'), s.enCours);
    countUp($('k-retard'), s.enRetard);
    countUp($('k-pen'), s.penalitesDues, ar);
    countUp($('k-pay'), s.penalitesPayees, ar);
    countUp($('k-taux'), s.exemplaires ? Math.round((s.enCours / s.exemplaires) * 100) : 0, (n) => `${n} %`);

    $('dash-feed').innerHTML = s.activite.length ? s.activite.map((a) => `<div class="feed-item"><span class="dot ${a.type}"></span>
      <div><div><b>${esc(a.nom)} ${esc(a.prenom)}</b> ${a.type === 'pret' ? 'a emprunté' : 'a rendu'} « ${esc(a.titre)} »</div>
      <div class="muted small">${esc(relDate(a.date))}</div></div></div>`).join('') : `<p class="muted">Aucune activité pour l'instant.</p>`;

    const max = Math.max(1, ...s.mois.map((m) => m.n));
    const nowKey = today().slice(0, 7);
    $('dash-mois').innerHTML = s.mois.map((m) => `<div class="bar-col ${m.key === nowKey ? 'now' : ''}" title="${m.n} emprunt(s)">
      <b>${m.n}</b><div class="bar" style="height:${Math.max(4, Math.round((m.n / max) * 110))}px"></div><span>${esc(m.label)}</span></div>`).join('');

    const rank = (rows, key) => {
      if (!rows.length) return '<p class="muted">Pas encore de données.</p>';
      const m = Math.max(1, ...rows.map((r) => r.n));
      return rows.map((r) => `<div class="rank"><span class="name" title="${esc(r[key])}">${esc(r[key])}</span>
        <span class="track"><span class="fill" style="width:${(r.n / m) * 100}%"></span></span><span class="n">${r.n}</span></div>`).join('');
    };
    $('dash-top').innerHTML = rank(s.top, 'titre');
    $('dash-classes').innerHTML = rank(s.classes, 'nom');

    $('dash-lecteurs').innerHTML = s.lecteurs.length ? s.lecteurs.map((r, i) => `<div class="podium-item">
      <span class="medal m${Math.min(i + 1, 4)}">${i + 1}</span>
      <div class="grow"><b>${esc(r.nom)} ${esc(r.prenom)}</b><div class="muted small">${esc(r.classe)}</div></div>
      <span class="podium-n">${r.n} livre${r.n > 1 ? 's' : ''}</span></div>`).join('') : '<p class="muted">Aucun emprunt ces 30 derniers jours.</p>';

    s.retards.concat(s.bientot).forEach((r) => (state.rows[r.id] = r));
    $('dash-retards').innerHTML = s.retards.length ? s.retards.map((r) => `<div class="late-item">
      <div class="grow"><b>${esc(r.nom)} ${esc(r.prenom)}</b> · ${esc(r.classe)}<div class="muted small">${esc(r.titre)}</div></div>
      <span class="badge retard">${r.jours} j</span>
      <button class="btn-mini" data-act="relancer" data-id="${r.id}" title="Copier un message de relance">${svg('send')} Relancer</button></div>`).join('')
      : '<p class="muted">Aucun retard. Bravo !</p>';

    $('dash-bientot').innerHTML = s.bientot.length ? s.bientot.map((r) => `<div class="late-item">
      <div class="grow"><b>${esc(r.nom)} ${esc(r.prenom)}</b> · ${esc(r.classe)}<div class="muted small">${esc(r.titre)}</div></div>
      <span class="badge warn">${esc(relDue(r.date_retour_prevue))}</span></div>`).join('') : '<p class="muted">Rien à rendre dans les 2 prochains jours.</p>';
  }

  function relDue(d) {
    const n = daysBetween(today(), d);
    return n <= 0 ? "aujourd'hui" : n === 1 ? 'demain' : `dans ${n} j`;
  }

  async function loadAlerts() {
    const a = await api.getAlertes();
    if (!a || a.ok === false) return;
    state.alerts = a;
    const n = a.retards.length + a.bientot.length + (a.penalites.n ? 1 : 0);
    $('bell-count').textContent = n;
    $('bell-count').hidden = n === 0;
    renderBell();
  }

  function renderBell() {
    const a = state.alerts;
    if (!a) return;
    const item = (icon, text, page, filter) => `<button class="bell-item" data-act="bell-go" data-page="${page}" data-filter="${filter || 'tous'}">${svg(icon)}<span>${text}</span></button>`;
    let html = '<div class="bell-head">Alertes</div>';
    let any = false;
    if (a.retards.length) {
      any = true;
      html += `<div class="bell-sec">En retard (${a.retards.length})</div>` + a.retards.slice(0, 4)
        .map((r) => item('alert', `${esc(r.nom)} ${esc(r.prenom)} · ${esc(r.titre)} <em>${r.jours} j</em>`, 'emprunts', 'retard')).join('');
    }
    if (a.bientot.length) {
      any = true;
      html += `<div class="bell-sec">À rendre bientôt (${a.bientot.length})</div>` + a.bientot.slice(0, 3)
        .map((r) => item('clock', `${esc(r.nom)} ${esc(r.prenom)} · ${esc(r.titre)} <em>${esc(relDue(r.date_retour_prevue))}</em>`, 'emprunts', 'bientot')).join('');
    }
    if (a.penalites.n) { any = true; html += item('wallet', `${a.penalites.n} pénalité(s) à encaisser · <em>${ar(a.penalites.total)}</em>`, 'emprunts'); }
    if (a.abimes) { any = true; html += item('book', `${a.abimes} exemplaire(s) abîmé(s) ou perdu(s)`, 'livres'); }
    if (!any) html += '<div class="bell-empty">Aucune alerte. Tout est en ordre.</div>';
    $('bell-panel').innerHTML = html;
  }

  $('bell-btn').addEventListener('click', (e) => { e.stopPropagation(); $('bell-panel').hidden = !$('bell-panel').hidden; });
  document.addEventListener('click', (e) => { if (!e.target.closest('.bell-wrap')) $('bell-panel').hidden = true; });

  function addLog(text) {
    const log = $('scan-log');
    if (log.firstElementChild && log.firstElementChild.classList.contains('muted')) log.innerHTML = '';
    const li = document.createElement('li');
    li.textContent = `${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} — ${text}`;
    log.prepend(li);
    while (log.children.length > 8) log.lastElementChild.remove();
  }

  async function loadReader(id) {
    const res = await api.scanLookup('ELV-' + id);
    state.reader = res && res.type === 'eleve' ? { ...res.eleve, emprunts: res.emprunts } : null;
    renderReader();
  }

  function renderReader() {
    const box = $('reader-panel');
    const r = state.reader;
    if (!r) {
      box.innerHTML = `<div class="reader-empty"><div class="avatar ghost">${svg('users')}</div><h3>Aucun lecteur</h3>
        <p class="muted">Scannez une carte de lecteur (ELV-0001) ou choisissez un élève. Les livres scannés ensuite lui seront prêtés directement.</p>
        <button class="btn-primary" data-act="pick-reader">Choisir un élève</button></div>`;
      return;
    }
    const max = parseInt(state.params.max_emprunts, 10) || 2;
    const t = today();
    box.innerHTML = `<div class="reader-card">
      <div class="reader-head"><div class="avatar">${esc(initials(r.nom, r.prenom))}</div>
        <div class="grow"><h3>${esc(r.nom)} ${esc(r.prenom)}</h3><div class="muted">${esc(r.classe)} · ${esc(r.telephone || 'pas de téléphone')}</div></div></div>
      <div class="reader-meter"><span>Livres empruntés</span><b>${r.emprunts.length} / ${max}</b></div>
      <div class="meter"><span style="width:${Math.min(100, (r.emprunts.length / max) * 100)}%"></span></div>
      ${r.du > 0 ? `<div class="reader-warn">${svg('alert')} Pénalités impayées : ${ar(r.du)}. Le prêt est bloqué jusqu'au paiement.</div>` : ''}
      <div class="reader-loans">${r.emprunts.length ? r.emprunts.map((e) => `<div class="late-item">
        <div class="grow"><b>${esc(e.titre)}</b><div class="muted small">${esc(e.cote)} · retour le ${esc(e.date_retour_prevue)}</div></div>
        ${e.date_retour_prevue < t ? '<span class="badge retard">Retard</span>' : ''}
        <button class="btn-success" data-act="retour" data-id="${e.id}" data-label="${esc(e.titre)} (${esc(r.nom)} ${esc(r.prenom)})">Retour</button></div>`).join('')
        : '<p class="muted small">Aucun livre en cours.</p>'}</div>
      <div class="actions"><button class="btn-secondary" data-act="pick-reader">Changer</button>
        <button class="btn-secondary" data-act="reader-clear">Terminer</button></div></div>`;
  }

  function scanCard(cls, title, bodyHtml) {
    $('scan-result').innerHTML = `<div class="scan-card ${cls}"><h3>${title}</h3>${bodyHtml}</div>`;
  }

  async function doLoan(eleveId, exId, titre) {
    const res = await api.addEmpruntRapide({ eleve_id: eleveId, exemplaire_id: exId });
    if (res && res.ok === false) { beep(false); toast(res.error, 'err'); scanCard('bad', 'Prêt refusé', `<p>${esc(res.error)}</p>`); return false; }
    beep(true);
    await loadReader(eleveId);
    const due = addDays(parseInt(state.params.duree_pret_jours, 10) || 14);
    scanCard('good', 'Prêt enregistré', `<p><b>${esc(titre)}</b> prêté à <b>${esc(state.reader.nom)} ${esc(state.reader.prenom)}</b>.</p><p class="muted">Retour prévu le ${esc(due)}.</p>`);
    addLog(`Prêt : ${titre} → ${state.reader.nom} ${state.reader.prenom}`);
    loadAlerts();
    return true;
  }

  async function doScan() {
    const code = $('scan-input').value.trim();
    if (!code) return;
    $('scan-input').value = '';
    const res = await api.scanLookup(code);

    if (!res || res.type === 'inconnu' || res.ok === false) {
      beep(false);
      scanCard('miss', `Code « ${esc(code)} » inconnu`, `<p>Ce code ne correspond à aucun livre ni à aucune carte de lecteur.</p>
        <button class="btn-primary" data-act="scan-create" data-cote="${esc(code)}">Ajouter ce livre au catalogue</button>`);
      if (res && res.manual) toast('Scan manuel : vérifiez la cote ou le numéro.', 'warn');
    } else if (res.type === 'eleve') {
      beep(true);
      state.reader = { ...res.eleve, emprunts: res.emprunts };
      renderReader();
      scanCard('good', `Lecteur : ${esc(res.eleve.nom)} ${esc(res.eleve.prenom)}`, '<p class="muted">Scannez maintenant les livres à prêter.</p>');
      addLog(`Lecteur : ${res.eleve.nom} ${res.eleve.prenom}`);
    } else if (res.emprunt) {
      beep(true);
      const e = res.emprunt;
      const late = e.date_retour_prevue < today();
      scanCard('out', esc(res.titre), `<p>Cote ${esc(res.cote)} · Armoire ${esc(res.armoire)}, ligne ${res.ligne}</p>
        <p>Emprunté par <b>${esc(e.nom)} ${esc(e.prenom)}</b> (${esc(e.classe)}) — retour prévu le ${esc(e.date_retour_prevue)}
        ${late ? '<span class="badge retard">En retard</span>' : ''}</p>
        <button class="btn-primary" data-act="scan-retour" data-id="${e.id}" data-label="${esc(res.titre)} (${esc(e.nom)} ${esc(e.prenom)})">Enregistrer le retour</button>`);
      openRetour(e.id, `${res.titre} (${e.nom} ${e.prenom})`);
    } else if (res.disponible) {
      if (state.reader) await doLoan(state.reader.id, res.id, res.titre);
      else {
        beep(true);
        scanCard('', esc(res.titre), `<p>Cote ${esc(res.cote)} · Armoire ${esc(res.armoire)}, ligne ${res.ligne} · <span class="badge ok">Disponible</span></p>
          <button class="btn-primary" data-act="scan-pret" data-ex="${res.id}" data-titre="${esc(res.titre)}">Prêter à un élève</button>`);
      }
    } else {
      beep(false);
      scanCard('out', esc(res.titre), `<p>Cet exemplaire est indisponible (état : ${esc(res.etat)}).</p>`);
    }
    $('scan-input').focus();
  }
  $('scan-btn').addEventListener('click', doScan);
  $('scan-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') doScan(); });

  async function fillPick(search = '') {
    const rows = list(await api.getEleves(search)).slice(0, 40);
    $('pick-list').innerHTML = rows.length ? rows.map((e) => `<button class="pick-item" data-act="pick" data-id="${e.id}">
      <span class="avatar sm">${esc(initials(e.nom, e.prenom))}</span><span class="grow"><b>${esc(e.nom)} ${esc(e.prenom)}</b> <span class="muted">${esc(e.classe)}</span></span>
      ${e.du > 0 ? `<span class="badge retard">${ar(e.du)}</span>` : ''}</button>`).join('') : '<p class="muted">Aucun élève trouvé.</p>';
  }

  async function openPicker(exId = null, titre = '') {
    state.pickExId = exId;
    state.pickTitre = titre;
    $('pick-search').value = '';
    await fillPick('');
    openModal('modal-pick');
    $('pick-search').focus();
  }
  $('pick-search').addEventListener('input', (e) => fillPick(e.target.value));
  $('pick-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const f = $('pick-list').querySelector('.pick-item'); if (f) f.click(); } });

  function setFilter(f) {
    state.filter = f;
    document.querySelectorAll('.fchip').forEach((c) => c.classList.toggle('active', c.dataset.filter === f));
  }
  document.querySelectorAll('.fchip').forEach((c) => c.addEventListener('click', () => { setFilter(c.dataset.filter); loadEmprunts($('search-emprunt').value); }));

  async function loadEmprunts(search = '') {
    const t = today();
    const t2 = addDays(2);
    const rows = list(await api.getEmpruntsEnCours(search)).filter((e) =>
      state.filter === 'retard' ? e.date_retour_prevue < t
        : state.filter === 'bientot' ? e.date_retour_prevue >= t && e.date_retour_prevue <= t2 : true);
    rows.forEach((r) => (state.rows[r.id] = r));
    $('tbody-emprunts').innerHTML = rows.length === 0
      ? '<tr><td colspan="6" class="empty">Aucun emprunt à afficher</td></tr>'
      : rows.map((e) => {
          const late = e.date_retour_prevue < t;
          return `<tr><td><b>${esc(e.nom)}</b> ${esc(e.prenom)}</td><td>${esc(e.classe)}</td><td>${esc(e.titre)}</td><td><b>${esc(e.cote)}</b></td>
          <td>${esc(e.date_retour_prevue)} ${late ? '<span class="badge retard">Retard</span>' : ''}${e.prolonge ? '<span class="badge warn">Prolongé</span>' : ''}</td>
          <td class="nowrap"><button class="btn-success" data-act="retour" data-id="${e.id}" data-label="${esc(e.titre)} (${esc(e.nom)} ${esc(e.prenom)})">Retour</button>
            <button class="btn-mini" data-act="prolonger" data-id="${e.id}">+7 j</button>
            <button class="btn-mini" data-act="recu" data-id="${e.id}">Reçu</button>
            ${late ? `<button class="btn-mini" data-act="relancer" data-id="${e.id}">Relancer</button>` : ''}</td></tr>`;
        }).join('');
  }

  async function loadPenalites() {
    const rows = list(await api.getPenalites());
    $('tbody-penalites').innerHTML = rows.length === 0
      ? '<tr><td colspan="5" class="empty">Aucune pénalité en attente</td></tr>'
      : rows.map((p) => `<tr><td>${esc(p.nom)} ${esc(p.prenom)}</td><td>${esc(p.titre)}</td><td>${esc(p.motif || ('Retard ' + p.jours_retard + ' j'))}</td>
          <td><b class="danger-text">${ar(p.montant)}</b></td>
          <td><button class="btn-success" data-act="payer" data-id="${p.id}">Marquer payé</button></td></tr>`).join('');
  }

  async function relancer(id) {
    const e = state.rows[id];
    if (!e) return;
    const jours = Math.max(0, daysBetween(e.date_retour_prevue, today()));
    const ecole = state.params.nom_ecole || 'ESCA';
    const txt = `Bonjour, la bibliothèque de ${ecole} vous informe que ${e.prenom} ${e.nom} (${e.classe}) doit rendre le livre « ${e.titre} » ` +
      `prévu le ${e.date_retour_prevue}${jours > 0 ? ` (${jours} jour${jours > 1 ? 's' : ''} de retard)` : ''}. ` +
      `Merci de le rapporter rapidement afin d'éviter des pénalités (${ar(state.params.tarif_retard_jour)} par jour). Cordialement, la bibliothèque.`;
    await api.copyText(txt);
    toast(e.telephone ? `Message copié : collez-le dans un SMS ou WhatsApp au ${e.telephone}.` : 'Message copié (aucun téléphone enregistré pour cet élève).');
  }

  function openRetour(id, label) {
    state.retourCtx = { id, label };
    $('retour-info').textContent = label;
    $('retour-etat').value = 'bon';
    openModal('modal-retour');
    $('btn-confirm-retour').focus();
  }

  $('btn-confirm-retour').addEventListener('click', async () => {
    const ctx = state.retourCtx;
    const res = await api.retournerEmprunt({ id: ctx.id, etat: $('retour-etat').value });
    if (!ok(res)) { beep(false); return; }
    closeModal('modal-retour');
    beep(true);
    if (res.montant > 0) toast(`Retour enregistré. Pénalité : ${ar(res.montant)}`, 'warn');
    else toast('Retour enregistré.');
    addLog('Retour : ' + ctx.label);
    if (state.page === 'scan') {
      scanCard('good', 'Retour enregistré', `<p>${esc(ctx.label)}</p>${res.montant > 0 ? `<p class="danger-text">Pénalité : ${ar(res.montant)}</p>` : ''}`);
      if (state.reader) await loadReader(state.reader.id);
      $('scan-input').focus();
    }
    refresh();
  });

  async function fillClasses() {
    const classes = list(await api.getClasses());
    $('classes-list').innerHTML = classes.map((c) => `<option value="${esc(c.nom)}"></option>`).join('');
  }
  async function fillEleves(search = '') {
    const rows = list(await api.getEleves(search));
    $('em-eleve').innerHTML = rows.map((e) => `<option value="${e.id}">${esc(e.nom)} ${esc(e.prenom)} (${esc(e.classe)})</option>`).join('');
    if (rows.length) $('em-eleve').selectedIndex = 0;
  }
  async function fillExemplaires(search = '') {
    const rows = list(await api.getExemplairesDisponibles(search));
    $('em-exemplaire').innerHTML = rows.map((x) => `<option value="${x.id}">${esc(x.titre)} — ${esc(x.cote)} (${esc(x.armoire)}-${x.ligne})</option>`).join('');
    if (rows.length) $('em-exemplaire').selectedIndex = 0;
  }

  function setTab(group, tab) {
    document.querySelectorAll(`.tab-btn[data-group="${group}"]`).forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll(`.tab-content[data-group="${group}"]`).forEach((c) => c.classList.toggle('active', c.id === 'tab-' + tab));
    if (group === 'eleve') state.tabEleve = tab; else state.tabLivre = tab;
  }
  document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.group, b.dataset.tab)));

  async function openLoan(coteSearch = '') {
    await fillClasses();
    ['em-eleve-search', 'new-el-nom', 'new-el-prenom', 'new-el-classe', 'new-li-titre', 'new-li-cote', 'new-li-armoire'].forEach((i) => ($(i).value = ''));
    $('new-li-ligne').value = 1;
    $('em-ex-search').value = coteSearch;
    state.tempPhotoPath = null;
    if ($('em-avatar-preview')) $('em-avatar-preview').innerHTML = '👨';
    setTab('eleve', 'eleve-existant');
    setTab('livre', 'livre-existant');
    await fillEleves();
    await fillExemplaires(coteSearch);
    openModal('modal-emprunt');
    $('em-eleve-search').focus();
  }
  $('btn-add-emprunt').addEventListener('click', () => openLoan());
  $('em-eleve-search').addEventListener('input', (e) => fillEleves(e.target.value));
  $('em-ex-search').addEventListener('input', (e) => fillExemplaires(e.target.value));

  $('btn-save-emprunt').addEventListener('click', async () => {
    const payload = {};
    if (state.tabEleve === 'eleve-existant') {
      payload.eleve_id = parseInt($('em-eleve').value, 10);
      if (!payload.eleve_id) return toast('Sélectionnez un élève.', 'err');
    } else {
      payload.nouveau_eleve = {
        nom: $('new-el-nom').value.trim(),
        prenom: $('new-el-prenom').value.trim(),
        matricule: $('new-el-matricule').value.trim(),
        genre: $('new-el-genre').value,
        classe: $('new-el-classe').value.trim(),
        annee_scolaire: anneeScolaire(),
        photo: state.tempPhotoPath
      };
      const n = payload.nouveau_eleve;
      if (!n.nom || !n.prenom || !n.classe) return toast('Nom, prénom et classe obligatoires.', 'err');
    }

    if (state.tabLivre === 'livre-existant') {
      payload.exemplaire_id = parseInt($('em-exemplaire').value, 10);
      if (!payload.exemplaire_id) return toast('Sélectionnez un exemplaire disponible.', 'err');
    } else {
      payload.nouveau_livre = {
        titre: $('new-li-titre').value.trim(),
        cote: $('new-li-cote').value.trim(),
        armoire: $('new-li-armoire').value.trim(),
        ligne: parseInt($('new-li-ligne').value, 10) || 1
      };
      if (!payload.nouveau_livre.titre || !payload.nouveau_livre.cote) return toast('Titre et cote obligatoires.', 'err');
    }

    const res = await api.addEmpruntRapide(payload);
    if (!ok(res, 'Emprunt enregistré.')) return;
    closeModal('modal-emprunt');
    state.tempPhotoPath = null;
    refresh();
  });

  function showInfo(title, headHtml, bodyHtml) {
    $('info-title').textContent = title;
    $('info-head').innerHTML = headHtml;
    $('info-body').innerHTML = bodyHtml;
    openModal('modal-info');
  }

  async function loadEleves(search = '') {
    const rows = list(await api.getEleves(search));
    $('tbody-eleves').innerHTML = rows.length === 0
      ? '<tr><td colspan="7" class="empty">Aucun élève</td></tr>'
      : rows.map((e) => `<tr>
          <td><b>${esc(e.numero_eleve || '-')}</b></td>
          <td>${esc(e.matricule || '-')}</td>
          <td>${esc(e.nom)}</td>
          <td>${esc(e.prenom)}</td>
          <td>${esc(e.classe)}</td>
          <td>${e.nb_en_cours}</td>
          <td>${e.du > 0 ? `<b class="danger-text">${ar(e.du)}</b>` : '—'}</td>
          <td class="nowrap">
            <button class="btn-mini" data-act="fiche" data-id="${e.id}">Fiche</button>
            <button class="btn-mini" data-act="classeEleve" data-id="${e.id}" data-classe="${esc(e.classe)}" data-name="${esc(e.nom)} ${esc(e.prenom)}">Classe</button>
            <button class="btn-danger" data-act="delEleve" data-id="${e.id}">Retirer</button>
          </td>
        </tr>`).join('');
  }

  $('btn-add-eleve').addEventListener('click', async () => {
    await fillClasses();
    ['el-nom', 'el-prenom', 'el-classe', 'el-tel', 'el-adresse', 'el-matricule'].forEach((i) => ($(i).value = ''));
    $('eleve-avatar-preview').innerHTML = '👨';
    state.tempPhotoPath = null;
    openModal('modal-eleve');
    $('el-nom').focus();
  });

  $('el-genre').addEventListener('change', (e) => {
    if (!state.tempPhotoPath) {
      $('eleve-avatar-preview').innerHTML = e.target.value === 'F' ? '👩' : '👨';
    }
  });

  // Scan Visage (Webcam) - Version Nouvel Élève
  $('btn-scan-visage').addEventListener('click', async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.play();
      video.style.width = '100%';
      video.style.borderRadius = '8px';
      $('eleve-avatar-preview').innerHTML = '';
      $('eleve-avatar-preview').appendChild(video);
      toast('Webcam activée. Regardez la caméra et cliquez sur "Enregistrer" pour capturer.');
      
      setTimeout(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 80; canvas.height = 80;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, 80, 80);
        const dataUrl = canvas.toDataURL('image/jpeg');
        $('eleve-avatar-preview').innerHTML = `<img src="${dataUrl}" style="width:100%; height:100%; object-fit:cover;" />`;
        state.tempPhotoPath = dataUrl; 
        stream.getTracks().forEach(track => track.stop());
        toast('Photo capturée !');
      }, 2000);
    } catch (err) {
      toast("Impossible d'accéder à la webcam.", 'err');
    }
  });

  $('btn-add-photo-eleve').addEventListener('click', async () => {
    const res = await api.uploadPhoto(0);
    if (res.ok) {
      state.tempPhotoPath = res.path;
      $('eleve-avatar-preview').innerHTML = `<img src="file://${res.path.replace(/\\/g, '/')}" style="width:100%; height:100%; object-fit:cover;" />`;
    } else if (res.error !== 'Annulé') toast(res.error, 'err');
  });

  $('btn-etiquette-eleve').addEventListener('click', () => {
    toast("Enregistrez d'abord l'élève pour imprimer son étiquette.", 'warn');
  });

  $('btn-save-eleve').addEventListener('click', async () => {
    const d = {
      nom: $('el-nom').value.trim(), prenom: $('el-prenom').value.trim(), genre: $('el-genre').value,
      matricule: $('el-matricule').value.trim(),
      classe: $('el-classe').value.trim(), telephone: $('el-tel').value.trim(),
      adresse: $('el-adresse').value.trim(), annee_scolaire: anneeScolaire(),
      photo: state.tempPhotoPath
    };
    if (!d.nom || !d.prenom || !d.classe) return toast('Nom, prénom et classe obligatoires.', 'err');
    if (!ok(await api.addEleve(d), 'Élève ajouté.')) return;
    closeModal('modal-eleve');
    state.tempPhotoPath = null;
    $('eleve-avatar-preview').innerHTML = '👨';
    refresh();
  });

  $('btn-save-classe').addEventListener('click', async () => {
    const classe = $('classe-input').value.trim();
    if (!classe) return toast('Indiquez une classe.', 'err');
    if (!ok(await api.setClasseEleve({ id: parseInt($('classe-eleve-id').value, 10), classe }), 'Classe modifiée.')) return;
    closeModal('modal-classe');
    refresh();
  });

  $('btn-cartes').addEventListener('click', async () => {
    const r = await api.pdfCartes({ search: $('search-eleve').value.trim() });
    if (r.error !== 'Annulé') ok(r);
  });

  $('btn-print-fiche').addEventListener('click', async () => {
    const r = await api.pdfFiche(state.ficheId);
    if (r.error !== 'Annulé') ok(r);
  });

  $('btn-fiche-carte').addEventListener('click', async () => {
    const r = await api.pdfCartes({ eleveId: state.ficheId });
    if (r.error !== 'Annulé') ok(r);
  });

  $('btn-print-etiquette-eleve').addEventListener('click', async () => {
    if (!state.ficheId) return;
    const r = await api.pdfEtiquetteEleve(state.ficheId);
    if (r.error !== 'Annulé') ok(r);
  });

  // Scan Visage (Webcam) - Version Fiche Élève
  $('btn-scan-visage-fiche').addEventListener('click', async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.play();
      video.style.width = '100%';
      video.style.borderRadius = '8px';
      $('fiche-avatar').innerHTML = '';
      $('fiche-avatar').appendChild(video);
      toast('Webcam activée. Regardez la caméra et attendez 2 secondes.');
      
      setTimeout(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 80; canvas.height = 80;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, 80, 80);
        const dataUrl = canvas.toDataURL('image/jpeg');
        $('fiche-avatar').innerHTML = `<img src="${dataUrl}" style="width:100%; height:100%; object-fit:cover;" />`;
        state.tempPhotoPath = dataUrl; 
        stream.getTracks().forEach(track => track.stop());
        toast('Photo capturée !');
      }, 2000);
    } catch (err) {
      toast("Impossible d'accéder à la webcam.", 'err');
    }
  });

  $('btn-upload-photo').addEventListener('click', async () => {
    if (!state.ficheId) return;
    const res = await api.uploadPhoto(state.ficheId);
    if (res.ok) {
      toast('Photo mise à jour.');
      const r = await api.getEleveFiche(state.ficheId);
      if (r.ok && r.eleve.photo) {
        $('fiche-avatar').innerHTML = `<img src="file://${r.eleve.photo.replace(/\\/g, '/')}" style="width:100%; height:100%; object-fit:cover;" />`;
      }
    } else if (res.error !== 'Annulé') toast(res.error, 'err');
  });

  async function loadLivres(search = '') {
    const rows = list(await api.getLivres(search));
    $('tbody-livres').innerHTML = rows.length === 0
      ? '<tr><td colspan="4" class="empty">Aucun livre. Ajoutez-en un ou importez un fichier CSV.</td></tr>'
      : rows.map((l) => `<tr><td><b>${esc(l.titre)}</b></td>
          <td><span class="badge ${l.nb_dispo > 0 ? 'ok' : 'retard'}">${l.nb_dispo} / ${l.nb_ex}</span></td>
          <td>${!l.nb_sorties ? '<span class="muted">jamais</span>' : l.nb_sorties}</td>
          <td class="nowrap">
            <button class="btn-mini" data-act="exLivre" data-id="${l.id}" data-titre="${esc(l.titre)}">Exemplaires</button>
            <button class="btn-danger" data-act="delLivre" data-id="${l.id}">Suppr.</button>
          </td></tr>`).join('');
  }

  function openLivreModal(cote = '') {
    ['li-titre', 'li-auteur', 'li-armoire'].forEach((i) => ($(i).value = ''));
    $('li-nb').value = 1; $('li-ligne').value = 1; $('li-cote').value = cote;
    openModal('modal-livre');
    $('li-titre').focus();
  }
  $('btn-add-livre').addEventListener('click', () => openLivreModal());

  $('btn-save-livre').addEventListener('click', async () => {
    const d = {
      titre: $('li-titre').value.trim(), auteur: $('li-auteur').value.trim(), cote: $('li-cote').value.trim(),
      armoire: $('li-armoire').value.trim() || 'A', ligne: parseInt($('li-ligne').value, 10) || 1, nb: parseInt($('li-nb').value, 10) || 1
    };
    if (!d.titre || !d.cote) return toast('Titre et cote obligatoires.', 'err');
    if (!ok(await api.addLivre(d), 'Livre ajouté.')) return;
    closeModal('modal-livre');
    refresh();
  });

  $('btn-import').addEventListener('click', async () => {
    const r = await api.importLivres();
    if (r && r.error === 'Annulé') return;
    if (!ok(r)) return;
    toast(`Import terminé : ${r.livres} titre(s), ${r.exemplaires} exemplaire(s), ${r.ignores} ligne(s) ignorée(s).`);
    refresh();
  });

  $('btn-etiquettes').addEventListener('click', async () => {
    const r = await api.pdfEtiquettes($('search-livre').value.trim());
    if (r.error !== 'Annulé') ok(r);
  });

  async function loadExemplaires() {
    const rows = list(await api.getExemplaires(state.exLivreId));
    $('ex-body').innerHTML = rows.map((x) => `<tr><td><b>${esc(x.cote)}</b></td>
      <td><input data-f="armoire" value="${esc(x.armoire)}" /></td><td><input data-f="ligne" type="number" min="1" value="${x.ligne}" /></td>
      <td>${esc(x.etat)}</td><td>${x.disponible ? '<span class="badge ok">Oui</span>' : '<span class="badge gris">Non</span>'}</td>
      <td class="nowrap">
        <button class="btn-mini" data-act="saveEx" data-id="${x.id}">Déplacer</button>
        <button class="btn-mini" data-act="etiquetteEx" data-id="${x.id}">Étiquette</button>
        <button class="btn-danger" data-act="delEx" data-id="${x.id}">Suppr.</button>
      </td></tr>`).join('');
  }

  $('btn-add-ex').addEventListener('click', async () => {
    const d = { livre_id: state.exLivreId, cote: $('ex-cote').value.trim(), armoire: $('ex-armoire').value.trim() || 'A', ligne: parseInt($('ex-ligne').value, 10) || 1 };
    if (!d.cote) return toast('La cote est obligatoire.', 'err');
    if (!ok(await api.addExemplaire(d), 'Exemplaire ajouté.')) return;
    $('ex-cote').value = '';
    loadExemplaires();
    loadLivres($('search-livre').value);
  });

  async function loadHistory(search = '') {
    const rows = list(await api.getHistory(search));
    const badge = (r) => r.statut === 'en_cours'
      ? (r.date_retour_prevue < today() ? '<span class="badge retard">En retard</span>' : '<span class="badge warn">En cours</span>')
      : `<span class="badge ok">Rendu</span>${r.etat_retour && r.etat_retour !== 'bon' ? `<span class="badge retard">${esc(r.etat_retour)}</span>` : ''}`;
    $('tbody-histo').innerHTML = rows.length === 0
      ? '<tr><td colspan="6" class="empty">Aucun emprunt</td></tr>'
      : rows.map((r) => `<tr><td>${esc(r.nom)} ${esc(r.prenom)}</td><td>${esc(r.titre)}</td><td>${esc(r.cote)}</td>
          <td>${esc(r.date_prise)}</td><td>${esc(r.date_retour_reelle || '—')}</td><td>${badge(r)}</td></tr>`).join('');
  }

  const PARAMS = ['nom_ecole', 'duree_pret_jours', 'max_emprunts', 'tarif_retard_jour', 'prix_abime', 'prix_perdu'];

  async function loadParams() {
    state.params = Object.assign(state.params, await api.getParams());
    PARAMS.forEach((k) => ($('p-' + k).value = state.params[k] ?? ''));
    $('p-son').checked = state.params.son !== '0';
    $('school-name').textContent = state.params.nom_ecole || 'ESCA';
    if (!$('rapport-mois').value) $('rapport-mois').value = today().slice(0, 7);
    const b = await api.backupInfo();
    $('backup-info').textContent = b && b.last
      ? `Sauvegarde automatique chaque jour : ${b.count} copie(s) conservée(s), dernière : ${b.last.replace('auto-', '').replace('.db', '')}.`
      : "Aucune sauvegarde automatique pour l'instant.";
  }

  $('btn-save-params').addEventListener('click', async () => {
    const o = {};
    PARAMS.forEach((k) => (o[k] = $('p-' + k).value.trim()));
    o.son = $('p-son').checked ? '1' : '0';
    if (!o.nom_ecole) return toast("Le nom de l'école est obligatoire.", 'err');
    if (!ok(await api.setParams(o), 'Paramètres enregistrés.')) return;
    Object.assign(state.params, o);
    $('school-name').textContent = o.nom_ecole;
  });
  $('btn-backup').addEventListener('click', async () => { const r = await api.backup(); if (r.error !== 'Annulé') ok(r, 'Copie enregistrée.'); });
  $('btn-open-backups').addEventListener('click', () => api.openBackups());
  $('btn-rapport').addEventListener('click', async () => { const r = await api.pdfRapport($('rapport-mois').value); if (r.error !== 'Annulé') ok(r); });
  $('btn-pdf-retards').addEventListener('click', async () => { const r = await api.pdfRetards(); if (r.error !== 'Annulé') ok(r); });
  $('btn-demo').addEventListener('click', async () => {
    if (!confirm('Charger des élèves, des livres et des emprunts de démonstration ?')) return;
    if (ok(await api.seedDemo(), 'Données de démonstration chargées.')) go('dashboard');
  });
  document.querySelectorAll('[data-csv]').forEach((b) => b.addEventListener('click', async () => {
    const r = await api.exportCsv(b.dataset.csv);
    if (r.error !== 'Annulé') ok(r, 'Export terminé.');
  }));

  async function askIA(question) {
    const q = (question || $('ia-input').value).trim();
    if (!q) return;
    const box = $('ia-response');
    box.style.display = 'block';
    box.innerHTML = '<i>Recherche…</i>';
    const res = await api.askIA(q);
    const close = '<button class="x" data-act="close-ia" aria-label="Fermer">×</button>';
    if (!res || res.ok === false) {
      box.innerHTML = close + `<b>Erreur</b><br>${esc(res && res.error)}`;
    } else if (res.type === 'table') {
      box.innerHTML = close + `<b>${esc(res.title)}</b>` + (res.data.length === 0 ? '<br>Aucun résultat.'
        : `<table><thead><tr>${Object.keys(res.data[0]).map((k) => `<th>${esc(k)}</th>`).join('')}</tr></thead>
           <tbody>${res.data.map((r) => `<tr>${Object.values(r).map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    } else if (res.type === 'locate') {
      box.innerHTML = close + `<b>${esc(res.title)}</b><br>${esc(res.data)}<br>
        <button class="btn-primary" style="margin-top:8px" data-act="locate" data-a="${esc(res.armoire)}" data-l="${res.ligne}" data-c="${esc(res.cote)}">Voir sur le plan</button>`;
    } else {
      box.innerHTML = close + `<b>${esc(res.title)}</b><br>${esc(res.data)}`;
    }
    $('ia-input').value = '';
  }
  $('ia-btn').addEventListener('click', () => askIA());
  $('ia-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') askIA(); });
  document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => askIA(c.dataset.q)));

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const d = b.dataset;
    const id = parseInt(d.id, 10);

    switch (d.act) {
      case 'retour': case 'scan-retour': openRetour(id, d.label); break;
      case 'prolonger':
        if (ok(await api.prolongerEmprunt(id), 'Prêt prolongé de 7 jours.')) refresh();
        break;
      case 'recu': { const r = await api.pdfRecu(id); if (r.error !== 'Annulé') ok(r); break; }
      case 'relancer': await relancer(id); break;
      case 'payer':
        if (!confirm("Confirmer l'encaissement de cette pénalité ?")) break;
        if (ok(await api.payerPenalite(id), 'Pénalité encaissée.')) refresh();
        break;
      case 'bell-go':
        setFilter(d.filter || 'tous');
        go(d.page);
        break;
      case 'fiche': {
        const r = await api.getEleveFiche(id);
        if (!ok(r)) break;
        state.ficheId = id;
        $('fiche-title').textContent = `${r.eleve.nom} ${r.eleve.prenom} — ${r.eleve.classe}`;
        $('fiche-name').textContent = `${r.eleve.nom} ${r.eleve.prenom}`;
        $('fiche-info').textContent = `${r.eleve.classe} · ${r.eleve.matricule || r.code}`;
        const photoHtml = r.eleve.photo ? `<img src="file://${r.eleve.photo.replace(/\\/g, '/')}" style="width:100%; height:100%; object-fit:cover;" />` : initials(r.eleve.nom, r.eleve.prenom);
        $('fiche-avatar').innerHTML = photoHtml;
        const stat = (label, value) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`;
        $('fiche-stats').innerHTML = stat('Livres empruntés', r.total) + stat('En cours', r.eleve.nb_en_cours) +
          stat('Pénalités dues', ar(r.eleve.du)) + stat('Rendus à temps', r.ponctualite === null || r.ponctualite === undefined ? '—' : r.ponctualite + ' %') + stat('Carte de lecteur', esc(r.code));
        $('fiche-body').innerHTML = r.historique.length ? r.historique.map((h) => `<tr><td>${esc(h.titre)}</td><td>${esc(h.cote)}</td>
          <td>${esc(h.date_prise)}</td><td>${esc(h.date_retour_reelle || '—')}</td><td>${esc(h.statut === 'rendu' ? 'Rendu' : 'En cours')}</td></tr>`).join('')
          : '<tr><td colspan="5" class="empty">Aucun emprunt</td></tr>';
        openModal('modal-fiche');
        break;
      }
      case 'classeEleve':
        await fillClasses();
        $('classe-title').textContent = 'Classe de ' + d.name;
        $('classe-eleve-id').value = id;
        $('classe-input').value = d.classe;
        openModal('modal-classe');
        $('classe-input').select();
        break;
      case 'delEleve':
        if (!confirm('Retirer cet élève de la liste ? Son historique est conservé.')) break;
        if (ok(await api.deleteEleve(id), 'Élève retiré.')) refresh();
        break;
      case 'delLivre':
        if (!confirm('Supprimer ce livre et tous ses exemplaires ?')) break;
        if (ok(await api.deleteLivre(id), 'Livre supprimé.')) refresh();
        break;
      case 'exLivre':
        state.exLivreId = id;
        $('ex-title').textContent = 'Exemplaires — ' + d.titre;
        await loadExemplaires();
        openModal('modal-ex');
        break;
      case 'saveEx': {
        const row = b.closest('tr');
        ok(await api.updateExemplaire({ id, armoire: row.querySelector('[data-f="armoire"]').value.trim(), ligne: row.querySelector('[data-f="ligne"]').value }), 'Emplacement mis à jour.');
        break;
      }
      case 'etiquetteEx': {
        const r = await api.pdfEtiquette(id);
        if (r.error !== 'Annulé') ok(r);
        break;
      }
      case 'delEx':
        if (!confirm('Supprimer cet exemplaire ?')) break;
        if (ok(await api.deleteExemplaire(id), 'Exemplaire supprimé.')) { loadExemplaires(); loadLivres($('search-livre').value); }
        break;
      case 'ligne': {
        const rows = state.planData.filter((r) => r.armoire === d.a && String(r.ligne) === d.l);
        showInfo(`Armoire ${d.a} — ligne ${d.l}`, '<tr><th>Cote</th><th>Titre</th><th>Dispo</th></tr>',
          rows.map((r) => `<tr><td><b>${esc(r.cote)}</b></td><td>${esc(r.titre)}</td><td>${r.disponible ? '<span class="badge ok">Oui</span>' : '<span class="badge retard">Emprunté</span>'}</td></tr>`).join(''));
        break;
      }
      case 'locate':
        state.hl = { armoire: d.a, ligne: d.l, cote: d.c };
        $('plan-search').value = '';
        go('plan');
        break;
      case 'pick-reader': openPicker(null); break;
      case 'reader-clear': state.reader = null; renderReader(); $('scan-result').innerHTML = ''; $('scan-input').focus(); break;
      case 'scan-pret': openPicker(parseInt(d.ex, 10), d.titre); break;
      case 'scan-create': openLivreModal(d.cote); break;
      case 'pick': {
        closeModal('modal-pick');
        if (state.pickExId) await doLoan(id, state.pickExId, state.pickTitre);
        else { await loadReader(id); addLog(`Lecteur : ${state.reader ? state.reader.nom + ' ' + state.reader.prenom : ''}`); }
        $('scan-input').focus();
        break;
      }
      case 'close-ia': $('ia-response').style.display = 'none'; break;
    }
  });

  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('.modal').classList.remove('active')));
  document.querySelectorAll('.modal').forEach((m) => m.addEventListener('mousedown', (e) => { if (e.target === m) m.classList.remove('active'); }));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal.active').forEach((m) => m.classList.remove('active'));
      $('bell-panel').hidden = true;
    } else if (e.key === 'F2') { e.preventDefault(); go('scan'); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      go('assistant');
      $('ia-input').focus();
    }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); openLoan(); }
    else if (e.key === 'Enter') {
      const modal = document.querySelector('.modal.active');
      const t = e.target;
      if (modal && t.tagName === 'INPUT' && !t.id.endsWith('-search')) {
        const primary = modal.querySelector('.btn-primary');
        if (primary) primary.click();
      }
    }
  });

  $('search-eleve').addEventListener('input', (e) => loadEleves(e.target.value));
  $('search-livre').addEventListener('input', (e) => loadLivres(e.target.value));
  $('search-emprunt').addEventListener('input', (e) => loadEmprunts(e.target.value));
  $('search-histo').addEventListener('input', (e) => loadHistory(e.target.value));

  (async function init() {
    paintIcons();
    $('logo-img').addEventListener('error', () => ($('logo-img').style.display = 'none'));
    state.params = (await api.getParams()) || {};
    applyTheme(state.params.theme);
    $('school-name').textContent = state.params.nom_ecole || 'ESCA';
    tickClock();
    setInterval(tickClock, 15000);
    renderReader();
    await loadStats();
    loadAlerts();
    setInterval(() => { loadAlerts(); if (state.page === 'dashboard') loadStats(); }, 60000);
    window.addEventListener('focus', () => { loadAlerts(); if (state.page === 'dashboard') loadStats(); });
  })();

  const on = (id, evt, fn) => { const el = $(id); if (el) el.addEventListener(evt, fn); };
  let loginBusy = false;

  async function attemptLogin() {
    if (loginBusy) return;
    const pwd = $('login-password').value;
    if (!pwd) return;
    loginBusy = true;
    try {
      const res = await api.login(pwd);
      if (res && res.ok) {
        $('modal-login').classList.remove('active');
        toast('Bienvenue');
        loadStats();
      } else {
        toast((res && res.error) || 'Mot de passe incorrect.', 'err');
        $('login-password').value = '';
        $('login-password').focus();
      }
    } finally {
      loginBusy = false;
    }
  }
  on('btn-login', 'click', attemptLogin);
  on('login-password', 'keypress', (e) => { if (e.key === 'Enter') attemptLogin(); });

  on('btn-restore', 'click', async () => {
    if (!confirm('Cela va remplacer toutes vos données. Continuer ?')) return;
    const res = await api.restoreDb();
    if (res && res.ok) { toast('Restauration réussie. Redémarrage...'); setTimeout(() => window.location.reload(), 1500); }
    else if (res && res.error !== 'Annulé') toast(res.error, 'err');
  });

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;
  if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.lang = 'fr-FR';
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const text = event.results[0][0].transcript;
      $('ia-input').value = text;
      askIA();
    };
    recognition.onerror = (e) => toast('Erreur micro : ' + e.error, 'err');
  }
  on('ia-mic', 'click', () => {
    if (recognition) { toast('Parlez maintenant...'); recognition.start(); }
    else { toast('Reconnaissance vocale non supportée.', 'err'); }
  });

  // ============================================================
  // GESTION PHOTO ET SCAN VISAGE DANS LE MODAL EMPRUNT
  // ============================================================
  $('new-el-genre').addEventListener('change', (e) => {
    if (!state.tempPhotoPath) {
      $('em-avatar-preview').innerHTML = e.target.value === 'F' ? '👩' : '👨';
    }
  });

  $('btn-add-photo-emprunt').addEventListener('click', async () => {
    const res = await api.uploadPhoto(0);
    if (res.ok) {
      state.tempPhotoPath = res.path;
      $('em-avatar-preview').innerHTML = `<img src="file://${res.path.replace(/\\/g, '/')}" style="width:100%; height:100%; object-fit:cover;" />`;
    } else if (res.error !== 'Annulé') {
      toast(res.error, 'err');
    }
  });

  $('btn-scan-visage-emprunt').addEventListener('click', async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.play();
      video.style.width = '100%';
      video.style.borderRadius = '8px';
      $('em-avatar-preview').innerHTML = '';
      $('em-avatar-preview').appendChild(video);
      toast('Webcam activée. Regardez la caméra.');

      setTimeout(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 80;
        canvas.height = 80;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, 80, 80);
        const dataUrl = canvas.toDataURL('image/jpeg');
        $('em-avatar-preview').innerHTML = `<img src="${dataUrl}" style="width:100%; height:100%; object-fit:cover;" />`;
        state.tempPhotoPath = dataUrl;
        stream.getTracks().forEach(track => track.stop());
        toast('Photo capturée !');
      }, 2000);
    } catch (err) {
      toast("Impossible d'accéder à la webcam.", 'err');
    }
  });

  setTimeout(() => {
    if ($('login-password')) $('login-password').focus();
  }, 500);

})();