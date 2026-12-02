-- Phase 6: customer/event management, partial payments, print history,
-- reporting indexes, and additive timestamps. This migration is written to
-- preserve every existing row. Existing installations are upgraded by
-- electron/services/phase6Schema.cjs with the same additive changes.

-- ─── Customer ────────────────────────────────────────────────────────────────
ALTER TABLE "Customer" ADD COLUMN "notes" TEXT;
ALTER TABLE "Customer" ADD COLUMN "updatedAt" DATETIME NOT NULL DEFAULT 0;
UPDATE "Customer" SET "updatedAt" = "createdAt";

-- ─── Event customer assignment ───────────────────────────────────────────────
ALTER TABLE "Event" ADD COLUMN "customerId" INTEGER REFERENCES "Customer" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── Transaction payment ledger ──────────────────────────────────────────────
ALTER TABLE "Transaction" ADD COLUMN "transactionCode" TEXT;
ALTER TABLE "Transaction" ADD COLUMN "printJobId" INTEGER REFERENCES "PrintJob" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Transaction" ADD COLUMN "amountPaid" REAL NOT NULL DEFAULT 0;
ALTER TABLE "Transaction" ADD COLUMN "balance" REAL NOT NULL DEFAULT 0;
ALTER TABLE "Transaction" ADD COLUMN "updatedAt" DATETIME NOT NULL DEFAULT 0;

UPDATE "Transaction"
SET
  "transactionCode" = 'TXN-' || printf('%06d', "id"),
  "amountPaid" = CASE WHEN "paymentStatus" = 'Paid' THEN "total" ELSE 0 END,
  "balance" = CASE WHEN "paymentStatus" = 'Paid' THEN 0 ELSE "total" END,
  "updatedAt" = "createdAt";

UPDATE "Transaction"
SET "printJobId" = (
  SELECT "PrintJob"."id"
  FROM "PrintJob"
  WHERE "Transaction"."notes" LIKE '%' || "PrintJob"."jobCode" || '%'
  LIMIT 1
)
WHERE "printJobId" IS NULL AND "notes" IS NOT NULL;

-- ─── Print job completion timestamp ──────────────────────────────────────────
ALTER TABLE "PrintJob" ADD COLUMN "updatedAt" DATETIME NOT NULL DEFAULT 0;
UPDATE "PrintJob" SET "updatedAt" = "createdAt";

-- ─── Business settings creation timestamp ────────────────────────────────────
ALTER TABLE "BusinessSettings" ADD COLUMN "createdAt" DATETIME NOT NULL DEFAULT 0;
UPDATE "BusinessSettings" SET "createdAt" = "updatedAt";

-- ─── Indexes ─────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS "User_role_idx" ON "User"("role");
CREATE INDEX IF NOT EXISTS "Customer_name_idx" ON "Customer"("name");
CREATE INDEX IF NOT EXISTS "Customer_email_idx" ON "Customer"("email");
CREATE INDEX IF NOT EXISTS "Customer_phone_idx" ON "Customer"("phone");
CREATE INDEX IF NOT EXISTS "Customer_createdAt_idx" ON "Customer"("createdAt");
CREATE INDEX IF NOT EXISTS "Event_customerId_idx" ON "Event"("customerId");
CREATE INDEX IF NOT EXISTS "Event_eventDate_idx" ON "Event"("eventDate");
CREATE INDEX IF NOT EXISTS "Event_status_idx" ON "Event"("status");
CREATE INDEX IF NOT EXISTS "Template_isActive_idx" ON "Template"("isActive");
CREATE INDEX IF NOT EXISTS "PhotoSession_customerId_idx" ON "PhotoSession"("customerId");
CREATE INDEX IF NOT EXISTS "PhotoSession_eventId_idx" ON "PhotoSession"("eventId");
CREATE INDEX IF NOT EXISTS "PhotoSession_templateId_idx" ON "PhotoSession"("templateId");
CREATE INDEX IF NOT EXISTS "PhotoSession_sessionStatus_idx" ON "PhotoSession"("sessionStatus");
CREATE INDEX IF NOT EXISTS "PhotoSession_startedAt_idx" ON "PhotoSession"("startedAt");
CREATE INDEX IF NOT EXISTS "Photo_sessionId_idx" ON "Photo"("sessionId");
CREATE INDEX IF NOT EXISTS "Photo_createdAt_idx" ON "Photo"("createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "Photo_sessionId_photoOrder_key" ON "Photo"("sessionId", "photoOrder");
CREATE INDEX IF NOT EXISTS "Transaction_sessionId_idx" ON "Transaction"("sessionId");
CREATE INDEX IF NOT EXISTS "Transaction_customerId_idx" ON "Transaction"("customerId");
CREATE INDEX IF NOT EXISTS "Transaction_paymentStatus_idx" ON "Transaction"("paymentStatus");
CREATE INDEX IF NOT EXISTS "Transaction_createdAt_idx" ON "Transaction"("createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "Transaction_transactionCode_key" ON "Transaction"("transactionCode");
CREATE UNIQUE INDEX IF NOT EXISTS "Transaction_printJobId_key" ON "Transaction"("printJobId");
CREATE INDEX IF NOT EXISTS "PrintJob_sessionId_idx" ON "PrintJob"("sessionId");
CREATE INDEX IF NOT EXISTS "PrintJob_status_idx" ON "PrintJob"("status");
CREATE INDEX IF NOT EXISTS "PrintJob_createdAt_idx" ON "PrintJob"("createdAt");
