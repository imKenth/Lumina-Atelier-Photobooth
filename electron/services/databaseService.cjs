const { app } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const { ensurePhase6Schema } = require('./phase6Schema.cjs');
const { swapDatabaseFileWithRollback } = require('./backupService.cjs');

let prisma = null;
let currentDbPath = null;
let initPromise = null;

const INITIAL_TEMPLATES_SEED = [
  {
    templateKey: 'tpl-2x2',
    name: '2×2 Emerald Grid',
    layoutType: '2x2',
    shots: 4,
    orientation: 'Portrait',
    width: 1200,
    height: 1800,
    isActive: true,
    description: 'Four balanced symmetrical frames with gold crest and custom event header.',
    configuration: JSON.stringify({
      aspectRatio: '2:3',
      dimensionsLabel: '1200 × 1800 px (4×6")',
      accent: '#064E3B',
      slots: [
        { id: 0, x: 0.08, y: 0.12, width: 0.40, height: 0.36 },
        { id: 1, x: 0.52, y: 0.12, width: 0.40, height: 0.36 },
        { id: 2, x: 0.08, y: 0.51, width: 0.40, height: 0.36 },
        { id: 3, x: 0.52, y: 0.51, width: 0.40, height: 0.36 },
      ],
      footerArea: { x: 0.08, y: 0.89, width: 0.84, height: 0.08 },
    }),
  },
  {
    templateKey: 'tpl-strip-3',
    name: '3-Photo Vertical Strip',
    layoutType: 'strip-3-vertical',
    shots: 3,
    orientation: 'Portrait',
    width: 600,
    height: 1800,
    isActive: true,
    description: 'Classic 2×6 photobooth vertical strip with 3 stacked frames.',
    configuration: JSON.stringify({
      aspectRatio: '1:3',
      dimensionsLabel: '600 × 1800 px (2×6")',
      accent: '#059669',
      slots: [
        { id: 0, x: 0.10, y: 0.08, width: 0.80, height: 0.24 },
        { id: 1, x: 0.10, y: 0.35, width: 0.80, height: 0.24 },
        { id: 2, x: 0.10, y: 0.62, width: 0.80, height: 0.24 },
      ],
      footerArea: { x: 0.10, y: 0.88, width: 0.80, height: 0.09 },
    }),
  },
  {
    templateKey: 'tpl-strip-4',
    name: '4-Photo Vertical Strip',
    layoutType: 'strip-4-vertical',
    shots: 4,
    orientation: 'Portrait',
    width: 600,
    height: 1800,
    isActive: true,
    description: 'Signature 4-pose vertical strip for energetic wedding & party sessions.',
    configuration: JSON.stringify({
      aspectRatio: '1:3',
      dimensionsLabel: '600 × 1800 px (2×6")',
      accent: '#C9A227',
      slots: [
        { id: 0, x: 0.10, y: 0.06, width: 0.80, height: 0.19 },
        { id: 1, x: 0.10, y: 0.27, width: 0.80, height: 0.19 },
        { id: 2, x: 0.10, y: 0.48, width: 0.80, height: 0.19 },
        { id: 3, x: 0.10, y: 0.69, width: 0.80, height: 0.19 },
      ],
      footerArea: { x: 0.10, y: 0.90, width: 0.80, height: 0.07 },
    }),
  },
  {
    templateKey: 'tpl-strip-3-horizontal',
    name: '3-Photo Horizontal Strip',
    layoutType: 'strip-3-horizontal',
    shots: 3,
    orientation: 'Landscape',
    width: 1800,
    height: 600,
    isActive: true,
    description: 'Horizontal panorama strip layout with 3 consecutive landscape poses.',
    configuration: JSON.stringify({
      aspectRatio: '3:1',
      dimensionsLabel: '1800 × 600 px (6×2")',
      accent: '#047857',
      slots: [
        { id: 0, x: 0.04, y: 0.10, width: 0.28, height: 0.80 },
        { id: 1, x: 0.36, y: 0.10, width: 0.28, height: 0.80 },
        { id: 2, x: 0.68, y: 0.10, width: 0.28, height: 0.80 },
      ],
      footerArea: { x: 0.04, y: 0.92, width: 0.92, height: 0.06 },
    }),
  },
  {
    templateKey: 'tpl-portrait',
    name: 'Portrait Editorial',
    layoutType: 'portrait-editorial',
    shots: 3,
    orientation: 'Portrait',
    width: 1200,
    height: 1800,
    isActive: true,
    description: 'Prominent hero top frame with two complementary bottom candid shots.',
    configuration: JSON.stringify({
      aspectRatio: '2:3',
      dimensionsLabel: '1200 × 1800 px (4×6")',
      accent: '#065F46',
      slots: [
        { id: 0, x: 0.08, y: 0.09, width: 0.84, height: 0.48 },
        { id: 1, x: 0.08, y: 0.60, width: 0.40, height: 0.27 },
        { id: 2, x: 0.52, y: 0.60, width: 0.40, height: 0.27 },
      ],
      footerArea: { x: 0.08, y: 0.89, width: 0.84, height: 0.08 },
    }),
  },
  {
    templateKey: 'tpl-landscape',
    name: 'Landscape Postcard',
    layoutType: 'landscape-postcard',
    shots: 4,
    orientation: 'Landscape',
    width: 1800,
    height: 1200,
    isActive: true,
    description: 'Wide postcard layout featuring 4 widescreen photos with central gold monogram.',
    configuration: JSON.stringify({
      aspectRatio: '3:2',
      dimensionsLabel: '1800 × 1200 px (6×4")',
      accent: '#064E3B',
      slots: [
        { id: 0, x: 0.06, y: 0.08, width: 0.42, height: 0.38 },
        { id: 1, x: 0.52, y: 0.08, width: 0.42, height: 0.38 },
        { id: 2, x: 0.06, y: 0.50, width: 0.42, height: 0.38 },
        { id: 3, x: 0.52, y: 0.50, width: 0.42, height: 0.38 },
      ],
      footerArea: { x: 0.06, y: 0.90, width: 0.88, height: 0.07 },
    }),
  },
  {
    templateKey: 'tpl-single',
    name: 'Single Hero Portrait',
    layoutType: 'single-photo',
    shots: 1,
    orientation: 'Portrait',
    width: 1200,
    height: 1800,
    isActive: true,
    description: 'High-impact full-bleed single portrait keepsake with gold border.',
    configuration: JSON.stringify({
      aspectRatio: '2:3',
      dimensionsLabel: '1200 × 1800 px (4×6")',
      accent: '#D4AF37',
      slots: [
        { id: 0, x: 0.08, y: 0.08, width: 0.84, height: 0.78 },
      ],
      footerArea: { x: 0.08, y: 0.88, width: 0.84, height: 0.09 },
    }),
  },
];

