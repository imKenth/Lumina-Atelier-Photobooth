-- Additive customer and photo metadata for operational management.
-- Existing files, sessions, customers, and print history are preserved.
ALTER TABLE "Customer" ADD COLUMN "address" TEXT;
ALTER TABLE "Customer" ADD COLUMN "archivedAt" DATETIME;
ALTER TABLE "Photo" ADD COLUMN "imageFormat" TEXT;
CREATE INDEX IF NOT EXISTS "Customer_archivedAt_idx" ON "Customer"("archivedAt");
