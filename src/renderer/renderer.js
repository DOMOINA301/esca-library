/* ===== Utilitaires ===== */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const today = () => new Date().toLocaleDateString('en-CA');
const ar = (n) => Number(n || 0).toLocaleString('fr-FR') + ' Ar';
const list = (x) => (Array.isArray(x) ? x : []);
const anneeScolaire = () => { const y = new Date().getFullYear(); return `${y}-${y + 1}`; };

let currentPage = 'dashboard';
let tabEleve = 'eleve-existant';
let tabLivre = 'livre-existant';
let planData = [];
let hl = null;
let retourCtx = null;
let exLivreId = null;
const scanLog = [];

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

const openModal = (id) => $(id).classList.add('active');
const closeModal = (id) => $(id).classList.remove('active');

/* ===== Horloge & Thème & Mode Kiosque ===== */
function updateClock() {
  const now = new Date();
  const hour = now.getHours();
  let greet = 'Bonjour';
  if (hour >= 18) greet = 'Bonsoir';
  else if (hour >= 12) greet = 'Bon après-midi';
  
  const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  $('greeting-text').textContent = `${greet}, Bibliothécaire`;
  $('live-date').textContent = now.toLocaleDateString('fr-FR', options) + ' · ' + now.toLocaleTimeString('fr-FR', {hour: '2-digit', minute:'2-digit'});
}
setInterval(updateClock, 60000);

const savedTheme = localStorage.getItem('theme');
if (savedTheme === 'dark') document.body.classList.add('dark');
$('btn-theme').textContent = document.body.classList.contains('dark') ? 'Mode Clair' : 'Mode Sombre';

$('btn-theme').addEventListener('click', () => {
  document.body.classList.toggle('dark');
  const isDark = document.body.classList.contains('dark');
  localStorage.setItem('theme', isDark ? 'dark' : 'light');
  $('btn-theme').textContent = isDark ? 'Mode Clair' : 'Mode Sombre';
});

$('btn-kiosk').addEventListener('click', () => {
  document.body.classList.toggle('kiosk-mode');
  const isKiosk = document.body.classList.contains('kiosk-mode');
  $('btn-kiosk').textContent = isKiosk ? 'Quitter le mode Borne' : 'Mode Borne';
  if (isKiosk) {
    go('scan');
    $('greeting-text').textContent = 'Bienvenue à la bibliothèque';
    $('live-date').textContent = 'Recherchez un livre ou scannez une cote.';
  } else {
    go('dashboard');
  }
});

/* ===== Navigation ===== */
const loaders = {
  dashboard: loadStats,
  scan: () => $('scan-input').focus(),
  emprunts: () => { loadEmprunts($('search-emprunt').value); loadPenalites(); },
  plan: loadPlan,
  eleves: () => loadEleves($('search-eleve').value),
  livres: () => loadLivres($('search-livre').value),
  historique: () => loadHistory($('search-histo').value),
  assistant: () => $('ia-input').focus(),
  parametres: loadParams
};

function go(page) {
  currentPage = page;
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + page));
  loaders[page] && loaders[page]();
}
document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => go(b.dataset.page)));
const refresh = () => loaders[currentPage] && loaders[currentPage]();

