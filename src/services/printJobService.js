const STORAGE_KEY_PRINT_JOBS = 'photobooth_print_jobs_v1';
const STORAGE_KEY_PRINTER_CONFIG = 'photobooth_printer_config_v1';

export const DEFAULT_PRINTER_SETTINGS = {
  selectedPrinterName: '',
  paperSize: '4x6',
  orientation: 'Portrait',
  color: true,
  borderless: true,
  quality: 'high',
  defaultCopies: 1,
};

export function getStoredPrintJobs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PRINT_JOBS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('Failed to load print jobs from storage:', err);
    return [];
  }
}

export function saveStoredPrintJobs(jobs) {
  try {
    localStorage.setItem(STORAGE_KEY_PRINT_JOBS, JSON.stringify(jobs));
  } catch (err) {
    console.error('Failed to save print jobs:', err);
  }
}

export function getStoredPrinterSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PRINTER_CONFIG);
    if (raw) return { ...DEFAULT_PRINTER_SETTINGS, ...JSON.parse(raw) };
  } catch (err) {
    console.warn('Failed to load printer settings:', err);
  }
  return DEFAULT_PRINTER_SETTINGS;
}

export function saveStoredPrinterSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY_PRINTER_CONFIG, JSON.stringify(settings));
  } catch (err) {
    console.error('Failed to save printer settings:', err);
  }
}
