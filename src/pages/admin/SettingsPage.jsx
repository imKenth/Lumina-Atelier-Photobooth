import {
  Camera,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  Laptop,
  Printer,
  RefreshCw,
  Save,
  Settings,
  Shield,
  Sliders,
  Store,
  Usb,
  User,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CameraSelector } from '../../components/camera/CameraSelector.jsx';
import { LiveCameraViewfinder } from '../../components/camera/LiveCameraViewfinder.jsx';
import { Button, Card, PageHeader } from '../../components/ui/UiComponents.jsx';
import { useCamera } from '../../features/camera/CameraContext.jsx';
import { useConfirmDialog } from '../../hooks/useConfirmDialog.js';
import { fetchPrinters, sendPrintImage } from '../../services/electronBridge.js';
import { dbBridge } from '../../services/databaseBridge.js';
import {
  DEFAULT_PRINTER_SETTINGS,
  getStoredPrinterSettings,
  getStoredPrintJobs,
  saveStoredPrinterSettings,
  saveStoredPrintJobs,
} from '../../services/printJobService.js';

const SECTION_TABS = [
  { id: 'printer', label: 'Printer Hardware', icon: Printer },
  { id: 'camera', label: 'Camera Hardware', icon: Camera },
  { id: 'business', label: 'Business Profile', icon: Store },
  { id: 'storage', label: 'Storage & Backup', icon: FolderOpen },
  { id: 'security', label: 'Security & Users', icon: Shield },
];