/* ===== Tableau de bord ===== */
async function loadStats() {
  const s = await window.api.dbStats();
  if (!s || s.ok === false) return;
  const card = (label, value, alert) => `
    <div class="card ${alert ? 'alert' : ''}">
      <div class="card-header"><div class="card-label">${label}</div></div>
      <div class="card-value">${value}</div>
    </div>`;
    
  $('dash-cards').innerHTML =
    card('Élèves', s.eleves, false) + 
    card('Titres au catalogue', s.livres, false) +
    card('Exemplaires disponibles', `${s.disponibles} / ${s.exemplaires}`, false) + 
    card('Emprunts en cours', s.enCours, false) +
    card('Livres en retard', s.enRetard, s.enRetard > 0) + 
    card('Pénalités à encaisser', ar(s.penalitesDues), s.penalitesDues > 0) +
    card('Pénalités encaissées', ar(s.penalitesPayees), false) + 
    card('Taux de sortie', s.exemplaires ? Math.round((s.enCours / s.exemplaires) * 100) + ' %' : '—', false);

  const max = Math.max(1, ...s.mois.map((m) => m.n));
  $('dash-mois').innerHTML = s.mois.map((m) =>
    `<div class="bar-col"><div class="bar" style="height:${Math.round((m.n / max) * 110)}px"><span class="bar-val">${m.n}</span></div><span class="bar-label">${esc(m.label)}</span></div>`
  ).join('');

  const rank = (rows) => {
    if (!rows.length) return '<p class="muted">Pas encore de données.</p>';
    const m = Math.max(1, ...rows.map((r) => r.n));
    return rows.map((r) => `<div class="rank"><span class="name" title="${esc(r.titre || r.nom)}">${esc(r.titre || r.nom)}</span>
      <span class="track"><span class="fill" style="width:${(r.n / m) * 100}%;display:block"></span></span><span class="n">${r.n}</span></div>`).join('');
  };
  $('dash-top').innerHTML = rank(s.top);
  $('dash-classes').innerHTML = rank(s.classes);
  $('dash-retards').innerHTML = s.retards.length === 0 ? '<p class="muted">Aucun retard. Tout est en ordre.</p>'
    : s.retards.map((r) => `<div class="late-item"><span>${esc(r.nom)} ${esc(r.prenom)} · ${esc(r.titre)}</span><span class="badge retard">${r.jours} j</span></div>`).join('');
}

/* ===== Scan rapide ===== */
function addLog(text) {
  scanLog.unshift(`${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} — ${text}`);
  scanLog.length = Math.min(scanLog.length, 8);
  $('scan-log').innerHTML = scanLog.map((l) => `<li>${esc(l)}</li>`).join('');
}

async function doScan() {
  const cote = $('scan-input').value.trim();
  if (!cote) return;
  const res = await window.api.getByCote(cote);
  const box = $('scan-result');
  if (!res || res.ok === false) {
    box.innerHTML = `<div class="scan-card miss"><h3>Cote « ${esc(cote)} » inconnue</h3><p>Ce livre n'est pas encore au catalogue.</p>
      <button class="btn-primary" data-act="scan-create" data-cote="${esc(cote)}">Ajouter ce livre</button></div>`;
  } else if (res.emprunt) {
    const e = res.emprunt;
    const late = e.date_retour_prevue < today();
    box.innerHTML = `<div class="scan-card out"><h3>${esc(res.titre)}</h3><p>Cote ${esc(res.cote)} · Armoire ${esc(res.armoire)}, ligne ${res.ligne}</p>
      <p>Emprunté par <b>${esc(e.nom)} ${esc(e.prenom)}</b> (${esc(e.classe)}) — retour prévu le ${esc(e.date_retour_prevue)}
      ${late ? '<span class="badge retard">En retard</span>' : ''}</p>
      <button class="btn-primary" data-act="scan-retour" data-id="${e.id}" data-label="${esc(res.titre)} (${esc(e.nom)} ${esc(e.prenom)})">Enregistrer le retour</button></div>`;
  } else if (res.disponible) {
    box.innerHTML = `<div class="scan-card"><h3>${esc(res.titre)}</h3><p>Cote ${esc(res.cote)} · Armoire ${esc(res.armoire)}, ligne ${res.ligne} · <span class="badge ok">Disponible</span></p>
      <button class="btn-primary" data-act="scan-pret" data-cote="${esc(res.cote)}">Prêter à un élève</button></div>`;
  } else {
    box.innerHTML = `<div class="scan-card out"><h3>${esc(res.titre)}</h3><p>Cet exemplaire est indisponible (état : ${esc(res.etat)}).</p></div>`;
  }
  $('scan-input').value = '';
  $('scan-input').focus();
}
$('scan-btn').addEventListener('click', doScan);
$('scan-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') doScan(); });

/* ===== Emprunts ===== */
async function loadEmprunts(search = '') {
  const rows = list(await window.api.getEmpruntsEnCours(search));
  const t = today();
  $('tbody-emprunts').innerHTML = rows.length === 0
    ? '<tr><td colspan="6" class="empty">Aucun emprunt en cours</td></tr>'
    : rows.map((e) => `<tr>
        <td>${esc(e.nom)} ${esc(e.prenom)}</td><td>${esc(e.classe)}</td><td>${esc(e.titre)}</td><td><b>${esc(e.cote)}</b></td>
        <td>${esc(e.date_retour_prevue)} ${e.date_retour_prevue < t ? '<span class="badge retard">Retard</span>' : ''}${e.prolonge ? '<span class="badge warn">Prolongé</span>' : ''}</td>
        <td><button class="btn-success" data-act="retour" data-id="${e.id}" data-label="${esc(e.titre)} (${esc(e.nom)} ${esc(e.prenom)})">Retour</button>
            <button class="btn-mini" data-act="prolonger" data-id="${e.id}">+7 j</button>
            <button class="btn-mini" data-act="recu" data-id="${e.id}">Reçu PDF</button></td></tr>`).join('');
}

