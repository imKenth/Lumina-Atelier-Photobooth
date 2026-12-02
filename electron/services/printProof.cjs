const PRINT_PROOF_TTL_MS = 60 * 1000;
const MAX_PRINT_PROOFS = 1000;
const successfulPrints = new Map();

function recordPrintSuccess(details, now = Date.now()) {
  const key = String(details?.jobId || '');
  if (!key) throw new Error('A print job ID is required to record print success.');
  successfulPrints.set(key, {
    expiresAt: now + PRINT_PROOF_TTL_MS,
    imagePath: details.imagePath || null,
    printerName: String(details.printerName || ''),
    copies: Number(details.copies),
    paperSize: String(details.paperSize || ''),
    orientation: String(details.orientation || ''),
  });
  while (successfulPrints.size > MAX_PRINT_PROOFS) {
    successfulPrints.delete(successfulPrints.keys().next().value);
  }
}

function hasPrintSuccess(jobId, job, now = Date.now()) {
  const key = String(jobId || '');
  const proof = successfulPrints.get(key);
  if (!proof) return false;
  if (proof.expiresAt <= now) {
    successfulPrints.delete(key);
    return false;
  }
  return Boolean(
    job &&
      proof.imagePath === (job.compositionPath || null) &&
      proof.printerName === String(job.printerName || '') &&
      proof.copies === Number(job.copies) &&
      proof.paperSize === String(job.paperSize || '') &&
      proof.orientation === String(job.orientation || '')
  );
}

function consumePrintSuccess(jobId, job, now = Date.now()) {
  if (!hasPrintSuccess(jobId, job, now)) return false;
  successfulPrints.delete(String(jobId));
  return true;
}

module.exports = { recordPrintSuccess, hasPrintSuccess, consumePrintSuccess };
