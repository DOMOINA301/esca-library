const { contextBridge, ipcRenderer } = require('electron');
const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('api', {
  // Paramètres, tableau de bord, alertes
  getParams: call('params:all'),
  setParams: call('params:set'),
  dbStats: call('db:stats'),
  getAlertes: call('alertes:all'),
  // Élèves
  getClasses: call('classes:all'),
  getEleves: call('eleves:all'),
  addEleve: call('eleves:add'),
  deleteEleve: call('eleves:delete'),
  setClasseEleve: call('eleves:setClasse'),
  getEleveFiche: call('eleves:fiche'),
  // Livres & exemplaires
  getLivres: call('livres:all'),
  addLivre: call('livres:add'),
  deleteLivre: call('livres:delete'),
  importLivres: call('livres:import'),
  getExemplaires: call('exemplaires:byLivre'),
  addExemplaire: call('exemplaires:add'),
  updateExemplaire: call('exemplaires:update'),
  deleteExemplaire: call('exemplaires:delete'),
  getExemplairesDisponibles: call('exemplaires:disponibles'),
  getByCote: call('exemplaires:byCote'),
  getPlan: call('exemplaires:plan'),
  // Scan
  scanLookup: call('scan:lookup'),
  // Emprunts
  getEmpruntsEnCours: call('emprunts:enCours'),
  addEmpruntRapide: call('emprunts:rapide'),
  retournerEmprunt: call('emprunts:retour'),
  prolongerEmprunt: call('emprunts:prolonger'),
  getHistory: call('emprunts:history'),
  // Pénalités
  getPenalites: call('penalites:nonPayees'),
  payerPenalite: call('penalites:payer'),
  // PDF, exports, sauvegardes
  pdfRecu: call('pdf:recu'),
  pdfRetards: call('pdf:retards'),
  pdfRapport: call('pdf:rapport'),
  pdfEtiquettes: call('pdf:etiquettes'),
  pdfCartes: call('pdf:cartes'),
  exportCsv: call('export:csv'),
  backup: call('db:backup'),
  backupInfo: call('backup:info'),
  openBackups: call('backup:openFolder'),
  copyText: call('clipboard:write'),
  seedDemo: call('demo:seed'),
  // Assistant
  askIA: call('ia:ask')
});