const inputCls =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-[#0F172A] focus:border-[#059669] focus:outline-none';

export default function SettingsPage() {
  const { confirm, dialog } = useConfirmDialog();
  const [activeTab, setActiveTab] = useState('printer');

  // Camera State from Context
  const {
    devices: cameraDevices,
    selectedDeviceId: selectedCameraId,
    selectCamera,
    refreshDevices: refreshCameras,
    activeDevice: activeCamera,
    resolution,
    isMirror,
    toggleMirror,
  } = useCamera();

  // Printer State
  const [printers, setPrinters] = useState([]);
  const [isLoadingPrinters, setIsLoadingPrinters] = useState(true);
  const [isTestPrinting, setIsTestPrinting] = useState(false);
  const [printerConfig, setPrinterConfig] = useState(() => getStoredPrinterSettings());

  // Business Profile & Storage
  const [business, setBusiness] = useState({
    businessName: 'Lumina Atelier Photobooth',
    contactNumber: '+63 917 555 0100',
    address: 'Makati City, Metro Manila, Philippines',
    eventName: 'Lumina Studio Showcase',
    eventType: 'Wedding Reception',
    eventDate: '',
    eventLocation: 'Main Ballroom',
  });

  const [storageStats, setStorageStats] = useState(null);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '' });
  const [users, setUsers] = useState([]);
  const [newUserForm, setNewUserForm] = useState({ name: '', username: '', password: '', role: 'admin' });

  const loadStorageAndSecurity = async () => {
    if (!dbBridge.isAvailable()) return;
    try {
      const [stats, userList] = await Promise.all([
        dbBridge.getStorageStats().catch(() => null),
        dbBridge.listUsers().catch(() => []),
      ]);
      if (stats) setStorageStats(stats);
      if (Array.isArray(userList)) setUsers(userList);
    } catch {
      // ignore
    }
  };

  // Load Installed Windows Printers & SQLite BusinessSettings
  const loadPrintersList = async () => {
    setIsLoadingPrinters(true);
    try {
      const [list, dbSettings] = await Promise.all([
        fetchPrinters(),
        dbBridge.isAvailable() ? dbBridge.getSettings().catch(() => null) : Promise.resolve(null),
      ]);
      setPrinters(list);

      if (dbSettings) {
        setBusiness((prev) => ({
          ...prev,
          businessName: dbSettings.businessName || prev.businessName,
          contactNumber: dbSettings.contactNumber || prev.contactNumber,
          address: dbSettings.address || prev.address,
          eventName: dbSettings.eventName || prev.eventName,
          eventType: dbSettings.eventType || prev.eventType,
          eventDate: dbSettings.eventDate || prev.eventDate,
          eventLocation: dbSettings.eventLocation || prev.eventLocation,
        }));
        setPrinterConfig((prev) => ({
          ...prev,
          selectedPrinterName: dbSettings.defaultPrinter || prev.selectedPrinterName,
          paperSize: dbSettings.defaultPaperSize || prev.paperSize,
        }));
      } else if (!printerConfig.selectedPrinterName) {
        const def = list.find((p) => p.isDefault) || list[0];
        if (def) {
          setPrinterConfig((prev) => ({ ...prev, selectedPrinterName: def.name }));
        }
      }
    } catch (err) {
      console.error('Error fetching printers:', err);
    } finally {
      setIsLoadingPrinters(false);
    }
  };

  useEffect(() => {
    loadPrintersList();
    loadStorageAndSecurity();
  }, []);

  const handleSaveAll = async () => {
    if (!business.businessName.trim()) {
      toast.error('Business name is required.');
      return;
    }
    saveStoredPrinterSettings(printerConfig);
    try {
      if (dbBridge.isAvailable()) {
        await dbBridge.updateSettings({
          businessName: business.businessName,
          contactNumber: business.contactNumber,
          address: business.address,
          defaultPrinter: printerConfig.selectedPrinterName || null,
          defaultPaperSize: printerConfig.paperSize,
          eventName: business.eventName,
          eventType: business.eventType,
          eventDate: business.eventDate,
          eventLocation: business.eventLocation,
        });
        toast.success('Hardware and business settings saved to SQLite.');
      } else {
        toast.success('Printer preferences saved locally in this browser.');
      }
    } catch (err) {
      toast.error(err.message || 'Failed to save settings to database.');
    }
  };

  // Test Print Execution via Electron Hidden Window
  const handleTestPrint = async () => {
    const confirmed = await confirm({
      title: 'Run a hardware test print?',
      message: `One test card will be printed on ${
        printerConfig.selectedPrinterName || 'the default system printer'
      }.`,
      details: 'This uses paper and ink and is recorded in Print History as a TEST job.',
      confirmLabel: 'Run Test Print',
      cancelLabel: 'Cancel',
      tone: 'gold',
    });
    if (!confirmed) return;

    setIsTestPrinting(true);
    const uniqueJobId = `TEST-${Date.now().toString().slice(-5)}`;

    // Create a 4x6 test print card canvas on the fly
    const testCanvas = document.createElement('canvas');
    testCanvas.width = 1200;
    testCanvas.height = 1800;
    const ctx = testCanvas.getContext('2d');

    // Background & Gold border
    ctx.fillStyle = '#064E3B';
    ctx.fillRect(0, 0, 1200, 1800);
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 12;
    ctx.strokeRect(40, 40, 1120, 1720);

    // Header Text
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText('LUMINA ATELIER PHOTOBOOTH', 600, 320);

    ctx.fillStyle = '#D4AF37';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText('HARDWARE TEST PRINT CARD', 600, 420);

    // Telemetry Box
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(160, 560, 880, 720);
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 2;
    ctx.strokeRect(160, 560, 880, 720);

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.font = '32px monospace';
    ctx.fillText(`Target Printer: ${printerConfig.selectedPrinterName || 'Default Windows Printer'}`, 200, 680);
    ctx.fillText(`Paper Size:     ${printerConfig.paperSize}`, 200, 760);
    ctx.fillText(`Orientation:    ${printerConfig.orientation}`, 200, 840);
    ctx.fillText(`Color Mode:     ${printerConfig.color ? 'Color (CMYK)' : 'Grayscale'}`, 200, 920);
    ctx.fillText(`Borderless:     ${printerConfig.borderless ? 'Enabled' : 'Disabled'}`, 200, 1000);
    ctx.fillText(`Timestamp:      ${new Date().toLocaleString()}`, 200, 1080);
    ctx.fillText(`Print Job ID:   ${uniqueJobId}`, 200, 1160);

    // Color Test Pattern Bars
    const barColors = ['#064E3B', '#059669', '#38BDF8', '#D4AF37', '#EF4444', '#1E293B'];
    barColors.forEach((color, idx) => {
      ctx.fillStyle = color;
      ctx.fillRect(200 + idx * 133, 1400, 125, 120);
    });

    const testDataUrl = testCanvas.toDataURL('image/png', 0.95);

    try {
      const response = await sendPrintImage({
        jobId: uniqueJobId,
        imageDataUrl: testDataUrl,
        printerName: printerConfig.selectedPrinterName,
        copies: 1,
        paperSize: printerConfig.paperSize,
        orientation: printerConfig.orientation,
        color: printerConfig.color,
        borderless: printerConfig.borderless,
      });

      // Record in print history
      const newJob = {
        id: uniqueJobId,
        sessionCode: 'TEST-SESSION',
        printerName: printerConfig.selectedPrinterName || 'Default System Printer',
        paperSize: printerConfig.paperSize,
        orientation: printerConfig.orientation,
        copies: 1,
        status: response.success ? 'Completed' : 'Failed',
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        errorMessage: response.error || null,
      };
      // Record the test print in SQLite Print History as well as the local mirror.
      let dbRecorded = false;
      if (dbBridge.isAvailable()) {
        try {
          await dbBridge.recordTestPrint({
            jobId: uniqueJobId,
            printerName: newJob.printerName,
            paperSize: newJob.paperSize,
            orientation: newJob.orientation,
            status: newJob.status,
            errorMessage: newJob.errorMessage,
          });
          dbRecorded = true;
        } catch (dbErr) {
          console.warn('Could not record test print in SQLite:', dbErr);
        }
      }
      saveStoredPrintJobs([newJob, ...getStoredPrintJobs()]);

      if (response.success) {
        toast.success(
          `Test print sent successfully to ${newJob.printerName}!${
            dbRecorded ? ' Recorded in Print History.' : ''
          }`
        );
      } else {
        toast.error(`Test print failed: ${response.error}`);
      }
    } catch (err) {
      toast.error(`Test print exception: ${err.message}`);
    } finally {
      setIsTestPrinting(false);
    }
  };

  const reloadAfterRestore = (res) => {
    const suffix = res?.loggedOut
      ? ' Your restored administrator account is missing, so the app will ask you to sign in again.'
      : ' Reloading the application to refresh all business data.';
    toast.success(`Backup restored successfully.${suffix}`);
    setTimeout(() => window.location.reload(), 900);
  };

  const handleBackupAll = async () => {
    try {
      const res = await dbBridge.backupAll();
      if (res?.canceled) return;
      const counts = res?.counts || {};
      toast.success(
        `Complete backup saved to ${res.path} (${counts.sessions || 0} session(s), ${
          counts.photos || 0
        } photo record(s), ${res.photos?.copied || 0} photo file(s)).`
      );
    } catch (err) {
      toast.error(err.message || 'Complete backup failed.');
    }
  };

  const handleRestoreAll = async () => {
    const confirmed = await confirm({
      title: 'Restore database backup and photos?',
      message:
        'The SQLite database will be replaced from the selected backup folder, and missing photo files will be copied back into permanent storage.',
      details:
        'Existing photo files are never overwritten or deleted. A safety copy of the current database is created automatically before the restore.',
      confirmLabel: 'Restore Everything',
      cancelLabel: 'Cancel',
      tone: 'danger',
    });
    if (!confirmed) return;

    try {
      const res = await dbBridge.restoreAll();
      if (!res?.canceled) reloadAfterRestore(res);
    } catch (err) {
      toast.error(err.message || 'Complete restore failed.');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings &amp; Hardware Calibration"
        subtitle="Manage printers, cameras, backup, security, and studio preferences."
        actions={
          <Button size="sm" onClick={handleSaveAll} disabled={isLoadingPrinters}>
            <Save className="h-4 w-4" /> Save All Settings
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-4">
        {/* Navigation Tabs */}
        <Card className="h-fit p-3 lg:col-span-1">
          <div className="space-y-1">
            {SECTION_TABS.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                    activeTab === tab.id
                      ? 'bg-emerald-50 text-[#064E3B]'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-[#064E3B]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${
                      activeTab === tab.id ? 'text-[#064E3B]' : 'text-slate-400'
                    }`}
                  />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </Card>

        {/* Main Settings Panel */}
        <Card className="p-6 lg:col-span-3">
          {/* TAB 1: PRINTER HARDWARE */}
          {activeTab === 'printer' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2">
                  <Printer className="h-5 w-5 text-[#059669]" />
                  <div>
                    <h3 className="font-bold text-[#064E3B] text-sm">
                      Windows Inkjet Printing Integration
                    </h3>
                    <p className="text-xs text-slate-500">
                      Auto-detects physical USB/Wi-Fi printers via Electron IPC
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={loadPrintersList}
                  disabled={isLoadingPrinters}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#064E3B] hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoadingPrinters ? 'animate-spin' : ''}`} />
                  Rescan Windows Printers
                </button>
              </div>

              {/* Detected Printers Cards */}
              <div>
                <span className="text-xs font-bold tracking-wider text-slate-500 uppercase block mb-2">
                  Installed Printers ({printers.length})
                </span>

                <div className="grid gap-3 sm:grid-cols-2">
                  {printers.length === 0 && !isLoadingPrinters ? (
                    <div className="col-span-2 rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                      No installed Windows printers detected. Install an inkjet driver or use Microsoft Print to PDF.
                    </div>
                  ) : (
                    printers.map((p) => {
                      const isSelected = printerConfig.selectedPrinterName === p.name;
                      return (
                        <div
                          key={p.name}
                          onClick={() =>
                            setPrinterConfig((prev) => ({ ...prev, selectedPrinterName: p.name }))
                          }
                          className={`flex cursor-pointer items-start justify-between rounded-2xl border p-4 transition ${
                            isSelected
                              ? 'border-[#064E3B] bg-emerald-50/70 ring-2 ring-[#064E3B]/20'
                              : 'border-slate-200 bg-white hover:border-emerald-300 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                              <Printer className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-xs text-[#0F172A] truncate max-w-[180px]">
                                {p.displayName || p.name}
                              </p>
                              <p className="text-[10px] text-slate-500 truncate max-w-[180px]">
                                {p.description || 'Windows Print Driver'}
                              </p>
                              <div className="mt-1 flex items-center gap-2">
                                {p.isDefault && (
                                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-800">
                                    Windows Default
                                  </span>
                                )}
                                {isSelected && (
                                  <span className="text-[10px] font-bold text-[#059669]">
                                    Active for Photobooth
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Hardware Printing Preferences */}
              <div className="grid gap-4 rounded-2xl bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-bold text-slate-700">Default Paper Size</label>
                  <select
                    value={printerConfig.paperSize}
                    onChange={(e) =>
                      setPrinterConfig((p) => ({ ...p, paperSize: e.target.value }))
                    }
                    className={inputCls}
                  >
                    <option value="4x6">4 × 6 inches (Standard Postcard / Strip)</option>
                    <option value="5x7">5 × 7 inches (Studio Keepsake)</option>
                    <option value="Letter">US Letter (8.5 × 11 inches)</option>
                    <option value="A4">A4 (210 × 297 mm)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700">Orientation</label>
                  <select
                    value={printerConfig.orientation}
                    onChange={(e) =>
                      setPrinterConfig((p) => ({ ...p, orientation: e.target.value }))
                    }
                    className={inputCls}
                  >
                    <option value="Portrait">Portrait</option>
                    <option value="Landscape">Landscape</option>
                  </select>
                </div>

                <div className="flex items-center justify-between rounded-xl bg-white p-3 border border-slate-200">
                  <div>
                    <p className="text-xs font-bold text-slate-800">Borderless Photo Printing</p>
                    <p className="text-[10px] text-slate-500">Zero margins on supported inkjet photo paper</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={printerConfig.borderless}
                    onChange={(e) =>
                      setPrinterConfig((p) => ({ ...p, borderless: e.target.checked }))
                    }
                    className="h-4 w-4 rounded accent-[#064E3B]"
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl bg-white p-3 border border-slate-200">
                  <div>
                    <p className="text-xs font-bold text-slate-800">Color Printing Mode</p>
                    <p className="text-[10px] text-slate-500">Uncheck for dedicated black &amp; white prints</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={printerConfig.color}
                    onChange={(e) =>
                      setPrinterConfig((p) => ({ ...p, color: e.target.checked }))
                    }
                    className="h-4 w-4 rounded accent-[#064E3B]"
                  />
                </div>
              </div>

              {/* Hardware Test Print Action */}
              <div className="flex items-center justify-between rounded-2xl border border-[#D4AF37]/40 bg-[#FEF9E7]/60 p-4">
                <div>
                  <h4 className="font-bold text-xs text-[#064E3B]">Test Inkjet Alignment &amp; Output</h4>
                  <p className="text-[11px] text-slate-600">
                    Sends a calibration card with registration marks, color bars, and job ID to verify your printer.
                  </p>
                </div>

                <Button
                  size="sm"
                  onClick={handleTestPrint}
                  disabled={isTestPrinting}
                  className="shrink-0"
                >
                  <Printer className="h-4 w-4" />
                  {isTestPrinting ? 'Printing...' : 'Run Test Print'}
                </Button>
              </div>
            </div>
          )}

          {/* TAB 2: CAMERA HARDWARE */}
          {activeTab === 'camera' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-bold text-[#064E3B] text-sm">Dual Camera Configuration</h3>
                <CameraSelector variant="light" />
              </div>

              <div className="grid gap-4 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <LiveCameraViewfinder className="aspect-[4/3] rounded-2xl" showGrid={false} />
                </div>
                <div className="rounded-2xl bg-slate-50 p-4 lg:col-span-5 space-y-2.5 text-xs">
                  <p className="font-bold text-[#064E3B] uppercase">Camera Telemetry</p>
                  <p><strong>Device:</strong> {activeCamera?.displayName}</p>
                  <p><strong>Type:</strong> {activeCamera?.typeLabel}</p>
                  <p><strong>Resolution:</strong> {resolution.width} × {resolution.height} px</p>
                  <p><strong>Mirror:</strong> {isMirror ? 'Enabled' : 'Disabled'}</p>
                  <button
                    type="button"
                    onClick={toggleMirror}
                    className="mt-2 w-full cursor-pointer rounded-xl border border-slate-200 bg-white py-2 font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Toggle Horizontal Mirror
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: BUSINESS PROFILE */}
          {activeTab === 'business' && (
            <div className="space-y-4">
              <h3 className="font-bold text-[#064E3B] text-sm border-b border-slate-100 pb-3">
                Studio &amp; Active Event Information
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  { label: 'Business Name', key: 'businessName' },
                  { label: 'Contact Number', key: 'contactNumber' },
                  { label: 'Studio Address', key: 'address' },
                  { label: 'Active Event Title', key: 'eventName' },
                  { label: 'Event Type', key: 'eventType' },
                  { label: 'Event Date', key: 'eventDate' },
                  { label: 'Event Venue / Location', key: 'eventLocation' },
                ].map(({ label, key }) => (
                  <div key={key}>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">{label}</label>
                    <input
                      type={key === 'eventDate' ? 'date' : 'text'}
                      value={business[key] || ''}
                      onChange={(e) => setBusiness((p) => ({ ...p, [key]: e.target.value }))}
                      className={inputCls}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: STORAGE & BACKUP */}
          {activeTab === 'storage' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-bold text-[#064E3B] text-sm">
                  SQLite Database &amp; Photo Storage Backup
                </h3>
                <Button variant="outline" size="sm" onClick={loadStorageAndSecurity}>
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh Stats
                </Button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-1.5 text-xs">
                  <p className="font-bold text-[#064E3B] uppercase">SQLite Database</p>
                  <p className="break-all font-mono text-[11px] text-slate-600">
                    {storageStats?.dbPath || 'Electron userData/data/photobooth.db'}
                  </p>
                  <p className="text-slate-500">
                    Size: <strong>{((storageStats?.dbSizeBytes || 0) / 1024).toFixed(1)} KB</strong>
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-1.5 text-xs">
                  <p className="font-bold text-[#064E3B] uppercase">Permanent Photo Storage</p>
                  <p className="break-all font-mono text-[11px] text-slate-600">
                    {storageStats?.photosDir || 'Electron userData/photos'}
                  </p>
                  <p className="text-slate-500">
                    Files: <strong>{storageStats?.totalFiles || 0}</strong> (
                    {((storageStats?.totalBytes || 0) / (1024 * 1024)).toFixed(2)} MB)
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                <p className="text-xs font-bold text-[#064E3B]">Complete Business Backup</p>
                <p className="mt-1 text-[11px] leading-relaxed text-emerald-900/70">
                  Saves the live SQLite database, every photo file, and a manifest with record
                  counts into one timestamped folder. Restoring copies missing photos back without
                  overwriting or deleting files captured after the backup.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" onClick={handleBackupAll}>
                    <HardDrive className="h-4 w-4" /> Backup Database + Photos
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleRestoreAll}>
                    <RefreshCw className="h-4 w-4" /> Restore Complete Backup
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  Separate Photo Archive
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      try {
                        const res = await dbBridge.backupPhotos();
                        if (!res?.canceled) {
                          toast.success(`Photos backed up to ${res.path}`);
                        }
                      } catch (err) {
                        toast.error(err.message || 'Photo backup failed.');
                      }
                    }}
                  >
                    <FolderOpen className="h-4 w-4" /> Backup Photo Folder
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: SECURITY & USERS */}
          {activeTab === 'security' && (
            <div className="space-y-6">
              <div>
                <h3 className="font-bold text-[#064E3B] text-sm border-b border-slate-100 pb-3 mb-4">
                  Change Current Admin Password
                </h3>
                <div className="grid gap-3 sm:grid-cols-3 items-end">
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                      Current Password
                    </label>
                    <input
                      type="password"
                      value={passwordForm.currentPassword}
                      onChange={(e) =>
                        setPasswordForm((p) => ({ ...p, currentPassword: e.target.value }))
                      }
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                      New Password (min 6 chars)
                    </label>
                    <input
                      type="password"
                      value={passwordForm.newPassword}
                      onChange={(e) =>
                        setPasswordForm((p) => ({ ...p, newPassword: e.target.value }))
                      }
                      className={inputCls}
                    />
                  </div>
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        const res = await dbBridge.changePassword(passwordForm);
                        if (res?.success) {
                          toast.success('Password updated!');
                          setPasswordForm({ currentPassword: '', newPassword: '' });
                        } else {
                          toast.error(res?.error || 'Password change failed.');
                        }
                      } catch (err) {
                        toast.error(err.message || 'Failed to change password.');
                      }
                    }}
                  >
                    Update Password
                  </Button>
                </div>
              </div>

              <div>
                <h3 className="font-bold text-[#064E3B] text-sm border-b border-slate-100 pb-3 mb-3">
                  Authorized Staff Accounts ({users.length})
                </h3>
                <div className="space-y-2 mb-4">
                  {users.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-4 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-bold text-[#0F172A]">{u.name}</span>{' '}
                        <span className="font-mono text-slate-400">(@{u.username})</span>
                      </div>
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-[#064E3B] uppercase text-[10px]">
                        {u.role}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-4 items-end rounded-2xl border border-slate-200 p-4 bg-slate-50/50">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">Name</label>
                    <input
                      type="text"
                      value={newUserForm.name}
                      onChange={(e) => setNewUserForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Staff Name"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">Username</label>
                    <input
                      type="text"
                      value={newUserForm.username}
                      onChange={(e) => setNewUserForm((p) => ({ ...p, username: e.target.value }))}
                      placeholder="staff01"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">Password</label>
                    <input
                      type="password"
                      value={newUserForm.password}
                      onChange={(e) => setNewUserForm((p) => ({ ...p, password: e.target.value }))}
                      placeholder="Min 6 chars"
                      className={inputCls}
                    />
                  </div>
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        const res = await dbBridge.createUser(newUserForm);
                        if (res?.success) {
                          toast.success(`Added user @${res.user.username}`);
                          setNewUserForm({ name: '', username: '', password: '', role: 'admin' });
                          await loadStorageAndSecurity();
                        } else {
                          toast.error(res?.error || 'Could not create user.');
                        }
                      } catch (err) {
                        toast.error(err.message || 'User creation failed.');
                      }
                    }}
                  >
                    Add Staff User
                  </Button>
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>

      {dialog}
    </div>
  );
}