async function loadPenalites() {
  const rows = list(await window.api.getPenalites());
  $('tbody-penalites').innerHTML = rows.length === 0
    ? '<tr><td colspan="5" class="empty">Aucune pénalité en attente</td></tr>'
    : rows.map((p) => `<tr><td>${esc(p.nom)} ${esc(p.prenom)}</td><td>${esc(p.titre)}</td><td>${esc(p.motif || ('Retard ' + p.jours_retard + ' j'))}</td>
        <td><b style="color:var(--danger)">${ar(p.montant)}</b></td>
        <td><button class="btn-success" data-act="payer" data-id="${p.id}">Marquer payé</button></td></tr>`).join('');
}

function openRetour(id, label) {
  retourCtx = { id, label };
  $('retour-info').textContent = label;
  $('retour-etat').value = 'bon';
  openModal('modal-retour');
}

$('btn-confirm-retour').addEventListener('click', async () => {
  const res = await window.api.retournerEmprunt({ id: retourCtx.id, etat: $('retour-etat').value });
  if (!ok(res)) return;
  closeModal('modal-retour');
  if (res.montant > 0) toast(`Retour enregistré. Pénalité : ${ar(res.montant)}`, 'warn');
  else toast('Retour enregistré.');
  addLog('Retour : ' + retourCtx.label);
  $('scan-result').innerHTML = '';
  refresh();
});

/* ===== Modal d'emprunt ===== */
async function fillEleves(search = '') {
  const rows = list(await window.api.getEleves(search));
  $('em-eleve').innerHTML = rows.map((e) => `<option value="${e.id}">${esc(e.nom)} ${esc(e.prenom)} (${esc(e.classe)})</option>`).join('');
  if (rows.length) $('em-eleve').selectedIndex = 0;
}
async function fillExemplaires(search = '') {
  const rows = list(await window.api.getExemplairesDisponibles(search));
  $('em-exemplaire').innerHTML = rows.length === 0 ? ''
    : rows.map((x) => `<option value="${x.id}">${esc(x.titre)} — ${esc(x.cote)} (${esc(x.armoire)}-${x.ligne})</option>`).join('');
  if (rows.length) $('em-exemplaire').selectedIndex = 0;
}

async function fillClasses() {
  const classes = list(await window.api.getClasses());
  $('classes-list').innerHTML = classes.map((c) => `<option value="${esc(c.nom)}"></option>`).join('');
}

async function openLoan(coteSearch = '') {
  await fillClasses();
  ['em-eleve-search', 'new-el-nom', 'new-el-prenom', 'new-el-classe', 'new-li-titre', 'new-li-cote', 'new-li-armoire'].forEach((i) => ($(i).value = ''));
  $('new-li-ligne').value = 1;
  $('em-ex-search').value = coteSearch;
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

function setTab(group, tab) {
  document.querySelectorAll(`.tab-btn[data-group="${group}"]`).forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll(`.tab-content[data-group="${group}"]`).forEach((c) => c.classList.toggle('active', c.id === 'tab-' + tab));
  if (group === 'eleve') tabEleve = tab; else tabLivre = tab;
}
document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.group, b.dataset.tab)));

