const { app, dialog, ipcMain: electronIpcMain, nativeImage } = require('electron');
const bcrypt = require('bcryptjs');
const { consumePrintSuccess, hasPrintSuccess } = require('../services/printProof.cjs');
const fs = require('node:fs');
const path = require('node:path');
const {
  backupDatabaseToFile,
  getDatabaseFilePath,
  getPrismaClient,
  initializeDatabase,
  restoreDatabaseFromFile,
  validateDatabaseFile,
} = require('../services/databaseService.cjs');
const {
  backupPhotosToDirectory,
  deleteStoredImage,
  getPhotosRootDir,
  getStorageStats,
  readStoredImageAsDataUrl,
  resolveSafePhotoPath,
  saveEventFooterPhoto,
  saveEditedComposition,
  saveOriginalPhoto,
} = require('../services/storageService.cjs');
const {
  buildReportCsv,
  dateKey,
  getReportData,
  parseDateOnly,
} = require('../services/reportService.cjs');
const {
  copyDirectoryMerge,
  validateBackupFolder,
} = require('../services/backupService.cjs');
const {
  createVerifiedBackup,
  getDatabaseCounts,
  resolveBackupPhotoReferences,
  validateDatabaseFileCopy,
  validateRestorePhotoConflicts,
} = require('../services/backupCoordinator.cjs');
const {
  assertSessionCanAcceptPhotos,
  assertSessionHasCompletePhotos,
  assertSessionCanComplete,
  isInterruptedSession,
  validateInterruptedSessionForResume,
} = require('../services/sessionLifecycle.cjs');

let currentAdminUser = null;
let maintenanceInProgress = null;
const applicationStartedAt = Date.now();

