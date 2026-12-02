const PHASE6_COLUMNS = Object.freeze([
  ['Customer', 'address', 'TEXT'],
  ['Customer', 'archivedAt', 'DATETIME'],
  ['Customer', 'notes', 'TEXT'],
  ['Customer', 'updatedAt', 'DATETIME NOT NULL DEFAULT 0'],
  [
    'Event',
    'customerId',
    'INTEGER REFERENCES "Customer" ("id") ON DELETE SET NULL ON UPDATE CASCADE',
  ],
  ['Event', 'footerPhotoPath', 'TEXT'],
  ['Transaction', 'transactionCode', 'TEXT'],
  [
    'Transaction',
    'printJobId',
    'INTEGER REFERENCES "PrintJob" ("id") ON DELETE SET NULL ON UPDATE CASCADE',
  ],
  ['Transaction', 'amountPaid', 'REAL NOT NULL DEFAULT 0'],
  ['Transaction', 'balance', 'REAL NOT NULL DEFAULT 0'],
  ['Transaction', 'updatedAt', 'DATETIME NOT NULL DEFAULT 0'],
  ['PrintJob', 'updatedAt', 'DATETIME NOT NULL DEFAULT 0'],
  ['BusinessSettings', 'createdAt', 'DATETIME NOT NULL DEFAULT 0'],
  ['Photo', 'imageFormat', 'TEXT'],
]);

const PHASE6_INDEXES = Object.freeze([
  ['User_role_idx', 'User', '"role"'],
  ['Customer_name_idx', 'Customer', '"name"'],
  ['Customer_email_idx', 'Customer', '"email"'],
  ['Customer_phone_idx', 'Customer', '"phone"'],
  ['Customer_createdAt_idx', 'Customer', '"createdAt"'],
  ['Customer_archivedAt_idx', 'Customer', '"archivedAt"'],
  ['Event_customerId_idx', 'Event', '"customerId"'],
  ['Event_eventDate_idx', 'Event', '"eventDate"'],
  ['Event_status_idx', 'Event', '"status"'],
  ['Template_isActive_idx', 'Template', '"isActive"'],
  ['PhotoSession_customerId_idx', 'PhotoSession', '"customerId"'],
  ['PhotoSession_eventId_idx', 'PhotoSession', '"eventId"'],
  ['PhotoSession_templateId_idx', 'PhotoSession', '"templateId"'],
  ['PhotoSession_sessionStatus_idx', 'PhotoSession', '"sessionStatus"'],
  ['PhotoSession_startedAt_idx', 'PhotoSession', '"startedAt"'],
  ['Photo_sessionId_idx', 'Photo', '"sessionId"'],
  ['Photo_createdAt_idx', 'Photo', '"createdAt"'],
  ['Transaction_sessionId_idx', 'Transaction', '"sessionId"'],
  ['Transaction_customerId_idx', 'Transaction', '"customerId"'],
  ['Transaction_paymentStatus_idx', 'Transaction', '"paymentStatus"'],
  ['Transaction_createdAt_idx', 'Transaction', '"createdAt"'],
  ['PrintJob_sessionId_idx', 'PrintJob', '"sessionId"'],
  ['PrintJob_status_idx', 'PrintJob', '"status"'],
  ['PrintJob_createdAt_idx', 'PrintJob', '"createdAt"'],
]);

async function getColumnNames(client, table) {
  const rows = await client.$queryRawUnsafe(`PRAGMA table_info("${table}");`);
  return new Set(Array.isArray(rows) ? rows.map((row) => row.name) : []);
}