$('btn-save-emprunt').addEventListener('click', async () => {
  const payload = {};
  let eleveLabel = '';
  if (tabEleve === 'eleve-existant') {
    payload.eleve_id = parseInt($('em-eleve').value, 10);
    if (!payload.eleve_id) return toast('Sélectionnez un élève.', 'err');
    eleveLabel = $('em-eleve').selectedOptions[0].textContent;
  } else {
    payload.nouveau_eleve = {
      nom: $('new-el-nom').value.trim(), prenom: $('new-el-prenom').value.trim(),
      classe: $('new-el-classe').value.trim(), annee_scolaire: anneeScolaire()
    };
    if (!payload.nouveau_eleve.nom || !payload.nouveau_eleve.prenom || !payload.nouveau_eleve.classe) return toast('Nom, prénom et classe obligatoires.', 'err');
    eleveLabel = `${payload.nouveau_eleve.nom} ${payload.nouveau_eleve.prenom}`;
  }

  let livreLabel = '';
  if (tabLivre === 'livre-existant') {
    payload.exemplaire_id = parseInt($('em-exemplaire').value, 10);
    if (!payload.exemplaire_id) return toast('Sélectionnez un exemplaire disponible.', 'err');
    livreLabel = $('em-exemplaire').selectedOptions[0].textContent;
  } else {
    payload.nouveau_livre = {
      titre: $('new-li-titre').value.trim(), cote: $('new-li-cote').value.trim(),
      armoire: $('new-li-armoire').value.trim(), ligne: parseInt($('new-li-ligne').value, 10) || 1
    };
    if (!payload.nouveau_livre.titre || !payload.nouveau_livre.cote) return toast('Titre et cote obligatoires.', 'err');
    livreLabel = payload.nouveau_livre.titre;
  }

  const res = await window.api.addEmpruntRapide(payload);
  if (!ok(res, 'Emprunt enregistré.')) return;
  closeModal('modal-emprunt');
  addLog(`Prêt : ${livreLabel} → ${eleveLabel}`);
  $('scan-result').innerHTML = '';
  refresh();
});

/* ===== Plan des armoires ===== */
async function loadPlan() {
  planData = list(await window.api.getPlan());
  renderPlan();
}

