const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

let db = null;
let SQL = null;

async function initDatabase() {
  if (!SQL) SQL = await initSqlJs();
  
  const dir = path.join(process.env.APPDATA || '/tmp', 'esca-library');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, 'esca-library.db');

  if (fs.existsSync(dbPath)) {
    db = new SQL.Database(fs.readFileSync(dbPath));
  } else {
    db = new SQL.Database();
  }
  db.run('PRAGMA foreign_keys = ON');

  // Création des tables (adaptées pour supporter les fonctionnalités avancées)
  db.run(`CREATE TABLE IF NOT EXISTS classes (id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL, section TEXT NOT NULL, ordre INTEGER DEFAULT 0)`);
  db.run(`CREATE TABLE IF NOT EXISTS eleves (id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL, prenom TEXT NOT NULL, classe_id INTEGER NOT NULL, adresse TEXT, telephone TEXT, photo TEXT, annee_scolaire TEXT NOT NULL, actif INTEGER DEFAULT 1, date_creation TEXT DEFAULT CURRENT_TIMESTAMP)`);
  db.run(`CREATE TABLE IF NOT EXISTS livres (id INTEGER PRIMARY KEY AUTOINCREMENT, titre TEXT NOT NULL, auteur TEXT, editeur TEXT, matiere TEXT, niveau TEXT, section TEXT, date_creation TEXT DEFAULT CURRENT_TIMESTAMP)`);
  db.run(`CREATE TABLE IF NOT EXISTS exemplaires (id INTEGER PRIMARY KEY AUTOINCREMENT, livre_id INTEGER NOT NULL, cote TEXT NOT NULL UNIQUE, armoire TEXT NOT NULL, ligne INTEGER NOT NULL, etat TEXT DEFAULT 'bon', disponible INTEGER DEFAULT 1)`);
  db.run(`CREATE TABLE IF NOT EXISTS emprunts (id INTEGER PRIMARY KEY AUTOINCREMENT, eleve_id INTEGER NOT NULL, exemplaire_id INTEGER NOT NULL, date_prise TEXT NOT NULL, date_retour_prevue TEXT NOT NULL, date_retour_reelle TEXT, etat_retour TEXT, prolonge INTEGER DEFAULT 0, statut TEXT DEFAULT 'en_cours')`);
  db.run(`CREATE TABLE IF NOT EXISTS penalites (id INTEGER PRIMARY KEY AUTOINCREMENT, emprunt_id INTEGER NOT NULL, montant INTEGER NOT NULL, jours_retard INTEGER NOT NULL, motif TEXT, paye INTEGER DEFAULT 0, date_paiement TEXT)`);
  db.run(`CREATE TABLE IF NOT EXISTS parametres (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL)`);

  const defaults = {
    nom_ecole: 'ESCA',
    duree_pret_jours: '14',
    tarif_retard_jour: '1000',
    max_emprunts: '2',
    prix_abime: '5000',
    prix_perdu: '20000'
  };
  
  for (const [k, v] of Object.entries(defaults)) {
    db.run(`INSERT OR IGNORE INTO parametres (cle, valeur) VALUES (?, ?)`, [k, v]);
  }

  // Initialisation des classes si vide
  const r = db.exec('SELECT COUNT(*) as n FROM classes');
  if (r[0] && r[0].values[0][0] === 0) {
    const classes = [
      ['CP1','PRIMAIRE',1],['CP2','PRIMAIRE',2],['CE1','PRIMAIRE',3],['CE2','PRIMAIRE',4],
      ['CM1','PRIMAIRE',5],['CM2','PRIMAIRE',6],
      ['6ème','SECONDAIRE',7],['5ème','SECONDAIRE',8],['4ème','SECONDAIRE',9],['3ème','SECONDAIRE',10],
      ['2nde','SECOND_CYCLE',11],['1ère','SECOND_CYCLE',12],['Terminale','SECOND_CYCLE',13]
    ];
    for (const c of classes) db.run('INSERT INTO classes (nom, section, ordre) VALUES (?, ?, ?)', c);
  }

  flush();
}

function flush() {
  if (!db) return;
  const dir = path.join(process.env.APPDATA || '/tmp', 'esca-library');
  const dbPath = path.join(dir, 'esca-library.db');
  fs.writeFileSync(dbPath, Buffer.from(db.export()));
}

function exportBuffer() {
  if (!db) return null;
  return Buffer.from(db.export());
}

function all(sql, params = []) {
  if (!db) return [];
  const stmt = db.prepare(sql);
  if (params.length) stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function run(sql, params = []) {
  if (!db) return null;
  db.run(sql, params);
  const r = db.exec('SELECT last_insert_rowid() as id');
  return r[0] ? r[0].values[0][0] : null;
}

function tx(fn) {
  if (!db) return;
  db.run('BEGIN TRANSACTION');
  try {
    const res = fn();
    db.run('COMMIT');
    flush();
    return res;
  } catch (e) {
    db.run('ROLLBACK');
    throw e;
  }
}

function getParam(k, d) {
  const r = all('SELECT valeur FROM parametres WHERE cle = ?', [k]);
  return r.length ? r[0].valeur : d;
}

function setParam(k, v) {
  run('INSERT INTO parametres (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur', [k, String(v)]);
}

module.exports = { initDatabase, flush, exportBuffer, all, run, tx, getParam, setParam };