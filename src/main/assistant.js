// Assistant local d'ESCA Library : il comprend des questions simples en français
// et répond avec les données de la base. Retourne { type, title, data, ... }
// type = 'text' | 'table' | 'locate' (voir renderer.js, fonction askIA)

const DB = require('../database/db');
const { all } = DB;

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const today = () => new Date().toLocaleDateString('en-CA');
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const ar = (n) => Number(n || 0).toLocaleString('fr-FR') + ' Ar';
const has = (q, ...words) => words.some((w) => q.includes(w));

const STOP = /\b(ou|est|se|trouve|trouver|trouvent|livre|livres|cote|le|la|les|l|d|de|du|des|un|une|armoire|ligne|cherche|chercher|rechercher|localiser|donne|moi|quel|quelle|disponible|dispo)\b/g;

function locate(q) {
  const term = q.replace(STOP, ' ').replace(/[^a-z0-9\- ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!term) return null;
  const rows = all('SELECT ex.cote, ex.armoire, ex.ligne, ex.disponible, l.titre, l.auteur FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id ORDER BY ex.disponible DESC, ex.cote');
  const found = rows.find((r) => norm(r.titre + ' ' + (r.auteur || '') + ' ' + r.cote).includes(term));
  if (!found) return { type: 'text', title: 'Introuvable', data: `Aucun livre ne correspond à « ${term} ».` };
  return {
    type: 'locate',
    title: found.titre,
    data: `Cote ${found.cote} — Armoire ${found.armoire}, ligne ${found.ligne} (${found.disponible ? 'disponible' : 'emprunté'})`,
    armoire: found.armoire,
    ligne: found.ligne,
    cote: found.cote
  };
}

function ask(query) {
  const q = norm(query);
  if (!q.trim()) return { type: 'text', title: 'Question vide', data: 'Posez une question.' };
  const t = today();

  if (has(q, 'retard')) {
    const rows = all(`SELECT e.nom, e.prenom, c.nom AS classe, l.titre, em.date_retour_prevue AS prevu
      FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id
      JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id
      WHERE em.statut = 'en_cours' AND em.date_retour_prevue < ? ORDER BY em.date_retour_prevue`, [t])
      .map((r) => ({ Élève: `${r.nom} ${r.prenom}`, Classe: r.classe, Livre: r.titre, Prévu: r.prevu, Retard: `${daysBetween(r.prevu, t)} j` }));
    return { type: 'table', title: `Livres en retard (${rows.length})`, data: rows };
  }

  if (has(q, 'penalite', 'dette', 'amende', 'impaye')) {
    const rows = all(`SELECT e.nom, e.prenom, l.titre, p.montant, p.motif
      FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id JOIN eleves e ON e.id = em.eleve_id
      JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id
      WHERE p.paye = 0 ORDER BY p.id DESC`)
      .map((r) => ({ Élève: `${r.nom} ${r.prenom}`, Livre: r.titre, Montant: ar(r.montant), Motif: r.motif || '' }));
    return { type: 'table', title: `Pénalités impayées (${rows.length})`, data: rows };
  }

  if (has(q, 'populaire', 'plus emprunte', 'plus lu', 'top')) {
    const rows = all(`SELECT l.titre, COUNT(*) AS n FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id
      JOIN livres l ON l.id = ex.livre_id GROUP BY l.id ORDER BY n DESC, l.titre LIMIT 5`)
      .map((r) => ({ Livre: r.titre, Emprunts: r.n }));
    return { type: 'table', title: 'Livres les plus empruntés', data: rows };
  }

  if (has(q, 'en cours', 'emprunt') && has(q, 'liste', 'quels', 'quel', 'montre', 'affiche')) {
    const rows = all(`SELECT e.nom, e.prenom, l.titre, em.date_retour_prevue AS retour
      FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN exemplaires ex ON ex.id = em.exemplaire_id
      JOIN livres l ON l.id = ex.livre_id WHERE em.statut = 'en_cours' ORDER BY em.date_retour_prevue`)
      .map((r) => ({ Élève: `${r.nom} ${r.prenom}`, Livre: r.titre, Retour: r.retour }));
    return { type: 'table', title: `Emprunts en cours (${rows.length})`, data: rows };
  }

  if (has(q, 'combien')) {
    const n = (sql) => all(sql)[0].n;
    if (has(q, 'eleve')) return { type: 'text', title: 'Élèves', data: `${n('SELECT COUNT(*) AS n FROM eleves WHERE actif = 1')} élève(s) inscrit(s).` };
    if (has(q, 'exemplaire')) return { type: 'text', title: 'Exemplaires', data: `${n('SELECT COUNT(*) AS n FROM exemplaires')} exemplaire(s), dont ${n('SELECT COUNT(*) AS n FROM exemplaires WHERE disponible = 1')} disponible(s).` };
    if (has(q, 'livre', 'titre')) return { type: 'text', title: 'Catalogue', data: `${n('SELECT COUNT(*) AS n FROM livres')} titre(s) au catalogue.` };
    if (has(q, 'emprunt', 'pret')) return { type: 'text', title: 'Emprunts', data: `${n("SELECT COUNT(*) AS n FROM emprunts WHERE statut = 'en_cours'")} emprunt(s) en cours.` };
  }

  if (has(q, 'ou ', 'trouve', 'cote', 'cherche', 'armoire', 'disponible', 'dispo')) {
    const r = locate(q);
    if (r) return r;
  }

  const r = locate(q);
  if (r && r.type === 'locate') return r;

  return {
    type: 'text',
    title: 'Je peux vous aider sur',
    data: 'Livres en retard · pénalités impayées · livres les plus empruntés · emprunts en cours · « combien d\'élèves » · « où est le livre X ? »'
  };
}

module.exports = { ask };