async function tableExists(client, table) {
  const rows = await client.$queryRawUnsafe(
    "SELECT name FROM sqlite_master WHERE type='table' AND name=?;",
    table
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function countDuplicates(client, sql) {
  const rows = await client.$queryRawUnsafe(sql);
  const first = Array.isArray(rows) ? rows[0] : null;
  return first ? Number(first.total ?? first.n ?? 0) : 0;
}

/**
 * Additive Phase 6 upgrade for existing installations.
 *
 * `applyMigrationsIfNeeded` intentionally skips migrations once the base tables
 * exist, so production upgrades must be applied column-by-column. Nothing here
 * drops a table, deletes a row, or rewrites photo files.
 */
async function ensurePhase6Schema(client) {
  const applied = [];
  const skipped = [];
  const addedColumns = new Set();

  for (const [table, column, definition] of PHASE6_COLUMNS) {
    // eslint-disable-next-line no-await-in-loop
    if (!(await tableExists(client, table))) {
      skipped.push(`${table}.${column} (missing table)`);
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    const columns = await getColumnNames(client, table);
    if (columns.has(column)) continue;

    // eslint-disable-next-line no-await-in-loop
    await client.$executeRawUnsafe(
      `ALTER TABLE "${table}" ADD COLUMN "${column}" ${definition};`
    );
    addedColumns.add(`${table}.${column}`);
    applied.push(`${table}.${column}`);
  }

  // Backfill only the columns that were just introduced. Existing values are
  // never overwritten on subsequent launches.
  if (addedColumns.has('Transaction.transactionCode')) {
    await client.$executeRawUnsafe(
      `UPDATE "Transaction"
       SET "transactionCode" = 'TXN-' || printf('%06d', "id")
       WHERE "transactionCode" IS NULL OR "transactionCode" = '';`
    );
  }
  if (addedColumns.has('Transaction.amountPaid')) {
    await client.$executeRawUnsafe(
      `UPDATE "Transaction"
       SET "amountPaid" = CASE WHEN "paymentStatus" = 'Paid' THEN "total" ELSE 0 END
       WHERE "amountPaid" = 0;`
    );
  }
  if (addedColumns.has('Transaction.balance')) {
    await client.$executeRawUnsafe(
      `UPDATE "Transaction"
       SET "balance" = CASE WHEN "paymentStatus" = 'Paid' THEN 0 ELSE "total" END
       WHERE "balance" = 0;`
    );
  }
  if (addedColumns.has('Transaction.printJobId')) {
    await client.$executeRawUnsafe(
      `UPDATE "Transaction"
       SET "printJobId" = (
         SELECT "PrintJob"."id"
         FROM "PrintJob"
         WHERE "Transaction"."notes" LIKE '%' || "PrintJob"."jobCode" || '%'
         LIMIT 1
       )
       WHERE "printJobId" IS NULL AND "notes" IS NOT NULL;`
    );
  }
  if (addedColumns.has('Transaction.updatedAt')) {
    await client.$executeRawUnsafe(
      `UPDATE "Transaction" SET "updatedAt" = "createdAt" WHERE "updatedAt" = 0;`
    );
  }
  if (addedColumns.has('Customer.updatedAt')) {
    await client.$executeRawUnsafe(
      `UPDATE "Customer" SET "updatedAt" = "createdAt" WHERE "updatedAt" = 0;`
    );
  }
  if (addedColumns.has('PrintJob.updatedAt')) {
    await client.$executeRawUnsafe(
      `UPDATE "PrintJob" SET "updatedAt" = "createdAt" WHERE "updatedAt" = 0;`
    );
  }
  if (addedColumns.has('BusinessSettings.createdAt')) {
    await client.$executeRawUnsafe(
      `UPDATE "BusinessSettings" SET "createdAt" = "updatedAt" WHERE "createdAt" = 0;`
    );
  }

  for (const [indexName, table, columns] of PHASE6_INDEXES) {
    // eslint-disable-next-line no-await-in-loop
    const exists = await tableExists(client, table);
    if (!exists) continue;
    // eslint-disable-next-line no-await-in-loop
    await client.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "${indexName}" ON "${table}"(${columns});`
    );
  }

  const photoDuplicates = await countDuplicates(
    client,
    `SELECT COUNT(*) AS total FROM (
       SELECT "sessionId", "photoOrder"
       FROM "Photo"
       GROUP BY "sessionId", "photoOrder"
       HAVING COUNT(*) > 1
     );`
  );
  if (photoDuplicates === 0) {
    await client.$executeRawUnsafe(
      'CREATE UNIQUE INDEX IF NOT EXISTS "Photo_sessionId_photoOrder_key" ON "Photo"("sessionId", "photoOrder");'
    );
  } else {
    skipped.push(`Photo unique index (${photoDuplicates} duplicate slot group(s))`);
  }

  const codeDuplicates = await countDuplicates(
    client,
    `SELECT COUNT(*) AS total FROM (
       SELECT "transactionCode"
       FROM "Transaction"
       WHERE "transactionCode" IS NOT NULL
       GROUP BY "transactionCode"
       HAVING COUNT(*) > 1
     );`
  );
  if (codeDuplicates === 0) {
    await client.$executeRawUnsafe(
      'CREATE UNIQUE INDEX IF NOT EXISTS "Transaction_transactionCode_key" ON "Transaction"("transactionCode");'
    );
  } else {
    skipped.push(`Transaction code unique index (${codeDuplicates} duplicate group(s))`);
  }

  const printLinkDuplicates = await countDuplicates(
    client,
    `SELECT COUNT(*) AS total FROM (
       SELECT "printJobId"
       FROM "Transaction"
       WHERE "printJobId" IS NOT NULL
       GROUP BY "printJobId"
       HAVING COUNT(*) > 1
     );`
  );
  if (printLinkDuplicates === 0) {
    await client.$executeRawUnsafe(
      'CREATE UNIQUE INDEX IF NOT EXISTS "Transaction_printJobId_key" ON "Transaction"("printJobId");'
    );
  } else {
    skipped.push(`Transaction print link unique index (${printLinkDuplicates} duplicate group(s))`);
  }

  if (applied.length > 0) {
    console.log(`[DB] Phase 6 schema upgraded: ${applied.join(', ')}`);
  }
  if (skipped.length > 0) {
    console.warn(`[DB] Phase 6 schema skipped: ${skipped.join(', ')}`);
  }
  return { applied, skipped };
}

module.exports = {
  PHASE6_COLUMNS,
  PHASE6_INDEXES,
  ensurePhase6Schema,
};
