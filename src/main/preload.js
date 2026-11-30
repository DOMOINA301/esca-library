const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Paramètres & Stats
  getParams: () => ipcRenderer.invoke('params:all'),
  setParams: (obj) => ipcRenderer.invoke('params:set', obj),
  dbStats: () => ipcRenderer.invoke('db:stats'),

  // Élèves & Classes
  getClasses: () => ipcRenderer.invoke('classes:all'),
  getEleves: (s) => ipcRenderer.invoke('eleves:all', s),
  addEleve: (d) => ipcRenderer.invoke('eleves:add', d),
  setClasseEleve: (d) => ipcRenderer.invoke('eleves:setClasse', d),
  deleteEleve: (id) => ipcRenderer.invoke('eleves:delete', id),
  getEleveHistory: (id) => ipcRenderer.invoke('eleves:history', id),

  // Livres & Exemplaires
  getLivres: (s) => ipcRenderer.invoke('livres:all', s),
  addLivre: (d) => ipcRenderer.invoke('livres:add', d),
  deleteLivre: (id) => ipcRenderer.invoke('livres:delete', id),
  getExemplaires: (id) => ipcRenderer.invoke('exemplaires:byLivre', id),
  addExemplaire: (d) => ipcRenderer.invoke('exemplaires:add', d),
  updateExemplaire: (d) => ipcRenderer.invoke('exemplaires:update', d),
  deleteExemplaire: (id) => ipcRenderer.invoke('exemplaires:delete', id),
  getExemplairesDisponibles: (s) => ipcRenderer.invoke('exemplaires:disponibles', s),
  getByCote: (cote) => ipcRenderer.invoke('exemplaires:byCote', cote),
  getPlan: () => ipcRenderer.invoke('exemplaires:plan'),

  // Emprunts
  getEmpruntsEnCours: (s) => ipcRenderer.invoke('emprunts:enCours', s),
  addEmpruntRapide: (d) => ipcRenderer.invoke('emprunts:rapide', d),
  retournerEmprunt: (d) => ipcRenderer.invoke('emprunts:retour', d),
  prolongerEmprunt: (id) => ipcRenderer.invoke('emprunts:prolonger', id),
  getHistory: (s) => ipcRenderer.invoke('emprunts:history', s),

  // Pénalités
  getPenalites: () => ipcRenderer.invoke('penalites:nonPayees'),
  payerPenalite: (id) => ipcRenderer.invoke('penalites:payer', id),

  // Exports, PDF, Sauvegarde
  pdfRecu: (id) => ipcRenderer.invoke('pdf:recu', id),
  pdfRetards: () => ipcRenderer.invoke('pdf:retards'),
  exportCsv: (type) => ipcRenderer.invoke('export:csv', type),
  importLivres: () => ipcRenderer.invoke('livres:import'),
  backup: () => ipcRenderer.invoke('db:backup'),
  seedDemo: () => ipcRenderer.invoke('demo:seed'),

  // Assistant IA
  askIA: (q) => ipcRenderer.invoke('ia:ask', q)
});