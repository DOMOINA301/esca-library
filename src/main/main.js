const { app, BrowserWindow, ipcMain, dialog, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const DB = require('../database/db');
let ask;
try { ({ ask } = require('./assistant')); } catch (e) { ask = () => ({ type: 'text', title: 'Assistant indisponible', data: 'Fichier assistant.js introuvable.' }); }
const { all, run, tx, getParam, setParam } = DB;

let mainWindow;

const todayStr = () => new Date().toLocaleDateString('en-CA');
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const norm = (s) => (s || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const num = (k, d) => { const v = parseInt(getParam(k, d), 10); return Number.isNaN(v) ? d : v; };
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ar = (n) => Number(n || 0).toLocaleString('fr-FR') + ' Ar';

function classeId(nom) {
  const n = (nom || '').trim();
  if (!n) throw new Error('La classe est obligatoire.');
  const found = all('SELECT id, nom FROM classes').find((c) => norm(c.nom) === norm(n));
  if (found) return found.id;
  const ordre = all('SELECT COALESCE(MAX(ordre), 0) + 1 AS n FROM classes')[0].n;
  return run('INSERT INTO classes (nom, section, ordre) VALUES (?, ?, ?)', [n, 'AUTRE', ordre]);
}

const h = (channel, fn) => ipcMain.handle(channel, async (_, ...args) => {
  try { return await fn(...args); } catch (e) { console.error(channel, e); return { ok: false, error: e.message }; }
});

function createWindow() {
  const icon = path.join(__dirname, '../assets/logo.png');
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700, title: 'ESCA Library', show: false,
    backgroundColor: '#0b3d2e', icon: fs.existsSync(icon) ? icon : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  mainWindow.setMenuBarVisibility(false);
  mainWindow.once('ready-to-show', () => mainWindow.show());
}

const C39 = { '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', 'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw', 'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn', 'F': 'nnwnwwnnn', 'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn', 'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww', 'O': 'wnnnwnnwn', 'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn', 'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn', 'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw', 'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn', 'Z': 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn' };
function barcodeSvg(text, widthPx = 170, heightPx = 38) {
  const t = String(text).toUpperCase().replace(/[^0-9A-Z\-. ]/g, '-');
  let x = 0; let rects = '';
  for (const ch of `*${t}*`) {
    const pat = C39[ch];
    for (let i = 0; i < 9; i++) { const w = pat[i] === 'w' ? 3 : 1; if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w}" height="10"/>`; x += w; }
    x += 1;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x - 1} 10" preserveAspectRatio="none" style="width:${widthPx}px;height:${heightPx}px" fill="#000">${rects}</svg>`;
}

const PDF_CSS = `
  body{font-family:'Segoe UI',Arial,sans-serif;color:#17221d;margin:0;padding:34px;font-size:13px}
  .head{border-bottom:4px solid #d9a514;padding-bottom:12px;margin-bottom:22px}
  .head h1{margin:0;color:#0b3d2e;font-family:Cambria,'Times New Roman',serif;font-size:26px}
  .head p{margin:4px 0 0;color:#667a70}
  h2{color:#0b3d2e;font-family:Cambria,'Times New Roman',serif;font-size:17px;margin:24px 0 6px}
  table{width:100%;border-collapse:collapse;margin-top:8px}
  th{background:#0b3d2e;color:#fff;text-align:left;padding:8px;font-size:12px}
  td{padding:8px;border-bottom:1px solid #e6e1d4}
  .box{border:2px solid #0b3d2e;border-radius:10px;padding:16px;margin:12px 0}
  .row{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dotted #cbd5c8}
  .sign{margin-top:60px;display:flex;justify-content:space-between}
  .sign div{width:40%;border-top:1px solid #17221d;padding-top:6px;text-align:center;color:#667a70}
  .foot{margin-top:30px;color:#94a3b8;font-size:11px;text-align:center}
  .labels{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  .label{border:1px dashed #94a3b8;border-radius:6px;padding:8px 10px;break-inside:avoid;text-align:center;height:112px;overflow:hidden}
  .label .school{font-size:9px;color:#667a70;letter-spacing:1px;text-transform:uppercase}
  .label .title{font-weight:700;font-size:11px;margin:3px 0;height:28px;overflow:hidden}
  .label .cote{font-family:Consolas,monospace;font-weight:700;font-size:13px}
  .label .where{font-size:9px;color:#667a70}
  .cards{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}
  .idcard{border:2px solid #0b3d2e;border-radius:12px;padding:12px 14px;break-inside:avoid;height:150px;position:relative;overflow:hidden; background:#fff;}
  .idcard:before{content:'';position:absolute;left:0;top:0;bottom:0;width:8px;background:#d9a514}
  .idcard .school{color:#0b3d2e;font-family:Cambria,'Times New Roman',serif;font-weight:700;font-size:14px;margin-left:8px}
  .idcard .sub{font-size:9px;letter-spacing:1.5px;color:#667a70;text-transform:uppercase;margin-left:8px}
  .idcard .name{font-size:16px;font-weight:700;margin:10px 0 0 8px}
  .idcard .cl{color:#667a70;margin-left:8px;font-size:12px}
  .idcard .bc{margin:8px 0 0 8px}
  .idcard .code{font-family:Consolas,monospace;font-size:10px;margin-left:8px}
  .idcard .avatar{position:absolute; right:12px; top:12px; width:50px; height:50px; border-radius:50%; background:#f1f5f9; display:flex; align-items:center; justify-content:center; font-weight:bold; color:#64748b; font-size:18px; border:1px solid #cbd5e1; overflow:hidden;}
  .idcard .avatar img{width:100%; height:100%; object-fit:cover;}
  .fiche { border: 2px solid #0b3d2e; border-radius: 16px; padding: 30px; height: 100%; background: #fff; }
  .fiche-head { display: flex; gap: 20px; border-bottom: 3px solid #d9a514; padding-bottom: 20px; margin-bottom: 20px; }
  .fiche-avatar { width: 120px; height: 120px; border-radius: 50%; background: #e2e8f0; display: flex; align-items: center; justify-content: center; font-size: 40px; font-weight: bold; color: #64748b; border: 3px solid #0b3d2e; overflow: hidden; }
  .fiche-avatar img { width: 100%; height: 100%; object-fit: cover; }
  .fiche-info h2 { margin: 0; font-size: 28px; color: #0b3d2e; }
  .fiche-info p { margin: 4px 0; color: #475569; font-size: 15px; }
  .fiche-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 30px; }
  .fiche-box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; }
  .fiche-box b { display: block; color: #0b3d2e; font-size: 12px; text-transform: uppercase; margin-bottom: 4px; }
  .fiche-box span { font-size: 15px; font-weight: 500; }
`;

function pdfPage(title, body) {
  const ecole = esc(getParam('nom_ecole', 'ESCA'));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${PDF_CSS}</style></head><body>
  <div class="head"><h1>${ecole} — Bibliothèque</h1><p>${esc(title)} · édité le ${new Date().toLocaleDateString('fr-FR')}</p></div>
  ${body}<div class="foot">ESCA Library</div></body></html>`;
}

async function htmlToPdf(html, defaultName) {
  const tmp = path.join(os.tmpdir(), `esca-${Date.now()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const win = new BrowserWindow({ show: false });
  let pdf;
  try { await win.loadFile(tmp); pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true }); }
  finally { win.destroy(); fs.rmSync(tmp, { force: true }); }
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { defaultPath: defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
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
  catalogue: `SELECT l.titre AS titre, ex.cote AS cote, ex.armoire AS armoire, ex.ligne AS ligne, ex.etat AS etat, CASE ex.disponible WHEN 1 THEN 'oui' ELSE 'non' END AS disponible FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id ORDER BY l.titre, ex.cote`,
  eleves: `SELECT e.numero_eleve AS numero, e.matricule AS matricule, e.nom AS nom, e.prenom AS prenom, c.nom AS classe, e.telephone AS telephone, e.annee_scolaire AS annee FROM eleves e JOIN classes c ON c.id = e.classe_id WHERE e.actif = 1 ORDER BY e.nom`,
  emprunts: `SELECT e.nom AS nom, e.prenom AS prenom, l.titre AS titre, ex.cote AS cote, em.date_prise AS date_prise, em.date_retour_prevue AS retour_prevu, em.date_retour_reelle AS retour_reel, em.statut AS statut, em.etat_retour AS etat_retour FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id ORDER BY em.id DESC`
};

const SQL_ENCOURS = `SELECT em.id, em.date_prise, em.date_retour_prevue, em.prolonge, e.id AS eleve_id, e.nom, e.prenom, e.telephone, c.nom AS classe, l.titre, ex.cote, ex.armoire, ex.ligne FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id WHERE em.statut = 'en_cours'`;

function lateRows() {
  const t = todayStr();
  return all(`${SQL_ENCOURS} AND em.date_retour_prevue < ? ORDER BY em.date_retour_prevue`, [t]).map((r) => ({ ...r, jours: daysBetween(r.date_retour_prevue, t) }));
}
function soonRows() {
  return all(`${SQL_ENCOURS} AND em.date_retour_prevue >= ? AND em.date_retour_prevue <= ? ORDER BY em.date_retour_prevue`, [todayStr(), addDays(2)]);
}
const eleveInfo = (id) => all(`SELECT e.*, c.nom AS classe, (SELECT COUNT(*) FROM emprunts em WHERE em.eleve_id = e.id AND em.statut = 'en_cours') AS nb_en_cours, (SELECT COALESCE(SUM(p.montant), 0) FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id WHERE em.eleve_id = e.id AND p.paye = 0) AS du FROM eleves e JOIN classes c ON c.id = e.classe_id WHERE e.id = ? AND e.actif = 1`, [id])[0] || null;
const topReaders = (since, limit = 5) => all(`SELECT e.nom, e.prenom, c.nom AS classe, COUNT(*) AS n FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id WHERE em.date_prise >= ? GROUP BY e.id ORDER BY n DESC, e.nom LIMIT ${limit}`, [since]);

if (!app.requestSingleInstanceLock()) { app.quit(); } else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });

  app.whenReady().then(async () => {
    await DB.initDatabase();
    try { DB.autoBackup(false); } catch (e) {}

    h('auth:login', (password) => {
      const p = getParam('admin_password', 'esca2026');
      if (password === p) return { ok: true, role: 'admin' };
      if (password === 'biblio') return { ok: true, role: 'biblio' };
      return { ok: false, error: 'Mot de passe incorrect.' };
    });

    h('db:restore', async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: [{ name: 'Base ESCA', extensions: ['db'] }] });
      if (canceled || !filePaths[0]) return { ok: false, error: 'Annulé' };
      try { const dbPath = path.join(app.getPath('appData'), 'esca-library', 'esca-library.db'); fs.copyFileSync(filePaths[0], dbPath); return { ok: true }; }
      catch (e) { return { ok: false, error: e.message }; }
    });

    h('params:all', () => { const o = {}; all('SELECT cle, valeur FROM parametres').forEach((r) => (o[r.cle] = r.valeur)); return o; });
    h('params:set', (obj) => { const allowed = ['nom_ecole','duree_pret_jours','tarif_retard_jour','max_emprunts','prix_abime','prix_perdu','theme','son','admin_password']; for (const [k, v] of Object.entries(obj)) if (allowed.includes(k)) setParam(k, v); return { ok: true }; });

    h('db:stats', () => {
      const c = (sql, p = []) => all(sql, p)[0].n;
      const t = todayStr(); const mois = [];
      for (let i = 5; i >= 0; i--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); const key = d.toLocaleDateString('en-CA').slice(0, 7); mois.push({ key, label: d.toLocaleDateString('fr-FR', { month: 'short' }), n: c('SELECT COUNT(*) n FROM emprunts WHERE substr(date_prise,1,7) = ?', [key]) }); }
      const eleveJoin = `JOIN eleves e ON e.id = em.eleve_id JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id`;
      return {
        eleves: c('SELECT COUNT(*) n FROM eleves WHERE actif = 1'), livres: c('SELECT COUNT(*) n FROM livres'), exemplaires: c('SELECT COUNT(*) n FROM exemplaires'), disponibles: c('SELECT COUNT(*) n FROM exemplaires WHERE disponible = 1'),
        enCours: c(`SELECT COUNT(*) n FROM emprunts WHERE statut = 'en_cours'`), enRetard: c(`SELECT COUNT(*) n FROM emprunts WHERE statut = 'en_cours' AND date_retour_prevue < ?`, [t]),
        penalitesDues: all('SELECT COALESCE(SUM(montant),0) AS n FROM penalites WHERE paye = 0')[0].n, penalitesPayees: all('SELECT COALESCE(SUM(montant),0) AS n FROM penalites WHERE paye = 1')[0].n, mois,
        top: all(`SELECT l.titre, COUNT(*) AS n FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id GROUP BY l.id ORDER BY n DESC, l.titre LIMIT 5`),
        classes: all(`SELECT c.nom, COUNT(*) AS n FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id GROUP BY c.id ORDER BY n DESC, c.nom LIMIT 5`),
        lecteurs: topReaders(addDays(-30)), retards: lateRows().slice(0, 6), bientot: soonRows().slice(0, 6), nbBientot: soonRows().length,
        activite: all(`SELECT type, date, nom, prenom, titre FROM (SELECT 'pret' AS type, em.date_prise AS date, e.nom AS nom, e.prenom AS prenom, l.titre AS titre, em.id AS k FROM emprunts em ${eleveJoin} UNION ALL SELECT 'retour', em.date_retour_reelle, e.nom, e.prenom, l.titre, em.id FROM emprunts em ${eleveJoin} WHERE em.date_retour_reelle IS NOT NULL) ORDER BY date DESC, k DESC LIMIT 8`)
      };
    });
    h('alertes:all', () => ({ retards: lateRows(), bientot: soonRows(), penalites: all('SELECT COUNT(*) AS n, COALESCE(SUM(montant),0) AS total FROM penalites WHERE paye = 0')[0], abimes: all(`SELECT COUNT(*) AS n FROM exemplaires WHERE etat != 'bon'`)[0].n }));

    h('classes:all', () => all('SELECT * FROM classes ORDER BY ordre'));
    h('eleves:all', (search) => {
      const base = `SELECT e.*, c.nom AS classe, (SELECT COUNT(*) FROM emprunts em WHERE em.eleve_id = e.id AND em.statut = 'en_cours') AS nb_en_cours, (SELECT COALESCE(SUM(p.montant),0) FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id WHERE em.eleve_id = e.id AND p.paye = 0) AS du FROM eleves e JOIN classes c ON c.id = e.classe_id WHERE e.actif = 1`;
      if (search) { const s = `%${search}%`; return all(`${base} AND (e.nom LIKE ? OR e.prenom LIKE ? OR c.nom LIKE ? OR e.numero_eleve LIKE ? OR e.matricule LIKE ?) ORDER BY e.nom, e.prenom`, [s, s, s, s, s]); }
      return all(`${base} ORDER BY e.nom, e.prenom`);
    });
        h('eleves:add', (d) => {
      const last = all("SELECT numero_eleve FROM eleves WHERE numero_eleve LIKE 'ELV-%' ORDER BY id DESC LIMIT 1")[0];
      let nextNum = 1;
      if (last && last.numero_eleve) { nextNum = parseInt(last.numero_eleve.split('-')[1], 10) + 1; }
      const numero = `ELV-${String(nextNum).padStart(4, '0')}`;
      const id = run(`INSERT INTO eleves (numero_eleve, matricule, nom, prenom, genre, classe_id, adresse, telephone, photo, annee_scolaire) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [numero, d.matricule || null, d.nom, d.prenom, d.genre || 'M', d.classe_id || classeId(d.classe), d.adresse || null, d.telephone || null, d.photo || null, d.annee_scolaire]);
      return { ok: true, id, numero };
    });
    h('eleves:setClasse', (d) => { run('UPDATE eleves SET classe_id = ? WHERE id = ?', [classeId(d.classe), d.id]); return { ok: true }; });
    h('eleves:delete', (id) => { const n = all(`SELECT COUNT(*) AS n FROM emprunts WHERE eleve_id = ? AND statut = 'en_cours'`, [id])[0].n; if (n > 0) return { ok: false, error: 'Cet élève a encore des livres à rendre.' }; run('UPDATE eleves SET actif = 0 WHERE id = ?', [id]); return { ok: true }; });

    h('eleves:fiche', (id) => {
      const eleve = eleveInfo(id);
      if (!eleve) return { ok: false, error: 'Élève introuvable.' };
      const historique = all(`SELECT em.id, em.date_prise, em.date_retour_prevue, em.date_retour_reelle, em.statut, em.etat_retour, l.titre, ex.cote FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id WHERE em.eleve_id = ? ORDER BY em.id DESC`, [id]);
      const rendus = historique.filter((x) => x.statut === 'rendu' && x.date_retour_reelle);
      const ponctualite = rendus.length ? Math.round((rendus.filter((x) => x.date_retour_reelle <= x.date_retour_prevue).length / rendus.length) * 100) : null;
      return { ok: true, eleve, historique, total: historique.length, ponctualite, code: eleve.numero_eleve };
    });

    h('eleves:photo', async (id) => {
      const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png'] }] });
      if (canceled || !filePaths[0]) return { ok: false, error: 'Annulé' };
      const ext = path.extname(filePaths[0]);
      const dir = path.join(app.getPath('appData'), 'esca-library', 'photos');
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, `eleve-${id}${ext}`);
      fs.copyFileSync(filePaths[0], dest);
      run('UPDATE eleves SET photo = ? WHERE id = ?', [dest, id]);
      return { ok: true, path: dest };
    });

    h('scan:lookup', (code) => {
      const c = String(code || '').trim();
      const m = c.match(/^ELV-?0*(\d+)$/i);
      if (m) { const id = parseInt(m[1], 10); const eleve = eleveInfo(id); if (!eleve) return { type: 'inconnu' }; return { type: 'eleve', eleve, emprunts: all(`${SQL_ENCOURS} AND e.id = ? ORDER BY em.date_retour_prevue`, [id]) }; }
      const ex = all(`SELECT ex.*, l.titre FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id WHERE UPPER(ex.cote) = UPPER(?)`, [c])[0];
      if (ex) { const emprunt = all(`SELECT em.id, em.date_prise, em.date_retour_prevue, e.nom, e.prenom, c.nom AS classe FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id WHERE em.exemplaire_id = ? AND em.statut = 'en_cours'`, [ex.id])[0] || null; return { type: 'livre', ...ex, emprunt }; }
      return { type: 'inconnu', manual: true };
    });

    h('livres:all', (search) => {
      const base = `SELECT l.*, (SELECT COUNT(*) FROM exemplaires WHERE livre_id = l.id) AS nb_ex, (SELECT COUNT(*) FROM exemplaires WHERE livre_id = l.id AND disponible = 1) AS nb_dispo, (SELECT COUNT(*) FROM emprunts em JOIN exemplaires x ON x.id = em.exemplaire_id WHERE x.livre_id = l.id) AS nb_sorties FROM livres l`;
      if (search) { const s = `%${search}%`; return all(`${base} WHERE l.titre LIKE ? OR l.id IN (SELECT livre_id FROM exemplaires WHERE cote LIKE ?) ORDER BY l.titre`, [s, s]); }
      return all(`${base} ORDER BY l.titre`);
    });
    h('livres:add', (d) => tx(() => {
      const n = Math.max(1, Math.min(200, parseInt(d.nb, 10) || 1));
      const livreId = run(`INSERT INTO livres (titre) VALUES (?)`, [d.titre]);
      for (let i = 1; i <= n; i++) {
        const cote = n === 1 ? d.cote : `${d.cote}-${i}`;
        if (all('SELECT id FROM exemplaires WHERE cote = ?', [cote]).length) throw new Error(`La cote ${cote} existe déjà.`);
        run(`INSERT INTO exemplaires (livre_id, cote, armoire, ligne) VALUES (?, ?, ?, ?)`, [livreId, cote, (d.armoire || 'A').toUpperCase(), parseInt(d.ligne, 10) || 1]);
      }
      return { ok: true, id: livreId };
    }));
    h('livres:delete', (id) => { const n = all(`SELECT COUNT(*) AS n FROM emprunts WHERE exemplaire_id IN (SELECT id FROM exemplaires WHERE livre_id = ?)`, [id])[0].n; if (n > 0) return { ok: false, error: "Ce livre a un historique d'emprunts : suppression impossible." }; run('DELETE FROM exemplaires WHERE livre_id = ?', [id]); run('DELETE FROM livres WHERE id = ?', [id]); return { ok: true }; });
    h('exemplaires:byLivre', (id) => all('SELECT * FROM exemplaires WHERE livre_id = ? ORDER BY cote', [id]));
    h('exemplaires:add', (d) => { if (all('SELECT id FROM exemplaires WHERE cote = ?', [d.cote]).length) return { ok: false, error: 'Cette cote existe déjà.' }; run(`INSERT INTO exemplaires (livre_id, cote, armoire, ligne) VALUES (?, ?, ?, ?)`, [d.livre_id, d.cote, (d.armoire || 'A').toUpperCase(), parseInt(d.ligne, 10) || 1]); return { ok: true }; });
    h('exemplaires:update', (d) => { run('UPDATE exemplaires SET armoire = ?, ligne = ? WHERE id = ?', [(d.armoire || 'A').toUpperCase(), parseInt(d.ligne, 10) || 1, d.id]); return { ok: true }; });
    h('exemplaires:delete', (id) => { const n = all('SELECT COUNT(*) AS n FROM emprunts WHERE exemplaire_id = ?', [id])[0].n; if (n > 0) return { ok: false, error: 'Exemplaire déjà emprunté : suppression impossible.' }; run('DELETE FROM exemplaires WHERE id = ?', [id]); return { ok: true }; });
    h('exemplaires:disponibles', (search) => {
      const base = `SELECT ex.id, ex.cote, ex.armoire, ex.ligne, l.titre FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id WHERE ex.disponible = 1`;
      if (search) { const s = `%${search}%`; return all(`${base} AND (l.titre LIKE ? OR ex.cote LIKE ?) ORDER BY l.titre, ex.cote LIMIT 100`, [s, s]); }
      return all(`${base} ORDER BY l.titre, ex.cote LIMIT 100`);
    });
    h('exemplaires:byCote', (cote) => {
      const ex = all(`SELECT ex.*, l.titre FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id WHERE UPPER(ex.cote) = UPPER(?)`, [String(cote).trim()])[0];
      if (!ex) return null;
      const emprunt = all(`SELECT em.id, em.date_prise, em.date_retour_prevue, e.id AS eleve_id, e.nom, e.prenom, c.nom AS classe FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id WHERE em.exemplaire_id = ? AND em.statut = 'en_cours'`, [ex.id])[0] || null;
      return { ...ex, emprunt };
    });
    h('exemplaires:plan', () => all(`SELECT ex.id, ex.armoire, ex.ligne, ex.cote, l.titre, ex.disponible FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id ORDER BY ex.armoire, ex.ligne, ex.cote`));

    h('emprunts:enCours', (search) => { if (search) { const s = `%${search}%`; return all(`${SQL_ENCOURS} AND (e.nom LIKE ? OR e.prenom LIKE ? OR l.titre LIKE ? OR ex.cote LIKE ?) ORDER BY em.date_retour_prevue`, [s, s, s, s]); } return all(`${SQL_ENCOURS} ORDER BY em.date_retour_prevue`); });
    h('emprunts:rapide', (d) => tx(() => {
      let eleveId = d.eleve_id;
           if (!eleveId && d.nouveau_eleve) {
        const n = d.nouveau_eleve;
        const last = all("SELECT numero_eleve FROM eleves WHERE numero_eleve LIKE 'ELV-%' ORDER BY id DESC LIMIT 1")[0];
        let nextNum = last ? parseInt(last.numero_eleve.split('-')[1], 10) + 1 : 1;
        const numero = `ELV-${String(nextNum).padStart(4, '0')}`;
        eleveId = run(`INSERT INTO eleves (numero_eleve, matricule, nom, prenom, genre, classe_id, annee_scolaire, photo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, 
          [numero, n.matricule || null, n.nom, n.prenom, n.genre || 'M', n.classe_id || classeId(n.classe), n.annee_scolaire, n.photo || null]);
      }
      if (!eleveId) throw new Error('Élève manquant.');
      const max = num('max_emprunts', 2); const cur = all(`SELECT COUNT(*) AS n FROM emprunts WHERE eleve_id = ? AND statut = 'en_cours'`, [eleveId])[0].n;
      if (cur >= max) throw new Error(`Limite atteinte : ${max} livre(s) maximum par élève.`);
      const du = all(`SELECT COALESCE(SUM(p.montant),0) AS n FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id WHERE em.eleve_id = ? AND p.paye = 0`, [eleveId])[0].n;
      if (du > 0) throw new Error(`Pénalités impayées (${ar(du)}). Elles doivent être réglées avant un nouvel emprunt.`);
      let exId = d.exemplaire_id;
      if (!exId && d.nouveau_livre) { const nl = d.nouveau_livre; if (all('SELECT id FROM exemplaires WHERE cote = ?', [nl.cote]).length) throw new Error(`La cote ${nl.cote} existe déjà.`); const livreId = run(`INSERT INTO livres (titre) VALUES (?)`, [nl.titre]); exId = run(`INSERT INTO exemplaires (livre_id, cote, armoire, ligne) VALUES (?, ?, ?, ?)`, [livreId, nl.cote, (nl.armoire || 'A').toUpperCase(), nl.ligne || 1]); }
      else if (exId) { const chk = all('SELECT disponible FROM exemplaires WHERE id = ?', [exId]); if (!chk.length || chk[0].disponible === 0) throw new Error("Cet exemplaire n'est pas disponible."); }
      if (!exId) throw new Error('Livre manquant.');
      const id = run(`INSERT INTO emprunts (eleve_id, exemplaire_id, date_prise, date_retour_prevue, statut) VALUES (?, ?, ?, ?, 'en_cours')`, [eleveId, exId, todayStr(), addDays(num('duree_pret_jours', 14))]);
      run('UPDATE exemplaires SET disponible = 0 WHERE id = ?', [exId]);
      return { ok: true, id, eleve_id: eleveId };
    }));
    h('emprunts:retour', (d) => tx(() => {
      const em = all('SELECT * FROM emprunts WHERE id = ?', [d.id])[0]; if (!em || em.statut !== 'en_cours') throw new Error('Emprunt introuvable ou déjà rendu.');
      const etat = d.etat || 'bon'; const t = todayStr(); const jours = Math.max(0, daysBetween(em.date_retour_prevue, t));
      let montant = jours * num('tarif_retard_jour', 1000); const motifs = [];
      if (jours > 0) motifs.push(`Retard ${jours} j`); if (etat === 'abime') { montant += num('prix_abime', 5000); motifs.push('Livre abîmé'); } if (etat === 'perdu') { montant += num('prix_perdu', 20000); motifs.push('Livre perdu'); }
      run(`UPDATE emprunts SET date_retour_reelle = ?, statut = 'rendu', etat_retour = ? WHERE id = ?`, [t, etat, d.id]);
      if (etat === 'perdu') run(`UPDATE exemplaires SET disponible = 0, etat = 'perdu' WHERE id = ?`, [em.exemplaire_id]);
      else run(`UPDATE exemplaires SET disponible = 1, etat = ? WHERE id = ?`, [etat === 'abime' ? 'abime' : 'bon', em.exemplaire_id]);
      if (montant > 0) run(`INSERT INTO penalites (emprunt_id, montant, jours_retard, paye, motif) VALUES (?, ?, ?, 0, ?)`, [d.id, montant, jours, motifs.join(' + ')]);
      return { ok: true, jours, montant };
    }));
    h('emprunts:prolonger', (id) => {
      const em = all('SELECT * FROM emprunts WHERE id = ?', [id])[0]; if (!em || em.statut !== 'en_cours') return { ok: false, error: 'Emprunt introuvable.' };
      if (em.prolonge) return { ok: false, error: 'Cet emprunt a déjà été prolongé une fois.' }; if (em.date_retour_prevue < todayStr()) return { ok: false, error: 'Emprunt en retard : retour obligatoire.' };
      const d = new Date(em.date_retour_prevue); d.setDate(d.getDate() + 7);
      run('UPDATE emprunts SET date_retour_prevue = ?, prolonge = 1 WHERE id = ?', [d.toLocaleDateString('en-CA'), id]);
      return { ok: true };
    });
    h('emprunts:history', (opt) => {
      const o = typeof opt === 'string' ? { search: opt } : (opt || {});
      const cond = []; const p = [];
      if (o.du) { cond.push('em.date_prise >= ?'); p.push(o.du); }
      if (o.au) { cond.push('em.date_prise <= ?'); p.push(o.au); }
      const rows = all(`SELECT em.id, em.date_prise, em.date_retour_prevue, em.date_retour_reelle, em.statut, em.etat_retour, e.nom, e.prenom, e.numero_eleve, c.nom AS classe, l.titre, ex.cote FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY em.id DESC`, p);
      return filterHistory(rows, o, todayStr()).slice(0, 500);
    });
    h('emprunts:delete', (ids) => tx(() => {
      const list = (Array.isArray(ids) ? ids : [ids]).map(Number).filter(Boolean);
      if (!list.length) throw new Error('Aucun emprunt sélectionné.');
      let deleted = 0; let skipped = 0;
      for (const id of list) {
        const em = all('SELECT id, statut FROM emprunts WHERE id = ?', [id])[0];
        if (!em || em.statut === 'en_cours') { skipped++; continue; }
        if (all('SELECT COUNT(*) AS n FROM penalites WHERE emprunt_id = ? AND paye = 0', [id])[0].n > 0) { skipped++; continue; }
        run('DELETE FROM penalites WHERE emprunt_id = ?', [id]); run('DELETE FROM emprunts WHERE id = ?', [id]); deleted++;
      }
      if (!deleted) throw new Error("Rien n'a été effacé : un emprunt en cours ou avec une pénalité impayée ne peut pas être supprimé.");
      return { ok: true, deleted, skipped };
    }));

    h('penalites:nonPayees', () => all(`SELECT p.id, p.montant, p.jours_retard, p.motif, e.nom, e.prenom, l.titre FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id JOIN eleves e ON e.id = em.eleve_id JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id WHERE p.paye = 0 ORDER BY p.id DESC`));
    h('penalites:payer', (id) => { run('UPDATE penalites SET paye = 1, date_paiement = ? WHERE id = ?', [todayStr(), id]); return { ok: true }; });
    h('penalites:pardonner', (id) => { run('UPDATE penalites SET paye = 1, date_paiement = ?, motif = motif || \' [Pardonné]\' WHERE id = ?', [todayStr(), id]); return { ok: true }; });

    h('pdf:recu', async (empruntId) => {
      const r = all(`SELECT em.*, e.nom, e.prenom, c.nom AS classe, l.titre, ex.cote, ex.armoire, ex.ligne FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id WHERE em.id = ?`, [empruntId])[0];
      if (!r) return { ok: false, error: 'Emprunt introuvable.' };
      const body = `<div class="box"><div class="row"><b>Reçu n°</b><span>${String(r.id).padStart(5, '0')}</span></div><div class="row"><b>Élève</b><span>${esc(r.nom)} ${esc(r.prenom)} (${esc(r.classe)})</span></div><div class="row"><b>Livre</b><span>${esc(r.titre)}</span></div><div class="row"><b>Cote</b><span>${esc(r.cote)} — Armoire ${esc(r.armoire)}, ligne ${r.ligne}</span></div><div class="row"><b>Date d'emprunt</b><span>${esc(r.date_prise)}</span></div><div class="row"><b>À rendre avant le</b><span><b>${esc(r.date_retour_prevue)}</b></span></div></div><div class="sign"><div>Signature de l'élève</div><div>Le bibliothécaire</div></div>`;
      return htmlToPdf(pdfPage("Reçu d'emprunt", body), `recu-${r.id}.pdf`);
    });

    h('pdf:retards', async () => {
      const rows = lateRows(); const body = rows.length === 0 ? '<p>Aucun élève en retard.</p>' : `<table><tr><th>Élève</th><th>Classe</th><th>Livre</th><th>Prévu</th><th>Retard</th></tr>${rows.map((r) => `<tr><td>${esc(r.nom)} ${esc(r.prenom)}</td><td>${esc(r.classe)}</td><td>${esc(r.titre)}</td><td>${esc(r.date_retour_prevue)}</td><td>${r.jours} j</td></tr>`).join('')}</table>`;
      return htmlToPdf(pdfPage('Rapport des retards', body), 'rapport-retards.pdf');
    });

    h('pdf:fiche', async (id) => {
      const e = eleveInfo(id);
      if (!e) return { ok: false, error: 'Élève introuvable.' };
      const photoHtml = e.photo && fs.existsSync(e.photo) ? `<img src="file://${e.photo.replace(/\\/g, '/')}" />` : esc((((e.prenom || '')[0] || '') + ((e.nom || '')[0] || '')).toUpperCase());
      const body = `<div class="fiche">
        <div class="fiche-head">
          <div class="fiche-avatar">${photoHtml}</div>
          <div class="fiche-info">
            <h2>${esc(e.nom)} ${esc(e.prenom)}</h2>
            <p><b>Matricule :</b> ${esc(e.matricule || e.numero_eleve)}</p>
            <p><b>Classe :</b> ${esc(e.classe)}</p>
          </div>
        </div>
        <div class="fiche-grid">
          <div class="fiche-box"><b>Année scolaire</b><span>${esc(e.annee_scolaire)}</span></div>
          <div class="fiche-box"><b>Téléphone</b><span>${esc(e.telephone || 'Non renseigné')}</span></div>
          <div class="fiche-box"><b>Adresse</b><span>${esc(e.adresse || 'Non renseignée')}</span></div>
          <div class="fiche-box"><b>Emprunts en cours</b><span>${e.nb_en_cours}</span></div>
          <div class="fiche-box"><b>Dettes</b><span>${e.du > 0 ? ar(e.du) : 'Aucune'}</span></div>
        </div>
        <div style="margin-top:40px; text-align:center;">
           ${barcodeSvg(e.matricule || e.numero_eleve, 250, 50)}
           <p style="font-family:monospace; font-size:14px; margin-top:5px;">${esc(e.matricule || e.numero_eleve)}</p>
        </div>
      </div>`;
      return htmlToPdf(pdfPage(`Fiche Élève - ${e.nom} ${e.prenom}`, body), `fiche-${e.nom}-${e.prenom}.pdf`);
    });

    h('pdf:cartes', async (opt = {}) => {
      const base = `SELECT e.id, e.numero_eleve, e.matricule, e.nom, e.prenom, e.photo, c.nom AS classe FROM eleves e JOIN classes c ON c.id = e.classe_id WHERE e.actif = 1`;
      let rows;
      if (opt.eleveId) rows = all(`${base} AND e.id = ?`, [opt.eleveId]); else if (opt.search) { const s = `%${opt.search}%`; rows = all(`${base} AND (e.nom LIKE ? OR e.prenom LIKE ?) ORDER BY c.nom, e.nom`, [s, s]); } else rows = all(`${base} ORDER BY c.nom, e.nom`);
      if (!rows.length) return { ok: false, error: 'Aucun élève à imprimer.' };
      const ecole = esc(getParam('nom_ecole', 'ESCA'));
      const body = `<div class="cards">${rows.map((r) => {
        const photoHtml = r.photo && fs.existsSync(r.photo) ? `<img src="file://${r.photo.replace(/\\/g, '/')}" />` : esc((((r.prenom || '')[0] || '') + ((r.nom || '')[0] || '')).toUpperCase());
        return `<div class="idcard"><div class="school">${ecole}</div><div class="sub">Carte de lecteur</div><div class="avatar">${photoHtml}</div><div class="name">${esc(r.nom)} ${esc(r.prenom)}</div><div class="cl">${esc(r.classe)}</div><div class="bc">${barcodeSvg(r.matricule || r.numero_eleve, 190, 34)}</div><div class="code">${esc(r.matricule || r.numero_eleve)}</div></div>`;
      }).join('')}</div>`;
      return htmlToPdf(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${PDF_CSS}body{padding:14px}</style></head><body>${body}</body></html>`, 'cartes-lecteur.pdf');
    });

    h('pdf:etiquettes', async (search) => {
      const base = `SELECT l.titre, ex.cote, ex.armoire, ex.ligne FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id`;
      let rows;
      if (search) { const s = `%${search}%`; rows = all(`${base} WHERE l.titre LIKE ? OR ex.cote LIKE ? ORDER BY ex.armoire, ex.ligne, ex.cote`, [s, s]); }
      else rows = all(`${base} ORDER BY ex.armoire, ex.ligne, ex.cote`);
      if (!rows.length) return { ok: false, error: 'Aucun livre à imprimer.' };
      const ecole = esc(getParam('nom_ecole', 'ESCA'));
      const body = `<div class="labels">${rows.map((r) => `<div class="label"><div class="school">${ecole}</div><div class="title">${esc(r.titre)}</div>${barcodeSvg(r.cote, 150, 30)}<div class="cote">${esc(r.cote)}</div><div class="where">Armoire ${esc(r.armoire)} · ligne ${r.ligne}</div></div>`).join('')}</div>`;
      return htmlToPdf(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${PDF_CSS}body{padding:14px}</style></head><body>${body}</body></html>`, 'etiquettes-livres.pdf');
    });

    h('pdf:etiquette', async (exemplaireId) => {
      const r = all(`SELECT l.titre, ex.cote, ex.armoire, ex.ligne FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id WHERE ex.id = ?`, [exemplaireId])[0];
      if (!r) return { ok: false, error: 'Exemplaire introuvable.' };
      const ecole = esc(getParam('nom_ecole', 'ESCA'));
      const body = `<div style="display:flex; justify-content:center; align-items:center; height:100vh;"><div class="label" style="width:300px; height:150px; border:2px dashed #94a3b8; border-radius:8px; padding:12px; text-align:center;"><div class="school" style="font-size:12px; color:#667a70; letter-spacing:2px; text-transform:uppercase;">${ecole}</div><div class="title" style="font-weight:700; font-size:16px; margin:8px 0;">${esc(r.titre)}</div>${barcodeSvg(r.cote, 200, 40)}<div class="cote" style="font-family:monospace; font-weight:700; font-size:16px; margin-top:5px;">${esc(r.cote)}</div><div class="where" style="font-size:12px; color:#667a70; margin-top:5px;">Armoire ${esc(r.armoire)} · ligne ${r.ligne}</div></div></div>`;
      return htmlToPdf(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${PDF_CSS}body{padding:14px}</style></head><body>${body}</body></html>`, `etiquette-${r.cote}.pdf`);
    });

    h('pdf:etiquetteEleve', async (id) => {
      const e = all(`SELECT e.*, c.nom AS classe FROM eleves e JOIN classes c ON c.id = e.classe_id WHERE e.id = ?`, [id])[0];
      if (!e) return { ok: false, error: 'Élève introuvable.' };
      const ecole = esc(getParam('nom_ecole', 'ESCA'));
      const code = e.matricule || e.numero_eleve;
      const body = `<div style="width: 340px; border: 2px dashed #94a3b8; border-radius: 8px; padding: 12px; text-align: center; margin: 20px auto; page-break-inside: avoid;"><div style="font-size: 11px; color: #667a70; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 4px;">${ecole}</div><div style="font-weight: 700; font-size: 16px; color: #0b3d2e; margin-bottom: 2px;">${esc(e.nom)} ${esc(e.prenom)}</div><div style="font-size: 13px; color: #475569; margin-bottom: 6px;">${esc(e.classe)}</div><div style="margin: 6px 0;">${barcodeSvg(code, 200, 40)}</div><div style="font-family: monospace; font-size: 14px; font-weight: 700;">${esc(code)}</div></div>`;
      return htmlToPdf(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${PDF_CSS}body{padding:20px; display:flex; justify-content:center; align-items:center; height:100vh;}</style></head><body>${body}</body></html>`, `etiquette-${e.nom}-${e.prenom}.pdf`);
    });

    h('pdf:rapport', async (mois) => {
      const m = /^\d{4}-\d{2}$/.test(mois || '') ? mois : todayStr().slice(0, 7);
      const c = (sql, p = []) => all(sql, p)[0].n;
      const prets = c('SELECT COUNT(*) AS n FROM emprunts WHERE substr(date_prise,1,7) = ?', [m]);
      const retours = c('SELECT COUNT(*) AS n FROM emprunts WHERE substr(date_retour_reelle,1,7) = ?', [m]);
      const generees = c('SELECT COALESCE(SUM(p.montant),0) AS n FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id WHERE substr(em.date_retour_reelle,1,7) = ?', [m]);
      const encaissees = c('SELECT COALESCE(SUM(montant),0) AS n FROM penalites WHERE paye = 1 AND substr(date_paiement,1,7) = ?', [m]);
      const topLivres = all(`SELECT l.titre, COUNT(*) AS n FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id WHERE substr(em.date_prise,1,7) = ? GROUP BY l.id ORDER BY n DESC, l.titre LIMIT 5`, [m]);
      const lecteurs = all(`SELECT e.nom, e.prenom, c.nom AS classe, COUNT(*) AS n FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id WHERE substr(em.date_prise,1,7) = ? GROUP BY e.id ORDER BY n DESC, e.nom LIMIT 5`, [m]);
      const kpi = (v, l) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`;
      const body = `<div class="kpis">${kpi(prets, 'Prêts du mois')}${kpi(retours, 'Retours du mois')}${kpi(ar(generees), 'Pénalités générées')}${kpi(ar(encaissees), 'Pénalités encaissées')}</div><h2>Livres les plus empruntés</h2>${topLivres.length ? `<table><tr><th>Titre</th><th>Emprunts</th></tr>${topLivres.map((r) => `<tr><td>${esc(r.titre)}</td><td>${r.n}</td></tr>`).join('')}</table>` : '<p>Aucun emprunt ce mois-ci.</p>'}<h2>Lecteurs les plus actifs</h2>${lecteurs.length ? `<table><tr><th>Élève</th><th>Classe</th><th>Emprunts</th></tr>${lecteurs.map((r) => `<tr><td>${esc(r.nom)} ${esc(r.prenom)}</td><td>${esc(r.classe)}</td><td>${r.n}</td></tr>`).join('')}</table>` : '<p>Aucun lecteur ce mois-ci.</p>'}`;
      return htmlToPdf(pdfPage(`Rapport mensuel ${m}`, body), `rapport-${m}.pdf`);
    });

    h('export:csv', async (type) => { if (!CSV_SETS[type]) return { ok: false, error: 'Type inconnu.' }; const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { defaultPath: `${type}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] }); if (canceled || !filePath) return { ok: false, error: 'Annulé' }; fs.writeFileSync(filePath, toCsv(all(CSV_SETS[type])), 'utf8'); return { ok: true }; });
    h('livres:import', async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv'] }] }); if (canceled || !filePaths[0]) return { ok: false, error: 'Annulé' };
      const lines = fs.readFileSync(filePaths[0], 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim()); if (lines.length < 2) return { ok: false, error: 'Fichier vide.' };
      const sep = lines[0].includes(';') ? ';' : ','; const split = (l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, '')); const head = split(lines[0]).map(norm); const col = (row, name) => { const i = head.indexOf(name); return i >= 0 ? row[i] : ''; };
      if (!head.includes('titre') || !head.includes('cote')) return { ok: false, error: 'Colonnes requises : titre ; cote.' };
      let livres = 0, exemplaires = 0, ignores = 0; tx(() => { const cache = {}; for (const line of lines.slice(1)) { const r = split(line); const titre = col(r, 'titre'), cote = col(r, 'cote'); if (!titre || !cote) { ignores++; continue; } if (all('SELECT id FROM exemplaires WHERE cote = ?', [cote]).length) { ignores++; continue; } const key = norm(titre); if (!cache[key]) { cache[key] = run('INSERT INTO livres (titre) VALUES (?)', [titre]); livres++; } run('INSERT INTO exemplaires (livre_id, cote, armoire, ligne) VALUES (?, ?, ?, ?)', [cache[key], cote, (col(r, 'armoire') || 'A').toUpperCase(), parseInt(col(r, 'ligne'), 10) || 1]); exemplaires++; } });
      return { ok: true, livres, exemplaires, ignores };
    });
    h('db:backup', async () => { const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { defaultPath: `sauvegarde-esca-${todayStr()}.db`, filters: [{ name: 'Base ESCA', extensions: ['db'] }] }); if (canceled || !filePath) return { ok: false, error: 'Annulé' }; fs.writeFileSync(filePath, DB.exportBuffer()); return { ok: true }; });
    h('backup:info', () => DB.backupInfo());
    h('backup:openFolder', () => { shell.openPath(DB.backupInfo().dir); return { ok: true }; });
    h('clipboard:write', (text) => { clipboard.writeText(String(text || '')); return { ok: true }; });

    h('demo:seed', () => tx(() => {
      if (all('SELECT COUNT(*) AS n FROM livres')[0].n > 0) throw new Error('La démo ne se charge que sur un catalogue vide.');
      const an = new Date().getFullYear() + '-' + (new Date().getFullYear() + 1);
      const gens = [['RAKOTO', 'Jean', '6ème A', 'M'], ['RABE', 'Mialy', '6ème A', 'F'], ['ANDRY', 'Tojo', '3ème', 'M'], ['RASOA', 'Fanja', 'Terminale D', 'F'], ['HERY', 'Lalaina', 'CM2', 'M'], ['RAZAFY', 'Niry', '5ème B', 'M']];
      gens.forEach((e, i) => run('INSERT INTO eleves (numero_eleve, matricule, nom, prenom, genre, classe_id, annee_scolaire, telephone) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [`ELV-${String(i+1).padStart(4,'0')}`, `M-00${i+1}`, e[0], e[1], e[3], classeId(e[2]), an, '034 00 000 1' + i]));
      const livres = [['Mathématiques 6ème', 'E101', 'A', 1, 3], ['Français 5ème', 'F201', 'A', 2, 2], ['Histoire de Madagascar', 'H301', 'A', 3, 2], ['Le Petit Prince', 'L501', 'B', 3, 3], ['One Piece T1', 'M101', 'C', 1, 2]];
      livres.forEach((l) => { const lid = run('INSERT INTO livres (titre) VALUES (?)', [l[0]]); for (let i = 1; i <= l[4]; i++) run('INSERT INTO exemplaires (livre_id, cote, armoire, ligne) VALUES (?, ?, ?, ?)', [lid, `${l[1]}-${i}`, l[2], l[3]]); });
      return { ok: true };
    }));

    h('ia:ask', (query) => { try { return ask(query); } catch (e) { return { type: 'text', title: 'Erreur', data: e.message }; } });
    createWindow();
  });

  app.on('before-quit', () => { try { DB.autoBackup(true); } catch (e) {} DB.flush(); });
  app.on('window-all-closed', () => { DB.flush(); if (process.platform !== 'darwin') app.quit(); });
}