function formatTemplateRow(row) {
  let config = {};
  try {
    config = JSON.parse(row.configuration || '{}');
  } catch {
    config = {};
  }
  return {
    id: row.templateKey,
    dbId: row.id,
    templateKey: row.templateKey,
    name: row.name,
    description: row.description || '',
    layoutType: row.layoutType,
    orientation: row.orientation,
    width: row.width,
    height: row.height,
    shots: row.shots,
    active: row.isActive,
    isActive: row.isActive,
    aspectRatio: config.aspectRatio || `${row.width}:${row.height}`,
    dimensionsLabel: config.dimensionsLabel || `${row.width} × ${row.height} px`,
    accent: config.accent || '#064E3B',
    slots: Array.isArray(config.slots) ? config.slots : [],
    footerArea: config.footerArea || { x: 0.08, y: 0.89, width: 0.84, height: 0.08 },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function registerDatabaseIpc({ isAllowedOrigin }) {
  const nativeIpcMain = electronIpcMain;
  let activeRequests = 0;
  const idleWaiters = [];
  const maintenanceChannels = new Set(['db:backupAll', 'db:backupPhotos', 'db:restoreAll']);
  const ipcMain = {
    handle(channel, listener) {
      return nativeIpcMain.handle(channel, async (event, ...args) => {
        if (maintenanceChannels.has(channel)) return listener(event, ...args);
        activeRequests += 1;
        try {
          return await listener(event, ...args);
        } finally {
          activeRequests -= 1;
          if (activeRequests === 0) {
            for (const resolve of idleWaiters.splice(0)) resolve();
          }
        }
      });
    },
  };

  function waitForActiveRequests() {
    if (activeRequests === 0) return Promise.resolve();
    return new Promise((resolve) => idleWaiters.push(resolve));
  }

  async function beginMaintenance(operation) {
    if (maintenanceInProgress) {
      throw new Error(`Cannot start ${operation}; ${maintenanceInProgress} is already in progress.`);
    }
    maintenanceInProgress = operation;
    await waitForActiveRequests();
  }

  function assertValidSender(event) {
    const senderUrl = event?.senderFrame?.url || '';
    if (!isAllowedOrigin(senderUrl)) {
      throw new Error('Unauthorized IPC sender origin.');
    }
    if (maintenanceInProgress) {
      throw new Error(`Database ${maintenanceInProgress} is in progress. Please retry after it finishes.`);
    }
  }

  function assertAdminAuth() {
    if (!currentAdminUser) {
      throw new Error('Administrator authentication required.');
    }
  }

  function positiveInt(value, label) {
    const number = Number(value);
    if (!Number.isInteger(number) || number <= 0) {
      throw new Error(`${label} is required.`);
    }
    return number;
  }

  function validateEventFooterPhotoPath(value) {
    if (value === undefined || value === null || value === '') return null;
    const storedPath = String(value);
    if (!/^event-footers\/[a-f0-9]{32}\.(?:png|jpg|webp)$/.test(storedPath)) {
      throw new Error('Event footer photo path is invalid.');
    }
    const absolutePath = resolveSafePhotoPath(storedPath);
    if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) {
      throw new Error('Event footer photo file is missing.');
    }
    return storedPath;
  }

  async function requireCustomer(prisma, customerId) {
    if (customerId === undefined || customerId === null || customerId === '') return null;
    const id = positiveInt(customerId, 'Customer ID');
    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) throw new Error('Customer not found.');
    return customer;
  }

  /**
   * A restored database may not contain the administrator that is currently
   * signed in. Refresh the main-process session so authorization cannot outlive
   * the user row it was granted for.
   */
  async function refreshAdminSessionAfterRestore(prisma) {
    if (!currentAdminUser) return { loggedOut: false };
    const user = await prisma.user.findUnique({
      where: { id: currentAdminUser.id },
      select: { id: true, name: true, username: true, role: true },
    });
    if (!user) {
      currentAdminUser = null;
      return { loggedOut: true };
    }

    currentAdminUser = { ...user };
    return { loggedOut: false };
  }

  function validateEventStatus(value) {
    const status = String(value || 'Upcoming');
    if (!['Upcoming', 'Active', 'Completed', 'Archived'].includes(status)) {
      throw new Error(`Unsupported event status: ${status}.`);
    }
    return status;
  }

  function validatePrintStatus(value) {
    const status = String(value || 'Queued');
    if (!['Queued', 'Printing', 'Completed', 'Failed', 'Cancelled'].includes(status)) {
      throw new Error(`Unsupported print status: ${status}.`);
    }
    return status;
  }

  function isUniqueConstraintError(error) {
    return error?.code === 'P2002';
  }

  // ─── Authentication & Admin Security ────────────────────────────────────────

  ipcMain.handle('auth:hasAdmin', async (event) => {
    assertValidSender(event);
    const prisma = getPrismaClient();
    const count = await prisma.user.count();
    return { hasAdmin: count > 0 };
  });

  ipcMain.handle('auth:setupAdmin', async (event, payload) => {
    assertValidSender(event);
    const prisma = getPrismaClient();
    const count = await prisma.user.count();
    if (count > 0) {
      return { success: false, error: 'Administrator account already exists.' };
    }

    const name = String(payload?.name || '').trim();
    const username = String(payload?.username || '').trim().toLowerCase();
    const password = String(payload?.password || '');

    if (name.length < 2) {
      return { success: false, error: 'Name must be at least 2 characters.' };
    }
    if (username.length < 3 || !/^[a-z0-9_.-]+$/.test(username)) {
      return {
        success: false,
        error: 'Username must be at least 3 characters (letters, numbers, _, ., -).',
      };
    }
    if (password.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters.' };
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        name,
        username,
        passwordHash,
        role: 'superadmin',
      },
    });

    currentAdminUser = {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
    };

    return { success: true, user: currentAdminUser };
  });

  ipcMain.handle('auth:login', async (event, payload) => {
    assertValidSender(event);
    const prisma = getPrismaClient();
    const username = String(payload?.username || '').trim().toLowerCase();
    const password = String(payload?.password || '');

    if (!username || !password) {
      return { success: false, error: 'Username and password are required.' };
    }

    const user = await prisma.user.findUnique({ where: { username } });
    if (!user) {
      return { success: false, error: 'Invalid username or password.' };
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return { success: false, error: 'Invalid username or password.' };
    }

    currentAdminUser = {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
    };

    return { success: true, user: currentAdminUser };
  });

  ipcMain.handle('auth:getSession', async (event) => {
    assertValidSender(event);
    return {
      authenticated: Boolean(currentAdminUser),
      user: currentAdminUser,
    };
  });

  ipcMain.handle('auth:logout', async (event) => {
    assertValidSender(event);
    currentAdminUser = null;
    return { success: true };
  });

  ipcMain.handle('auth:changePassword', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();

    const currentPassword = String(payload?.currentPassword || '');
    const newPassword = String(payload?.newPassword || '');
    if (newPassword.length < 6) {
      return { success: false, error: 'New password must be at least 6 characters.' };
    }

    const user = await prisma.user.findUnique({ where: { id: currentAdminUser.id } });
    if (!user) {
      return { success: false, error: 'User not found.' };
    }

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      return { success: false, error: 'Current password is incorrect.' };
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });
    return { success: true };
  });

  ipcMain.handle('auth:listUsers', async (event) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    return prisma.user.findMany({
      select: { id: true, name: true, username: true, role: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
  });

  ipcMain.handle('auth:createUser', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const name = String(payload?.name || '').trim();
    const username = String(payload?.username || '').trim().toLowerCase();
    const password = String(payload?.password || '');
    const role = payload?.role === 'superadmin' ? 'superadmin' : 'admin';

    if (name.length < 2 || username.length < 3 || password.length < 6) {
      return { success: false, error: 'Invalid user details (password min 6 chars).' };
    }

    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) {
      return { success: false, error: 'Username already exists.' };
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await prisma.user.create({
      data: { name, username, passwordHash, role },
      select: { id: true, name: true, username: true, role: true, createdAt: true },
    });
    return { success: true, user: created };
  });

  // ─── Business Settings ──────────────────────────────────────────────────────

  ipcMain.handle('db:getSettings', async (event) => {
    assertValidSender(event);
    await initializeDatabase();
    const prisma = getPrismaClient();
    let settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
    if (!settings) {
      settings = await prisma.businessSettings.create({
        data: { id: 1 },
      });
    }
    return settings;
  });

  ipcMain.handle('db:updateSettings', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();

    const data = {};
    if (typeof payload.businessName === 'string' && payload.businessName.trim()) {
      data.businessName = payload.businessName.trim();
    }
    if (payload.address !== undefined) data.address = payload.address || null;
    if (payload.contactNumber !== undefined) data.contactNumber = payload.contactNumber || null;
    if (typeof payload.currency === 'string') data.currency = payload.currency;
    if (payload.defaultPrinter !== undefined) data.defaultPrinter = payload.defaultPrinter || null;
    if (typeof payload.defaultPaperSize === 'string') {
      data.defaultPaperSize = payload.defaultPaperSize;
    }
    if (typeof payload.eventName === 'string') data.eventName = payload.eventName;
    if (typeof payload.eventType === 'string') data.eventType = payload.eventType;
    if (typeof payload.eventDate === 'string') data.eventDate = payload.eventDate;
    if (typeof payload.eventLocation === 'string') data.eventLocation = payload.eventLocation;

    const updated = await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: data,
      create: { id: 1, ...data },
    });

    return updated;
  });

  // ─── Events ─────────────────────────────────────────────────────────────────

  ipcMain.handle('db:listBoothEvents', async (event) => {
    assertValidSender(event);
    const prisma = getPrismaClient();
    return prisma.event.findMany({
      where: { status: { not: 'Archived' } },
      select: {
        id: true,
        eventName: true,
        eventType: true,
        eventDate: true,
        location: true,
        description: true,
        footerPhotoPath: true,
        status: true,
      },
      orderBy: [{ status: 'asc' }, { eventDate: 'desc' }],
    });
  });

  ipcMain.handle('db:listEvents', async (event) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const events = await prisma.event.findMany({
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true } },
        _count: { select: { sessions: true } },
      },
      orderBy: { eventDate: 'desc' },
    });
    return events;
  });

  ipcMain.handle('db:createEvent', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const eventName = String(payload?.eventName || '').trim().slice(0, 140);
    if (!eventName) throw new Error('Event name is required.');

    const eventDate = payload?.eventDate ? new Date(payload.eventDate) : new Date();
    if (Number.isNaN(eventDate.getTime())) throw new Error('Event date is invalid.');

    const create = async (tx) => {
      let customerId = null;
      if (payload?.newCustomer && typeof payload.newCustomer === 'object') {
        const customerName = String(payload.newCustomer.name || '').trim().slice(0, 140);
        if (!customerName) throw new Error('New customer name is required.');
        const email = payload.newCustomer.email
          ? String(payload.newCustomer.email).trim().toLowerCase().slice(0, 160)
          : null;
        const phone = payload.newCustomer.phone
          ? String(payload.newCustomer.phone).trim().slice(0, 40)
          : null;
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new Error('Customer email is invalid.');
        }
        const duplicateConditions = [];
        if (email) duplicateConditions.push({ email });
        if (phone) duplicateConditions.push({ phone });
        if (duplicateConditions.length) {
          const duplicate = await tx.customer.findFirst({ where: { OR: duplicateConditions } });
          if (duplicate) throw new Error(`Customer contact already belongs to ${duplicate.name}.`);
        }
        const customer = await tx.customer.create({
          data: {
            name: customerName,
            email,
            phone,
            address: payload.newCustomer.address
              ? String(payload.newCustomer.address).trim().slice(0, 300)
              : null,
          },
        });
        customerId = customer.id;
      } else {
        const customer = await requireCustomer(tx, payload?.customerId);
        customerId = customer?.id || null;
      }

      return tx.event.create({
        data: {
          eventName,
          eventType: String(payload?.eventType || 'Wedding').trim().slice(0, 80),
          eventDate,
          location: payload?.location ? String(payload.location).trim().slice(0, 200) : null,
          footerPhotoPath: validateEventFooterPhotoPath(payload?.footerPhotoPath),
          description: payload?.description
            ? String(payload.description).trim().slice(0, 1000)
            : null,
          status: validateEventStatus(payload?.status),
          customerId,
        },
        include: {
          customer: { select: { id: true, name: true, email: true, phone: true } },
          _count: { select: { sessions: true } },
        },
      });
    };
    return prisma.$transaction(create);
  });

  ipcMain.handle('db:updateEvent', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const id = positiveInt(payload?.id, 'Valid event ID');

    const existing = await prisma.event.findUnique({ where: { id } });
    if (!existing) throw new Error('Event not found.');

    let eventDate;
    if (payload.eventDate !== undefined && payload.eventDate !== '') {
      eventDate = new Date(payload.eventDate);
      if (Number.isNaN(eventDate.getTime())) throw new Error('Event date is invalid.');
    }

    let customerId;
    if (payload.customerId !== undefined) {
      if (payload.customerId === null || payload.customerId === '') {
        customerId = null;
      } else {
        const customer = await requireCustomer(prisma, payload.customerId);
        customerId = customer.id;
      }
    }

    return prisma.event.update({
      where: { id },
      data: {
        eventName:
          payload.eventName !== undefined
            ? String(payload.eventName).trim().slice(0, 140) || existing.eventName
            : undefined,
        eventType:
          payload.eventType !== undefined
            ? String(payload.eventType).trim().slice(0, 80)
            : undefined,
        eventDate,
        location:
          payload.location !== undefined
            ? payload.location
              ? String(payload.location).trim().slice(0, 200)
              : null
            : undefined,
        description:
          payload.description !== undefined
            ? payload.description
              ? String(payload.description).trim().slice(0, 1000)
              : null
            : undefined,
        footerPhotoPath:
          payload.footerPhotoPath !== undefined
            ? validateEventFooterPhotoPath(payload.footerPhotoPath)
            : undefined,
        status: payload.status !== undefined ? validateEventStatus(payload.status) : undefined,
        customerId,
      },
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true } },
        _count: { select: { sessions: true } },
      },
    });
  });

  ipcMain.handle('db:deleteEvent', async (event, id) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const eventId = positiveInt(id, 'Valid event ID');
    const existing = await prisma.event.findUnique({
      where: { id: eventId },
      include: { _count: { select: { sessions: true } } },
    });
    if (!existing) return { deleted: false, archived: false };

    // Historical sessions keep their event reference. Deleting the event would
    // silently strip that history, so archive it instead.
    if (existing._count.sessions > 0) {
      await prisma.event.update({
        where: { id: eventId },
        data: { status: 'Archived' },
      });
      return { deleted: false, archived: true };
    }

    await prisma.event.delete({ where: { id: eventId } });
    return { deleted: true, archived: false };
  });

  ipcMain.handle('db:getEventDetails', async (event, id) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const eventId = positiveInt(id, 'Valid event ID');
    const details = await prisma.event.findUnique({
      where: { id: eventId },
      include: {
        customer: true,
        sessions: {
          orderBy: { startedAt: 'desc' },
          include: {
            customer: true,
            template: true,
            photos: true,
            printJobs: true,
          },
        },
        _count: { select: { sessions: true } },
      },
    });
    if (!details) throw new Error('Event not found.');

    const printJobs = details.sessions.flatMap((session) => session.printJobs || []);
    const completedPrints = printJobs.filter((job) => job.status === 'Completed');

    return {
      ...details,
      summary: {
        sessions: details.sessions.length,
        completedSessions: details.sessions.filter((s) => s.sessionStatus === 'Completed').length,
        printJobs: printJobs.length,
        completedPrintJobs: completedPrints.length,
        copiesPrinted: completedPrints.reduce((sum, job) => sum + Number(job.copies || 1), 0),
      },
    };
  });

  // ─── Templates ──────────────────────────────────────────────────────────────

  ipcMain.handle('db:listTemplates', async (event) => {
    assertValidSender(event);
    await initializeDatabase();
    const prisma = getPrismaClient();
    const rows = await prisma.template.findMany({
      orderBy: { id: 'asc' },
    });
    return rows.map(formatTemplateRow);
  });

  ipcMain.handle('db:saveTemplate', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();

    const templateKey = String(payload?.templateKey || payload?.id || `tpl-${Date.now()}`);
    const name = String(payload?.name || '').trim();
    if (!name) throw new Error('Template name is required.');

    const configJson = JSON.stringify({
      aspectRatio: payload.aspectRatio || '2:3',
      dimensionsLabel:
        payload.dimensionsLabel || `${payload.width || 1200} × ${payload.height || 1800} px`,
      accent: payload.accent || '#064E3B',
      slots: Array.isArray(payload.slots) ? payload.slots : [],
      footerArea: payload.footerArea || { x: 0.08, y: 0.89, width: 0.84, height: 0.08 },
    });

    const data = {
      templateKey,
      name,
      description: payload.description || '',
      layoutType: payload.layoutType || '2x2',
      orientation: payload.orientation || 'Portrait',
      width: Number(payload.width) || 1200,
      height: Number(payload.height) || 1800,
      shots: Number(payload.shots) || 1,
      configuration: configJson,
      isActive: payload.active !== undefined ? Boolean(payload.active) : true,
    };

    const existing = await prisma.template.findUnique({ where: { templateKey } });
    const saved = existing
      ? await prisma.template.update({ where: { templateKey }, data })
      : await prisma.template.create({ data });

    return formatTemplateRow(saved);
  });

  ipcMain.handle('db:toggleTemplate', async (event, templateKey) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const existing = await prisma.template.findUnique({ where: { templateKey: String(templateKey) } });
    if (!existing) throw new Error('Template not found.');

    const updated = await prisma.template.update({
      where: { id: existing.id },
      data: { isActive: !existing.isActive },
    });
    return formatTemplateRow(updated);
  });

  ipcMain.handle('db:deleteTemplate', async (event, templateKey) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const existing = await prisma.template.findUnique({
      where: { templateKey: String(templateKey) },
      include: { _count: { select: { sessions: true } } },
    });
    if (!existing) return { deleted: false };
    if (existing._count.sessions > 0) {
      await prisma.template.update({
        where: { id: existing.id },
        data: { isActive: false },
      });
      return { deleted: false, deactivated: true };
    }
    await prisma.template.delete({ where: { id: existing.id } });
    return { deleted: true };
  });

  // ─── Customers ──────────────────────────────────────────────────────────────

  ipcMain.handle('db:listCustomers', async (event, includeArchived = false) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const customers = await prisma.customer.findMany({
      include: {
        _count: { select: { sessions: true, events: true } },
        sessions: {
          take: 1,
          orderBy: { startedAt: 'desc' },
          select: { startedAt: true },
        },
      },
      where: includeArchived ? {} : { archivedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    return customers.map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email || '',
      phone: c.phone || '',
      address: c.address || '',
      notes: c.notes || '',
      archivedAt: c.archivedAt,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      sessionsCount: c._count.sessions,
      eventsCount: c._count.events,
      lastVisit: c.sessions[0]?.startedAt || null,
    }));
  });

  ipcMain.handle('db:createCustomer', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const name = String(payload?.name || '').trim().slice(0, 140);
    if (!name) throw new Error('Customer name is required.');

    const email = payload?.email ? String(payload.email).trim().toLowerCase().slice(0, 160) : null;
    const phone = payload?.phone ? String(payload.phone).trim().slice(0, 40) : null;
    const address = payload?.address ? String(payload.address).trim().slice(0, 300) : null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Customer email is invalid.');
    }

    const duplicateConditions = [];
    if (email) duplicateConditions.push({ email });
    if (phone) duplicateConditions.push({ phone });
    if (duplicateConditions.length > 0) {
      const duplicate = await prisma.customer.findFirst({
        where: { OR: duplicateConditions },
        select: { id: true, name: true },
      });
      if (duplicate) {
        throw new Error(`A customer with this contact already exists (${duplicate.name}).`);
      }
    }

    return prisma.customer.create({
      data: {
        name,
        email,
        phone,
        address,
        notes: payload?.notes ? String(payload.notes).trim().slice(0, 1000) : null,
      },
    });
  });

  ipcMain.handle('db:findOrCreateCustomer', async (event, payload) => {
    assertValidSender(event);
    const prisma = getPrismaClient();
    const name = String(payload?.name || '').trim().slice(0, 140);
    if (!name) throw new Error('Customer name is required.');

    const email = payload?.email ? String(payload.email).trim().toLowerCase().slice(0, 160) : null;
    const phone = payload?.phone ? String(payload.phone).trim().slice(0, 40) : null;
    const address = payload?.address ? String(payload.address).trim().slice(0, 300) : null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Customer email is invalid.');
    }

    const contactConditions = [];
    if (email) contactConditions.push({ email });
    if (phone) contactConditions.push({ phone });
    if (contactConditions.length > 0) {
      const existing = await prisma.customer.findFirst({
        where: { OR: contactConditions },
        orderBy: { createdAt: 'asc' },
      });
      if (existing) return { ...existing, matched: true };
    }

    const created = await prisma.customer.create({
      data: {
        name,
        email,
        phone,
        address,
        notes: payload?.notes ? String(payload.notes).trim().slice(0, 1000) : null,
      },
    });
    return { ...created, matched: false };
  });

  ipcMain.handle('db:updateCustomer', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const id = positiveInt(payload?.id, 'Customer ID');
    const existing = await prisma.customer.findUnique({ where: { id } });
    if (!existing) throw new Error('Customer not found.');

    let email;
    if (payload.email !== undefined) {
      email = payload.email ? String(payload.email).trim().toLowerCase().slice(0, 160) : null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Customer email is invalid.');
      }
    }
    const phone =
      payload.phone !== undefined
        ? payload.phone
          ? String(payload.phone).trim().slice(0, 40)
          : null
        : undefined;
    const address =
      payload.address !== undefined
        ? payload.address
          ? String(payload.address).trim().slice(0, 300)
          : null
        : undefined;

    if (email !== undefined && email !== null) {
      const duplicate = await prisma.customer.findFirst({
        where: { email, id: { not: id } },
        select: { id: true, name: true },
      });
      if (duplicate) throw new Error(`Email is already used by ${duplicate.name}.`);
    }
    if (phone !== undefined && phone !== null) {
      const duplicate = await prisma.customer.findFirst({
        where: { phone, id: { not: id } },
        select: { id: true, name: true },
      });
      if (duplicate) throw new Error(`Phone number is already used by ${duplicate.name}.`);
    }

    return prisma.customer.update({
      where: { id },
      data: {
        name:
          payload.name !== undefined
            ? String(payload.name).trim().slice(0, 140) || existing.name
            : undefined,
        email,
        phone,
        address,
        notes:
          payload.notes !== undefined
            ? payload.notes
              ? String(payload.notes).trim().slice(0, 1000)
              : null
            : undefined,
      },
    });
  });

  ipcMain.handle('db:archiveCustomer', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const id = positiveInt(payload?.id, 'Customer ID');
    const archived = Boolean(payload?.archived);
    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) throw new Error('Customer not found.');
    return prisma.customer.update({
      where: { id },
      data: { archivedAt: archived ? customer.archivedAt || new Date() : null },
    });
  });

  ipcMain.handle('db:getCustomerHistory', async (event, customerId) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const id = positiveInt(customerId, 'Customer ID');
    const customer = await prisma.customer.findUnique({
      where: { id },
      include: {
        events: { orderBy: { eventDate: 'desc' } },
        sessions: {
          include: {
            template: true,
            event: true,
            printJobs: true,
          },
          orderBy: { startedAt: 'desc' },
        },
      },
    });
    if (!customer) throw new Error('Customer not found.');

    const printJobs = customer.sessions.flatMap((session) => session.printJobs || []);
    const completedPrintJobs = printJobs.filter((job) => job.status === 'Completed');

    return {
      ...customer,
      summary: {
        sessions: customer.sessions.length,
        completedSessions: customer.sessions.filter((s) => s.sessionStatus === 'Completed').length,
        printJobs: printJobs.length,
        copiesPrinted: completedPrintJobs.reduce((sum, job) => sum + Number(job.copies || 1), 0),
      },
    };
  });

  // ─── Photo Sessions & Permanent Photo Storage ───────────────────────────────

  ipcMain.handle('db:createSession', async (event, payload) => {
    assertValidSender(event);
    const prisma = getPrismaClient();

    const templateKey = String(payload?.templateKey || 'tpl-2x2');
    let template = await prisma.template.findUnique({ where: { templateKey } });
    if (!template) {
      template = await prisma.template.findFirst({ where: { isActive: true } });
    }
    if (!template) {
      throw new Error('No templates available in database.');
    }

    const customer = await requireCustomer(prisma, payload?.customerId);

    let eventId = payload?.eventId ? Number(payload.eventId) : null;
    if (eventId) {
      const event = await prisma.event.findUnique({
        where: { id: eventId },
        select: { id: true, status: true },
      });
      if (!event) throw new Error('Event not found.');
      if (event.status === 'Archived') throw new Error('Archived events cannot be selected for new sessions.');
    } else {
      const activeEvent = await prisma.event.findFirst({
        where: { status: 'Active' },
        orderBy: { eventDate: 'desc' },
      });
      if (activeEvent) eventId = activeEvent.id;
    }

    let sessionCode = `SES-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const clash = await prisma.photoSession.findUnique({ where: { sessionCode } });
      if (!clash) break;
      sessionCode = `SES-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    }

    const session = await prisma.photoSession.create({
      data: {
        sessionCode,
        templateId: template.id,
        customerId: customer?.id || null,
        eventId,
        sessionStatus: 'Active',
        totalPhotos: 0,
      },
      include: {
        template: true,
        event: true,
        customer: true,
      },
    });

    return session;
  });

  ipcMain.handle('db:saveSessionPhoto', async (event, payload) => {
    assertValidSender(event);
    const prisma = getPrismaClient();
    const sessionId = positiveInt(payload?.sessionId, 'Session ID');
    const photoOrder = Number(payload?.photoOrder ?? 0);
    const dataUrl = payload?.dataUrl;

    if (!Number.isInteger(photoOrder) || photoOrder < 0 || photoOrder > 50) {
      throw new Error('photoOrder must be between 0 and 50.');
    }
    if (!dataUrl) {
      throw new Error('sessionId and dataUrl are required.');
    }

    const session = await prisma.photoSession.findUnique({
      where: { id: sessionId },
      include: { template: { select: { shots: true } } },
    });
    assertSessionCanAcceptPhotos(session);
    if (photoOrder >= session.template.shots) {
      throw new Error(`photoOrder must address one of the template's ${session.template.shots} slots.`);
    }

    const savedFile = saveOriginalPhoto({
      sessionCode: session.sessionCode,
      photoOrder,
      dataUrl,
    });

    let photoRecord;
    let previousOriginalPath = null;
    try {
      const saved = await prisma.$transaction(async (transaction) => {
        const currentSession = await transaction.photoSession.findUnique({ where: { id: sessionId } });
        assertSessionCanAcceptPhotos(currentSession);

        const existing = await transaction.photo.findFirst({
          where: { sessionId, photoOrder },
        });
        let photo;
        if (existing) {
          previousOriginalPath = existing.originalPath;
          photo = await transaction.photo.update({
            where: { id: existing.id },
            data: { originalPath: savedFile.relativePath, imageFormat: savedFile.mimeType },
          });
        } else {
          photo = await transaction.photo.create({
            data: {
              sessionId,
              originalPath: savedFile.relativePath,
              imageFormat: savedFile.mimeType,
              photoOrder,
            },
          });
        }
        const count = await transaction.photo.count({ where: { sessionId } });
        await transaction.photoSession.update({
          where: { id: sessionId },
          data: { totalPhotos: count },
        });
        return { photo, count };
      });
      photoRecord = saved.photo;
    } catch (error) {
      deleteStoredImage(savedFile.relativePath);
      throw error;
    }
    if (previousOriginalPath && previousOriginalPath !== savedFile.relativePath) {
      deleteStoredImage(previousOriginalPath);
    }

    return {
      photo: photoRecord,
      originalPath: savedFile.relativePath,
    };
  });

  ipcMain.handle('db:saveSessionComposition', async (event, payload) => {
    assertValidSender(event);
    const prisma = getPrismaClient();
    const sessionId = positiveInt(payload?.sessionId, 'Session ID');
    const dataUrl = payload?.dataUrl;

    if (!dataUrl) {
      throw new Error('sessionId and dataUrl are required.');
    }

    const session = await prisma.photoSession.findUnique({
      where: { id: sessionId },
      include: { template: true, photos: true },
    });
    assertSessionCanAcceptPhotos(session);
    assertSessionHasCompletePhotos(session.photos, session.template);

    const savedFile = saveEditedComposition({
      sessionCode: session.sessionCode,
      dataUrl,
    });

    try {
      await prisma.photo.updateMany({
        where: { sessionId },
        data: { editedPath: savedFile.relativePath },
      });
    } catch (error) {
      deleteStoredImage(savedFile.relativePath);
      throw error;
    }

    return {
      editedPath: savedFile.relativePath,
    };
  });

  ipcMain.handle('db:completeSession', async (event, sessionId) => {
    assertValidSender(event);
    const prisma = getPrismaClient();
    const id = positiveInt(sessionId, 'Session ID');
    return prisma.$transaction(async (transaction) => {
      const existing = await transaction.photoSession.findUnique({
        where: { id },
        include: { template: true, photos: true },
      });
      if (!existing) throw new Error('Photo session not found.');
      const completedPrintJob = await transaction.printJob.findFirst({
        where: { sessionId: id, status: 'Completed' },
        select: { id: true },
      });
      const completion = assertSessionCanComplete({
        session: existing,
        photos: existing.photos,
        template: existing.template,
        hasCompletedPrintJob: Boolean(completedPrintJob),
      });
      if (completion.alreadyCompleted) return existing;

      return transaction.photoSession.update({
        where: { id },
        data: {
          sessionStatus: 'Completed',
          completedAt: new Date(),
        },
      });
    });
  });

  ipcMain.handle('db:listSessions', async (event, filter = 500) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const options = typeof filter === 'number' ? { limit: filter } : filter || {};
    const take = Math.min(1000, Math.max(1, Number(options.limit) || 500));
    const where = {};
    if (options.status && options.status !== 'all') {
      if (!['Active', 'Completed', 'Abandoned'].includes(options.status)) {
        throw new Error('Unsupported session status.');
      }
      where.sessionStatus = options.status;
    }
    if (options.customerId) where.customerId = positiveInt(options.customerId, 'Customer ID');
    if (options.eventId) where.eventId = positiveInt(options.eventId, 'Event ID');
    if (options.startDate || options.endDate) {
      const start = parseDateOnly(options.startDate, 'start');
      const end = parseDateOnly(options.endDate, 'end');
      if (start && end && start.getTime() > end.getTime()) {
        throw new Error('Start date cannot be after the end date.');
      }
      where.startedAt = {};
      if (start) where.startedAt.gte = start;
      if (end) where.startedAt.lte = end;
    }
    if (options.search && String(options.search).trim()) {
      const search = String(options.search).trim().slice(0, 100);
      where.OR = [
        { sessionCode: { contains: search } },
        { customer: { name: { contains: search } } },
        { event: { eventName: { contains: search } } },
        { template: { name: { contains: search } } },
      ];
    }
    const sessions = await prisma.photoSession.findMany({
      take,
      where,
      orderBy: { startedAt: 'desc' },
      include: {
        template: true,
        customer: true,
        event: true,
        photos: { orderBy: { photoOrder: 'asc' } },
        printJobs: true,
      },
    });
    return sessions.map((session) => ({
      ...session,
      interrupted:
        isInterruptedSession(session) ||
        new Date(session.startedAt).getTime() < applicationStartedAt,
    }));
  });

  ipcMain.handle('db:resumeSession', async (event, sessionId) => {
    assertValidSender(event);
    assertAdminAuth();
    const id = positiveInt(sessionId, 'Session ID');
    const prisma = getPrismaClient();
    const session = await prisma.photoSession.findUnique({
      where: { id },
      include: { template: true, customer: true, event: true, photos: true },
    });
    const recovery = validateInterruptedSessionForResume({
      session,
      applicationStartedAt,
      resolvePhoto(storedPath) {
        const absolutePath = resolveSafePhotoPath(storedPath);
        const realRoot = fs.realpathSync(getPhotosRootDir());
        const realPath = fs.realpathSync(absolutePath);
        const relative = path.relative(realRoot, realPath);
        if (
          !relative ||
          relative === '..' ||
          relative.startsWith(`..${path.sep}`) ||
          path.isAbsolute(relative)
        ) {
          throw new Error('Photo path resolves outside the application photo folder.');
        }
        const buffer = fs.readFileSync(realPath);
        const png = buffer.length >= 8 &&
          buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        const jpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
        const webp = buffer.length >= 12 &&
          buffer.toString('ascii', 0, 4) === 'RIFF' &&
          buffer.toString('ascii', 8, 12) === 'WEBP';
        const mimeType = png ? 'image/png' : jpeg ? 'image/jpeg' : webp ? 'image/webp' : null;
        if (!mimeType) throw new Error('The original photo has an unsupported or corrupted file signature.');
        return { absolutePath: realPath, buffer, mimeType };
      },
      decodePhoto(filePath) {
        const image = nativeImage.createFromPath(filePath);
        if (image.isEmpty()) throw new Error('Electron could not decode the original image.');
        return image.getSize();
      },
    });
    return {
      session: {
        ...recovery.session,
        template: formatTemplateRow(recovery.session.template),
      },
      photos: recovery.photos,
    };
  });

  ipcMain.handle('db:listGallery', async (event) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const photos = await prisma.photo.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        session: {
          include: {
            template: true,
            event: true,
            customer: true,
          },
        },
      },
    });

    return photos.map((p) => {
      const orig = readStoredImageAsDataUrl(p.originalPath);
      const edited = p.editedPath ? readStoredImageAsDataUrl(p.editedPath) : { exists: false, dataUrl: null };
      return {
        id: p.id,
        sessionId: p.sessionId,
        sessionCode: p.session?.sessionCode || '',
        templateName: p.session?.template?.name || 'Template',
        eventName: p.session?.event?.eventName || 'Walk-in Session',
        customerName: p.session?.customer?.name || 'Guest',
        photoOrder: p.photoOrder,
        originalPath: p.originalPath,
        editedPath: p.editedPath,
        originalExists: orig.exists,
        editedExists: edited.exists,
        previewDataUrl: edited.dataUrl || orig.dataUrl,
        originalDataUrl: orig.dataUrl,
        editedDataUrl: edited.dataUrl,
        createdAt: p.createdAt,
      };
    });
  });

  ipcMain.handle('db:deletePhoto', async (event, photoId) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const photo = await prisma.photo.findUnique({ where: { id: Number(photoId) } });
    if (!photo) return { deleted: false };

    deleteStoredImage(photo.originalPath);
    // Only delete editedPath if no other photo rows in the session reference it
    if (photo.editedPath) {
      const others = await prisma.photo.count({
        where: { editedPath: photo.editedPath, id: { not: photo.id } },
      });
      if (others === 0) {
        deleteStoredImage(photo.editedPath);
      }
    }

    await prisma.photo.delete({ where: { id: photo.id } });
    return { deleted: true };
  });

  // Legacy transaction rows are preserved; payment IPC is not registered.

  // ─── Print Jobs ─────────────────────────────────────────────────────────────

  ipcMain.handle('db:listPrintJobs', async (event) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    return prisma.printJob.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        session: {
          include: { template: true, customer: true, event: true },
        },
      },
    });
  });

  ipcMain.handle('db:createPrintJob', async (event, payload) => {
    assertValidSender(event);
    const prisma = getPrismaClient();
    const sessionId = positiveInt(payload?.sessionId, 'Session ID');
    const session = await prisma.photoSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new Error('Photo session not found.');

    const jobCode = String(payload?.jobCode || `PRT-${Date.now().toString().slice(-6)}`);
    if (!/^(?:PRT|TEST)-[A-Za-z0-9_-]{1,64}$/.test(jobCode)) {
      throw new Error('Print job code is invalid.');
    }

    const existing = await prisma.printJob.findUnique({ where: { jobCode } });
    if (existing) return { ...existing, duplicate: true };

    const copies = Number(payload?.copies ?? 1);
    if (!Number.isInteger(copies) || copies < 1 || copies > 10) {
      throw new Error('Copies must be between 1 and 10.');
    }
    const status = validatePrintStatus(payload?.status || 'Queued');
    if (status !== 'Queued' && status !== 'Printing') {
      throw new Error('A print job must start as Queued or Printing.');
    }
    const imageFormat = payload?.imageFormat ? String(payload.imageFormat) : null;
    if (imageFormat && !imageFormat.startsWith('image/')) {
      throw new Error('Print image format must be an image MIME type.');
    }

    try {
      return await prisma.printJob.create({
        data: {
          jobCode,
          sessionId,
          compositionPath: payload?.compositionPath
            ? String(payload.compositionPath).slice(0, 1024)
            : null,
          imageFormat: payload?.imageFormat || null,
          printerName: String(payload?.printerName || 'Default System Printer').slice(0, 200),
          paperSize: String(payload?.paperSize || '4x6').slice(0, 20),
          orientation: String(payload?.orientation || 'Portrait').slice(0, 20),
          copies,
          color: payload?.color !== undefined ? Boolean(payload.color) : true,
          borderless: payload?.borderless !== undefined ? Boolean(payload.borderless) : true,
          status,
          errorMessage: payload?.errorMessage
            ? String(payload.errorMessage).slice(0, 2000)
            : null,
          completedAt:
            status === 'Completed' || status === 'Failed' || status === 'Cancelled'
              ? new Date()
              : null,
        },
        include: {
          session: { include: { template: true, customer: true, event: true } },
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const duplicate = await prisma.printJob.findUnique({ where: { jobCode } });
        if (duplicate) return { ...duplicate, duplicate: true };
      }
      throw error;
    }
  });

  ipcMain.handle('db:updatePrintJob', async (event, payload) => {
    assertValidSender(event);
    const prisma = getPrismaClient();
    const id = positiveInt(payload?.id, 'Print job ID');
    const existing = await prisma.printJob.findUnique({ where: { id } });
    if (!existing) throw new Error('Print job not found.');

    const status = validatePrintStatus(payload?.status || existing.status);
    if (existing.status === 'Completed' && status === 'Completed') return existing;
    if (existing.status === 'Completed' && status !== 'Completed') {
      throw new Error('A completed print job cannot be reopened.');
    }
    if (status === 'Completed' && !hasPrintSuccess(existing.jobCode, existing)) {
      throw new Error('A print job can only be completed after the main process confirms printing.');
    }

    const completedAt =
      status === 'Completed' || status === 'Failed' || status === 'Cancelled'
        ? existing.completedAt || new Date()
        : null;

    const updated = await prisma.printJob.update({
      where: { id },
      data: {
        status,
        errorMessage:
          payload?.errorMessage !== undefined
            ? payload.errorMessage
              ? String(payload.errorMessage).slice(0, 2000)
              : null
            : undefined,
        completedAt,
      },
      include: {
        session: { include: { template: true, customer: true, event: true } },
      },
    });
    if (status === 'Completed') consumePrintSuccess(existing.jobCode, updated);
    return updated;
  });

  ipcMain.handle('db:recordTestPrint', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const jobCode = String(payload?.jobId || '');
    if (!/^TEST-[A-Za-z0-9_-]{1,64}$/.test(jobCode)) {
      throw new Error('Test print job ID is invalid.');
    }
    const status = validatePrintStatus(payload?.status || 'Completed');

    let session = await prisma.photoSession.findUnique({
      where: { sessionCode: 'SES-ADMIN-TEST' },
    });
    if (!session) {
      const template = await prisma.template.findFirst({
        where: { isActive: true },
        orderBy: { id: 'asc' },
      });
      if (!template) throw new Error('No active template is available for the test print record.');
      session = await prisma.photoSession.create({
        data: {
          sessionCode: 'SES-ADMIN-TEST',
          templateId: template.id,
          sessionStatus: 'Completed',
          totalPhotos: 0,
          completedAt: new Date(),
        },
      });
    }

    const existing = await prisma.printJob.findUnique({ where: { jobCode } });
    const data = {
      printerName: String(payload?.printerName || 'Default System Printer').slice(0, 200),
      paperSize: String(payload?.paperSize || '4x6').slice(0, 20),
      orientation: String(payload?.orientation || 'Portrait').slice(0, 20),
      copies: 1,
      status,
      errorMessage: payload?.errorMessage
        ? String(payload.errorMessage).slice(0, 2000)
        : null,
      imageFormat: 'image/png',
      completedAt:
        status === 'Completed' || status === 'Failed' || status === 'Cancelled'
          ? new Date()
          : null,
    };

    if (existing) {
      return prisma.printJob.update({ where: { id: existing.id }, data });
    }

    return prisma.printJob.create({
      data: {
        jobCode,
        sessionId: session.id,
        ...data,
      },
    });
  });

  // ─── Dashboard Metrics & Reports ────────────────────────────────────────────

  ipcMain.handle('db:getDashboardMetrics', async (event, filter = {}) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const start = parseDateOnly(filter?.startDate, 'start');
    const end = parseDateOnly(filter?.endDate, 'end');
    if (start && end && start.getTime() > end.getTime()) {
      throw new Error('Start date cannot be after the end date.');
    }

    const range = {};
    if (start) range.gte = start;
    if (end) range.lte = end;
    const customerWhere = start || end ? { createdAt: range } : {};
    const eventWhere = start || end ? { eventDate: range } : {};
    const sessionWhere = start || end ? { startedAt: range } : {};
    const photoWhere = start || end ? { createdAt: range } : {};
    const printWhere = start || end ? { createdAt: range } : {};

    const [
      totalCustomers,
      totalEvents,
      totalSessions,
      totalPhotos,
      totalPrintJobs,
      completedPrintJobs,
      failedPrintJobs,
      recentCustomers,
      recentEvents,
      recentSessions,
      recentPrintJobs,
    ] = await Promise.all([
      prisma.customer.count({ where: customerWhere }),
      prisma.event.count({ where: eventWhere }),
      prisma.photoSession.count({ where: sessionWhere }),
      prisma.photo.count({ where: photoWhere }),
      prisma.printJob.count({ where: printWhere }),
      prisma.printJob.count({ where: { ...printWhere, status: 'Completed' } }),
      prisma.printJob.count({ where: { ...printWhere, status: 'Failed' } }),
      prisma.customer.findMany({
        take: 6,
        where: customerWhere,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.event.findMany({
        take: 6,
        where: eventWhere,
        orderBy: { eventDate: 'desc' },
        include: { customer: true, _count: { select: { sessions: true } } },
      }),
      prisma.photoSession.findMany({
        take: 6,
        where: sessionWhere,
        orderBy: { startedAt: 'desc' },
        include: { template: true, customer: true, event: true },
      }),
      prisma.printJob.findMany({
        take: 6,
        where: printWhere,
        orderBy: { createdAt: 'desc' },
        include: { session: { include: { customer: true, event: true } } },
      }),
    ]);

    const totalCopiesPrinted = await prisma.printJob.aggregate({
      where: { ...printWhere, status: 'Completed' },
      _sum: { copies: true },
    });

    return {
      totalCustomers,
      totalEvents,
      totalSessions,
      totalPhotos,
      totalPrintJobs,
      completedPrintJobs,
      failedPrintJobs,
      totalCopiesPrinted: totalCopiesPrinted._sum.copies || 0,
      recentCustomers,
      recentEvents,
      recentSessions,
      recentPrintJobs,
    };
  });

  // ─── Detailed Reports & CSV Export ──────────────────────────────────────────

  ipcMain.handle('db:getReports', async (event, filter = {}) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    return getReportData(prisma, filter || {});
  });

  ipcMain.handle('db:exportReportCsv', async (event, filter = {}) => {
    assertValidSender(event);
    assertAdminAuth();
    const prisma = getPrismaClient();
    const report = await getReportData(prisma, filter || {});

    let businessName = 'Lumina Atelier Photobooth';
    const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
    if (settings?.businessName) businessName = settings.businessName;

    const csv = buildReportCsv(report, businessName);
    const stamp = new Date().toISOString().slice(0, 10);
    const result = await dialog.showSaveDialog({
      title: 'Export Business Report CSV',
      defaultPath: path.join(app.getPath('documents'), `lumina-report-${stamp}.csv`),
      filters: [{ name: 'CSV Report', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };

    fs.writeFileSync(result.filePath, csv, 'utf8');
    return {
      success: true,
      path: result.filePath,
      bytes: Buffer.byteLength(csv, 'utf8'),
      rows:
        report.customers.length +
        report.events.length +
        report.sessions.length +
        report.printJobs.length,
    };
  });

  // ─── Storage & Backup / Recovery ────────────────────────────────────────────

  ipcMain.handle('storage:saveEventFooterPhoto', async (event, payload) => {
    assertValidSender(event);
    assertAdminAuth();
    return saveEventFooterPhoto(payload?.dataUrl);
  });

  ipcMain.handle('storage:readImage', async (event, storedPath) => {
    assertValidSender(event);
    return readStoredImageAsDataUrl(storedPath);
  });

  ipcMain.handle('db:getStorageStats', async (event) => {
    assertValidSender(event);
    assertAdminAuth();
    const dbPath = getDatabaseFilePath();
    const dbSizeBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
    const photoStats = getStorageStats();
    return {
      dbPath,
      dbSizeBytes,
      userDataDir: app.getPath('userData'),
      ...photoStats,
    };
  });

  ipcMain.handle('db:backupAll', async (event) => {
    assertValidSender(event);
    assertAdminAuth();
    const result = await dialog.showOpenDialog({
      title: 'Choose a folder for the complete backup',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths?.[0]) return { canceled: true };

    await beginMaintenance('backup');
    try {
      return await createVerifiedBackup({
        parentDirectory: result.filePaths[0],
        prisma: getPrismaClient(),
        photosRoot: getPhotosRootDir(),
        resolveSafePhotoPath,
        backupDatabaseToFile,
        validateDatabaseFile,
      });
    } finally {
      maintenanceInProgress = null;
    }
  });

  ipcMain.handle('db:restoreAll', async (event) => {
    assertValidSender(event);
    assertAdminAuth();
    const result = await dialog.showOpenDialog({
      title: 'Select a complete Lumina backup folder',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths?.[0]) return { canceled: true };

    await beginMaintenance('restore');
    try {
      const backup = validateBackupFolder(result.filePaths[0]);
      const storedPaths = await validateDatabaseFileCopy(
        backup.dbPath,
        validateDatabaseFile
      );
      const relativeReferences = resolveBackupPhotoReferences(
        storedPaths,
        backup.photosDir,
        backup.manifest.photoRoot
      );
      validateRestorePhotoConflicts(relativeReferences, backup.photosDir, getPhotosRootDir());

      const safetyBackup = await createVerifiedBackup({
        parentDirectory: path.join(app.getPath('userData'), 'restore-safety'),
        prefix: 'pre-restore-',
        prisma: getPrismaClient(),
        photosRoot: getPhotosRootDir(),
        resolveSafePhotoPath,
        backupDatabaseToFile,
        validateDatabaseFile,
      });
      const photos = copyDirectoryMerge(backup.photosDir, getPhotosRootDir());
      const database = await restoreDatabaseFromFile(
        backup.dbPath,
        path.join(safetyBackup.path, 'photobooth.db')
      );

      const prisma = getPrismaClient();
      const session = await refreshAdminSessionAfterRestore(prisma);
      const counts = await getDatabaseCounts(prisma);

      return {
        success: true,
        restoredFrom: backup.folder,
        database,
        safetyBackup: safetyBackup.path,
        photos,
        manifest: backup.manifest,
        counts,
        ...session,
        note:
          photos.skipped > 0
            ? 'Existing photo files were preserved; only missing files were restored.'
            : 'All missing photo files were restored.',
      };
    } catch (error) {
      if (/rollback could not be verified/i.test(error.message || '')) {
        maintenanceInProgress = 'recovery required';
        dialog.showErrorBox(
          'Database recovery required',
          `${error.message}\n\nThe application will close to prevent use of an unverified database.`
        );
        setImmediate(() => app.quit());
      }
      throw error;
    } finally {
      if (maintenanceInProgress === 'restore') maintenanceInProgress = null;
    }
  });

  ipcMain.handle('db:backupPhotos', async (event) => {
    assertValidSender(event);
    assertAdminAuth();
    const result = await dialog.showOpenDialog({
      title: 'Select Destination Folder for Photo Storage Backup',
      properties: ['openDirectory', 'createDirectory'],
    });

    if (result.canceled || !result.filePaths?.[0]) {
      return { canceled: true };
    }

    await beginMaintenance('photo backup');
    try {
      return await backupPhotosToDirectory(result.filePaths[0]);
    } finally {
      maintenanceInProgress = null;
    }
  });
}

module.exports = { registerDatabaseIpc };
