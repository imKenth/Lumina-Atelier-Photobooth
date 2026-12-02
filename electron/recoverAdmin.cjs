const { app, clipboard, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const packageName = require('../package.json').name;
const { PrismaClient } = require('@prisma/client');
const {
  createRecoveryBackup,
  generateRecoveryPassword,
  listAdminAccounts,
  resetAdminPassword,
} = require('./services/adminRecovery.cjs');

app.setName(packageName);
app.setPath('userData', path.join(app.getPath('appData'), packageName));

function selectDatabasePath() {
  const args = process.argv.slice(2);
  const pathFlag = args.indexOf('--database');
  if (pathFlag !== -1) {
    const suppliedPath = args[pathFlag + 1];
    if (!suppliedPath) {
      throw new Error('Provide a database file path after --database.');
    }
    return path.resolve(suppliedPath);
  }
  return path.join(app.getPath('userData'), 'data', 'photobooth.db');
}

async function runRecovery() {
  if (!app.requestSingleInstanceLock()) {
    throw new Error('Close Lumina Atelier Photobooth before running account recovery.');
  }

  await app.whenReady();
  const databasePath = selectDatabasePath();
  if (!fs.existsSync(databasePath) || !fs.statSync(databasePath).isFile()) {
    throw new Error(`No existing Lumina database was found at:\n${databasePath}`);
  }

  process.env.DATABASE_URL = `file:${databasePath}`;
  const prisma = new PrismaClient({
    datasources: { db: { url: process.env.DATABASE_URL } },
  });

  try {
    await prisma.$connect();
    const accounts = await listAdminAccounts(prisma);
    if (accounts.length === 0) {
      throw new Error('No administrator accounts were found. No database changes were made.');
    }

    const accountDialog = await dialog.showMessageBox({
      type: 'question',
      title: 'Lumina admin account recovery',
      message: 'Select the administrator account to recover.',
      detail: `Database:\n${databasePath}\n\nNo account or business data will be deleted.`,
      buttons: [...accounts.map((account) => account.username), 'Cancel'],
      cancelId: accounts.length,
      noLink: true,
    });
    if (accountDialog.response >= accounts.length) return;
    const account = accounts[accountDialog.response];

    const confirmation = await dialog.showMessageBox({
      type: 'warning',
      title: 'Confirm password reset',
      message: `Reset the password for "${account.username}"?`,
      detail:
        'A timestamped database safety backup will be created before the password changes. This only resets the selected administrator password.',
      buttons: ['Cancel', 'Reset password'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (confirmation.response !== 1) return;

    const backup = await createRecoveryBackup(prisma, databasePath);
    const password = generateRecoveryPassword();
    await resetAdminPassword(prisma, account.id, password);

    clipboard.writeText(password);
    await dialog.showMessageBox({
      type: 'info',
      title: 'Admin password reset',
      message: `Password reset for ${account.username}.`,
      detail: `A temporary password has been copied to your clipboard.\n\nPaste it into the login form, then change it in Settings.\n\nRecovery backup:\n${backup.path}`,
      buttons: ['OK'],
      noLink: true,
    });
  } finally {
    await prisma.$disconnect();
  }
}

runRecovery()
  .catch((error) => {
    console.error('Account recovery failed:', error.message);
    if (app.isReady()) {
      dialog.showErrorBox('Account recovery failed', error.message);
    }
    process.exitCode = 1;
  })
  .finally(() => app.quit());
