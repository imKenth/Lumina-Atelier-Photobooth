const { contextBridge, ipcRenderer } = require('electron');

const VALID_CHANNELS = Object.freeze({
  GET_SYSTEM_INFO: 'app:getSystemInfo',
  GET_FULLSCREEN: 'window:getFullscreen',
  SET_FULLSCREEN: 'window:setFullscreen',
  TOGGLE_FULLSCREEN: 'window:toggleFullscreen',
  FULLSCREEN_CHANGED: 'window:fullscreen-changed',
  GET_PRINTERS: 'printer:getPrinters',
  PRINT_IMAGE: 'printer:printImage',
});

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,

  getSystemInfo: () => ipcRenderer.invoke(VALID_CHANNELS.GET_SYSTEM_INFO),

  getFullscreen: () => ipcRenderer.invoke(VALID_CHANNELS.GET_FULLSCREEN),

  setFullscreen: (flag) => {
    if (typeof flag !== 'boolean') {
      return Promise.reject(new TypeError('Fullscreen flag must be a boolean.'));
    }
    return ipcRenderer.invoke(VALID_CHANNELS.SET_FULLSCREEN, flag);
  },

  toggleFullscreen: () => ipcRenderer.invoke(VALID_CHANNELS.TOGGLE_FULLSCREEN),

  onFullscreenChange: (callback) => {
    if (typeof callback !== 'function') {
      return () => {};
    }
    const listener = (_event, isFullScreen) => {
      callback(Boolean(isFullScreen));
    };
    ipcRenderer.on(VALID_CHANNELS.FULLSCREEN_CHANGED, listener);
    return () => {
      ipcRenderer.removeListener(VALID_CHANNELS.FULLSCREEN_CHANGED, listener);
    };
  },

  // Secure Printer APIs
  getPrinters: () => ipcRenderer.invoke(VALID_CHANNELS.GET_PRINTERS),

  printImage: (payload) => {
    if (!payload || typeof payload !== 'object') {
      return Promise.reject(new TypeError('Print payload must be an object.'));
    }
    if (
      typeof payload.jobId !== 'string' ||
      !/^(?:PRT|TEST)-[A-Za-z0-9_-]{1,64}$/.test(payload.jobId)
    ) {
      return Promise.reject(new TypeError('Print payload has an invalid job ID.'));
    }
    const hasPath = typeof payload.imagePath === 'string' && payload.imagePath.trim().length > 0;
    const hasDataUrl =
      typeof payload.imageDataUrl === 'string' && payload.imageDataUrl.trim().length > 0;
    if (!hasPath && !hasDataUrl) {
      return Promise.reject(new TypeError('Print payload must include an approved image.'));
    }
    if (hasDataUrl && !payload.imageDataUrl.startsWith('data:image/png;base64,')) {
      return Promise.reject(new TypeError('Only PNG print images are supported.'));
    }
    if (
      payload.copies !== undefined &&
      (!Number.isInteger(payload.copies) || payload.copies < 1 || payload.copies > 10)
    ) {
      return Promise.reject(new TypeError('Copies must be between 1 and 10.'));
    }
    return ipcRenderer.invoke(VALID_CHANNELS.PRINT_IMAGE, payload);
  },

  // Auth & Security APIs
  authHasAdmin: () => ipcRenderer.invoke('auth:hasAdmin'),
  authSetupAdmin: (payload) => ipcRenderer.invoke('auth:setupAdmin', payload),
  authLogin: (payload) => ipcRenderer.invoke('auth:login', payload),
  authGetSession: () => ipcRenderer.invoke('auth:getSession'),
  authLogout: () => ipcRenderer.invoke('auth:logout'),
  authChangePassword: (payload) => ipcRenderer.invoke('auth:changePassword', payload),
  authListUsers: () => ipcRenderer.invoke('auth:listUsers'),
  authCreateUser: (payload) => ipcRenderer.invoke('auth:createUser', payload),

  // Business Settings APIs
  dbGetSettings: () => ipcRenderer.invoke('db:getSettings'),
  dbUpdateSettings: (payload) => ipcRenderer.invoke('db:updateSettings', payload),

  // Events APIs
  dbListBoothEvents: () => ipcRenderer.invoke('db:listBoothEvents'),
  dbListEvents: () => ipcRenderer.invoke('db:listEvents'),
  dbGetEventDetails: (id) => ipcRenderer.invoke('db:getEventDetails', id),
  dbCreateEvent: (payload) => ipcRenderer.invoke('db:createEvent', payload),
  dbUpdateEvent: (payload) => ipcRenderer.invoke('db:updateEvent', payload),
  dbDeleteEvent: (id) => ipcRenderer.invoke('db:deleteEvent', id),

  // Templates APIs
  dbListTemplates: () => ipcRenderer.invoke('db:listTemplates'),
  dbSaveTemplate: (payload) => ipcRenderer.invoke('db:saveTemplate', payload),
  dbToggleTemplate: (templateKey) => ipcRenderer.invoke('db:toggleTemplate', templateKey),
  dbDeleteTemplate: (templateKey) => ipcRenderer.invoke('db:deleteTemplate', templateKey),

  // Customers APIs
  dbListCustomers: (includeArchived) => ipcRenderer.invoke('db:listCustomers', includeArchived),
  dbCreateCustomer: (payload) => ipcRenderer.invoke('db:createCustomer', payload),
  dbFindOrCreateCustomer: (payload) => ipcRenderer.invoke('db:findOrCreateCustomer', payload),
  dbUpdateCustomer: (payload) => ipcRenderer.invoke('db:updateCustomer', payload),
  dbArchiveCustomer: (payload) => ipcRenderer.invoke('db:archiveCustomer', payload),
  dbGetCustomerHistory: (customerId) => ipcRenderer.invoke('db:getCustomerHistory', customerId),

  // Sessions & Photos APIs
  dbCreateSession: (payload) => ipcRenderer.invoke('db:createSession', payload),
  dbSaveSessionPhoto: (payload) => ipcRenderer.invoke('db:saveSessionPhoto', payload),
  dbSaveSessionComposition: (payload) => ipcRenderer.invoke('db:saveSessionComposition', payload),
  dbCompleteSession: (sessionId) => ipcRenderer.invoke('db:completeSession', sessionId),
  dbListSessions: (limit) => ipcRenderer.invoke('db:listSessions', limit),
  dbResumeSession: (sessionId) => ipcRenderer.invoke('db:resumeSession', sessionId),
  dbListGallery: () => ipcRenderer.invoke('db:listGallery'),
  dbDeletePhoto: (photoId) => ipcRenderer.invoke('db:deletePhoto', photoId),

  // Print Jobs APIs
  dbListPrintJobs: () => ipcRenderer.invoke('db:listPrintJobs'),
  dbCreatePrintJob: (payload) => ipcRenderer.invoke('db:createPrintJob', payload),
  dbUpdatePrintJob: (payload) => ipcRenderer.invoke('db:updatePrintJob', payload),
  dbRecordTestPrint: (payload) => ipcRenderer.invoke('db:recordTestPrint', payload),

  // Dashboard & Reports
  dbGetDashboardMetrics: (filter) => ipcRenderer.invoke('db:getDashboardMetrics', filter),
  dbGetReports: (filter) => ipcRenderer.invoke('db:getReports', filter),
  dbExportReportCsv: (filter) => ipcRenderer.invoke('db:exportReportCsv', filter),

  // Storage & Backup
  storageReadImage: (storedPath) => ipcRenderer.invoke('storage:readImage', storedPath),
  storageSaveEventFooterPhoto: (payload) =>
    ipcRenderer.invoke('storage:saveEventFooterPhoto', payload),
  dbGetStorageStats: () => ipcRenderer.invoke('db:getStorageStats'),
  dbBackupAll: () => ipcRenderer.invoke('db:backupAll'),
  dbRestoreAll: () => ipcRenderer.invoke('db:restoreAll'),
  dbBackupPhotos: () => ipcRenderer.invoke('db:backupPhotos'),
});
