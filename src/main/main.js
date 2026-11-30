const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');
const DB = require('../database/db');
const { all, run, tx, getParam, setParam } = DB;

let mainWindow;

/* ---------- Utilitaires ---------- */
const todayStr = () => new Date().toLocaleDateString('en-CA');
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const norm = (s) => (s || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const num = (k, d) => { const v = parseInt(getParam(k, d), 10); return Number.isNaN(v) ? d : v; };
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ar = (n) => Number(n || 0).toLocaleString('fr-FR') + ' Ar';

// Retrouve une classe par son nom, ou la crée si elle n'existe pas encore
function classeId(nom) {
  const n = (nom || '').trim();
  if (!n) throw new Error('La classe est obligatoire.');
  const found = all('SELECT id, nom FROM classes').find((c) => norm(c.nom) === norm(n));
  if (found) return found.id;
  const ordre = all('SELECT COALESCE(MAX(ordre), 0) + 1 AS n FROM classes')[0].n;
  return run('INSERT INTO classes (nom, section, ordre) VALUES (?, ?, ?)', [n, 'AUTRE', ordre]);
}

// Enveloppe : toute erreur devient { ok:false, error }
const h = (channel, fn) => ipcMain.handle(channel, async (_, ...args) => {
  try { return await fn(...args); } catch (e) { console.error(channel, e); return { ok: false, error: e.message }; }
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400, height: 880, minWidth: 1100, minHeight: 700, title: 'ESCA Library',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  mainWindow.setMenuBarVisibility(false);
}

/* ---------- PDF & CSV ---------- */
function pdfPage(title, body) {
  const ecole = esc(getParam('nom_ecole', 'ESCA'));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{font-family:'Segoe UI',Arial,sans-serif;color:#1a202c;padding:36px;font-size:13px}
    .head{border-bottom:4px solid #eab308;padding-bottom:12px;margin-bottom:22px}
    .head h1{margin:0;color:#0b3d2e;font-family:Georgia,serif;font-size:26px}
    .head p{margin:4px 0 0;color:#64748b}
    table{width:100%;border-collapse:collapse;margin-top:12px}
    th{background:#0b3d2e;color:#fff;text-align:left;padding:8px;font-size:12px}
    td{padding:8px;border-bottom:1px solid #e2e8f0}
    .box{border:2px solid #0b3d2e;border-radius:10px;padding:16px;margin:12px 0}
    .row{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dotted #cbd5e1}
    .sign{margin-top:60px;display:flex;justify-content:space-between}
    .sign div{width:40%;border-top:1px solid #1a202c;padding-top:6px;text-align:center;color:#64748b}
    .foot{margin-top:30px;color:#94a3b8;font-size:11px;text-align:center}
  </style></head><body>
  <div class="head"><h1>${ecole} — Bibliothèque</h1><p>${esc(title)} · édité le ${new Date().toLocaleDateString('fr-FR')}</p></div>
  ${body}
  <div class="foot">ESCA Library</div></body></html>`;
}

async function htmlToPdf(html, defaultName) {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
  win.destroy();
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if (canceled || !filePath) return { ok: false, error: 'Annulé' };
  fs.writeFileSync(filePath, pdf);
  shell.openPath(filePath);
  return { ok: true };
}

function toCsv(rows) {
  if (!rows.length) return '\ufeffAucune donnée\n';
  const keys = Object.keys(rows[0]);
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return '\ufeff' + [keys.map(cell).join(';'), ...rows.map((r) => keys.map((k) => cell(r[k])).join(';'))].join('\n');
}

const CSV_SETS = {
  catalogue: `SELECT l.titre AS titre, l.auteur AS auteur, ex.cote AS cote,
              ex.armoire AS armoire, ex.ligne AS ligne, ex.etat AS etat, CASE ex.disponible WHEN 1 THEN 'oui' ELSE 'non' END AS disponible
              FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id ORDER BY l.titre, ex.cote`,
  eleves: `SELECT e.nom AS nom, e.prenom AS prenom, c.nom AS classe, e.telephone AS telephone, e.annee_scolaire AS annee
           FROM eleves e JOIN classes c ON c.id = e.classe_id WHERE e.actif = 1 ORDER BY e.nom`,
  emprunts: `SELECT e.nom AS nom, e.prenom AS prenom, l.titre AS titre, ex.cote AS cote, em.date_prise AS date_prise,
             em.date_retour_prevue AS retour_prevu, em.date_retour_reelle AS retour_reel, em.statut AS statut, em.etat_retour AS etat_retour
             FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN exemplaires ex ON ex.id = em.exemplaire_id
             JOIN livres l ON l.id = ex.livre_id ORDER BY em.id DESC`
};

/* ---------- Requêtes réutilisées ---------- */
const SQL_ENCOURS = `SELECT em.id, em.date_prise, em.date_retour_prevue, em.prolonge, e.nom, e.prenom, c.nom AS classe,
  l.titre, ex.cote, ex.armoire, ex.ligne
  FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id
  JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id
  WHERE em.statut = 'en_cours'`;

function lateRows() {
  const t = todayStr();
  return all(`${SQL_ENCOURS} AND em.date_retour_prevue < ? ORDER BY em.date_retour_prevue`, [t])
    .map((r) => ({ ...r, jours: daysBetween(r.date_retour_prevue, t) }));
}

/* ---------- Démarrage ---------- */
app.whenReady().then(async () => {
  await DB.initDatabase();

  /* --- Paramètres --- */
  h('params:all', () => {
    const o = {};
    all('SELECT cle, valeur FROM parametres').forEach((r) => (o[r.cle] = r.valeur));
    return o;
  });

  h('params:set', (obj) => {
    const allowed = ['nom_ecole', 'duree_pret_jours', 'tarif_retard_jour', 'max_emprunts', 'prix_abime', 'prix_perdu'];
    for (const [k, v] of Object.entries(obj)) if (allowed.includes(k)) setParam(k, v);
    return { ok: true };
  });

  /* --- Tableau de bord --- */
  h('db:stats', () => {
    const c = (sql, p = []) => all(sql, p)[0].n;
    const t = todayStr();
    const mois = [];

    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - i);
      const key = d.toLocaleDateString('en-CA').slice(0, 7);
      mois.push({
        key,
        label: d.toLocaleDateString('fr-FR', { month: 'short' }),
        n: c(`SELECT COUNT(*) n FROM emprunts WHERE substr(date_prise,1,7) = ?`, [key])
      });
    }

    return {
      eleves: c('SELECT COUNT(*) n FROM eleves WHERE actif = 1'),
      livres: c('SELECT COUNT(*) n FROM livres'),
      exemplaires: c('SELECT COUNT(*) n FROM exemplaires'),
      disponibles: c('SELECT COUNT(*) n FROM exemplaires WHERE disponible = 1'),
      enCours: c(`SELECT COUNT(*) n FROM emprunts WHERE statut = 'en_cours'`),
      enRetard: c(`SELECT COUNT(*) n FROM emprunts WHERE statut = 'en_cours' AND date_retour_prevue < ?`, [t]),
      penalitesDues: all('SELECT COALESCE(SUM(montant),0) AS n FROM penalites WHERE paye = 0')[0].n,
      penalitesPayees: all('SELECT COALESCE(SUM(montant),0) AS n FROM penalites WHERE paye = 1')[0].n,
      mois,
      top: all(`SELECT l.titre, COUNT(*) AS n FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id
                JOIN livres l ON l.id = ex.livre_id GROUP BY l.id ORDER BY n DESC LIMIT 5`),
      classes: all(`SELECT c.nom, COUNT(*) AS n FROM emprunts em JOIN eleves e ON e.id = em.eleve_id
                    JOIN classes c ON c.id = e.classe_id GROUP BY c.id ORDER BY n DESC LIMIT 5`),
      retards: lateRows().slice(0, 5)
    };
  });

  /* --- Classes & élèves --- */
  h('classes:all', () => all('SELECT * FROM classes ORDER BY ordre'));

  h('eleves:all', (search) => {
    const base = `SELECT e.*,
      c.nom AS classe,
      (SELECT COUNT(*) FROM emprunts em WHERE em.eleve_id = e.id AND em.statut = 'en_cours') AS nb_en_cours,
      (SELECT COALESCE(SUM(p.montant),0) FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id WHERE em.eleve_id = e.id AND p.paye = 0) AS du
      FROM eleves e JOIN classes c ON c.id = e.classe_id WHERE e.actif = 1`;

    if (search) {
      const s = `%${search}%`;
      return all(`${base} AND (e.nom LIKE ? OR e.prenom LIKE ? OR c.nom LIKE ?) ORDER BY e.nom, e.prenom`, [s, s, s]);
    }
    return all(`${base} ORDER BY e.nom, e.prenom`);
  });

  h('eleves:add', (d) => {
    const id = run(`INSERT INTO eleves (nom, prenom, classe_id, adresse, telephone, annee_scolaire) VALUES (?, ?, ?, ?, ?, ?)`,
      [d.nom, d.prenom, d.classe_id || classeId(d.classe), d.adresse || null, d.telephone || null, d.annee_scolaire]);
    return { ok: true, id };
  });

  h('eleves:setClasse', (d) => {
    run('UPDATE eleves SET classe_id = ? WHERE id = ?', [classeId(d.classe), d.id]);
    return { ok: true };
  });

  h('eleves:delete', (id) => {
    const n = all(`SELECT COUNT(*) AS n FROM emprunts WHERE eleve_id = ? AND statut = 'en_cours'`, [id])[0].n;
    if (n > 0) return { ok: false, error: 'Cet élève a encore des livres à rendre.' };
    run('UPDATE eleves SET actif = 0 WHERE id = ?', [id]);
    return { ok: true };
  });

  h('eleves:history', (id) => all(`SELECT em.id, em.date_prise, em.date_retour_prevue, em.date_retour_reelle, em.statut, em.etat_retour, l.titre, ex.cote
    FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id
    WHERE em.eleve_id = ? ORDER BY em.id DESC`, [id]));

  /* --- Livres & exemplaires --- */
  h('livres:all', (search) => {
    const base = `SELECT l.*, (SELECT COUNT(*) FROM exemplaires WHERE livre_id = l.id) AS nb_ex,
      (SELECT COUNT(*) FROM exemplaires WHERE livre_id = l.id AND disponible = 1) AS nb_dispo FROM livres l`;

    if (search) {
      const s = `%${search}%`;
      return all(`${base} WHERE l.titre LIKE ? OR l.auteur LIKE ? OR l.id IN (SELECT livre_id FROM exemplaires WHERE cote LIKE ?) ORDER BY l.titre`, [s, s, s]);
    }
    return all(`${base} ORDER BY l.titre`);
  });

  h('livres:add', (d) => tx(() => {
    const n = Math.max(1, Math.min(200, parseInt(d.nb, 10) || 1));
    const livreId = run(`INSERT INTO livres (titre, auteur) VALUES (?, ?)`, [d.titre, d.auteur || null]);

    for (let i = 1; i <= n; i++) {
      const cote = n === 1 ? d.cote : `${d.cote}-${i}`;
      if (all('SELECT id FROM exemplaires WHERE cote = ?', [cote]).length) throw new Error(`La cote ${cote} existe déjà.`);
      run(`INSERT INTO exemplaires (livre_id, cote, armoire, ligne) VALUES (?, ?, ?, ?)`,
        [livreId, cote, (d.armoire || 'A').toUpperCase(), parseInt(d.ligne, 10) || 1]);
    }
    return { ok: true, id: livreId };
  }));

  h('livres:delete', (id) => {
    const n = all(`SELECT COUNT(*) AS n FROM emprunts WHERE exemplaire_id IN (SELECT id FROM exemplaires WHERE livre_id = ?)`, [id])[0].n;
    if (n > 0) return { ok: false, error: 'Ce livre a un historique d\\'emprunts : suppression impossible.' };
    run('DELETE FROM exemplaires WHERE livre_id = ?', [id]);
    run('DELETE FROM livres WHERE id = ?', [id]);
    return { ok: true };
  });

  h('exemplaires:byLivre', (livreId) => all('SELECT * FROM exemplaires WHERE livre_id = ? ORDER BY cote', [livreId]));

  h('exemplaires:add', (d) => {
    if (all('SELECT id FROM exemplaires WHERE cote = ?', [d.cote]).length) return { ok: false, error: 'Cette cote existe déjà.' };
    run(`INSERT INTO exemplaires (livre_id, cote, armoire, ligne) VALUES (?, ?, ?, ?)`,
      [d.livre_id, d.cote, (d.armoire || 'A').toUpperCase(), parseInt(d.ligne, 10) || 1]);
    return { ok: true };
  });

  h('exemplaires:update', (d) => {
    run('UPDATE exemplaires SET armoire = ?, ligne = ? WHERE id = ?', [(d.armoire || 'A').toUpperCase(), parseInt(d.ligne, 10) || 1, d.id]);
    return { ok: true };
  });

  h('exemplaires:delete', (id) => {
    const n = all('SELECT COUNT(*) AS n FROM emprunts WHERE exemplaire_id = ?', [id])[0].n;
    if (n > 0) return { ok: false, error: 'Exemplaire déjà emprunté : suppression impossible.' };
    run('DELETE FROM exemplaires WHERE id = ?', [id]);
    return { ok: true };
  });

  h('exemplaires:disponibles', (search) => {
    const base = `SELECT ex.id, ex.cote, ex.armoire, ex.ligne, l.titre, l.auteur FROM exemplaires ex
      JOIN livres l ON l.id = ex.livre_id WHERE ex.disponible = 1`;

    if (search) {
      const s = `%${search}%`;
      return all(`${base} AND (l.titre LIKE ? OR ex.cote LIKE ? OR l.auteur LIKE ?) ORDER BY l.titre, ex.cote LIMIT 100`, [s, s, s]);
    }
    return all(`${base} ORDER BY l.titre, ex.cote LIMIT 100`);
  });

  h('exemplaires:byCote', (cote) => {
    const ex = all(`SELECT ex.*, l.titre, l.auteur FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id WHERE UPPER(ex.cote) = UPPER(?)`, [cote.trim()])[0];
    if (!ex) return null;

    const emprunt = all(`SELECT em.id, em.date_prise, em.date_retour_prevue, e.nom, e.prenom, c.nom AS classe
      FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id
      WHERE em.exemplaire_id = ? AND em.statut = 'en_cours'`, [ex.id])[0] || null;

    return { ...ex, emprunt };
  });

  h('exemplaires:plan', () => all(`SELECT ex.id, ex.armoire, ex.ligne, ex.cote, l.titre, ex.disponible
    FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id ORDER BY ex.armoire, ex.ligne, ex.cote`));

  /* --- Emprunts --- */
  h('emprunts:enCours', (search) => {
    if (search) {
      const s = `%${search}%`;
      return all(`${SQL_ENCOURS} AND (e.nom LIKE ? OR e.prenom LIKE ? OR l.titre LIKE ? OR ex.cote LIKE ?) ORDER BY em.date_retour_prevue`, [s, s, s, s]);
    }
    return all(`${SQL_ENCOURS} ORDER BY em.date_retour_prevue`);
  });

  h('emprunts:rapide', (d) => tx(() => {
    let eleveId = d.eleve_id;

    if (!eleveId && d.nouveau_eleve) {
      const n = d.nouveau_eleve;
      eleveId = run(`INSERT INTO eleves (nom, prenom, classe_id, annee_scolaire) VALUES (?, ?, ?, ?)`,
        [n.nom, n.prenom, n.classe_id || classeId(n.classe), n.annee_scolaire]);
    }

    if (!eleveId) throw new Error('Élève manquant.');

    const max = num('max_emprunts', 2);
    const cur = all(`SELECT COUNT(*) AS n FROM emprunts WHERE eleve_id = ? AND statut = 'en_cours'`, [eleveId])[0].n;
    if (cur >= max) throw new Error(`Limite atteinte : ${max} livre(s) maximum par élève.`);

    const du = all(`SELECT COALESCE(SUM(p.montant),0) AS n FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id
      WHERE em.eleve_id = ? AND p.paye = 0`, [eleveId])[0].n;

    if (du > 0) throw new Error(`Pénalités impayées (${ar(du)}). Elles doivent être réglées avant un nouvel emprunt.`);

    let exId = d.exemplaire_id;

    if (!exId && d.nouveau_livre) {
      const nl = d.nouveau_livre;
      if (all('SELECT id FROM exemplaires WHERE cote = ?', [nl.cote]).length) throw new Error(`La cote ${nl.cote} existe déjà.`);
      const livreId = run(`INSERT INTO livres (titre, auteur) VALUES (?, ?)`, [nl.titre, nl.auteur || null]);
      exId = run(`INSERT INTO exemplaires (livre_id, cote, armoire, ligne) VALUES (?, ?, ?, ?)`,
        [livreId, nl.cote, (nl.armoire || 'A').toUpperCase(), nl.ligne || 1]);
    } else if (exId) {
      const chk = all('SELECT disponible FROM exemplaires WHERE id = ?', [exId]);
      if (!chk.length || chk[0].disponible === 0) throw new Error('Cet exemplaire n\\'est pas disponible.');
    }

    if (!exId) throw new Error('Livre manquant.');

    const id = run(`INSERT INTO emprunts (eleve_id, exemplaire_id, date_prise, date_retour_prevue, statut) VALUES (?, ?, ?, ?, 'en_cours')`,
      [eleveId, exId, todayStr(), addDays(num('duree_pret_jours', 14))]);

    run('UPDATE exemplaires SET disponible = 0 WHERE id = ?', [exId]);
    return { ok: true, id };
  }));

  h('emprunts:retour', (d) => tx(() => {
    const em = all('SELECT * FROM emprunts WHERE id = ?', [d.id])[0];
    if (!em || em.statut !== 'en_cours') throw new Error('Emprunt introuvable ou déjà rendu.');

    const etat = d.etat || 'bon';
    const t = todayStr();
    const jours = Math.max(0, daysBetween(em.date_retour_prevue, t));
    let montant = jours * num('tarif_retard_jour', 1000);
    const motifs = [];

    if (jours > 0) motifs.push(`Retard ${jours} j`);
    if (etat === 'abime') { montant += num('prix_abime', 5000); motifs.push('Livre abîmé'); }
    if (etat === 'perdu') { montant += num('prix_perdu', 20000); motifs.push('Livre perdu'); }

    run(`UPDATE emprunts SET date_retour_reelle = ?, statut = 'rendu', etat_retour = ? WHERE id = ?`, [t, etat, d.id]);

    if (etat === 'perdu') run(`UPDATE exemplaires SET disponible = 0, etat = 'perdu' WHERE id = ?`, [em.exemplaire_id]);
    else run(`UPDATE exemplaires SET disponible = 1, etat = ? WHERE id = ?`, [etat === 'abime' ? 'abime' : 'bon', em.exemplaire_id]);

    if (montant > 0) run(`INSERT INTO penalites (emprunt_id, montant, jours_retard, paye, motif) VALUES (?, ?, ?, 0, ?)`,
      [d.id, montant, jours, motifs.join(' + ')]);

    return { ok: true, jours, montant };
  }));

  h('emprunts:prolonger', (id) => {
    const em = all('SELECT * FROM emprunts WHERE id = ?', [id])[0];
    if (!em || em.statut !== 'en_cours') return { ok: false, error: 'Emprunt introuvable.' };
    if (em.prolonge) return { ok: false, error: 'Cet emprunt a déjà été prolongé une fois.' };
    if (em.date_retour_prevue < todayStr()) return { ok: false, error: 'Emprunt en retard : retour obligatoire.' };

    const d = new Date(em.date_retour_prevue);
    d.setDate(d.getDate() + 7);
    run('UPDATE emprunts SET date_retour_prevue = ?, prolonge = 1 WHERE id = ?', [d.toLocaleDateString('en-CA'), id]);
    return { ok: true };
  });

  h('emprunts:history', (search) => {
    const base = `SELECT em.id, em.date_prise, em.date_retour_prevue, em.date_retour_reelle, em.statut, em.etat_retour,
      e.nom, e.prenom, l.titre, ex.cote FROM emprunts em JOIN eleves e ON e.id = em.eleve_id
      JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id`;

    if (search) {
      const s = `%${search}%`;
      return all(`${base} WHERE e.nom LIKE ? OR e.prenom LIKE ? OR l.titre LIKE ? OR ex.cote LIKE ? ORDER BY em.id DESC LIMIT 300`, [s, s, s, s]);
    }
    return all(`${base} ORDER BY em.id DESC LIMIT 300`);
  });

  /* --- Pénalités --- */
  h('penalites:nonPayees', () => all(`SELECT p.id, p.montant, p.jours_retard, p.motif, e.nom, e.prenom, l.titre
    FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id JOIN eleves e ON e.id = em.eleve_id
    JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id
    WHERE p.paye = 0 ORDER BY p.id DESC`));

  h('penalites:payer', (id) => {
    run('UPDATE penalites SET paye = 1, date_paiement = ? WHERE id = ?', [todayStr(), id]);
    return { ok: true };
  });

  /* --- Exports PDF --- */
  h('pdf:recu', async (empruntId) => {
    const r = all(`SELECT em.*, e.nom, e.prenom, c.nom AS classe, l.titre, ex.cote, ex.armoire, ex.ligne
      FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id
      JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id WHERE em.id = ?`, [empruntId])[0];

    if (!r) return { ok: false, error: 'Emprunt introuvable.' };

    const body = `<div class="box">
      <div class="row"><b>Reçu d'emprunt n°</b><span>${String(r.id).padStart(5, '0')}</span></div>
      <div class="row"><b>Élève</b><span>${esc(r.nom)} ${esc(r.prenom)} (${esc(r.classe)})</span></div>
      <div class="row"><b>Livre</b><span>${esc(r.titre)}</span></div>
      <div class="row"><b>Cote / emplacement</b><span>${esc(r.cote)} — Armoire ${esc(r.armoire)}, ligne ${r.ligne}</span></div>
      <div class="row"><b>Date d'emprunt</b><span>${esc(r.date_prise)}</span></div>
      <div class="row"><b>À rendre avant le</b><span><b>${esc(r.date_retour_prevue)}</b></span></div>
      <div class="row"><b>Retard</b><span>${ar(num('tarif_retard_jour', 1000))} par jour</span></div></div>
      <div class="sign"><div>Signature de l'élève</div><div>Le bibliothécaire</div></div>`;

    return htmlToPdf(pdfPage('Reçu d\\'emprunt', body), `recu-${r.id}.pdf`);
  });

  h('pdf:retards', async () => {
    const t = num('tarif_retard_jour', 1000);
    const rows = lateRows();

    const body = rows.length === 0 ? '<p>Aucun élève en retard. 🎉</p>' : `<table>
      <tr><th>Élève</th><th>Classe</th><th>Livre</th><th>Cote</th><th>Prévu</th><th>Retard</th><th>Pénalité</th></tr>
      ${rows.map((r) => `<tr><td>${esc(r.nom)} ${esc(r.prenom)}</td><td>${esc(r.classe)}</td><td>${esc(r.titre)}</td><td>${esc(r.cote)}</td>
      <td>${esc(r.date_retour_prevue)}</td><td>${r.jours} j</td><td>${ar(r.jours * t)}</td></tr>`).join('')}</table>
      <p style="margin-top:14px"><b>${rows.length}</b> livre(s) en retard.</p>`;

    return htmlToPdf(pdfPage('Rapport des retards', body), 'rapport-retards.pdf');
  });

  /* --- Exports CSV / import / sauvegarde --- */
  h('export:csv', async (type) => {
    if (!CSV_SETS[type]) return { ok: false, error: 'Type inconnu.' };

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: `${type}.csv`, filters: [{ name: 'CSV (Excel)', extensions: ['csv'] }]
    });

    if (canceled || !filePath) return { ok: false, error: 'Annulé' };

    fs.writeFileSync(filePath, toCsv(all(CSV_SETS[type])), 'utf8');
    return { ok: true };
  });

  h('livres:import', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv', 'txt'] }]
    });

    if (canceled || !filePaths[0]) return { ok: false, error: 'Annulé' };

    const lines = fs.readFileSync(filePaths[0], 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return { ok: false, error: 'Fichier vide.' };

    const sep = lines[0].includes(';') ? ';' : ',';
    const split = (l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    const head = split(lines[0]).map(norm);
    const col = (row, name) => { const i = head.indexOf(name); return i >= 0 ? row[i] : ''; };

    if (!head.includes('titre') || !head.includes('cote')) return { ok: false, error: 'Colonnes requises : titre ; cote (optionnel : auteur ; armoire ; ligne).' };

    let livres = 0, exemplaires = 0, ignores = 0;

    tx(() => {
      const cache = {};

      for (const line of lines.slice(1)) {
        const r = split(line);
        const titre = col(r, 'titre'), cote = col(r, 'cote');

        if (!titre || !cote) { ignores++; continue; }
        if (all('SELECT id FROM exemplaires WHERE cote = ?', [cote]).length) { ignores++; continue; }

        const key = norm(titre) + '|' + norm(col(r, 'auteur'));

        if (!cache[key]) {
          cache[key] = run('INSERT INTO livres (titre, auteur) VALUES (?, ?)', [titre, col(r, 'auteur') || null]);
          livres++;
        }

        run('INSERT INTO exemplaires (livre_id, cote, armoire, ligne) VALUES (?, ?, ?, ?)',
          [cache[key], cote, (col(r, 'armoire') || 'A').toUpperCase(), parseInt(col(r, 'ligne'), 10) || 1]);

        exemplaires++;
      }
    });

    return { ok: true, livres, exemplaires, ignores };
  });

  h('db:backup', async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: `sauvegarde-esca-${todayStr()}.db`, filters: [{ name: 'Base ESCA', extensions: ['db'] }]
    });

    if (canceled || !filePath) return { ok: false, error: 'Annulé' };

    fs.writeFileSync(filePath, DB.exportBuffer());
    return { ok: true };
  });

  /* --- Données de démonstration --- */
  h('demo:seed', () => tx(() => {
    if (all('SELECT COUNT(*) AS n FROM livres')[0].n > 0) throw new Error('La démo ne se charge que sur un catalogue vide.');

    const cl = (nom) => classeId(nom);
    const an = new Date().getFullYear() + '-' + (new Date().getFullYear() + 1);

    const eleves = [['RAKOTO', 'Jean', '6ème'], ['RABE', 'Mialy', '5ème'], ['ANDRY', 'Tojo', '3ème'], ['RASOA', 'Fanja', 'Terminale'], ['HERY', 'Lalaina', 'CM2']];
    const ids = eleves.map((e) => run('INSERT INTO eleves (nom, prenom, classe_id, annee_scolaire) VALUES (?, ?, ?, ?)', [e[0], e[1], cl(e[2]), an]));

    const livres = [
      ['Mathématiques 6ème', 'Collection Excel', 'E101', 'A', 1, 3],
      ['Français 5ème', 'Hatier', 'F201', 'A', 2, 2],
      ['Histoire de Madagascar', 'Deschamps', 'H301', 'B', 1, 2],
      ['One Piece T1', 'Eiichiro Oda', 'M101', 'B', 2, 2],
      ['Naruto T1', 'Masashi Kishimoto', 'M201', 'C', 1, 2],
      ['Le Petit Prince', 'Saint-Exupéry', 'L501', 'C', 2, 2]
    ];

    const exIds = [];

    livres.forEach((l) => {
      const lid = run('INSERT INTO livres (titre, auteur) VALUES (?, ?)', [l[0], l[1]]);
      for (let i = 1; i <= l[5]; i++) exIds.push(run('INSERT INTO exemplaires (livre_id, cote, armoire, ligne) VALUES (?, ?, ?, ?)', [lid, `${l[2]}-${i}`, l[3], l[4]]));
    });

    const loan = (e, x, daysAgo, duree) => {
      const p = new Date();
      p.setDate(p.getDate() - daysAgo);
      const r = new Date(p);
      r.setDate(r.getDate() + duree);

      run(`INSERT INTO emprunts (eleve_id, exemplaire_id, date_prise, date_retour_prevue, statut) VALUES (?, ?, ?, ?, 'en_cours')`,
        [ids[e], exIds[x], p.toLocaleDateString('en-CA'), r.toLocaleDateString('en-CA')]);

      run('UPDATE exemplaires SET disponible = 0 WHERE id = ?', [exIds[x]]);
    };

    loan(0, 0, 20, 14);
    loan(1, 7, 3, 14);
    loan(2, 9, 5, 14);

    return { ok: true };
  }));

  /* --- Assistant IA local --- */
  h('ia:ask', (query) => {
    const q = norm(query);
    const t = todayStr();
    const coteM = query.match(/\b[A-Za-z]{1,4}-?\d{1,6}(?:-\d+)?\b/);
    const cote = coteM ? coteM[0] : null;
    const tarif = num('tarif_retard_jour', 1000);

    const catalog = () => all(`SELECT l.titre, l.auteur, ex.cote, ex.armoire, ex.ligne, ex.disponible
      FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id ORDER BY l.titre`);

    const STOP = ['le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'ou', 'est', 'quel', 'quels', 'quelle', 'livre', 'livres', 'qui', 'avez', 'vous',
      'cherche', 'trouver', 'trouve', 'sur', 'pour', 'dans', 'disponible', 'disponibles', 'dispo', 'historique', 'dossier', 'emprunts', 'emprunt', 'moi', 'montre', 'donne', 'liste'];

    const words = q.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !STOP.includes(w));

    // 1. Pénalités
    if (/penalit|amende|impaye/.test(q)) {
      const rows = all(`SELECT e.nom || ' ' || e.prenom AS "Élève", l.titre AS "Livre", p.motif AS "Motif", p.montant AS "Montant (Ar)"
        FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id JOIN eleves e ON e.id = em.eleve_id
        JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id WHERE p.paye = 0`);

      return { type: 'table', title: '💰 Pénalités non payées', data: rows };
    }

    // 2. Retards
    if (/retard/.test(q)) {
      const rows = lateRows().map((r) => ({
        'Élève': `${r.nom} ${r.prenom}`,
        'Classe': r.classe,
        'Livre': r.titre,
        'Cote': r.cote,
        'Retard': `${r.jours} j`,
        'Pénalité estimée': ar(r.jours * tarif)
      }));

      return { type: 'table', title: '🚨 Élèves en retard', data: rows };
    }

    // 3. Localisation / qui a ce livre
    if (cote) {
      const ex = all(`SELECT ex.*, l.titre FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id WHERE UPPER(ex.cote) LIKE UPPER(?) LIMIT 1`, [`${cote}%`])[0];

      if (ex) {
        const em = all(`SELECT e.nom, e.prenom, em.date_retour_prevue FROM emprunts em JOIN eleves e ON e.id = em.eleve_id
          WHERE em.exemplaire_id = ? AND em.statut = 'en_cours'`, [ex.id])[0];

        const statut = em
          ? `Emprunté par ${em.nom} ${em.prenom} (retour prévu le ${em.date_retour_prevue}).`
          : (ex.disponible ? 'Disponible sur l\'étagère.' : `Indisponible (${ex.etat}).`);

        return {
          type: 'locate',
          title: '📍 Localisation',
          data: `« ${ex.titre} » (${ex.cote}) — Armoire ${ex.armoire}, ligne ${ex.ligne}. ${statut}`,
          armoire: ex.armoire,
          ligne: ex.ligne,
          cote: ex.cote
        };
      }

      return { type: 'text', title: '📍 Localisation', data: `Aucun livre avec la cote « ${cote} ».` };
    }

    // 4. Populaires
    if (/populaire|top|plus emprunte|plus demande/.test(q)) {
      const rows = all(`SELECT l.titre AS "Livre", COUNT(*) AS "Emprunts" FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id
        JOIN livres l ON l.id = ex.livre_id GROUP BY l.id ORDER BY 2 DESC LIMIT 10`);

      return { type: 'table', title: '🏆 Livres les plus empruntés', data: rows };
    }

    // 5. Bilan
    if (/combien|statistique|bilan|resume|situation/.test(q)) {
      const n = (s) => all(s)[0].n;

      const txt = `${n('SELECT COUNT(*) n FROM eleves WHERE actif = 1')} élèves · ${n('SELECT COUNT(*) n FROM livres')} titres (${n('SELECT COUNT(*) n FROM exemplaires')} exemplaires, ${n('SELECT COUNT(*) n FROM exemplaires WHERE disponible = 1')} disponibles) · ${n(`SELECT COUNT(*) n FROM emprunts WHERE statut = 'en_cours'`)} emprunts en cours dont ${lateRows().length} en retard · pénalités dues : ${ar(n('SELECT COALESCE(SUM(montant),0) n FROM penalites WHERE paye = 0'))}.`;

      return { type: 'text', title: '📊 Bilan de la bibliothèque', data: txt };
    }

    // 6. Historique d'un élève
    if (/historique|dossier|emprunts? de|a emprunte/.test(q) && words.length) {
      const eleves = all('SELECT id, nom, prenom FROM eleves WHERE actif = 1')
        .filter((e) => words.every((w) => norm(e.nom + ' ' + e.prenom).includes(w)));

      if (eleves.length) {
        const rows = all(`SELECT l.titre AS "Livre", ex.cote AS "Cote", em.date_prise AS "Pris le", COALESCE(em.date_retour_reelle, '—') AS "Rendu le", em.statut AS "Statut"
          FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id WHERE em.eleve_id = ? ORDER BY em.id DESC`, [eleves[0].id]);

        return { type: 'table', title: `📚 Historique de ${eleves[0].nom} ${eleves[0].prenom}`, data: rows };
      }
    }

    // 7. Recherche de livres (disponibilité incluse)
    if (words.length) {
      const wantDispo = /dispo/.test(q);

      const rows = catalog()
        .filter((r) => words.every((w) => norm(`${r.titre} ${r.auteur} ${r.cote}`).includes(w)) && (!wantDispo || r.disponible))
        .slice(0, 15)
        .map((r) => ({
          'Livre': r.titre,
          'Auteur': r.auteur || '—',
          'Cote': r.cote,
          'Emplacement': `${r.armoire}-${r.ligne}`,
          'Dispo': r.disponible ? '✅' : '❌'
        }));

      if (rows.length) return { type: 'table', title: '🔎 Résultats', data: rows };
    }

    return {
      type: 'text',
      title: '🤖 Assistant',
      data: 'Essayez : « Qui est en retard ? », « Où est le livre E101 ? », « Mangas disponibles », « Historique Rakoto », « Livres les plus empruntés », « Bilan ».'
    };
  });

  createWindow();

  /* ---------- MISES À JOUR AUTOMATIQUES ---------- */
  // Vérifie les mises à jour uniquement dans l'application installée.
  // Les nouvelles versions seront publiées dans les GitHub Releases.
  if (app.isPackaged) {
    autoUpdater.on('error', (error) => {
      console.error('Erreur de mise à jour ESCA Library :', error);
    });

    autoUpdater.checkForUpdatesAndNotify().catch((error) => {
      console.error('Impossible de vérifier les mises à jour :', error);
    });
  }
});

app.on('before-quit', () => DB.flush());
app.on('window-all-closed', () => {
  DB.flush();
  if (process.platform !== 'darwin') app.quit();
});