function renderPlan() {
  const q = norm($('plan-search').value.trim());
  const tree = {};
  planData.forEach((r) => {
    ((tree[r.armoire] = tree[r.armoire] || {})[r.ligne] = tree[r.armoire][r.ligne] || []).push(r);
  });
  const box = $('plan-container');
  if (!Object.keys(tree).length) {
    box.innerHTML = '<p class="muted">Aucun livre rangé pour l\'instant. Ajoutez des livres au catalogue : les armoires se dessinent toutes seules.</p>';
    return;
  }
  box.innerHTML = Object.keys(tree).sort().map((arm) => `<div class="armoire"><h3>Armoire ${esc(arm)}</h3>
    ${Object.keys(tree[arm]).sort((a, b) => a - b).map((ligne) => {
      const rows = tree[arm][ligne];
      const rowHl = hl && hl.armoire === arm && String(hl.ligne) === String(ligne);
      return `<div class="etagere ${rowHl ? 'hl-row' : ''}" data-act="toggle-ligne">
        <div class="etagere-top"><span>Ligne ${ligne}</span><span>${rows.length} livre(s)</span></div>
        <div class="etagere-content">
          <div class="books">${rows.map((r) => {
            const match = (hl && hl.cote === r.cote) || (q && norm(r.cote + ' ' + r.titre).includes(q));
            return `<i class="spine ${r.disponible ? 'ok' : 'out'} ${match ? 'hl' : ''}" title="${esc(r.cote)} — ${esc(r.titre)}"></i>`;
          }).join('')}</div>
        </div>
      </div>`;
    }).join('')}</div>`).join('');
  const target = box.querySelector('.spine.hl');
  if (target) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
$('plan-search').addEventListener('input', () => { hl = null; renderPlan(); });

function showInfo(title, headHtml, bodyHtml) {
  $('info-title').textContent = title;
  $('info-head').innerHTML = headHtml;
  $('info-body').innerHTML = bodyHtml;
  openModal('modal-info');
}

/* ===== Élèves ===== */
async function loadEleves(search = '') {
  const rows = list(await window.api.getEleves(search));
  $('tbody-eleves').innerHTML = rows.length === 0
    ? '<tr><td colspan="7" class="empty">Aucun élève</td></tr>'
    : rows.map((e) => `<tr><td><b>${esc(e.nom)}</b></td><td>${esc(e.prenom)}</td><td>${esc(e.classe)}</td><td>${esc(e.telephone || '—')}</td>
        <td>${e.nb_en_cours}</td><td>${e.du > 0 ? `<b style="color:var(--danger)">${ar(e.du)}</b>` : '—'}</td>
        <td><button class="btn-mini" data-act="classeEleve" data-id="${e.id}" data-classe="${esc(e.classe)}" data-name="${esc(e.nom)} ${esc(e.prenom)}">Classe</button>
            <button class="btn-mini" data-act="histEleve" data-id="${e.id}" data-name="${esc(e.nom)} ${esc(e.prenom)}">Historique</button>
            <button class="btn-danger" data-act="delEleve" data-id="${e.id}">Retirer</button></td></tr>`).join('');
}

$('btn-add-eleve').addEventListener('click', async () => {
  await fillClasses();
  $('el-classe').value = '';
  openModal('modal-eleve');
  $('el-nom').focus();
});

$('btn-save-eleve').addEventListener('click', async () => {
  const d = {
    nom: $('el-nom').value.trim(), prenom: $('el-prenom').value.trim(), classe: $('el-classe').value.trim(),
    telephone: $('el-tel').value.trim(), adresse: $('el-adresse').value.trim(), annee_scolaire: anneeScolaire()
  };
  if (!d.nom || !d.prenom || !d.classe) return toast('Nom, prénom et classe obligatoires.', 'err');
  if (!ok(await window.api.addEleve(d), 'Élève ajouté.')) return;
  closeModal('modal-eleve');
  ['el-nom', 'el-prenom', 'el-tel', 'el-adresse'].forEach((i) => ($(i).value = ''));
  refresh();
});

$('btn-save-classe').addEventListener('click', async () => {
  const classe = $('classe-input').value.trim();
  if (!classe) return toast('Indiquez une classe.', 'err');
  if (!ok(await window.api.setClasseEleve({ id: parseInt($('classe-eleve-id').value, 10), classe }), 'Classe modifiée.')) return;
  closeModal('modal-classe');
  refresh();
});

/* ===== Catalogue ===== */
async function loadLivres(search = '') {
  const rows = list(await window.api.getLivres(search));
  $('tbody-livres').innerHTML = rows.length === 0
    ? '<tr><td colspan="4" class="empty">Aucun livre. Ajoutez-en un ou importez un fichier CSV.</td></tr>'
    : rows.map((l) => `<tr><td><b>${esc(l.titre)}</b></td><td>${esc(l.auteur || '—')}</td>
        <td><span class="badge ${l.nb_dispo > 0 ? 'ok' : 'retard'}">${l.nb_dispo} / ${l.nb_ex}</span></td>
        <td><button class="btn-mini" data-act="exLivre" data-id="${l.id}" data-titre="${esc(l.titre)}">Exemplaires</button>
            <button class="btn-danger" data-act="delLivre" data-id="${l.id}">Suppr.</button></td></tr>`).join('');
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
    titre: $('li-titre').value.trim(), auteur: $('li-auteur').value.trim(),
    cote: $('li-cote').value.trim(), armoire: $('li-armoire').value.trim() || 'A',
    ligne: parseInt($('li-ligne').value, 10) || 1, nb: parseInt($('li-nb').value, 10) || 1
  };
  if (!d.titre || !d.cote) return toast('Titre et cote obligatoires.', 'err');
  if (!ok(await window.api.addLivre(d), 'Livre ajouté.')) return;
  closeModal('modal-livre');
  refresh();
});

$('btn-import').addEventListener('click', async () => {
  const r = await window.api.importLivres();
  if (r && r.error === 'Annulé') return;
  if (!ok(r)) return;
  toast(`Import terminé : ${r.livres} titre(s), ${r.exemplaires} exemplaire(s), ${r.ignores} ligne(s) ignorée(s).`);
  refresh();
});

async function loadExemplaires() {
  const rows = list(await window.api.getExemplaires(exLivreId));
  $('ex-body').innerHTML = rows.map((x) => `<tr data-row="${x.id}"><td><b>${esc(x.cote)}</b></td>
    <td><input data-f="armoire" value="${esc(x.armoire)}" /></td><td><input data-f="ligne" type="number" min="1" value="${x.ligne}" /></td>
    <td>${esc(x.etat)}</td><td>${x.disponible ? '<span class="badge ok">Oui</span>' : '<span class="badge gris">Non</span>'}</td>
    <td><button class="btn-mini" data-act="saveEx" data-id="${x.id}">Déplacer</button>
        <button class="btn-danger" data-act="delEx" data-id="${x.id}">Suppr.</button></td></tr>`).join('');
}

$('btn-add-ex').addEventListener('click', async () => {
  const d = { livre_id: exLivreId, cote: $('ex-cote').value.trim(), armoire: $('ex-armoire').value.trim() || 'A', ligne: parseInt($('ex-ligne').value, 10) || 1 };
  if (!d.cote) return toast('La cote est obligatoire.', 'err');
  if (!ok(await window.api.addExemplaire(d), 'Exemplaire ajouté.')) return;
  $('ex-cote').value = '';
  loadExemplaires();
  loadLivres($('search-livre').value);
});