function getDatabaseFilePath() {
  if (currentDbPath) return currentDbPath;
  const userDataDir = app.getPath('userData');
  const dataDir = path.join(userDataDir, 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  currentDbPath = path.join(dataDir, 'photobooth.db');
  return currentDbPath;
}

function getPrismaClient() {
  if (prisma) return prisma;
  const dbPath = getDatabaseFilePath();
  const dbUrl = `file:${dbPath}`;
  process.env.DATABASE_URL = dbUrl;
  prisma = new PrismaClient({
    datasources: {
      db: { url: dbUrl },
    },
  });
  return prisma;
}

/**
 * Applies Prisma SQLite migrations if the database tables do not yet exist.
 */
async function applyMigrationsIfNeeded(client) {
  console.log('[DB] Checking if migrations are needed...');
  const existing = await client.$queryRawUnsafe(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='BusinessSettings';"
  );
  if (Array.isArray(existing) && existing.length > 0) {
    console.log('[DB] Tables already exist — skipping migrations.');
    return false;
  }

  const migrationsDir = path.join(app.getAppPath(), 'prisma', 'migrations');
  console.log('[DB] Migrations directory:', migrationsDir);
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Prisma migrations folder not found at ${migrationsDir}`);
  }

  const folders = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  console.log('[DB] Found migration folders:', folders);

  for (const folder of folders) {
    const sqlPath = path.join(migrationsDir, folder, 'migration.sql');
    if (!fs.existsSync(sqlPath)) continue;
    const rawSql = fs.readFileSync(sqlPath, 'utf8');
    // Strip single-line SQL comments BEFORE splitting on semicolons
    const cleanedSql = rawSql
      .replace(/^\s*--.*$/gm, '')
      .replace(/CREATE TABLE "/g, 'CREATE TABLE IF NOT EXISTS "')
      .replace(/CREATE UNIQUE INDEX "/g, 'CREATE UNIQUE INDEX IF NOT EXISTS "');

    const statements = cleanedSql
      .split(/;\s*(?:\r?\n|$)/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    console.log(`[DB] Running migration "${folder}" — ${statements.length} statements`);
    for (let i = 0; i < statements.length; i++) {
      const stmt = statements[i];
      console.log(`[DB]   [${i}] ${stmt.slice(0, 60)}...`);
      await client.$executeRawUnsafe(stmt);
    }
  }

  console.log('[DB] All migrations applied successfully.');
  return true;
}

/**
 * Existing installations skip the migration runner, so add printing-specific
 * columns explicitly. This is additive and never removes or rewrites data.
 */
async function ensurePrintJobColumns(client) {
  const columns = await client.$queryRawUnsafe("PRAGMA table_info('PrintJob');");
  const names = Array.isArray(columns) ? columns.map((column) => column.name) : [];
  if (!names.includes('imageFormat')) {
    await client.$executeRawUnsafe('ALTER TABLE "PrintJob" ADD COLUMN "imageFormat" TEXT;');
  }
}

/**
 * Seeds initial singleton BusinessSettings and the 7 default templates if missing.
 */
async function seedInitialData(client) {
  console.log('[DB] Seeding initial data...');
  const settingsCount = await client.businessSettings.count();
  if (settingsCount === 0) {
    console.log('[DB] Creating default BusinessSettings...');
    await client.businessSettings.create({
      data: {
        id: 1,
        businessName: 'Lumina Atelier Photobooth',
        currency: 'PHP',
        defaultPaperSize: '4x6',
        printPricingJson: JSON.stringify({ '4x6': 150, '5x7': 220, A4: 350, Letter: 320 }),
        eventName: 'Lumina Studio Showcase',
        eventType: 'Studio Event',
        eventDate: new Date().toISOString().slice(0, 10),
        eventLocation: 'Main Studio',
      },
    });
  }

  const templateCount = await client.template.count();
  if (templateCount === 0) {
    console.log('[DB] Seeding', INITIAL_TEMPLATES_SEED.length, 'default templates...');
    for (const tpl of INITIAL_TEMPLATES_SEED) {
      await client.template.create({ data: tpl });
    }
  }
}

async function initializeDatabase() {
  if (initPromise) return initPromise;
  console.log('[DB] Initializing database...');
  initPromise = (async () => {
    const client = getPrismaClient();
    console.log('[DB] Database path:', getDatabaseFilePath());
    await client.$connect();
    console.log('[DB] PrismaClient connected.');
    // Enable SQLite WAL mode & foreign keys for reliability
    await client.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
    await client.$executeRawUnsafe('PRAGMA foreign_keys = ON;');
    await applyMigrationsIfNeeded(client);
    await ensurePrintJobColumns(client);
    await ensurePhase6Schema(client);
    await seedInitialData(client);
    console.log('[DB] Database initialization complete!');
    return client;
  })();
  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

async function disconnectDatabase() {
  initPromise = null;
  if (prisma) {
    await prisma.$disconnect();
    prisma = null;
  }
}

/**
 * Creates a clean SQLite backup file using VACUUM INTO (atomic online backup).
 */
async function backupDatabaseToFile(targetPath) {
  const client = getPrismaClient();
  const escaped = targetPath.replace(/'/g, "''");
  if (fs.existsSync(targetPath)) {
    throw new Error('Backup destination already exists. Choose a new destination.');
  }
  await client.$executeRawUnsafe(`VACUUM INTO '${escaped}';`);
  return { success: true, path: targetPath, size: fs.statSync(targetPath).size };
}

async function validateDatabaseFile(sourcePath) {
  if (!fs.existsSync(sourcePath)) {
    throw new Error('Selected backup file does not exist.');
  }
  const fd = fs.openSync(sourcePath, 'r');
  const headerBuf = Buffer.alloc(16);
  try {
    fs.readSync(fd, headerBuf, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (headerBuf.toString('utf8', 0, 15) !== 'SQLite format 3') {
    throw new Error('Invalid SQLite database file.');
  }

  const absolutePath = path.resolve(sourcePath).replace(/\\/g, '/');
  const validator = new PrismaClient({
    datasources: { db: { url: `file:${absolutePath}` } },
  });
  try {
    await validator.$connect();
    const integrity = await validator.$queryRawUnsafe('PRAGMA quick_check;');
    if (!Array.isArray(integrity) || integrity.some((row) => row.quick_check !== 'ok')) {
      throw new Error('Backup database failed SQLite integrity validation.');
    }

    const tables = await validator.$queryRawUnsafe(
      "SELECT name FROM sqlite_master WHERE type='table';"
    );
    const names = new Set(tables.map((row) => row.name));
    const required = [
      'User',
      'Customer',
      'Event',
      'Template',
      'PhotoSession',
      'Photo',
      'Transaction',
      'PrintJob',
      'BusinessSettings',
    ];
    const missing = required.filter((name) => !names.has(name));
    if (missing.length) {
      throw new Error(`Backup is missing required Lumina tables: ${missing.join(', ')}.`);
    }
    const photoRows = await validator.$queryRawUnsafe(
      'SELECT "originalPath", "editedPath" FROM "Photo";'
    );
    const storedPaths = photoRows.flatMap((row) =>
      [row.originalPath, row.editedPath].filter(Boolean)
    );
    const eventColumns = await validator.$queryRawUnsafe('PRAGMA table_info("Event");');
    if (eventColumns.some((column) => column.name === 'footerPhotoPath')) {
      const eventRows = await validator.$queryRawUnsafe(
        'SELECT "footerPhotoPath" FROM "Event" WHERE "footerPhotoPath" IS NOT NULL;'
      );
      storedPaths.push(...eventRows.map((row) => row.footerPhotoPath).filter(Boolean));
    }
    const printJobColumns = await validator.$queryRawUnsafe('PRAGMA table_info("PrintJob");');
    if (printJobColumns.some((column) => column.name === 'compositionPath')) {
      const printJobRows = await validator.$queryRawUnsafe(
        'SELECT "compositionPath" FROM "PrintJob" WHERE "compositionPath" IS NOT NULL;'
      );
      storedPaths.push(...printJobRows.map((row) => row.compositionPath).filter(Boolean));
    }
    return storedPaths;
  } finally {
    await validator.$disconnect();
  }
}

/**
 * Validates and restores a SQLite backup file over the active database.
 */
async function restoreDatabaseFromFile(sourcePath, safetyBackupPath) {
  // Validate only the staged copy. Opening the selected backup in place could
  // create SQLite sidecar files inside the backup folder.
  const dbPath = getDatabaseFilePath();
  if (path.resolve(dbPath).toLowerCase() === path.resolve(sourcePath).toLowerCase()) {
    throw new Error('The active database cannot be selected as its own restore source.');
  }
  if (!safetyBackupPath || !fs.existsSync(safetyBackupPath)) {
    throw new Error('A verified pre-restore safety backup is required.');
  }
  const stagedPath = path.join(
    path.dirname(dbPath),
    `.photobooth-restore-${process.pid}-${crypto.randomBytes(8).toString('hex')}.tmp`
  );
  try {
    fs.copyFileSync(sourcePath, stagedPath, fs.constants.COPYFILE_EXCL);
    await validateDatabaseFile(stagedPath);
    const restored = await swapDatabaseFileWithRollback({
      databasePath: dbPath,
      stagedDatabasePath: stagedPath,
      safetyBackupPath,
      disconnect: disconnectDatabase,
      initialize: initializeDatabase,
      verifyDatabase: validateDatabaseFile,
    });
    return { success: true, restoredFrom: sourcePath, safetyBackupPath: restored.safetyBackupPath };
  } catch (err) {
    try {
      if (fs.existsSync(stagedPath)) fs.unlinkSync(stagedPath);
    } catch {
      // The staged file is uniquely named and is not used as a live database.
    }
    throw err;
  }
}

module.exports = {
  getDatabaseFilePath,
  getPrismaClient,
  initializeDatabase,
  disconnectDatabase,
  backupDatabaseToFile,
  validateDatabaseFile,
  restoreDatabaseFromFile,
};
