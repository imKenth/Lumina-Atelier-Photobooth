const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');

function generateRecoveryPassword() {
  return crypto.randomBytes(24).toString('base64url');
}

async function createRecoveryBackup(prisma, databasePath, date = new Date()) {
  const timestamp = date.toISOString().replace(/[:.]/g, '-');
  const suffix = crypto.randomBytes(4).toString('hex');
  const backupPath = path.join(
    path.dirname(databasePath),
    `photobooth-recovery-${timestamp}-${suffix}.db`
  );
  const escapedPath = backupPath.replace(/'/g, "''");

  await prisma.$executeRawUnsafe(`VACUUM INTO '${escapedPath}';`);
  const stats = fs.statSync(backupPath);
  if (!stats.isFile() || stats.size === 0) {
    throw new Error('Recovery backup was not created successfully.');
  }
  return { path: backupPath, size: stats.size };
}

async function listAdminAccounts(prisma) {
  return prisma.user.findMany({
    select: { id: true, username: true, name: true, role: true },
    orderBy: { id: 'asc' },
  });
}

async function resetAdminPassword(prisma, userId, password) {
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new Error('A valid administrator account must be selected.');
  }
  if (typeof password !== 'string' || password.length < 20) {
    throw new Error('Recovery password must contain at least 20 characters.');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  return prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
    select: { id: true, username: true, name: true, role: true },
  });
}

module.exports = {
  createRecoveryBackup,
  generateRecoveryPassword,
  listAdminAccounts,
  resetAdminPassword,
};
