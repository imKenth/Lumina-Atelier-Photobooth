import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const bcrypt = require('bcryptjs');
const {
  createRecoveryBackup,
  generateRecoveryPassword,
  listAdminAccounts,
  resetAdminPassword,
} = require('../electron/services/adminRecovery.cjs');

test('recovery passwords are random, URL-safe, and sufficiently long', () => {
  const first = generateRecoveryPassword();
  const second = generateRecoveryPassword();
  assert.match(first, /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(first, second);
});

test('administrator recovery creates a SQLite backup before updating only the password hash', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-admin-recovery-'));
  const databasePath = path.join(directory, 'photobooth.db');
  const writes = [];
  const user = { id: 7, username: 'admin', name: 'Studio Admin', role: 'superadmin' };
  const prisma = {
    $executeRawUnsafe: async (sql) => {
      const match = /^VACUUM INTO '((?:[^']|'')+)'/.exec(sql);
      assert.ok(match, 'Expected recovery to use SQLite VACUUM INTO.');
      const backupPath = match[1].replace(/''/g, "'");
      fs.copyFileSync(databasePath, backupPath);
      return 0;
    },
    user: {
      findMany: async (query) => {
        assert.deepEqual(query.orderBy, { id: 'asc' });
        return [user];
      },
      update: async (query) => {
        writes.push(query);
        return user;
      },
    },
  };

  try {
    fs.writeFileSync(databasePath, 'test database contents');
    assert.deepEqual(await listAdminAccounts(prisma), [user]);
    const backup = await createRecoveryBackup(prisma, databasePath, new Date('2026-12-02T00:00:00Z'));
    assert.equal(fs.readFileSync(backup.path, 'utf8'), 'test database contents');

    const password = generateRecoveryPassword();
    const updated = await resetAdminPassword(prisma, user.id, password);
    assert.deepEqual(updated, user);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].where.id, user.id);
    assert.deepEqual(Object.keys(writes[0].data), ['passwordHash']);
    assert.equal(await bcrypt.compare(password, writes[0].data.passwordHash), true);
    assert.equal(fs.readFileSync(databasePath, 'utf8'), 'test database contents');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('administrator recovery rejects invalid account IDs and weak passwords', async () => {
  const prisma = { user: { update: async () => assert.fail('Must not update an account.') } };
  await assert.rejects(resetAdminPassword(prisma, 0, generateRecoveryPassword()), /valid administrator/);
  await assert.rejects(resetAdminPassword(prisma, 1, 'short'), /at least 20 characters/);
});