/* ===== Historique ===== */
async function loadHistory(search = '') {
  const rows = list(await window.api.getHistory(search));
  const badge = (r) => r.statut === 'en_cours'
    ? (r.date_retour_prevue < today() ? '<span class="badge retard">En retard</span>' : '<span class="badge warn">En cours</span>')
    : `<span class="badge ok">Rendu</span>${r.etat_retour && r.etat_retour !== 'bon' ? `<span class="badge retard">${esc(r.etat_retour)}</span>` : ''}`;
  $('tbody-histo').innerHTML = rows.length === 0
    ? '<tr><td colspan="6" class="empty">Aucun emprunt</td></tr>'
    : rows.map((r) => `<tr><td>${esc(r.nom)} ${esc(r.prenom)}</td><td>${esc(r.titre)}</td><td>${esc(r.cote)}</td>
        <td>${esc(r.date_prise)}</td><td>${esc(r.date_retour_reelle || '—')}</td><td>${badge(r)}</td></tr>`).join('');
}

/* ===== Paramètres ===== */
const PARAMS = ['nom_ecole', 'duree_pret_jours', 'max_emprunts', 'tarif_retard_jour', 'prix_abime', 'prix_perdu'];
async function loadParams() {
  const p = await window.api.getParams();
  PARAMS.forEach((k) => ($('p-' + k).value = p[k] ?? ''));
  $('school-name').textContent = p.nom_ecole || 'ESCA';
}
$('btn-save-params').addEventListener('click', async () => {
  const o = {};
  PARAMS.forEach((k) => (o[k] = $('p-' + k).value.trim()));
  if (!o.nom_ecole) return toast('Le nom de l\'école est obligatoire.', 'err');
  if (!ok(await window.api.setParams(o), 'Règles enregistrées.')) return;
  $('school-name').textContent = o.nom_ecole;
});
$('btn-backup').addEventListener('click', async () => { const r = await window.api.backup(); if (r.error !== 'Annulé' && ok(r, 'Sauvegarde créée.')) {} });
$('btn-pdf-retards').addEventListener('click', async () => { const r = await window.api.pdfRetards(); if (r.error !== 'Annulé') ok(r); });
$('btn-demo').addEventListener('click', async () => {
  if (!confirm('Charger des élèves, des livres et des emprunts de démonstration ?')) return;
  if (ok(await window.api.seedDemo(), 'Données de démonstration chargées.')) go('dashboard');
});
document.querySelectorAll('[data-csv]').forEach((b) => b.addEventListener('click', async () => {
  const r = await window.api.exportCsv(b.dataset.csv);
  if (r.error !== 'Annulé') ok(r, 'Export terminé.');
}));

/* ===== Assistant ===== */
async function askIA(question) {
  const q = (question || $('ia-input').value).trim();
  if (!q) return;
  
  const box = $('ia-response');
  box.style.display = 'block';
  box.innerHTML = '<h3>Recherche en cours...</h3>';
  
  const res = await window.api.askIA(q);
  
  if (!res || res.ok === false) {
    box.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;"><h3 style="margin-bottom:0">Erreur</h3><button class="btn-secondary" data-act="close-ia">Fermer</button></div><p>${esc(res && res.error)}</p>`;
    return;
  }
  
  let html = `<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
    <h3 style="margin-bottom:0; border:none; padding:0;">${esc(res.title)}</h3>
    <button class="btn-secondary" data-act="close-ia">Fermer</button>
  </div>`;

  if (res.type === 'table') {
    html += res.data.length === 0 ? '<p class="muted">Aucun résultat.</p>'
      : `<table class="table flat" style="margin-top:12px;"><thead><tr>${Object.keys(res.data[0]).map(k => `<th>${esc(k)}</th>`).join('')}</tr></thead>
         <tbody>${res.data.map(r => `<tr>${Object.values(r).map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  } else if (res.type === 'locate') {
    html += `<p>${esc(res.data)}</p>
      <button class="btn-primary" style="margin-top:12px" data-act="locate" data-a="${esc(res.armoire)}" data-l="${res.ligne}" data-c="${esc(res.cote)}">Voir sur le plan</button>`;
  } else {
    html += `<p>${esc(res.data)}</p>`;
  }
  
  box.innerHTML = html;
  $('ia-input').value = '';
}
$('ia-btn').addEventListener('click', () => askIA());
$('ia-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') askIA(); });
document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => askIA(c.dataset.q)));

