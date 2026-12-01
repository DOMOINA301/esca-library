const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');
const { app } = require('electron');

let db = null;
let dbPath = '';
let timer = null;

function createSchema() {
  db.run(`CREATE TABLE IF NOT EXISTS classes (id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL, section TEXT NOT NULL, ordre INTEGER DEFAULT 0)`);
  db.run(`CREATE TABLE IF NOT EXISTS eleves (id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL, prenom TEXT NOT NULL, classe_id INTEGER NOT NULL, adresse TEXT, telephone TEXT, photo TEXT, annee_scolaire TEXT NOT NULL, actif INTEGER DEFAULT 1, date_creation TEXT DEFAULT CURRENT_TIMESTAMP)`);
  db.run(`CREATE TABLE IF NOT EXISTS livres (id INTEGER PRIMARY KEY AUTOINCREMENT, titre TEXT NOT NULL, auteur TEXT, editeur TEXT, matiere TEXT, niveau TEXT, section TEXT, date_creation TEXT DEFAULT CURRENT_TIMESTAMP)`);
  db.run(`CREATE TABLE IF NOT EXISTS exemplaires (id INTEGER PRIMARY KEY AUTOINCREMENT, livre_id INTEGER NOT NULL, cote TEXT NOT NULL UNIQUE, armoire TEXT NOT NULL, ligne INTEGER NOT NULL, etat TEXT DEFAULT 'bon', disponible INTEGER DEFAULT 1)`);
  db.run(`CREATE TABLE IF NOT EXISTS emprunts (id INTEGER PRIMARY KEY AUTOINCREMENT, eleve_id INTEGER NOT NULL, exemplaire_id INTEGER NOT NULL, date_prise TEXT NOT NULL, date_retour_prevue TEXT NOT NULL, date_retour_reelle TEXT, etat_retour TEXT, statut TEXT DEFAULT 'en_cours')`);
  db.run(`CREATE TABLE IF NOT EXISTS penalites (id INTEGER PRIMARY KEY AUTOINCREMENT, emprunt_id INTEGER NOT NULL, montant INTEGER NOT NULL, jours_retard INTEGER NOT NULL, paye INTEGER DEFAULT 0, date_paiement TEXT)`);
  db.run(`CREATE TABLE IF NOT EXISTS parametres (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL)`);

  // Migrations (anciennes bases)
  try { db.run(`ALTER TABLE penalites ADD COLUMN motif TEXT`); } catch (e) {}
  try { db.run(`ALTER TABLE emprunts ADD COLUMN prolonge INTEGER DEFAULT 0`); } catch (e) {}
  try { db.run(`ALTER TABLE livres ADD COLUMN serie TEXT`); } catch (e) {}
  try { db.run(`ALTER TABLE livres ADD COLUMN tome TEXT`); } catch (e) {}

  const defaults = {
    nom_ecole: 'ESCA',
    duree_pret_jours: '14',
    tarif_retard_jour: '1000',
    max_emprunts: '2',
    prix_abime: '5000',
    prix_perdu: '20000',
    theme: 'clair',
    son: '1'
  };
  for (const [k, v] of Object.entries(defaults)) {
    db.run('INSERT OR IGNORE INTO parametres (cle, valeur) VALUES (?, ?)', [k, v]);
  }
}

async function initDatabase() {
  const SQL = await initSqlJs();
  const dir = path.join(app.getPath('appData'), 'esca-library');
  fs.mkdirSync(dir, { recursive: true });
  dbPath = path.join(dir, 'esca-library.db');
  db = fs.existsSync(dbPath) ? new SQL.Database(fs.readFileSync(dbPath)) : new SQL.Database();
  createSchema();
  saveDb();
  console.log('=== DB INIT OK ===', dbPath);
}

function saveDb() {
  if (!db) return;
  fs.writeFileSync(dbPath, Buffer.from(db.export()));
}

function scheduleSave() {
  clearTimeout(timer);
  timer = setTimeout(saveDb, 250);
}

function flush() {
  clearTimeout(timer);
  saveDb();
}

function all(sql, params = []) {
  const st = db.prepare(sql);
  try {
    if (params.length) st.bind(params);
    const rows = [];
    while (st.step()) rows.push(st.getAsObject());
    return rows;
  } finally {
    st.free();
  }
}

// Exécute une écriture et renvoie le dernier id inséré
function run(sql, params = []) {
  db.run(sql, params);
  const r = db.exec('SELECT last_insert_rowid()');
  scheduleSave();
  return r[0] ? r[0].values[0][0] : null;
}

function tx(fn) {
  db.run('BEGIN');
  try {
    const result = fn();
    db.run('COMMIT');
    scheduleSave();
    return result;
  } catch (e) {
    db.run('ROLLBACK');
    throw e;
  }
}

function getParam(key, def = '') {
  const r = all('SELECT valeur FROM parametres WHERE cle = ?', [key]);
  return r.length ? r[0].valeur : def;
}

function setParam(key, value) {
  db.run('INSERT OR REPLACE INTO parametres (cle, valeur) VALUES (?, ?)', [key, String(value)]);
  scheduleSave();
}

// Sauvegarde automatique quotidienne (14 dernières conservées)
function backupDir() { return path.join(path.dirname(dbPath), 'sauvegardes'); }

function backupInfo() {
  const dir = backupDir();
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^auto-.*\.db$/.test(f)).sort() : [];
  return { dir, count: files.length, last: files.length ? files[files.length - 1] : null };
}

function autoBackup(force = false) {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `auto-${new Date().toLocaleDateString('en-CA')}.db`);
  if (force || !fs.existsSync(file)) fs.writeFileSync(file, Buffer.from(db.export()));
  const files = fs.readdirSync(dir).filter((f) => /^auto-.*\.db$/.test(f)).sort();
  while (files.length > 14) fs.rmSync(path.join(dir, files.shift()), { force: true });
  return backupInfo();
}

function exportBuffer() {
  return Buffer.from(db.export());
}

module.exports = { initDatabase, all, run, tx, getParam, setParam, flush, exportBuffer, autoBackup, backupInfo };