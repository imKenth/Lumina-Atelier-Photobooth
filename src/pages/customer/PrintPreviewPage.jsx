import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Home,
  Loader2,
  Minus,
  Plus,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { PhotoStripPreview } from '../../components/customer/PhotoStripPreview.jsx';
import { Modal } from '../../components/ui/UiComponents.jsx';
import { useBoothSession } from '../../features/booth/BoothSessionContext.jsx';
import { useConfirmDialog } from '../../hooks/useConfirmDialog.js';
import {
  backToEditorMessage,
  countCapturedPhotos,
  sessionResetMessage,
} from '../../services/confirmationMessages.js';
import { isCompositionPathInvalid } from '../../services/compositionRepair.js';
import { exportCompositionImage } from '../../services/canvasExportEngine.js';
import { dbBridge } from '../../services/databaseBridge.js';
import { fetchPrinters, sendPrintImage } from '../../services/electronBridge.js';
import {
  getStoredPrinterSettings,
  getStoredPrintJobs,
  saveStoredPrintJobs,
} from '../../services/printJobService.js';

const PAPER_SIZES = ['4x6', '5x7', 'Letter', 'A4'];

export default function PrintPreviewPage() {
  const navigate = useNavigate();
  const { confirm, dialog } = useConfirmDialog();
  const {
    selectedTemplate,
    capturedSlots,
    editorConfig,
    printConfig,
    setPrintConfig,
    finalExportedImage,
    setFinalExportedImage,
    finalExportIsCurrent,
    compositionFingerprint,
    invalidateExport,
    resetSession,
    ensureDbSession,
    compositionPath,
    setCompositionPath,
  } = useBoothSession();

  // Hardware Printer Detection State
  const [printers, setPrinters] = useState([]);
  const [selectedPrinterName, setSelectedPrinterName] = useState('');
  const [isLoadingPrinters, setIsLoadingPrinters] = useState(true);

  const [isPrinting, setIsPrinting] = useState(false);
  const [printSuccessModal, setPrintSuccessModal] = useState(false);
  const [lastPrintJob, setLastPrintJob] = useState(null);
  // Prevents an older in-flight export from overwriting a newer composition.
  const exportRequestRef = useRef(0);

  // Load Installed Windows Printers on Mount
  useEffect(() => {
    let isMounted = true;
    async function loadPrinters() {
      setIsLoadingPrinters(true);
      try {
        const [detected, dbSettings] = await Promise.all([
          fetchPrinters(),
          dbBridge.isAvailable() ? dbBridge.getSettings().catch(() => null) : Promise.resolve(null),
        ]);
        if (!isMounted) return;
        setPrinters(detected);
        // Pre-select default configured printer (DB settings -> localStorage -> Windows default)
        const savedSettings = getStoredPrinterSettings();
        const preferredName = dbSettings?.defaultPrinter || savedSettings.selectedPrinterName;
        const defaultMatch =
          detected.find((p) => p.name === preferredName) ||
          detected.find((p) => p.isDefault) ||
          detected[0];

        if (defaultMatch) {
          setSelectedPrinterName(defaultMatch.name);
        }
      } catch (err) {
        console.error('Failed to load printers:', err);
      } finally {
        if (isMounted) setIsLoadingPrinters(false);
      }
    }

    loadPrinters();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const requiredShots = Number(selectedTemplate?.shots);
    if (
      Number.isInteger(requiredShots) &&
      requiredShots > 0 &&
      countCapturedPhotos(capturedSlots) < requiredShots
    ) {
      toast.error('Capture all required photos before printing this session.');
      navigate('/booth/camera', { replace: true });
    }
  }, [capturedSlots, navigate, selectedTemplate]);

  // A repaired or externally invalidated composition path cannot be trusted.
  // Drop the in-memory export so a fresh PNG is generated below.
  useEffect(() => {
    if (compositionPath && isCompositionPathInvalid(compositionPath)) {
      invalidateExport();
    }
  }, [compositionPath, invalidateExport]);

  // Regenerate whenever the current export fingerprint does not match the
  // live session/template/photos/edits. This also catches navigation paths
  // that leave an old data URL in context.
  useEffect(() => {
    if (finalExportIsCurrent || !selectedTemplate) return undefined;
    let cancelled = false;
    const requestId = ++exportRequestRef.current;

    exportCompositionImage({
      template: selectedTemplate,
      capturedPhotos: capturedSlots,
      editorConfig,
      format: 'image/png',
      scale: 2,
    })
      .then((res) => {
        if (!cancelled && requestId === exportRequestRef.current) {
          setFinalExportedImage(res.dataUrl, {
            format: 'image/png',
            fingerprint: compositionFingerprint,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) console.warn('Could not regenerate print preview:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [
    finalExportIsCurrent,
    compositionFingerprint,
    selectedTemplate,
    capturedSlots,
    editorConfig,
    setFinalExportedImage,
  ]);

  const updateCopies = (delta) => {
    setPrintConfig((prev) => ({
      ...prev,
      copies: Math.max(1, Math.min(10, prev.copies + delta)),
    }));
  };

  // Actual Printing Execution through Electron IPC
  const handlePrintSubmit = async () => {
    if (isPrinting) return; // Prevent duplicate submissions

    if (!selectedPrinterName && printers.length > 0) {
      toast.error('Please select an installed Windows printer.');
      return;
    }

    const confirmed = await confirm({
      title: 'Send this print job?',
      subtitle: `${printConfig.copies} ${
        printConfig.copies === 1 ? 'copy' : 'copies'
      } • ${printConfig.paperSize} • ${printConfig.orientation}`,
      message: `This will send the composition to ${
        selectedPrinterName || 'the default system printer'
      }.`,
      details: 'Paper and ink will be used immediately. Check the printer before continuing.',
      confirmLabel: 'Print Now',
      cancelLabel: 'Review First',
      tone: 'gold',
    });
    if (!confirmed) return;

    setIsPrinting(true);
    const uniqueJobId = `PRT-${Date.now().toString().slice(-6)}`;

    // Always build a fresh high-res composition for printing. The image on
    // screen, the saved composition and the printer payload are the same object.
    const requestId = ++exportRequestRef.current;
    let rendered;
    try {
      rendered = await exportCompositionImage({
        template: selectedTemplate,
        capturedPhotos: capturedSlots,
        editorConfig,
        format: 'image/png',
        scale: 2,
      });
    } catch (err) {
      console.error('Could not generate printable composition:', err);
      toast.error('Could not generate the final image. Printing was cancelled.');
      setIsPrinting(false);
      return;
    }
    const dataUrlToPrint = rendered.dataUrl;
    if (requestId === exportRequestRef.current) {
      setFinalExportedImage(dataUrlToPrint, {
        format: 'image/png',
        fingerprint: compositionFingerprint,
      });
    }

    const printerLabel = selectedPrinterName || 'Default System Printer';
    // Ensure session & composition are persisted in SQLite before printing
    let dbSession = null;
    // Never reuse a composition path that the repair pass marked invalid.
    let savedCompPath = isCompositionPathInvalid(compositionPath) ? null : compositionPath;
    let dbPrintJob = null;

    if (dbBridge.isAvailable()) {
      try {
        dbSession = await ensureDbSession(selectedTemplate);
        if (dbSession?.id && !savedCompPath && dataUrlToPrint) {
          const savedComp = await dbBridge.saveSessionComposition({
            sessionId: dbSession.id,
            dataUrl: dataUrlToPrint,
          });
          savedCompPath = savedComp?.editedPath || null;
          setCompositionPath(savedCompPath);
        }
        if (dbSession?.id) {
          dbPrintJob = await dbBridge.createPrintJob({
            jobCode: uniqueJobId,
            sessionId: dbSession.id,
            compositionPath: savedCompPath,
            imageFormat: 'image/png',
            printerName: printerLabel,
            paperSize: printConfig.paperSize,
            orientation: printConfig.orientation,
            copies: printConfig.copies,
            color: true,
            borderless: true,
            status: 'Printing',
          });
        }
      } catch (dbErr) {
        console.warn('Could not pre-register print job in DB:', dbErr);
      }
    }

    const payload = {
      jobId: uniqueJobId,
      // Prefer the saved PNG file. The data URL is only a fallback for runs
      // where database storage is unavailable.
      imagePath: savedCompPath || null,
      imageDataUrl: savedCompPath ? null : dataUrlToPrint,
      imageFormat: 'image/png',
      printerName: selectedPrinterName,
      copies: printConfig.copies,
      paperSize: printConfig.paperSize,
      orientation: printConfig.orientation,
      color: true,
      borderless: true,
      quality: 'high',
    };

    let response;
    try {
      response = await sendPrintImage(payload);
    } catch (err) {
      if (dbBridge.isAvailable() && dbPrintJob?.id) {
        await dbBridge
          .updatePrintJob({
            id: dbPrintJob.id,
            status: 'Failed',
            errorMessage: err.message || 'IPC print error',
          })
          .catch(() => {});
      }
      console.error('Print request failed:', err);
      toast.error(`Printing error: ${err.message || 'Unknown error occurred.'}`);
      setIsPrinting(false);
      return;
    }

    // Only an explicit Electron success result may mark a job as completed.
    const printSucceeded = response?.success === true;
    const finalStatus = printSucceeded ? 'Completed' : 'Failed';
    const printedImagePath = response?.imagePath || savedCompPath || null;
    const newJob = {
      id: uniqueJobId,
      sessionCode: dbSession?.sessionCode || `SES-${Date.now().toString().slice(-4)}`,
      printerName: printerLabel,
      imagePath: printedImagePath,
      imageFormat: response?.imageFormat || 'image/png',
      paperSize: printConfig.paperSize,
      orientation: printConfig.orientation,
      copies: printConfig.copies,
      status: finalStatus,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      errorMessage: printSucceeded ? null : response?.error || 'Printer reported failure.',
    };

    // Bookkeeping failures must never relabel a physically completed print.
    if (dbBridge.isAvailable() && dbPrintJob?.id) {
      try {
        await dbBridge.updatePrintJob({
          id: dbPrintJob.id,
          status: finalStatus,
          errorMessage: printSucceeded ? null : response?.error || 'Printer reported failure.',
        });
      } catch (dbErr) {
        console.warn('Could not update PrintJob status:', dbErr);
      }

      if (printSucceeded && dbSession?.id) {
        await dbBridge.completeSession(dbSession.id).catch((dbErr) => {
          console.warn('Could not complete the photo session:', dbErr);
        });
      }
    }

    try {
      const existingJobs = getStoredPrintJobs();
      saveStoredPrintJobs([newJob, ...existingJobs]);
    } catch (err) {
      console.warn('Could not mirror print job locally:', err);
    }

    if (printSucceeded) {
      setLastPrintJob(newJob);
      setPrintSuccessModal(true);
      toast.success(`Print Job ${uniqueJobId} sent to ${newJob.printerName}!`);
    } else {
      toast.error(`Printing failed: ${response?.error || 'Unknown printer error'}`);
    }
    setIsPrinting(false);
  };

  const handleDownloadCopy = async (format = 'image/png') => {
    try {
      const result = await exportCompositionImage({
        template: selectedTemplate,
        capturedPhotos: capturedSlots,
        editorConfig,
        format,
        scale: 2,
      });
      result.download();
      toast.success(`Downloaded ${result.filename}`);
    } catch (err) {
      toast.error('Download failed.');
    }
  };

  const handleBackToEditor = async () => {
    const photoCount = countCapturedPhotos(capturedSlots);
    if (photoCount > 0 || finalExportedImage) {
      const confirmed = await confirm({
        title: 'Back to Customize?',
        message: backToEditorMessage(photoCount),
        details: 'The print-ready image will be rebuilt from your latest edits.',
        confirmLabel: 'Back to Customize',
        cancelLabel: 'Stay Here',
        tone: 'info',
      });
      if (!confirmed) return;
    }
    invalidateExport();
    navigate('/booth/editor');
  };

  const handleNewSession = async () => {
    // Close the success dialog first so only one confirmation is visible.
    setPrintSuccessModal(false);

    const photoCount = countCapturedPhotos(capturedSlots);
    if (photoCount > 0 || finalExportedImage) {
      const confirmed = await confirm({
        title: 'Start a new session?',
        message: sessionResetMessage(photoCount),
        details: 'Completed print jobs stay in Admin History, but this booth will be cleared.',
        confirmLabel: 'Start New Session',
        cancelLabel: 'Stay Here',
        tone: 'warning',
      });
      if (!confirmed) return;
    }

    resetSession();
    navigate('/booth');
  };

  return (
    <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-6 py-6 lg:grid-cols-12">
      {/* LEFT: Composition Sheet Preview */}
      <div className="flex flex-col items-center justify-center rounded-3xl border border-white/15 bg-black/25 p-6 backdrop-blur-sm lg:col-span-7">
        <div className="mb-4 flex items-center justify-between w-full max-w-md px-2 text-xs">
          <span className="font-semibold tracking-wider text-[#D4AF37] uppercase">
            Print Sheet Composition
          </span>
          <span className="rounded-full bg-black/40 px-2.5 py-0.5 font-mono text-emerald-300">
            {printConfig.paperSize} ({printConfig.orientation})
          </span>
        </div>

        <div
          className={`flex items-center justify-center rounded-2xl border border-slate-300 bg-white p-4 shadow-2xl transition-all ${
            selectedTemplate.orientation === 'Landscape' ? 'w-full max-w-xl' : 'w-full max-w-sm'
          }`}
        >
          {finalExportedImage ? (
            <img
              src={finalExportedImage}
              alt="Final Composed Keepsake"
              className="max-h-[480px] w-full rounded-xl object-contain shadow-md"
            />
          ) : (
            <PhotoStripPreview
              template={selectedTemplate}
              capturedSlots={capturedSlots}
              editorConfig={editorConfig}
              compact
            />
          )}
        </div>
      </div>

      {/* RIGHT: Windows Inkjet Controls */}
      <div className="flex flex-col justify-between gap-5 rounded-3xl bg-white p-6 text-[#0F172A] shadow-xl lg:col-span-5">
        <div className="space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <div>
              <p className="text-xs font-semibold tracking-wider text-[#059669] uppercase">
                Step 4 of 4 • Print &amp; Delivery
              </p>
              <h1 className="text-2xl font-bold text-[#064E3B]">Print Your Keepsake</h1>
            </div>

          </div>

          {/* Windows Printer Device Selection */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold tracking-wider text-slate-500 uppercase flex items-center gap-1.5">
                <Printer className="h-3.5 w-3.5 text-[#059669]" />
                Windows Printer Device
              </label>
              <button
                type="button"
                onClick={async () => {
                  setIsLoadingPrinters(true);
                  const list = await fetchPrinters();
                  setPrinters(list);
                  setIsLoadingPrinters(false);
                  toast.info(`Found ${list.length} printer(s)`);
                }}
                disabled={isLoadingPrinters}
                className="text-[11px] font-semibold text-[#059669] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${isLoadingPrinters ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {printers.length === 0 && !isLoadingPrinters ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                <AlertCircle className="h-4 w-4 inline mr-1 text-amber-600" />
                No printer detected. You can still test with system dialog or download image below.
              </div>
            ) : (
              <select
                value={selectedPrinterName}
                onChange={(e) => setSelectedPrinterName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-[#0F172A] focus:border-[#059669] focus:outline-none"
              >
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} {p.isDefault ? '(Default Windows Printer)' : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Paper Size */}
          <div>
            <label className="text-xs font-bold tracking-wider text-slate-500 uppercase block mb-1.5">
              Paper Size
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PAPER_SIZES.map((size) => {
                const isSelected = printConfig.paperSize === size;
                return (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setPrintConfig((prev) => ({ ...prev, paperSize: size }))}
                    className={`flex flex-col items-center justify-center rounded-xl border p-2 text-center transition cursor-pointer ${
                      isSelected
                        ? 'border-[#064E3B] bg-emerald-50 text-[#064E3B] ring-2 ring-[#064E3B]/20 font-bold'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium'
                    }`}
                  >
                    <span className="text-xs">{size}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Paper Orientation */}
          <div>
            <label className="text-xs font-bold tracking-wider text-slate-500 uppercase block mb-1.5">
              Orientation
            </label>
            <div className="grid grid-cols-2 gap-2">
              {['Portrait', 'Landscape'].map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setPrintConfig((prev) => ({ ...prev, orientation: dir }))}
                  className={`cursor-pointer rounded-xl border py-2 text-xs font-semibold transition ${
                    printConfig.orientation === dir
                      ? 'border-[#064E3B] bg-emerald-50 text-[#064E3B]'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {dir}
                </button>
              ))}
            </div>
          </div>

          {/* Copy Quantity Counter */}
          <div className="flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-2.5">
            <div>
              <p className="text-xs font-bold text-[#0F172A]">Number of Copies</p>
              <p className="text-[10px] text-slate-400">1 to 10 copies per submission</p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => updateCopies(-1)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-[#064E3B] hover:bg-emerald-50"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-5 text-center text-base font-bold text-[#064E3B]">
                {printConfig.copies}
              </span>
              <button
                type="button"
                onClick={() => updateCopies(1)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-[#064E3B] hover:bg-emerald-50"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Instant Digital Download Options */}
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-2 text-xs">
            <span className="font-medium text-slate-600 pl-2">Save digital copy:</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => handleDownloadCopy('image/png')}
                className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-700 font-semibold hover:bg-slate-100 flex items-center gap-1"
              >
                <Download className="h-3 w-3" /> PNG
              </button>
              <button
                type="button"
                onClick={() => handleDownloadCopy('image/jpeg')}
                className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-700 font-semibold hover:bg-slate-100 flex items-center gap-1"
              >
                <Download className="h-3 w-3" /> JPEG
              </button>
            </div>
          </div>
        </div>

        {/* Action Buttons: Actual Printing Execution */}
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={handlePrintSubmit}
            disabled={isPrinting}
            className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-[#064E3B] to-[#059669] py-4 text-base font-bold text-white shadow-xl transition hover:brightness-105 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isPrinting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin text-[#FEF3C7]" />
                Sending to Inkjet Spooler...
              </>
            ) : (
              <>
                <Printer className="h-5 w-5 text-[#FEF3C7]" />
                Print Now ({printConfig.copies}{' '}
                {printConfig.copies === 1 ? 'Copy' : 'Copies'})
              </>
            )}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleBackToEditor}
              disabled={isPrinting}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Editor
            </button>
            <button
              type="button"
              onClick={handleNewSession}
              disabled={isPrinting}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#C9A227]/40 bg-[#FEF9E7] py-2.5 text-xs font-semibold text-[#926B07] hover:bg-amber-100/70 disabled:opacity-50"
            >
              <Home className="h-3.5 w-3.5" />
              New Session
            </button>
          </div>
        </div>
      </div>

      {dialog}

      {/* PRINT SUCCESS CONFIRMATION MODAL */}
      <Modal
        open={printSuccessModal}
        onClose={() => setPrintSuccessModal(false)}
        title="Printing Job Submitted"
        subtitle={`Job ID: ${lastPrintJob?.id} • Sent to Windows Inkjet Driver`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setPrintSuccessModal(false)}
              className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleNewSession}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#064E3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#065F46]"
            >
              Finish &amp; Reset Booth
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex items-start gap-3 rounded-xl bg-emerald-50 p-4 text-xs text-[#064E3B]">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#059669]" />
            <div>
              <p className="font-bold text-sm">Photos Dispatched to Inkjet Printer</p>
              <p className="mt-1 leading-relaxed text-slate-600">
                Printed via <strong>{lastPrintJob?.printerName}</strong> ({lastPrintJob?.copies}{' '}
                {lastPrintJob?.copies === 1 ? 'copy' : 'copies'} on {lastPrintJob?.paperSize} paper).
                The job has been logged in your Admin Print History.
              </p>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