/* ===== Actions déléguées ===== */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const d = b.dataset;
  const id = parseInt(d.id, 10);

  switch (d.act) {
    case 'retour': case 'scan-retour': openRetour(id, d.label); break;
    case 'prolonger':
      if (ok(await window.api.prolongerEmprunt(id), 'Prêt prolongé de 7 jours.')) refresh();
      break;
    case 'recu': { const r = await window.api.pdfRecu(id); if (r.error !== 'Annulé') ok(r); break; }
    case 'payer':
      if (!confirm('Confirmer l\'encaissement de cette pénalité ?')) break;
      if (ok(await window.api.payerPenalite(id), 'Pénalité encaissée.')) refresh();
      break;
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
      if (ok(await window.api.deleteEleve(id), 'Élève retiré.')) refresh();
      break;
    case 'histEleve': {
      const rows = list(await window.api.getEleveHistory(id));
      showInfo('Historique de ' + d.name, '<tr><th>Livre</th><th>Cote</th><th>Pris le</th><th>Rendu le</th><th>Statut</th></tr>',
        rows.length ? rows.map((r) => `<tr><td>${esc(r.titre)}</td><td>${esc(r.cote)}</td><td>${esc(r.date_prise)}</td><td>${esc(r.date_retour_reelle || '—')}</td><td>${esc(r.statut)}</td></tr>`).join('')
          : '<tr><td colspan="5" class="empty">Aucun emprunt</td></tr>');
      break;
    }
    case 'delLivre':
      if (!confirm('Supprimer ce livre et tous ses exemplaires ?')) break;
      if (ok(await window.api.deleteLivre(id), 'Livre supprimé.')) refresh();
      break;
    case 'exLivre':
      exLivreId = id;
      $('ex-title').textContent = 'Exemplaires — ' + d.titre;
      await loadExemplaires();
      openModal('modal-ex');
      break;
    case 'saveEx': {
      const row = b.closest('tr');
      const res = await window.api.updateExemplaire({ id, armoire: row.querySelector('[data-f="armoire"]').value.trim(), ligne: row.querySelector('[data-f="ligne"]').value });
      ok(res, 'Emplacement mis à jour.');
      break;
    }
    case 'delEx':
      if (!confirm('Supprimer cet exemplaire ?')) break;
      if (ok(await window.api.deleteExemplaire(id), 'Exemplaire supprimé.')) { loadExemplaires(); loadLivres($('search-livre').value); }
      break;
    case 'toggle-ligne': {
      const etagere = b.closest('.etagere');
      if (etagere) etagere.classList.toggle('open');
      break;
    }
    case 'locate':
      hl = { armoire: d.a, ligne: d.l, cote: d.c };
      $('plan-search').value = '';
      go('plan');
      break;
    case 'scan-pret': openLoan(d.cote); break;
    case 'scan-create': openLivreModal(d.cote); break;
    case 'close-ia': $('ia-response').style.display = 'none'; break;
  }
});

/* ===== Fermeture des modals & recherche ===== */
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('.modal').classList.remove('active')));
document.querySelectorAll('.modal').forEach((m) => m.addEventListener('mousedown', (e) => { if (e.target === m) m.classList.remove('active'); }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.modal.active').forEach((m) => m.classList.remove('active')); });

$('search-eleve').addEventListener('input', (e) => loadEleves(e.target.value));
$('search-livre').addEventListener('input', (e) => loadLivres(e.target.value));
$('search-emprunt').addEventListener('input', (e) => loadEmprunts(e.target.value));
$('search-histo').addEventListener('input', (e) => loadHistory(e.target.value));

/* ===== Démarrage ===== */
(async function init() {
  $('logo-img').addEventListener('error', () => ($('logo-img').style.display = 'none'));
  
  updateClock();
  
  if (localStorage.getItem('theme') === 'dark') {
    document.body.classList.add('dark');
    $('btn-theme').textContent = 'Mode Clair';
  }
  
  const p = await window.api.getParams();
  if (p && p.nom_ecole) $('school-name').textContent = p.nom_ecole;
  loadStats();
})();