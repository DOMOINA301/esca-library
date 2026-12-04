// Assistant local d'ESCA Library.
// Il lit la question en français, repère les élèves, livres et classes cités,
// puis répond avec les données réelles de la base (sans internet).
// Réponse : { type: 'text' | 'table' | 'locate', title, data, note?, ... } (voir renderer.js, askIA)

const DB = require('../database/db');
const { all } = DB;

/* ============================== Outils ============================== */
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const today = () => new Date().toLocaleDateString('en-CA');
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const ar = (n) => Number(n || 0).toLocaleString('fr-FR') + ' Ar';
const fd = (d) => (d ? String(d).split('-').reverse().join('/') : '—');
const s = (n, one, many) => `${n} ${n > 1 ? (many || one + 's') : one}`;
const q1 = (sql, p = []) => all(sql, p)[0] || {};
const count = (sql, p = []) => Number(q1(sql, p).n || 0);
const marks = (arr) => arr.map(() => '?').join(',');
const text = (title, lines) => ({ type: 'text', title, data: Array.isArray(lines) ? lines.join('\n') : String(lines) });
const table = (title, data, note) => ({ type: 'table', title, data, note: note || '' });
const MAX_ROWS = 50;

function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const stem = (w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
// Noms de personnes : égalité stricte, ou une faute de frappe pour les mots de 5 lettres et plus
const nameEq = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && Math.abs(a.length - b.length) <= 1 && lev(a, b) <= 1);
// Titres de livres : accepte pluriels, début de mot (« maths » pour « mathématiques ») et petite faute
function wordEq(a, b) {
  a = stem(a); b = stem(b);
  if (a === b) return true;
  const m = Math.min(a.length, b.length);
  if (m >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  return m >= 5 && Math.abs(a.length - b.length) <= 1 && lev(a, b) <= 1;
}
const inWords = (w, list) => list.some((x) => wordEq(w, x));

// has('retard*', 'en cours') : vrai si la question contient le mot ou l'expression (« * » = début de mot)
function makeHas(qn) {
  const padded = ' ' + qn + ' ';
  const qw = qn.split(' ');
  return (...terms) => terms.some((t) => {
    t = norm(t);
    if (t.endsWith('*')) {
      const p = t.slice(0, -1);
      return p.includes(' ') ? padded.includes(' ' + p) : qw.some((w) => w.startsWith(p));
    }
    return padded.includes(' ' + t + ' ');
  });
}

// Mots sans intérêt pour reconnaître un titre ou un nom
const STOP = new Set(`le la les un une des du de et ou est sont ai as au aux en dans sur sous par pour avec sans que qui quoi quel quelle quels quelles
ce cet cette ces mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs il elle ils elles je tu nous vous on me te se ne pas plus moins tres trop peu
comment pourquoi combien quand livre livres ouvrage ouvrages titre titres cote cotes armoire armoires ligne lignes etagere etageres exemplaire exemplaires
emprunt emprunts emprunte empruntes emprunter rendu rendus rendre retour retours retard retards pret prets prete preter disponible disponibles dispo
eleve eleves etudiant etudiants classe classes liste lister donne donnez montre montrez affiche afficher dis moi cherche chercher trouve trouver trouvent
localiser savoir veux voudrais peux peut puis fait faire fais ete etre avoir actuellement aujourd hui maintenant encore deja tout tous toute toutes
information informations infos info detail details propos concernant bibliotheque ecole lecteur lecteurs penalite penalites dette dettes montant total somme
historique bilan resume statistiques stats top populaire populaires classement meilleur meilleurs actif actifs jamais fois nombre nb auteur auteurs ecrit
active actives bientot demain semaine jour jours mois annee date plait merci bonjour salut ok oui non autre autres meme aussi alors donc car mais ainsi
fiche carte telephone numero adresse nom prenom situation dernier derniers recent recents`.split(/\s+/));

/* ============================== Requêtes de base ============================== */
const LOANS = `SELECT em.id, em.date_prise, em.date_retour_prevue, em.date_retour_reelle, em.statut, em.etat_retour, em.prolonge,
  e.id AS eleve_id, e.nom, e.prenom, e.numero_eleve, e.telephone, c.nom AS classe,
  l.id AS livre_id, l.titre, l.auteur, ex.cote, ex.armoire, ex.ligne
  FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id
  JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id`;

function params() {
  const o = {};
  all('SELECT cle, valeur FROM parametres').forEach((r) => (o[r.cle] = r.valeur));
  const n = (k, d) => { const v = parseInt(o[k], 10); return Number.isNaN(v) ? d : v; };
  return {
    ecole: o.nom_ecole || 'ESCA', duree: n('duree_pret_jours', 14), max: n('max_emprunts', 2),
    tarif: n('tarif_retard_jour', 1000), abime: n('prix_abime', 5000), perdu: n('prix_perdu', 20000)
  };
}

function statut(r, t) {
  if (r.statut === 'en_cours') return r.date_retour_prevue < t ? `En retard (${daysBetween(r.date_retour_prevue, t)} j)` : 'En cours';
  const suite = r.etat_retour && r.etat_retour !== 'bon' ? `, ${r.etat_retour}` : '';
  return `Rendu le ${fd(r.date_retour_reelle)}${suite}`;
}
function loansTable(rows, withEleve = true) {
  const t = today();
  return rows.slice(0, MAX_ROWS).map((r) => {
    const o = {};
    if (withEleve) { o['Élève'] = `${r.nom} ${r.prenom}`; o.Classe = r.classe; }
    o.Livre = r.titre; o.Cote = r.cote; o['Pris le'] = fd(r.date_prise); o['Retour prévu'] = fd(r.date_retour_prevue); o.Statut = statut(r, t);
    return o;
  });
}
const moreNote = (n) => (n > MAX_ROWS ? `${MAX_ROWS} premiers résultats sur ${n}.` : '');

/* ============================== Reconnaissance des éléments ============================== */
function findEleves(qn, qw, eleves) {
  const m = qn.match(/\belv ?0*(\d+)\b/);
  if (m) {
    const id = parseInt(m[1], 10);
    const e = eleves.find((x) => parseInt(String(x.numero_eleve).replace(/\D/g, ''), 10) === id);
    return e ? { list: [e], score: 3 } : { list: [], score: 0 };
  }
  const scored = eleves.map((e) => {
    const nw = words(e.nom), pw = words(e.prenom);
    const hn = nw.length > 0 && nw.every((w) => qw.some((x) => nameEq(w, x)));
    const hp = pw.length > 0 && pw.every((w) => qw.some((x) => nameEq(w, x)));
    return { e, sc: (hn ? 2 : 0) + (hp ? 1 : 0) };
  }).filter((x) => x.sc > 0);
  if (!scored.length) return { list: [], score: 0 };
  const best = Math.max(...scored.map((x) => x.sc));
  return { list: scored.filter((x) => x.sc === best).map((x) => x.e), score: best };
}

function findClasses(qn, classes) {
  const padded = ' ' + qn + ' ';
  const withN = classes.map((c) => ({ c, n: words(c.nom).join(' ') })).filter((x) => x.n);
  let hits = withN.filter((x) => padded.includes(' ' + x.n + ' '));
  if (hits.length) {
    const L = Math.max(...hits.map((x) => x.n.length));
    hits = hits.filter((x) => x.n.length === L);
    return { ids: hits.map((x) => x.c.id), label: hits.map((x) => x.c.nom).join(', '), names: hits.map((x) => x.c.nom) };
  }
  // « 6ème » seul : regroupe 6ème A, 6ème B...
  const base = (n) => n.replace(/ [a-z]$/, '');
  const groups = {};
  withN.forEach((x) => { const b = base(x.n); (groups[b] = groups[b] || []).push(x.c); });
  const keys = Object.keys(groups).filter((b) => b.length >= 2 && padded.includes(' ' + b + ' ')).sort((a, b) => b.length - a.length);
  if (!keys.length) return null;
  const g = groups[keys[0]];
  return { ids: g.map((c) => c.id), label: g[0].nom.replace(/\s+[A-Za-z]$/, ''), names: g.map((c) => c.nom) };
}

function findBooks(qw, exclude, livres) {
  const sig = qw.filter((w) => !STOP.has(w) && !exclude.has(w) && (w.length >= 3 || /\d/.test(w)));
  if (!sig.length) return { list: [], top: 0, sig };
  const qn = qw.join(' ');
  const scored = livres.map((l) => {
    const tw = words(l.titre), aw = words(l.auteur || ''), cw = words((l.cotes || '').replace(/,/g, ' '));
    const titleN = tw.join(' ');
    if (titleN.length >= 3 && (' ' + qn + ' ').includes(' ' + titleN + ' ')) return { l, sc: 1000 + titleN.length };
    const tsig = tw.filter((w) => !STOP.has(w));
    const hitsT = sig.filter((w) => inWords(w, tsig)).length;
    const hitsA = sig.filter((w) => inWords(w, aw)).length;
    const hitsC = sig.filter((w) => cw.includes(w)).length;
    if (hitsC) return { l, sc: 500 + hitsC };
    if (hitsT) { const frac = hitsT / Math.max(1, tsig.length); return { l, sc: frac >= 0.5 ? 100 * frac + hitsT * 10 + hitsA : 0 }; }
    if (hitsA) return { l, sc: hitsA * 5 };
    return { l, sc: 0 };
  }).filter((x) => x.sc > 0);
  if (!scored.length) return { list: [], top: 0, sig };
  const best = Math.max(...scored.map((x) => x.sc));
  return { list: scored.filter((x) => x.sc === best).slice(0, 8).map((x) => x.l), top: best, sig };
}

/* ============================== Aide d'utilisation du logiciel ============================== */
const HOWTO = [
  { keys: ['pret*', 'preter', 'emprunt*', 'emprunter', 'scanner', 'scan', 'comptoir', 'nouvel emprunt'], title: 'Prêter un livre',
    lines: (p) => ['Méthode rapide (page « Comptoir (Scan) », touche F2) :',
      '1. Scannez la carte de lecteur de l\'élève (ELV-0001) ou cliquez sur « Choisir un élève ».',
      '2. Scannez la cote du livre : le prêt est enregistré tout de suite.',
      'Autre méthode : « Emprunts et retards » puis « Nouvel emprunt » (Ctrl+N).',
      `Règles : ${p.max} livre(s) maximum par élève, durée ${p.duree} jours, et le prêt est refusé si l'élève a des pénalités impayées.`] },
  { keys: ['retour*', 'rendre', 'rendu*', 'rapporter', 'restituer'], title: 'Enregistrer un retour',
    lines: () => ['Scannez la cote du livre rendu : la fenêtre de retour s\'ouvre.',
      'Choisissez l\'état (bon, abîmé, perdu) puis « Confirmer le retour ».',
      'Vous pouvez aussi cliquer sur « Retour » dans « Emprunts et retards » ou sur la fiche du lecteur au comptoir.',
      'Une pénalité est créée automatiquement en cas de retard, de livre abîmé ou perdu.'] },
  { keys: ['prolonger', 'prolongation', 'prolonge', 'rallonger', 'delai'], title: 'Prolonger un prêt',
    lines: () => ['Dans « Emprunts et retards », cliquez sur « +7 j » en face de l\'emprunt.',
      'Un prêt ne se prolonge qu\'une seule fois, et pas s\'il est déjà en retard.'] },
  { keys: ['penalite*', 'amende*', 'payer', 'encaisser', 'pardonner', 'dette*', 'calcul*', 'regle*', 'reglement', 'que se passe'], title: 'Pénalités',
    lines: (p) => [`Retard : ${ar(p.tarif)} par jour. Livre abîmé : ${ar(p.abime)}. Livre perdu : ${ar(p.perdu)} (en plus du retard éventuel).`,
      'Pour encaisser : « Emprunts et retards », tableau « Pénalités en attente », bouton « Marquer payé ».',
      'Tant que des pénalités sont impayées, l\'élève ne peut pas emprunter.'] },
  { keys: ['relance*', 'relancer', 'sms', 'whatsapp', 'prevenir', 'rappel*'], title: 'Relancer un élève en retard',
    lines: () => ['Cliquez sur « Relancer » (tableau de bord ou « Emprunts et retards ») : un message prêt à l\'emploi est copié.',
      'Collez-le ensuite dans un SMS ou WhatsApp au numéro de l\'élève.'] },
  { keys: ['recu*'], title: 'Imprimer un reçu',
    lines: () => ['Dans « Emprunts et retards », cliquez sur « Reçu » en face de l\'emprunt : un PDF est généré.'] },
  { keys: ['ajouter eleve', 'nouvel eleve', 'inscrire', 'inscription', 'creer eleve', 'ajout eleve'], title: 'Ajouter un élève',
    lines: () => ['Page « Élèves », bouton « Ajouter » : nom, prénom, classe (obligatoires), téléphone et adresse.',
      'Le numéro de lecteur (ELV-0001, ELV-0002...) est créé automatiquement.',
      'Pour changer de classe : bouton « Classe ». Pour retirer un élève : « Retirer » (impossible s\'il a encore des livres).'] },
  { keys: ['carte*', 'badge*', 'code barre*', 'codebarre*'], title: 'Cartes de lecteur',
    lines: () => ['Page « Élèves », bouton « Cartes PDF » : imprime les cartes (tous les élèves, ou ceux de la recherche en cours).',
      'Pour une seule carte : « Fiche » puis « Imprimer la carte ».'] },
  { keys: ['ajouter livre', 'nouveau livre', 'catalogue', 'importer', 'import', 'csv', 'exemplaire*', 'cote*', 'etiquette*'], title: 'Gérer le catalogue',
    lines: () => ['Page « Catalogue », bouton « Ajouter » : titre, auteur, cote, armoire, ligne et nombre d\'exemplaires.',
      'Importer plusieurs livres : « Importer CSV » (colonnes obligatoires : titre ; cote. Facultatives : auteur ; armoire ; ligne).',
      'Bouton « Exemplaires » : ajouter un exemplaire ou le déplacer. « Étiquettes » : imprime les étiquettes avec code-barres.'] },
  { keys: ['plan', 'armoire*', 'ranger', 'rangement', 'etagere*', 'emplacement*', 'localiser'], title: 'Plan des armoires',
    lines: () => ['La page « Plan des armoires » dessine les armoires à partir des livres du catalogue.',
      'Vert = disponible, rouge = emprunté. Tapez une cote ou un titre pour surligner le livre, ou cliquez sur une ligne pour voir son contenu.'] },
  { keys: ['sauvegarde*', 'sauvegarder', 'backup', 'restaurer', 'restauration', 'copie'], title: 'Sauvegarde et restauration',
    lines: () => ['Page « Paramètres », zone « Maintenance et sauvegardes ».',
      'Une sauvegarde automatique est faite chaque jour. « Sauvegarder » crée une copie où vous voulez, « Restaurer une sauvegarde » remplace toutes les données par celles d\'une copie.'] },
  { keys: ['rapport*', 'pdf', 'imprimer', 'export*'], title: 'Rapports et exports',
    lines: () => ['Rapport mensuel : « Paramètres » puis « Générer le PDF ».',
      'Rapport des retards : « Emprunts et retards » puis « Rapport des retards ».',
      'Exports CSV (élèves, catalogue, emprunts) : boutons « Export CSV » de chaque page.'] },
  { keys: ['parametre*', 'configurer', 'configuration', 'reglage*'], title: 'Paramètres',
    lines: (p) => ['Page « Paramètres » : nom de l\'école, durée du prêt, nombre maximum d\'emprunts, tarifs des retards et des livres abîmés ou perdus, bips sonores.',
      `Valeurs actuelles : prêt ${p.duree} jours, ${p.max} livre(s) maximum, retard ${ar(p.tarif)} par jour.`] },
  { keys: ['theme', 'sombre', 'mode nuit', 'dark'], title: 'Thème clair ou sombre',
    lines: () => ['Cliquez sur le bouton lune ou soleil en haut à droite.'] },
  { keys: ['raccourci*', 'clavier', 'touche*'], title: 'Raccourcis clavier',
    lines: () => ['F2 : page Comptoir (Scan)', 'Ctrl+K : Assistant', 'Ctrl+N : nouvel emprunt', 'Échap : fermer une fenêtre'] },
  { keys: ['demo', 'demonstration', 'exemple*', 'test'], title: 'Données de démonstration',
    lines: () => ['« Paramètres » puis « Charger des données de démonstration ». Possible seulement si le catalogue est vide.'] },
  { keys: ['mot de passe', 'connexion', 'connecter', 'login', 'acces'], title: 'Connexion',
    lines: () => ['Le logiciel demande un mot de passe au démarrage. Il est enregistré dans les paramètres de l\'application : demandez-le à l\'administrateur.'] }
];

function howTo(has) {
  let best = null, bs = 0;
  for (const h of HOWTO) {
    const sc = h.keys.filter((k) => has(k)).length;
    if (sc > bs) { bs = sc; best = h; }
  }
  return best ? text(best.title, best.lines(params())) : null;
}

function helpAnswer() {
  return text('Ce que je peux faire', [
    'Je réponds par écrit à vos questions sur la bibliothèque. Exemples :',
    '• Retards : « Qui est en retard ? », « Retards de la 6ème A »',
    '• Un élève : « Où en est Rakoto Jean ? », « Historique de Rabe Mialy », « Combien doit ELV-0003 ? »',
    '• Un livre : « Où est Le Petit Prince ? », « Qui a Mathématiques 6ème ? », « Livres de Saint-Exupéry »',
    '• Une classe : « Combien d\'élèves en 3ème ? », « Emprunts de Terminale D »',
    '• Chiffres : « Bilan », « Pénalités impayées », « Livres les plus empruntés », « Meilleurs lecteurs », « Livres jamais empruntés », « Livres abîmés »',
    '• Règles et réglages : « Quelle est la durée du prêt ? », « Combien de livres par élève ? »',
    '• Mode d\'emploi : « Comment prêter un livre ? », « Comment sauvegarder ? »'
  ]);
}

/* ============================== Paramètres ============================== */
function settingsAnswer(has) {
  const p = params();
  const all_ = [
    ['Nom de l\'école', p.ecole, ['nom de l ecole', 'nom ecole']],
    ['Durée du prêt', `${p.duree} jours`, ['duree*', 'combien de temps', 'jours de pret', 'temps de pret']],
    ['Emprunts maximum par élève', `${p.max} livre(s)`, ['maximum', 'max', 'limite*', 'plafond', 'peut emprunter', 'peuvent emprunter', 'droit']],
    ['Tarif de retard', `${ar(p.tarif)} par jour`, ['tarif*', 'retard*']],
    ['Prix d\'un livre abîmé', ar(p.abime), ['abime*']],
    ['Prix d\'un livre perdu', ar(p.perdu), ['perdu*']]
  ];
  const picked = all_.filter((x) => has(...x[2]));
  const rows = picked.length ? picked : all_;
  return text('Réglages de la bibliothèque', rows.map((x) => `${x[0]} : ${x[1]}`));
}

/* ============================== Réponses : élève ============================== */
function eleveStats(e) {
  const enCours = all(`${LOANS} WHERE em.eleve_id = ? AND em.statut = 'en_cours' ORDER BY em.date_retour_prevue`, [e.id]);
  const total = count('SELECT COUNT(*) AS n FROM emprunts WHERE eleve_id = ?', [e.id]);
  const du = q1('SELECT COALESCE(SUM(p.montant), 0) AS n FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id WHERE em.eleve_id = ? AND p.paye = 0', [e.id]).n || 0;
  const rendus = all("SELECT date_retour_prevue AS p, date_retour_reelle AS r FROM emprunts WHERE eleve_id = ? AND statut = 'rendu' AND date_retour_reelle IS NOT NULL", [e.id]);
  const ponct = rendus.length ? Math.round((100 * rendus.filter((x) => x.r <= x.p).length) / rendus.length) : null;
  return { enCours, total, du, ponct };
}

function eleveAnswer(list, has) {
  if (list.length > 1) {
    return table('Plusieurs élèves correspondent', list.slice(0, 12).map((e) => ({ Nom: e.nom, Prénom: e.prenom, Classe: e.classe, 'N°': e.numero_eleve })),
      'Précisez le nom et le prénom (ou le numéro ELV) dans votre question.');
  }
  const e = list[0];
  const name = `${e.nom} ${e.prenom}`;
  const st = eleveStats(e);
  const t = today();

  if (has('telephone*', 'tel', 'joindre', 'contacter', 'appeler', 'portable')) return text(name, `Téléphone : ${e.telephone || 'non renseigné'}`);
  if (has('classe', 'niveau') && !has('emprunt*', 'retard*', 'penalit*', 'historique*')) return text(name, `Classe : ${e.classe}`);
  if (has('numero', 'matricule', 'carte', 'code') && !has('telephone*', 'emprunt*')) return text(name, `Numéro de lecteur : ${e.numero_eleve}`);

  if (has('penalit*', 'dette*', 'doit', 'dois', 'amende*', 'impaye*', 'argent', 'payer', 'frais')) {
    const rows = all(`SELECT l.titre, p.montant, p.motif FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id JOIN exemplaires ex ON ex.id = em.exemplaire_id
      JOIN livres l ON l.id = ex.livre_id WHERE em.eleve_id = ? AND p.paye = 0 ORDER BY p.id DESC`, [e.id]);
    if (!rows.length) return text(name, 'Aucune pénalité impayée.');
    return table(`Pénalités impayées de ${name}`, rows.map((r) => ({ Livre: r.titre, Montant: ar(r.montant), Motif: r.motif || '' })), `Total à payer : ${ar(st.du)}`);
  }
  if (has('historique*', 'deja', 'passe*', 'precedent*', 'tous')) {
    const rows = all(`${LOANS} WHERE em.eleve_id = ? ORDER BY em.id DESC`, [e.id]);
    if (!rows.length) return text(name, 'Cet élève n\'a encore rien emprunté.');
    return table(`Historique de ${name}`, loansTable(rows, false), `${s(rows.length, 'emprunt')} au total. ${moreNote(rows.length)}`.trim());
  }
  if (has('retard*')) {
    const late = st.enCours.filter((r) => r.date_retour_prevue < t);
    if (!late.length) return text(name, 'Aucun livre en retard.');
    return table(`Livres en retard de ${name}`, loansTable(late, false));
  }

  const lines = [`Classe : ${e.classe} · N° ${e.numero_eleve} · Tél : ${e.telephone || 'non renseigné'}`,
    `${s(st.total, 'emprunt')} au total · Ponctualité : ${st.ponct === null ? 'aucun retour' : st.ponct + ' %'} · Pénalités impayées : ${st.du > 0 ? ar(st.du) : 'aucune'}`];
  if (!st.enCours.length) return text(name, [...lines, 'Aucun livre emprunté actuellement.']);
  return table(`${name} : ${s(st.enCours.length, 'livre')} en cours`, loansTable(st.enCours, false), lines.join('\n'));
}

/* ============================== Réponses : livre ============================== */
function bookAnswer(books, has) {
  const ids = books.map((b) => b.id);
  const exs = all(`SELECT ex.id, ex.livre_id, ex.cote, ex.armoire, ex.ligne, ex.etat, ex.disponible, l.titre, l.auteur
    FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id WHERE l.id IN (${marks(ids)}) ORDER BY l.titre, ex.cote`, ids);
  const loans = all(`${LOANS} WHERE em.statut = 'en_cours' AND l.id IN (${marks(ids)}) ORDER BY em.date_retour_prevue`, ids);
  const many = books.length > 1;
  const titre = many ? 'ces livres' : `« ${books[0].titre} »`;
  const dispoOf = (id) => exs.filter((x) => x.livre_id === id && x.disponible);

  if (has('qui') || has('emprunte par', 'possede*', 'detient', 'entre les mains')) {
    if (!loans.length) return text('Personne', `Aucun exemplaire de ${titre} n'est emprunté actuellement.`);
    return table(`Qui a ${titre} ?`, loansTable(loans));
  }
  if (has('ou', 'trouve*', 'trouver', 'cote*', 'armoire*', 'ligne*', 'etagere*', 'range*', 'emplacement*', 'situe*', 'localis*')) {
    if (!many) {
      const b = books[0];
      const mine = exs.filter((x) => x.livre_id === b.id);
      const first = mine.find((x) => x.disponible) || mine[0];
      if (!first) return text(b.titre, 'Ce livre n\'a aucun exemplaire enregistré.');
      const autres = mine.filter((x) => x.id !== first.id).map((x) => `${x.cote} (armoire ${x.armoire}, ligne ${x.ligne}, ${x.disponible ? 'disponible' : 'emprunté'})`);
      const data = [`Cote ${first.cote} · Armoire ${first.armoire}, ligne ${first.ligne} (${first.disponible ? 'disponible' : 'emprunté'})`];
      if (autres.length) data.push('Autres exemplaires : ' + autres.join(' ; '));
      return { type: 'locate', title: b.titre, data: data.join('\n'), armoire: first.armoire, ligne: first.ligne, cote: first.cote };
    }
    return table('Emplacement des livres trouvés', exs.slice(0, MAX_ROWS).map((x) => ({ Livre: x.titre, Cote: x.cote, Armoire: x.armoire, Ligne: x.ligne, Dispo: x.disponible ? 'Oui' : 'Non' })));
  }
  if (has('disponible*', 'dispo', 'libre*', 'reste*', 'stock', 'combien', 'exemplaire*')) {
    return text('Disponibilité', books.map((b) => {
      const tot = exs.filter((x) => x.livre_id === b.id).length;
      const d = dispoOf(b.id);
      return `« ${b.titre} » : ${d.length} disponible(s) sur ${tot}${d.length ? ' (' + d.map((x) => x.cote).join(', ') + ')' : ''}`;
    }));
  }
  if (has('historique*', 'fois', 'populaire*', 'plus emprunte*', 'sorties', 'sorti*')) {
    const rows = all(`${LOANS} WHERE l.id IN (${marks(ids)}) ORDER BY em.id DESC LIMIT ${MAX_ROWS}`, ids);
    const n = count(`SELECT COUNT(*) AS n FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id WHERE ex.livre_id IN (${marks(ids)})`, ids);
    if (!n) return text(many ? 'Ces livres' : books[0].titre, 'Jamais emprunté.');
    return table(`Emprunts de ${titre} : ${n} au total`, loansTable(rows));
  }
  if (many) {
    return table('Plusieurs livres correspondent', books.map((b) => {
      const tot = exs.filter((x) => x.livre_id === b.id).length;
      return { Titre: b.titre, Auteur: b.auteur || '—', Dispo: `${dispoOf(b.id).length} / ${tot}` };
    }), 'Précisez le titre pour avoir plus de détails.');
  }
  const b = books[0];
  const mine = exs.filter((x) => x.livre_id === b.id);
  const n = count('SELECT COUNT(*) AS n FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id WHERE ex.livre_id = ?', [b.id]);
  const lines = [`Auteur : ${b.auteur || 'non renseigné'}`,
    `Exemplaires : ${dispoOf(b.id).length} disponible(s) sur ${mine.length}`,
    `Emplacement : ${mine.map((x) => `${x.cote} (armoire ${x.armoire}, ligne ${x.ligne})`).join(' ; ') || '—'}`,
    `Emprunté ${s(n, 'fois', 'fois')} au total`];
  if (loans.length) lines.push('Actuellement chez : ' + loans.map((r) => `${r.nom} ${r.prenom} (retour le ${fd(r.date_retour_prevue)})`).join(' ; '));
  return text(b.titre, lines);
}

/* ============================== Réponses : classe ============================== */
function classAnswer(cls, has) {
  const ids = cls.ids, t = today();
  const stu = all(`SELECT e.id, e.numero_eleve, e.nom, e.prenom FROM eleves e WHERE e.actif = 1 AND e.classe_id IN (${marks(ids)}) ORDER BY e.nom, e.prenom`, ids);
  const cur = all(`${LOANS} WHERE em.statut = 'en_cours' AND e.classe_id IN (${marks(ids)}) ORDER BY em.date_retour_prevue`, ids);
  const late = cur.filter((r) => r.date_retour_prevue < t);
  const label = cls.label;

  if (has('retard*')) return late.length ? table(`Retards en ${label} (${late.length})`, loansTable(late)) : text(label, 'Aucun retard dans cette classe.');
  if (has('penalit*', 'dette*', 'doit', 'doivent', 'impaye*')) {
    const rows = all(`SELECT e.nom, e.prenom, l.titre, p.montant, p.motif FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id JOIN eleves e ON e.id = em.eleve_id
      JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id WHERE p.paye = 0 AND e.classe_id IN (${marks(ids)}) ORDER BY p.id DESC`, ids);
    if (!rows.length) return text(label, 'Aucune pénalité impayée dans cette classe.');
    return table(`Pénalités impayées en ${label}`, rows.map((r) => ({ Élève: `${r.nom} ${r.prenom}`, Livre: r.titre, Montant: ar(r.montant), Motif: r.motif || '' })),
      `Total : ${ar(rows.reduce((a, r) => a + r.montant, 0))}`);
  }
  if (has('emprunt*', 'livre*', 'lit', 'lisent') && !has('combien')) {
    return cur.length ? table(`Emprunts en cours en ${label} (${cur.length})`, loansTable(cur)) : text(label, 'Aucun emprunt en cours dans cette classe.');
  }
  if (has('liste*', 'eleve*', 'etudiant*', 'qui') && !has('combien')) {
    if (!stu.length) return text(label, 'Aucun élève dans cette classe.');
    return table(`Élèves de ${label} (${stu.length})`, stu.slice(0, MAX_ROWS).map((e) => ({ Nom: e.nom, Prénom: e.prenom, 'N°': e.numero_eleve,
      'En cours': cur.filter((r) => r.eleve_id === e.id).length })), moreNote(stu.length));
  }
  const total = count(`SELECT COUNT(*) AS n FROM emprunts em JOIN eleves e ON e.id = em.eleve_id WHERE e.classe_id IN (${marks(ids)})`, ids);
  return text(label, [`${s(stu.length, 'élève')} inscrit(s)`, `${s(cur.length, 'emprunt')} en cours, dont ${s(late.length, 'retard')}`, `${s(total, 'emprunt')} depuis le début`]);
}

/* ============================== Réponses : questions générales ============================== */
function bilan() {
  const t = today(), p = params();
  const n = (sql, a) => count(sql, a);
  const eleves = n('SELECT COUNT(*) AS n FROM eleves WHERE actif = 1');
  const titres = n('SELECT COUNT(*) AS n FROM livres');
  const ex = n('SELECT COUNT(*) AS n FROM exemplaires');
  const dispo = n('SELECT COUNT(*) AS n FROM exemplaires WHERE disponible = 1');
  const cours = n("SELECT COUNT(*) AS n FROM emprunts WHERE statut = 'en_cours'");
  const retard = n("SELECT COUNT(*) AS n FROM emprunts WHERE statut = 'en_cours' AND date_retour_prevue < ?", [t]);
  const bientot = n("SELECT COUNT(*) AS n FROM emprunts WHERE statut = 'en_cours' AND date_retour_prevue >= ? AND date_retour_prevue <= ?", [t, addDays(2)]);
  const du = q1('SELECT COALESCE(SUM(montant), 0) AS n FROM penalites WHERE paye = 0').n;
  const paye = q1('SELECT COALESCE(SUM(montant), 0) AS n FROM penalites WHERE paye = 1').n;
  const abimes = n("SELECT COUNT(*) AS n FROM exemplaires WHERE etat != 'bon'");
  const prets = n('SELECT COUNT(*) AS n FROM emprunts WHERE date_prise = ?', [t]);
  const retours = n('SELECT COUNT(*) AS n FROM emprunts WHERE date_retour_reelle = ?', [t]);
  const top = all('SELECT l.titre, COUNT(*) AS n FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id GROUP BY l.id ORDER BY n DESC, l.titre LIMIT 1')[0];
  return text(`Bilan de la bibliothèque ${p.ecole}`, [
    `${s(eleves, 'élève')} inscrit(s) · ${s(titres, 'titre')} au catalogue · ${dispo} exemplaire(s) disponible(s) sur ${ex}`,
    `${s(cours, 'emprunt')} en cours, dont ${s(retard, 'retard')}. ${s(bientot, 'livre')} à rendre d'ici 2 jours.`,
    `Pénalités : ${ar(du)} à encaisser, ${ar(paye)} déjà encaissées.`,
    `${s(abimes, 'exemplaire')} abîmé(s) ou perdu(s).`,
    `Aujourd'hui : ${s(prets, 'prêt')} et ${s(retours, 'retour')}.`,
    top ? `Livre le plus emprunté : « ${top.titre} » (${top.n} fois).` : 'Aucun emprunt enregistré pour l\'instant.'
  ]);
}

function generalAnswer(has, qw) {
  const t = today(), p = params();
  const wList = has('liste*', 'lister', 'tous', 'toutes', 'affiche*', 'montre*', 'donne*', 'voir', 'quels', 'quelles');

  if (has('bilan', 'resume*', 'synthese', 'statistique*', 'stats', 'situation', 'tableau de bord', 'apercu', 'etat des lieux', 'en general')) return bilan();

  if (has('retard*', 'depasse*', 'expire*')) {
    const rows = all(`${LOANS} WHERE em.statut = 'en_cours' AND em.date_retour_prevue < ? ORDER BY em.date_retour_prevue`, [t]);
    if (!rows.length) return text('Aucun retard', 'Tous les livres sont dans les délais.');
    const estim = rows.reduce((a, r) => a + daysBetween(r.date_retour_prevue, t) * p.tarif, 0);
    return table(`Livres en retard (${rows.length})`, loansTable(rows), `Pénalités déjà accumulées si tout était rendu aujourd'hui : ${ar(estim)}. ${moreNote(rows.length)}`.trim());
  }
  if (has('bientot', 'prochain*', 'echeance*', 'demain', 'a rendre', 'imminent*')) {
    const days = has('semaine') ? 7 : 2;
    const rows = all(`${LOANS} WHERE em.statut = 'en_cours' AND em.date_retour_prevue >= ? AND em.date_retour_prevue <= ? ORDER BY em.date_retour_prevue`, [t, addDays(days)]);
    if (!rows.length) return text('À rendre bientôt', `Aucun livre à rendre dans les ${days} prochains jours.`);
    return table(`À rendre dans les ${days} jours (${rows.length})`, loansTable(rows));
  }
  if (has('aujourd hui', 'ce jour', 'du jour')) {
    const rows = all(`${LOANS} WHERE em.date_prise = ? OR em.date_retour_reelle = ? ORDER BY em.id DESC`, [t, t]);
    const prets = rows.filter((r) => r.date_prise === t).length;
    const retours = rows.filter((r) => r.date_retour_reelle === t).length;
    if (!rows.length) return text('Aujourd\'hui', 'Aucun prêt ni retour aujourd\'hui.');
    return table(`Aujourd'hui : ${s(prets, 'prêt')} et ${s(retours, 'retour')}`, loansTable(rows));
  }
  if (has('penalit*', 'dette*', 'amende*', 'impaye*', 'encaisse*', 'recette*', 'qui doit', 'doivent') || (has('paye*') && has('argent', 'total', 'combien'))) {
    const du = q1('SELECT COALESCE(SUM(montant), 0) AS n FROM penalites WHERE paye = 0').n;
    const paye = q1('SELECT COALESCE(SUM(montant), 0) AS n FROM penalites WHERE paye = 1').n;
    if (has('encaisse*', 'recette*') && !has('impaye*', 'doit', 'doivent')) {
      return text('Pénalités encaissées', [`Déjà encaissé : ${ar(paye)}`, `Reste à encaisser : ${ar(du)}`]);
    }
    const rows = all(`SELECT e.nom, e.prenom, c.nom AS classe, l.titre, p.montant, p.motif FROM penalites p JOIN emprunts em ON em.id = p.emprunt_id
      JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id
      WHERE p.paye = 0 ORDER BY p.id DESC`);
    if (!rows.length) return text('Pénalités', [`Aucune pénalité impayée. Déjà encaissé : ${ar(paye)}.`]);
    return table(`Pénalités impayées (${rows.length})`, rows.slice(0, MAX_ROWS).map((r) => ({ Élève: `${r.nom} ${r.prenom}`, Classe: r.classe, Livre: r.titre, Montant: ar(r.montant), Motif: r.motif || '' })),
      `Total à encaisser : ${ar(du)}. Déjà encaissé : ${ar(paye)}.`);
  }
  if (has('abime*', 'perdu*', 'endommage*', 'mauvais etat', 'casse*')) {
    const rows = all("SELECT l.titre, ex.cote, ex.etat, ex.armoire, ex.ligne FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id WHERE ex.etat != 'bon' ORDER BY l.titre");
    if (!rows.length) return text('État des livres', 'Tous les exemplaires sont en bon état.');
    return table(`Exemplaires abîmés ou perdus (${rows.length})`, rows.map((r) => ({ Livre: r.titre, Cote: r.cote, État: r.etat, Armoire: r.armoire, Ligne: r.ligne })));
  }
  if (has('jamais') && has('emprunte*', 'sorti*', 'lu', 'lus')) {
    const rows = all(`SELECT l.titre, l.auteur, COUNT(ex.id) AS nb FROM livres l LEFT JOIN exemplaires ex ON ex.livre_id = l.id
      WHERE NOT EXISTS (SELECT 1 FROM emprunts em JOIN exemplaires x ON x.id = em.exemplaire_id WHERE x.livre_id = l.id) GROUP BY l.id ORDER BY l.titre`);
    if (!rows.length) return text('Livres jamais empruntés', 'Tous les livres ont été empruntés au moins une fois.');
    return table(`Livres jamais empruntés (${rows.length})`, rows.slice(0, MAX_ROWS).map((r) => ({ Titre: r.titre, Auteur: r.auteur || '—', Exemplaires: r.nb })), moreNote(rows.length));
  }
  if (has('top', 'populaire*', 'plus emprunte*', 'plus lu*', 'plus demande*', 'meilleur*', 'classement', 'plus actif*', 'plus activ*', 'palmares')) {
    if (has('classe*')) {
      const rows = all('SELECT c.nom, COUNT(*) AS n FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id GROUP BY c.id ORDER BY n DESC, c.nom LIMIT 10');
      return rows.length ? table('Classes les plus actives', rows.map((r, i) => ({ '#': i + 1, Classe: r.nom, Emprunts: r.n }))) : text('Classes', 'Aucun emprunt pour l\'instant.');
    }
    if (has('lecteur*', 'eleve*', 'etudiant*', 'actif*', 'activ*')) {
      const since = has('mois', '30') ? addDays(-30) : '0000-00-00';
      const rows = all('SELECT e.nom, e.prenom, c.nom AS classe, COUNT(*) AS n FROM emprunts em JOIN eleves e ON e.id = em.eleve_id JOIN classes c ON c.id = e.classe_id WHERE em.date_prise >= ? GROUP BY e.id ORDER BY n DESC, e.nom LIMIT 10', [since]);
      return rows.length ? table(has('mois', '30') ? 'Meilleurs lecteurs (30 jours)' : 'Meilleurs lecteurs', rows.map((r, i) => ({ '#': i + 1, Élève: `${r.nom} ${r.prenom}`, Classe: r.classe, Emprunts: r.n })))
        : text('Lecteurs', 'Aucun emprunt sur la période.');
    }
    const rows = all('SELECT l.titre, l.auteur, COUNT(*) AS n FROM emprunts em JOIN exemplaires ex ON ex.id = em.exemplaire_id JOIN livres l ON l.id = ex.livre_id GROUP BY l.id ORDER BY n DESC, l.titre LIMIT 10');
    return rows.length ? table('Livres les plus empruntés', rows.map((r, i) => ({ '#': i + 1, Livre: r.titre, Auteur: r.auteur || '—', Emprunts: r.n }))) : text('Livres', 'Aucun emprunt pour l\'instant.');
  }

  if (has('combien', 'nombre', 'nb')) {
    const n = (sql) => count(sql);
    if (has('eleve*', 'etudiant*', 'inscrit*')) return text('Élèves', `${s(n('SELECT COUNT(*) AS n FROM eleves WHERE actif = 1'), 'élève')} inscrit(s).`);
    if (has('exemplaire*')) return text('Exemplaires', `${n('SELECT COUNT(*) AS n FROM exemplaires')} exemplaire(s), dont ${n('SELECT COUNT(*) AS n FROM exemplaires WHERE disponible = 1')} disponible(s).`);
    if (has('classe*')) return text('Classes', `${s(n('SELECT COUNT(*) AS n FROM classes'), 'classe')}.`);
    if (has('auteur*')) return text('Auteurs', `${s(n("SELECT COUNT(DISTINCT auteur) AS n FROM livres WHERE auteur IS NOT NULL AND auteur != ''"), 'auteur')} différent(s).`);
    if (has('livre*', 'titre*', 'ouvrage*')) {
      if (has('disponible*', 'dispo')) return text('Livres disponibles', `${n('SELECT COUNT(*) AS n FROM exemplaires WHERE disponible = 1')} exemplaire(s) disponible(s).`);
      return text('Catalogue', `${s(n('SELECT COUNT(*) AS n FROM livres'), 'titre')} et ${s(n('SELECT COUNT(*) AS n FROM exemplaires'), 'exemplaire')}.`);
    }
    if (has('emprunt*', 'pret*', 'prete*')) {
      const cours = n("SELECT COUNT(*) AS n FROM emprunts WHERE statut = 'en_cours'");
      const tot = n('SELECT COUNT(*) AS n FROM emprunts');
      return text('Emprunts', [`${cours} en cours`, `${tot} au total depuis le début`]);
    }
  }

  if (has('disponible*', 'dispo', 'libre*') && (has('livre*', 'titre*') || wList)) {
    const rows = all(`SELECT l.titre, l.auteur, SUM(ex.disponible) AS dispo, COUNT(*) AS total FROM exemplaires ex JOIN livres l ON l.id = ex.livre_id GROUP BY l.id HAVING dispo > 0 ORDER BY l.titre`);
    if (!rows.length) return text('Livres disponibles', 'Aucun livre n\'est disponible.');
    return table(`Livres disponibles (${rows.length})`, rows.slice(0, MAX_ROWS).map((r) => ({ Titre: r.titre, Auteur: r.auteur || '—', Dispo: `${r.dispo} / ${r.total}` })), moreNote(rows.length));
  }
  if (has('indisponible*') || (has('emprunt*', 'sortis') && (has('en cours', 'actuel*', 'actuellement', 'encours') || wList))) {
    const rows = all(`${LOANS} WHERE em.statut = 'en_cours' ORDER BY em.date_retour_prevue`);
    if (!rows.length) return text('Emprunts en cours', 'Aucun livre n\'est emprunté actuellement.');
    return table(`Emprunts en cours (${rows.length})`, loansTable(rows), moreNote(rows.length));
  }
  if (has('historique*', 'dernier*', 'recent*', 'activite*')) {
    const rows = all(`${LOANS} ORDER BY em.id DESC LIMIT 15`);
    if (!rows.length) return text('Historique', 'Aucun emprunt enregistré.');
    return table('Derniers mouvements', loansTable(rows));
  }
  if (has('classe*') && (wList || has('quelles', 'quels'))) {
    const rows = all(`SELECT c.nom, (SELECT COUNT(*) FROM eleves e WHERE e.classe_id = c.id AND e.actif = 1) AS eleves,
      (SELECT COUNT(*) FROM emprunts em JOIN eleves e ON e.id = em.eleve_id WHERE e.classe_id = c.id AND em.statut = 'en_cours') AS cours
      FROM classes c ORDER BY c.ordre`);
    return table(`Classes (${rows.length})`, rows.map((r) => ({ Classe: r.nom, Élèves: r.eleves, 'Emprunts en cours': r.cours })));
  }
  if (has('auteur*') && wList) {
    const rows = all("SELECT auteur, COUNT(*) AS n FROM livres WHERE auteur IS NOT NULL AND auteur != '' GROUP BY auteur ORDER BY auteur");
    return table(`Auteurs (${rows.length})`, rows.slice(0, MAX_ROWS).map((r) => ({ Auteur: r.auteur, Titres: r.n })), moreNote(rows.length));
  }
  if (has('eleve*', 'etudiant*', 'inscrit*') && wList) {
    const rows = all('SELECT e.numero_eleve, e.nom, e.prenom, c.nom AS classe FROM eleves e JOIN classes c ON c.id = e.classe_id WHERE e.actif = 1 ORDER BY e.nom, e.prenom');
    return table(`Élèves (${rows.length})`, rows.slice(0, MAX_ROWS).map((r) => ({ 'N°': r.numero_eleve, Nom: r.nom, Prénom: r.prenom, Classe: r.classe })), moreNote(rows.length));
  }
  if ((has('livre*', 'titre*', 'catalogue', 'ouvrage*')) && wList) {
    const rows = all('SELECT l.titre, l.auteur, SUM(ex.disponible) AS dispo, COUNT(ex.id) AS total FROM livres l LEFT JOIN exemplaires ex ON ex.livre_id = l.id GROUP BY l.id ORDER BY l.titre');
    return table(`Catalogue (${rows.length} titres)`, rows.slice(0, MAX_ROWS).map((r) => ({ Titre: r.titre, Auteur: r.auteur || '—', Dispo: `${r.dispo || 0} / ${r.total}` })), moreNote(rows.length));
  }
  return null;
}

// Questions de statistiques qui doivent passer avant la recherche d'un titre
function generalGuard(has) {
  return has('bilan', 'statistique*', 'stats', 'top', 'classement', 'palmares', 'jamais', 'meilleur*', 'plus actif*', 'plus activ*', 'plus emprunte*');
}

/* ============================== Point d'entrée ============================== */
function answer(query) {
  const qw = words(query);
  const qn = qw.join(' ');
  if (!qn) return text('Question vide', 'Écrivez votre question, par exemple « Qui est en retard ? ».');
  const has = makeHas(qn);

  if (/^(bonjour|salut|bonsoir|hello|coucou|hey)\b/.test(qn) && qw.length <= 3) return text('Bonjour', ['Je suis l\'assistant de la bibliothèque.', 'Posez-moi une question, par exemple « Qui est en retard ? » ou « Bilan ».']);
  if (has('merci*') && qw.length <= 5) return text('Avec plaisir', 'N\'hésitez pas si vous avez d\'autres questions.');
  if (has('aide', 'help', 'exemples', 'que sais tu faire', 'que peux tu faire', 'tu peux faire', 'que fais tu', 'capable*', 'possibilites', 'quoi demander') && !has('comment', 'aide pour')) return helpAnswer();

  if (has('comment', 'procedure*', 'etape*', 'mode d emploi', 'tutoriel', 'explique*', 'aide pour', 'faire pour', 'que se passe', 'calcul*', 'regle*', 'reglement')) {
    const h = howTo(has);
    if (h) return h;
  }
  if (has('duree*', 'tarif*', 'prix', 'plafond', 'limite*', 'maximum', 'jours de pret', 'temps de pret', 'combien de temps', 'nom de l ecole', 'peut emprunter', 'peuvent emprunter', 'parametre*')) {
    return settingsAnswer(has);
  }

  const eleves = all('SELECT e.id, e.numero_eleve, e.nom, e.prenom, e.telephone, e.classe_id, c.nom AS classe FROM eleves e JOIN classes c ON c.id = e.classe_id WHERE e.actif = 1');
  const classes = all('SELECT id, nom FROM classes ORDER BY ordre');
  const livres = all('SELECT l.id, l.titre, l.auteur, GROUP_CONCAT(ex.cote) AS cotes FROM livres l LEFT JOIN exemplaires ex ON ex.livre_id = l.id GROUP BY l.id');

  const mE = findEleves(qn, qw, eleves);
  const cls = findClasses(qn, classes);
  const exclude = new Set();
  if (cls) cls.names.forEach((n) => words(n).forEach((w) => exclude.add(w)));
  const mB = findBooks(qw, exclude, livres);

  if (mE.list.length && !(mE.score < 2 && mB.top >= 1000)) return eleveAnswer(mE.list, has);

  const stats = !mB.list.length || mB.top < 1000 ? generalGuard(has) : false;
  if (mB.list.length && !stats) return bookAnswer(mB.list, has);
  if (cls) return classAnswer(cls, has);

  const g = generalAnswer(has, qw);
  if (g) return g;

  // Dernier recours : recherche libre
  const sig = qw.filter((w) => !STOP.has(w) && (w.length >= 3 || /\d/.test(w)));
  if (sig.length) {
    const hitsE = eleves.filter((e) => sig.some((w) => inWords(w, words(e.nom + ' ' + e.prenom)))).slice(0, 8)
      .map((e) => ({ Type: 'Élève', Nom: `${e.nom} ${e.prenom}`, Détail: `${e.classe} · ${e.numero_eleve}` }));
    const hitsL = livres.filter((l) => sig.some((w) => inWords(w, words(l.titre + ' ' + (l.auteur || ''))))).slice(0, 8)
      .map((l) => ({ Type: 'Livre', Nom: l.titre, Détail: l.auteur || '—' }));
    const hits = [...hitsE, ...hitsL];
    if (hits.length) return table('Résultats proches de votre recherche', hits, 'Reformulez avec le nom complet pour obtenir le détail.');
    if (has('ou', 'trouve*', 'cote*', 'cherche*')) return text('Introuvable', `Aucun livre ni élève ne correspond à « ${sig.join(' ')} ».`);
  }
  return text('Je n\'ai pas compris', ['Reformulez votre question ou tapez « aide » pour voir des exemples.',
    'Exemples : « Qui est en retard ? », « Où est Le Petit Prince ? », « Bilan », « Comment prêter un livre ? »']);
}

function ask(query) {
  try { return answer(query); } catch (e) { return text('Erreur', e.message); }
}

module.exports = { ask };