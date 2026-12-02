import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowRight,
  Download,
  FlipHorizontal,
  Frame,
  Palette,
  Redo2,
  RotateCcw,
  RotateCw,
  Sliders,
  Sparkles,
  Sticker,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  EDITOR_BACKGROUNDS,
  EDITOR_STICKERS,
  FONT_FAMILIES,
  PHOTO_FILTERS,
  THEME_FRAMES,
} from '../../data/editorAssets.js';
import {
  DEFAULT_ADJUSTMENTS,
  useBoothSession,
} from '../../features/booth/BoothSessionContext.jsx';
import {
  exportCompositionImage,
  renderTemplateCompositionToCanvas,
} from '../../services/canvasExportEngine.js';
import { dbBridge } from '../../services/databaseBridge.js';
import { buildCompositionFingerprint } from '../../services/compositionState.js';
import { useConfirmDialog } from '../../hooks/useConfirmDialog.js';
import {
  backToCameraMessage,
  countCapturedPhotos,
} from '../../services/confirmationMessages.js';

const TABS = [
  { id: 'adjust', label: 'Adjust', icon: Sliders },
  { id: 'filters', label: 'Filters', icon: Sparkles },
  { id: 'frames', label: 'Frames', icon: Frame },
  { id: 'bg', label: 'Theme', icon: Palette },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'stickers', label: 'Decor', icon: Sticker },
];

