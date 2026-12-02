-- Store the approved image format used for each print job.
ALTER TABLE "PrintJob" ADD COLUMN "imageFormat" TEXT;
