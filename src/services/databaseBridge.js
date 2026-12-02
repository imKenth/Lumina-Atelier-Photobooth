/**
 * Renderer-side Database, Auth, Storage, and Backup Bridge
 * Communicates exclusively via secure Electron IPC (window.electronAPI).
 */

function api() {
  if (typeof window !== 'undefined' && window.electronAPI) {
    return window.electronAPI;
  }
  return null;
}

function requireApi(methodName) {
  const bridge = api();
  if (!bridge || typeof bridge[methodName] !== 'function') {
    throw new Error(`Electron IPC method "${methodName}" is unavailable outside desktop runtime.`);
  }
  return bridge[methodName];
}

export const dbBridge = {
  isAvailable: () => Boolean(api()?.dbGetSettings),

  // Auth
  hasAdmin: () => (api()?.authHasAdmin ? api().authHasAdmin() : Promise.resolve({ hasAdmin: true })),
  setupAdmin: (payload) => requireApi('authSetupAdmin')(payload),
  login: (payload) => requireApi('authLogin')(payload),
  getSession: () =>
    api()?.authGetSession ? api().authGetSession() : Promise.resolve({ authenticated: false, user: null }),
  logout: () => (api()?.authLogout ? api().authLogout() : Promise.resolve({ success: true })),
  changePassword: (payload) => requireApi('authChangePassword')(payload),
  listUsers: () => (api()?.authListUsers ? api().authListUsers() : Promise.resolve([])),
  createUser: (payload) => requireApi('authCreateUser')(payload),

  // Business Settings
  getSettings: () => (api()?.dbGetSettings ? api().dbGetSettings() : Promise.resolve(null)),
  updateSettings: (payload) => requireApi('dbUpdateSettings')(payload),

  // Events
  listBoothEvents: () =>
    (api()?.dbListBoothEvents ? api().dbListBoothEvents() : Promise.resolve([])),
  listEvents: () => (api()?.dbListEvents ? api().dbListEvents() : Promise.resolve([])),
  getEventDetails: (id) => requireApi('dbGetEventDetails')(id),
  createEvent: (payload) => requireApi('dbCreateEvent')(payload),
  updateEvent: (payload) => requireApi('dbUpdateEvent')(payload),
  deleteEvent: (id) => requireApi('dbDeleteEvent')(id),

  // Templates
  listTemplates: () => (api()?.dbListTemplates ? api().dbListTemplates() : Promise.resolve([])),
  saveTemplate: (payload) => requireApi('dbSaveTemplate')(payload),
  toggleTemplate: (templateKey) => requireApi('dbToggleTemplate')(templateKey),
  deleteTemplate: (templateKey) => requireApi('dbDeleteTemplate')(templateKey),

  // Customers
  listCustomers: (includeArchived = false) =>
    (api()?.dbListCustomers ? api().dbListCustomers(includeArchived) : Promise.resolve([])),
  createCustomer: (payload) => requireApi('dbCreateCustomer')(payload),
  findOrCreateCustomer: (payload) => requireApi('dbFindOrCreateCustomer')(payload),
  updateCustomer: (payload) => requireApi('dbUpdateCustomer')(payload),
  archiveCustomer: (payload) => requireApi('dbArchiveCustomer')(payload),
  getCustomerHistory: (customerId) => requireApi('dbGetCustomerHistory')(customerId),

  // Sessions & Photos
  createSession: (payload) => requireApi('dbCreateSession')(payload),
  saveSessionPhoto: (payload) => requireApi('dbSaveSessionPhoto')(payload),
  saveSessionComposition: (payload) => requireApi('dbSaveSessionComposition')(payload),
  completeSession: (sessionId) => requireApi('dbCompleteSession')(sessionId),
  listSessions: (filter = 500) =>
    (api()?.dbListSessions ? api().dbListSessions(filter) : Promise.resolve([])),
  resumeSession: (sessionId) => requireApi('dbResumeSession')(sessionId),
  listGallery: () => (api()?.dbListGallery ? api().dbListGallery() : Promise.resolve([])),
  deletePhoto: (photoId) => requireApi('dbDeletePhoto')(photoId),

  // Print Jobs
  listPrintJobs: () => (api()?.dbListPrintJobs ? api().dbListPrintJobs() : Promise.resolve([])),
  createPrintJob: (payload) => requireApi('dbCreatePrintJob')(payload),
  updatePrintJob: (payload) => requireApi('dbUpdatePrintJob')(payload),
  recordTestPrint: (payload) => requireApi('dbRecordTestPrint')(payload),

  // Dashboard & Reports
  getDashboardMetrics: (filter) =>
    api()?.dbGetDashboardMetrics ? api().dbGetDashboardMetrics(filter) : Promise.resolve(null),
  getReports: (filter) => requireApi('dbGetReports')(filter),
  exportReportCsv: (filter) => requireApi('dbExportReportCsv')(filter),

  // Storage & Backup
  readImage: (storedPath) =>
    api()?.storageReadImage ? api().storageReadImage(storedPath) : Promise.resolve({ exists: false, dataUrl: null }),
  saveEventFooterPhoto: (payload) => requireApi('storageSaveEventFooterPhoto')(payload),
  getStorageStats: () => (api()?.dbGetStorageStats ? api().dbGetStorageStats() : Promise.resolve(null)),
  backupAll: () => requireApi('dbBackupAll')(),
  restoreAll: () => requireApi('dbRestoreAll')(),
  backupPhotos: () => requireApi('dbBackupPhotos')(),
};