export default function PhotoEditorPage() {
  const navigate = useNavigate();
  const {
    selectedTemplate,
    capturedSlots,
    editorConfig,
    activeDbSession,
    setEditorConfig,
    undo,
    redo,
    canUndo,
    canRedo,
    resetEdits,
    setFinalExportedImage,
    finalExportedImage,
    ensureDbSession,
    setCompositionPath,
    invalidateExport,
  } = useBoothSession();
  const { confirm, dialog } = useConfirmDialog();

  const [activeTab, setActiveTab] = useState('adjust');
  const [isExporting, setIsExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState('image/png'); // 'image/png' | 'image/jpeg'

  const previewCanvasRef = useRef(null);
  // Track canvas mount state so the render effect re-fires when canvas DOM node appears
  const [canvasMounted, setCanvasMounted] = useState(false);

  // Callback ref: fires immediately when the <canvas> element mounts or unmounts
  const canvasCallbackRef = useCallback((node) => {
    previewCanvasRef.current = node;
    setCanvasMounted(!!node);
  }, []);

  // Rerender HTML5 Canvas live preview whenever template, captured photos, editor config,
  // OR the canvas element itself mounts for the first time
  useEffect(() => {
    const signal = { cancelled: false };
    const canvas = previewCanvasRef.current;
    if (canvas && selectedTemplate) {
      renderTemplateCompositionToCanvas(canvas, {
        template: selectedTemplate,
        capturedPhotos: capturedSlots,
        editorConfig,
        exportScale: 0.45, // Crisp high-DPI preview scale
        signal,
      }).catch((err) => {
        if (!signal.cancelled) console.error('Canvas render error:', err);
      });
    }
    return () => {
      signal.cancelled = true;
    };
  }, [selectedTemplate, capturedSlots, editorConfig, canvasMounted]);

  useEffect(() => {
    const requiredShots = Number(selectedTemplate?.shots);
    if (
      Number.isInteger(requiredShots) &&
      requiredShots > 0 &&
      countCapturedPhotos(capturedSlots) < requiredShots
    ) {
      toast.error('Capture all required photos before editing this session.');
      navigate('/booth/camera', { replace: true });
    }
  }, [capturedSlots, navigate, selectedTemplate]);

  // Handle Adjustment Sliders
  const handleAdjustmentChange = (key, value) => {
    setEditorConfig((prev) => ({
      ...prev,
      adjustments: {
        ...prev.adjustments,
        [key]: Number(value),
      },
    }), false); // Don't spam history on rapid slider drag
  };

  const handleAdjustmentCommit = () => {
    // Commit to history after slider release
    setEditorConfig((prev) => ({ ...prev }), true);
  };

  // Transform Actions: Rotate, Flip, Zoom
  const handleRotate = () => {
    setEditorConfig((prev) => ({
      ...prev,
      globalRotate: (prev.globalRotate + 90) % 360,
    }));
    toast.success('Rotated 90°');
  };

  const handleFlipHorizontal = () => {
    setEditorConfig((prev) => ({
      ...prev,
      globalFlipH: !prev.globalFlipH,
    }));
    toast.success('Flipped horizontally');
  };

  const handleZoom = (delta) => {
    setEditorConfig((prev) => ({
      ...prev,
      globalZoom: Math.max(0.7, Math.min(2.0, (prev.globalZoom || 1) + delta)),
    }));
  };

  // Apply Filter Preset
  const handleSelectFilter = (filter) => {
    setEditorConfig((prev) => ({
      ...prev,
      filterId: filter.id,
      adjustments: {
        ...DEFAULT_ADJUSTMENTS,
        ...filter.adjustments,
      },
    }));
    toast.success(`Filter applied: ${filter.name}`);
  };

  // Sticker Stamp onto Canvas
  const handleAddSticker = (sticker) => {
    setEditorConfig((prev) => ({
      ...prev,
      stickers: [
        ...(prev.stickers || []),
        {
          id: `stk-${Date.now()}`,
          unicode: sticker.unicode,
          label: sticker.label,
          x: 0.5 + (Math.random() * 0.3 - 0.15),
          y: 0.5 + (Math.random() * 0.3 - 0.15),
          size: 44,
          rotation: Math.floor(Math.random() * 30 - 15),
        },
      ],
    }));
    toast.success(`Added ${sticker.label}`);
  };

  const handleRemoveStickers = async () => {
    if (!(editorConfig.stickers || []).length) return;

    const confirmed = await confirm({
      title: 'Clear all stickers?',
      message: `${editorConfig.stickers.length} sticker${
        editorConfig.stickers.length === 1 ? '' : 's'
      } will be removed from this composition.`,
      details: 'You can add them again from the Decor tab.',
      confirmLabel: 'Clear Stickers',
      cancelLabel: 'Keep Stickers',
      tone: 'warning',
    });
    if (!confirmed) return;

    setEditorConfig((prev) => ({
      ...prev,
      stickers: [],
    }));
    toast.info('Cleared stickers');
  };

  const handleResetEdits = async () => {
    if (!canUndo && !canRedo) return;

    const confirmed = await confirm({
      title: 'Reset all edits?',
      message:
        'All filters, adjustments, frames, text and stickers will be restored to their original values.',
      details: 'Your captured photos remain, but this edit history cannot be recovered.',
      confirmLabel: 'Reset Edits',
      cancelLabel: 'Keep Edits',
      tone: 'warning',
    });
    if (!confirmed) return;

    resetEdits();
    toast.info('Reset all edits to original');
  };

  const handleBackToCamera = async () => {
    const photoCount = countCapturedPhotos(capturedSlots);
    if (photoCount > 0 || finalExportedImage) {
      const confirmed = await confirm({
        title: 'Back to Capture?',
        message: backToCameraMessage(photoCount),
        details: 'Press Continue in Capture to build a new composition for printing.',
        confirmLabel: 'Back to Capture',
        cancelLabel: 'Stay Here',
        tone: 'info',
      });
      if (!confirmed) return;
    }
    // The composition no longer matches the photos the customer will retake.
    invalidateExport();
    navigate('/booth/camera');
  };

  // Export High Resolution PNG or JPEG
  const handleExportDownload = async () => {
    setIsExporting(true);
    const exportInput = {
      template: selectedTemplate,
      capturedPhotos: capturedSlots,
      editorConfig,
      format: exportFormat,
      scale: 2, // 2x gives pristine 2400x3600 print-ready resolution
    };
    const sessionIdAtStart = activeDbSession?.id || null;
    try {
      const result = await exportCompositionImage(exportInput);
      result.download();
      // JPEG downloads are convenience copies only. Never let a compressed
      // JPEG become the print-ready composition.
      if (exportFormat === 'image/png') {
        setFinalExportedImage(result.dataUrl, {
          format: 'image/png',
          fingerprint: buildCompositionFingerprint({
            template: exportInput.template,
            capturedSlots: exportInput.capturedPhotos,
            editorConfig: exportInput.editorConfig,
            sessionId: sessionIdAtStart,
          }),
        });
      }
      toast.success(`Exported ${result.filename} (${result.width}×${result.height}px)`);
    } catch (err) {
      console.error('Export error:', err);
      toast.error('Failed to export image.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleProceedToPrint = async () => {
    setIsExporting(true);
    const exportInput = {
      template: selectedTemplate,
      capturedPhotos: capturedSlots,
      editorConfig,
      format: 'image/png',
      scale: 2,
    };
    let dbSession = null;
    try {
      const result = await exportCompositionImage(exportInput);

      // Save edited composition separately from originals in SQLite & storage
      if (dbBridge.isAvailable()) {
        try {
          dbSession = await ensureDbSession(selectedTemplate);
          if (dbSession?.id) {
            const saved = await dbBridge.saveSessionComposition({
              sessionId: dbSession.id,
              dataUrl: result.dataUrl,
            });
            if (saved?.editedPath) {
              setCompositionPath(saved.editedPath);
            }
          }
        } catch (dbErr) {
          console.warn('Could not save composition to DB:', dbErr);
        }
      }

      // Bind the export to the session that will print it. This keeps a valid
      // unchanged export reusable on the Print Preview screen.
      setFinalExportedImage(result.dataUrl, {
        format: 'image/png',
        fingerprint: buildCompositionFingerprint({
          template: exportInput.template,
          capturedSlots: exportInput.capturedPhotos,
          editorConfig: exportInput.editorConfig,
          sessionId: dbSession?.id || activeDbSession?.id || null,
        }),
      });

      navigate('/booth/print');
    } catch (err) {
      console.error('Could not prepare the final composition:', err);
      toast.error('Could not export the edited photo. Please try again.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-6 py-6 lg:grid-cols-12">
      {/* LEFT: Real-Time HTML5 Canvas Live Composition Preview */}
      <div className="flex flex-col items-center justify-between rounded-3xl border border-white/15 bg-black/30 p-5 backdrop-blur-md lg:col-span-6">
        {/* Top Preview Controls Bar: Undo / Redo / Reset / Zoom */}
        <div className="flex w-full flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              title="Undo edit (Ctrl+Z)"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              title="Redo edit (Ctrl+Y)"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <Redo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleResetEdits}
              title="Reset All Edits"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset All
            </button>
          </div>

          {/* Transform shortcuts: Rotate, Flip, Zoom */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleRotate}
              title="Rotate 90 degrees"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
            >
              <RotateCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleFlipHorizontal}
              title="Flip Horizontally"
              className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border transition ${
                editorConfig.globalFlipH
                  ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#D4AF37]'
                  : 'border-transparent bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <FlipHorizontal className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => handleZoom(0.1)}
              title="Zoom In"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => handleZoom(-0.1)}
              title="Zoom Out"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Live Canvas Mount */}
        <div className="my-3 flex flex-1 w-full items-center justify-center overflow-hidden p-2">
          <div className="relative flex items-center justify-center rounded-2xl shadow-2xl ring-2 ring-[#D4AF37]/50 bg-black/40 p-1">
            <canvas
              ref={canvasCallbackRef}
              className="max-h-[58vh] max-w-full rounded-xl object-contain drop-shadow-2xl"
            />
          </div>
        </div>

        {/* Canvas Footer Bar: Export PNG/JPEG buttons */}
        <div className="flex w-full items-center justify-between border-t border-white/10 pt-3 text-xs text-emerald-200/80">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-white">{selectedTemplate.name}</span>
            <span className="font-mono text-[10px] text-slate-400">
              {selectedTemplate.dimensionsLabel}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value)}
              className="cursor-pointer rounded-lg border border-white/20 bg-black/40 px-2 py-1 text-xs text-white focus:outline-none"
            >
              <option value="image/png">PNG (Lossless)</option>
              <option value="image/jpeg">JPEG (High Quality)</option>
            </select>

            <button
              type="button"
              onClick={handleExportDownload}
              disabled={isExporting}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D4AF37]/50 bg-[#D4AF37]/20 px-3 py-1.5 text-xs font-semibold text-[#FEF3C7] transition hover:bg-[#D4AF37]/30 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
          </div>
        </div>
      </div>

      {/* RIGHT: Studio Customization Tools & Inspector */}
      <div className="flex flex-col justify-between rounded-3xl border border-white/15 bg-white p-6 text-[#0F172A] shadow-2xl lg:col-span-6">
        <div>
          {/* Editor Tool Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 pb-3">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition whitespace-nowrap ${
                    isActive
                      ? 'bg-[#064E3B] text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-[#064E3B]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: Photo Adjustments (Brightness, Contrast, Saturation, Warmth, Exposure, Blur) */}
          {activeTab === 'adjust' && (
            <div className="mt-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-wider text-slate-500 uppercase">
                  Fine Image Adjustments
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditorConfig((prev) => ({
                        ...prev,
                        adjustments: {
                          ...prev.adjustments,
                          brightness: Math.min(50, (prev.adjustments.brightness || 0) + 15),
                          exposure: Math.min(40, (prev.adjustments.exposure || 0) + 12),
                          contrast: Math.min(50, (prev.adjustments.contrast || 0) + 6),
                        },
                      }));
                      toast.success('Applied Studio Brightness Boost!');
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#D4AF37]/60 bg-[#FEF9E7] px-2.5 py-1 text-xs font-bold text-[#926B07] transition hover:bg-[#D4AF37]/20"
                    title="Quickly brighten dark webcam photos"
                  >
                    <Sparkles className="h-3 w-3 text-[#D4AF37]" />
                    Studio Boost
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditorConfig((prev) => ({
                        ...prev,
                        adjustments: { ...DEFAULT_ADJUSTMENTS },
                      }));
                    }}
                    className="cursor-pointer text-xs font-semibold text-[#059669] hover:underline"
                  >
                    Reset Sliders
                  </button>
                </div>
              </div>

              {[
                { key: 'brightness', label: 'Brightness', min: -50, max: 50, unit: '%' },
                { key: 'contrast', label: 'Contrast', min: -50, max: 50, unit: '%' },
                { key: 'saturation', label: 'Saturation', min: -100, max: 100, unit: '%' },
                { key: 'warmth', label: 'Warmth (Color Temp)', min: -50, max: 50, unit: '°' },
                { key: 'exposure', label: 'Exposure', min: -40, max: 40, unit: 'ev' },
                { key: 'blur', label: 'Soft Blur Focus', min: 0, max: 10, unit: 'px' },
              ].map(({ key, label, min, max, unit }) => {
                const val = editorConfig.adjustments[key] ?? 0;
                return (
                  <div key={key} className="space-y-1">
                    <div className="flex justify-between text-xs font-medium text-slate-700">
                      <span>{label}</span>
                      <span className="font-mono text-[#064E3B] font-bold">
                        {val > 0 ? `+${val}` : val}
                        {unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      value={val}
                      onChange={(e) => handleAdjustmentChange(key, e.target.value)}
                      onMouseUp={handleAdjustmentCommit}
                      onTouchEnd={handleAdjustmentCommit}
                      className="h-1.5 w-full cursor-pointer accent-[#064E3B]"
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB 2: Filters (Original, B&W, Vintage, Warm, Cool, Soft) */}
          {activeTab === 'filters' && (
            <div className="mt-5 space-y-3">
              <span className="text-xs font-bold tracking-wider text-slate-500 uppercase">
                Studio Filter Presets
              </span>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {PHOTO_FILTERS.map((f) => {
                  const isSelected = editorConfig.filterId === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleSelectFilter(f)}
                      className={`flex cursor-pointer flex-col rounded-2xl border p-3 text-left transition ${
                        isSelected
                          ? 'border-[#064E3B] bg-emerald-50 text-[#064E3B] ring-2 ring-[#064E3B]/20'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-bold text-xs">{f.name}</span>
                      <span className="mt-1 text-[10px] text-slate-500 line-clamp-2">
                        {f.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: Theme Frames (Wedding lace, Birthday confetti, Christmas pine, Minimalist noir, Gold filigree) */}
          {activeTab === 'frames' && (
            <div className="mt-5 space-y-3">
              <span className="text-xs font-bold tracking-wider text-slate-500 uppercase">
                Decorative Frames &amp; Borders
              </span>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {THEME_FRAMES.map((frame) => {
                  const isSelected = editorConfig.frameId === frame.id;
                  return (
                    <button
                      key={frame.id}
                      type="button"
                      onClick={() => {
                        setEditorConfig((prev) => ({ ...prev, frameId: frame.id }));
                        toast.success(`Frame: ${frame.name}`);
                      }}
                      className={`flex cursor-pointer flex-col justify-between rounded-2xl border p-3 text-left transition ${
                        isSelected
                          ? 'border-[#064E3B] bg-emerald-50 text-[#064E3B] ring-2 ring-[#064E3B]/20'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300'
                      }`}
                    >
                      <div>
                        <span className="text-xs font-bold">{frame.name}</span>
                        <span className="block text-[10px] text-slate-400 mt-0.5">
                          {frame.category}
                        </span>
                      </div>
                      <div
                        className="mt-2 h-4 w-full rounded border"
                        style={{ borderColor: frame.borderColor || '#D4AF37' }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: Backgrounds & Themes */}
          {activeTab === 'bg' && (
            <div className="mt-5 space-y-3">
              <span className="text-xs font-bold tracking-wider text-slate-500 uppercase">
                Canvas Palette &amp; Background
              </span>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {EDITOR_BACKGROUNDS.map((bg) => {
                  const isSelected = editorConfig.backgroundId === bg.id;
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() => {
                        setEditorConfig((prev) => ({
                          ...prev,
                          backgroundId: bg.id,
                          textColor: bg.text,
                        }));
                      }}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border p-3 text-left transition ${
                        isSelected
                          ? 'border-[#064E3B] bg-emerald-50 text-[#064E3B] ring-2 ring-[#064E3B]/20'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300'
                      }`}
                    >
                      <span
                        className="h-6 w-6 shrink-0 rounded-full border border-black/15 shadow-xs"
                        style={{ background: bg.value }}
                      />
                      <span className="text-xs font-bold truncate">{bg.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 5: Typography & Branding */}
          {activeTab === 'text' && (
            <div className="mt-5 space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700">Custom Event Title</label>
                <input
                  type="text"
                  value={editorConfig.customCaption}
                  onChange={(e) =>
                    setEditorConfig((prev) => ({ ...prev, customCaption: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-[#0F172A] focus:border-[#059669] focus:outline-none"
                  placeholder="Event Title"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700">Font Family</label>
                  <select
                    value={editorConfig.fontFamily}
                    onChange={(e) =>
                      setEditorConfig((prev) => ({ ...prev, fontFamily: e.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold focus:outline-none"
                  >
                    {FONT_FAMILIES.map((f) => (
                      <option key={f.id} value={f.value}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700">Alignment</label>
                  <div className="mt-1 flex gap-1 rounded-xl bg-slate-100 p-1">
                    {[
                      { id: 'left', icon: AlignLeft },
                      { id: 'center', icon: AlignCenter },
                      { id: 'right', icon: AlignRight },
                    ].map((align) => {
                      const Icon = align.icon;
                      return (
                        <button
                          key={align.id}
                          type="button"
                          onClick={() =>
                            setEditorConfig((prev) => ({ ...prev, textAlign: align.id }))
                          }
                          className={`flex flex-1 cursor-pointer items-center justify-center rounded-lg py-1 transition ${
                            editorConfig.textAlign === align.id
                              ? 'bg-white shadow-xs text-[#064E3B]'
                              : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
                <span className="text-xs font-semibold text-slate-700">Studio Watermark</span>
                <input
                  type="checkbox"
                  checked={editorConfig.showWatermark}
                  onChange={(e) =>
                    setEditorConfig((prev) => ({ ...prev, showWatermark: e.target.checked }))
                  }
                  className="h-4 w-4 rounded accent-[#064E3B]"
                />
              </div>
            </div>
          )}

          {/* TAB 6: Stickers & Embellishments */}
          {activeTab === 'stickers' && (
            <div className="mt-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-wider text-slate-500 uppercase">
                  Click to Stamp on Canvas
                </span>
                <button
                  type="button"
                  onClick={handleRemoveStickers}
                  className="cursor-pointer text-xs font-semibold text-rose-600 hover:underline"
                >
                  Clear All
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                {EDITOR_STICKERS.map((stk) => (
                  <button
                    key={stk.id}
                    type="button"
                    onClick={() => handleAddSticker(stk)}
                    className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 py-3 text-center transition hover:border-[#D4AF37] hover:bg-[#FEF9E7]"
                  >
                    <span className="text-2xl">{stk.unicode}</span>
                    <span className="mt-1 text-[10px] font-semibold text-slate-600">
                      {stk.label.split(' ')[0]}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Action Bar: Back to Camera & Proceed to Print Preview */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={handleBackToCamera}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Camera
          </button>

          <button
            type="button"
            onClick={handleProceedToPrint}
            disabled={isExporting}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-[#064E3B] to-[#059669] px-7 py-3 text-sm font-bold text-white shadow-md transition hover:brightness-105"
          >
            Continue to Print
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {dialog}
    </div>
  );
}
