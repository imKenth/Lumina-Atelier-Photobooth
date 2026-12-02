import {
  ArrowLeft,
  ArrowRight,
  Check,
  Grid,
  Layers,
  Sparkles,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useBoothSession } from '../../features/booth/BoothSessionContext.jsx';
import { useConfirmDialog } from '../../hooks/useConfirmDialog.js';
import {
  countCapturedPhotos,
  photoLossMessage,
  templateSwitchMessage,
} from '../../services/confirmationMessages.js';
import { getTemplateSwitchImpact } from '../../services/templateLayout.js';

// Interactive wireframe preview for each layout type
function LayoutWireframe({ layoutType, orientation }) {
  const isLandscape = orientation === 'Landscape';

  if (layoutType === '2x2') {
    return (
      <div className="grid h-24 w-20 grid-cols-2 gap-1 rounded-lg border border-[#C9A227]/40 bg-white p-1.5 shadow-xs">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="rounded-xs bg-emerald-100/90 border border-emerald-300" />
        ))}
      </div>
    );
  }

  if (layoutType === 'strip-3-vertical') {
    return (
      <div className="flex h-24 w-12 flex-col gap-1 rounded-lg border border-[#C9A227]/40 bg-white p-1.5 shadow-xs">
        {[1, 2, 3].map((n) => (
          <div key={n} className="flex-1 rounded-xs bg-emerald-100/90 border border-emerald-300" />
        ))}
      </div>
    );
  }

  if (layoutType === 'strip-4-vertical') {
    return (
      <div className="flex h-24 w-12 flex-col gap-1 rounded-lg border border-[#C9A227]/40 bg-white p-1.5 shadow-xs">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="flex-1 rounded-xs bg-emerald-100/90 border border-emerald-300" />
        ))}
      </div>
    );
  }

  if (layoutType === 'strip-3-horizontal') {
    return (
      <div className="grid h-16 w-28 grid-cols-3 gap-1 rounded-lg border border-[#C9A227]/40 bg-white p-1.5 shadow-xs">
        {[1, 2, 3].map((n) => (
          <div key={n} className="rounded-xs bg-emerald-100/90 border border-emerald-300" />
        ))}
      </div>
    );
  }

  if (layoutType === 'portrait-editorial') {
    return (
      <div className="flex h-24 w-20 flex-col gap-1 rounded-lg border border-[#C9A227]/40 bg-white p-1.5 shadow-xs">
        <div className="flex-[2] rounded-xs bg-emerald-200/90 border border-emerald-400" />
        <div className="grid flex-1 grid-cols-2 gap-1">
          <div className="rounded-xs bg-emerald-100/90 border border-emerald-300" />
          <div className="rounded-xs bg-emerald-100/90 border border-emerald-300" />
        </div>
      </div>
    );
  }

  if (layoutType === 'landscape-postcard') {
    return (
      <div className="grid h-18 w-28 grid-cols-2 gap-1 rounded-lg border border-[#C9A227]/40 bg-white p-1.5 shadow-xs">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="rounded-xs bg-emerald-100/90 border border-emerald-300" />
        ))}
      </div>
    );
  }

  // Single Hero Photo
  return (
    <div className="flex h-24 w-20 items-center justify-center rounded-lg border border-[#C9A227]/40 bg-white p-1.5 shadow-xs">
      <div className="h-full w-full rounded-xs bg-[#FEF9E7] border border-[#D4AF37] flex items-center justify-center text-[10px] font-bold text-[#D4AF37]">
        1 HERO
      </div>
    </div>
  );
}

export default function TemplateSelectPage() {
  const navigate = useNavigate();
  const { templates, selectedTemplateId, selectTemplate, capturedSlots } =
    useBoothSession();
  const { confirm, dialog } = useConfirmDialog();

  const activeTemplates = templates.filter((t) => t.active);

  const handleSelect = async (template) => {
    if (template.id === selectedTemplateId) return;

    const impact = getTemplateSwitchImpact(capturedSlots, template);
    if (impact.removedCount > 0) {
      const confirmed = await confirm({
        title: 'Switch template?',
        subtitle: template.name,
        message: templateSwitchMessage({
          preservedCount: impact.preservedCount,
          removedCount: impact.removedCount,
          templateName: template.name,
        }),
        details:
          'Photos stay in their original numbered slots. Only slots removed by the new layout are cleared.',
        confirmLabel: 'Switch Template',
        cancelLabel: 'Keep Photos',
        tone: 'warning',
      });
      if (!confirmed) return;
    }

    // selectTemplate keeps compatible photos, clears incompatible slots and
    // rebinds the remaining photos to a fresh database session for this layout.
    selectTemplate(template.id);
    const kept = impact.preservedCount
      ? ` Kept ${impact.preservedCount} matching ${impact.preservedCount === 1 ? 'photo' : 'photos'}.`
      : '';
    toast.success(
      `Selected "${template.name}" (${template.shots} ${template.shots === 1 ? 'shot' : 'shots'}).${kept}`
    );
  };

  const handleBackToWelcome = async () => {
    const photoCount = countCapturedPhotos(capturedSlots);
    if (photoCount > 0) {
      const confirmed = await confirm({
        title: 'Back to Welcome?',
        message: photoLossMessage(photoCount, 'return to the welcome screen'),
        details: 'Tap to Start will reset this booth before the next customer.',
        confirmLabel: 'Go Back',
        cancelLabel: 'Stay Here',
        tone: 'warning',
      });
      if (!confirmed) return;
    }
    navigate('/booth');
  };

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col justify-between gap-6 px-6 py-8">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wider text-[#D4AF37] uppercase">
              Step 1 of 4 • Template Layouts
            </p>
            <h1 className="mt-1 text-3xl font-bold text-white">Choose Your Photobooth Format</h1>
            <p className="mt-1 text-sm text-emerald-100/80">
              Select from vertical strips, balanced grids, horizontal postcards, or hero portraits.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-xs font-medium text-emerald-100">
            <Layers className="h-4 w-4 text-[#D4AF37]" />
            {activeTemplates.length} Available Event Formats
          </div>
        </div>

        {/* 7-Template Catalog Grid */}
        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {activeTemplates.map((tpl) => {
            const isSelected = tpl.id === selectedTemplateId;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelect(tpl)}
                className={`group flex cursor-pointer flex-col justify-between rounded-2xl border p-4 text-left transition ${
                  isSelected
                    ? 'border-[#D4AF37] bg-white text-[#0F172A] shadow-xl ring-2 ring-[#D4AF37]/60'
                    : 'border-white/15 bg-white/10 text-white hover:border-[#D4AF37]/50 hover:bg-white/15'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <LayoutWireframe layoutType={tpl.layoutType} orientation={tpl.orientation} />
                  {isSelected ? (
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#064E3B] text-white">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  ) : (
                    <span className="rounded-full bg-black/25 px-2 py-0.5 text-[10px] font-semibold text-emerald-100">
                      {tpl.shots} {tpl.shots === 1 ? 'Shot' : 'Shots'}
                    </span>
                  )}
                </div>

                <div className="mt-4">
                  <h2 className="text-sm font-bold truncate">{tpl.name}</h2>
                  <p
                    className={`mt-1 text-xs line-clamp-2 ${
                      isSelected ? 'text-slate-600' : 'text-emerald-100/75'
                    }`}
                  >
                    {tpl.description}
                  </p>
                  <div
                    className={`mt-3 flex items-center justify-between border-t pt-2 text-[10px] font-medium ${
                      isSelected
                        ? 'border-slate-100 text-slate-500'
                        : 'border-white/10 text-emerald-200/75'
                    }`}
                  >
                    <span>{tpl.orientation}</span>
                    <span className="font-mono">{tpl.aspectRatio}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Touch Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
        <button
          type="button"
          onClick={handleBackToWelcome}
          className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-white/10 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-white/20"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Welcome
        </button>

        <button
          type="button"
          onClick={() => navigate('/booth/camera')}
          className="inline-flex cursor-pointer items-center gap-2.5 rounded-2xl bg-[#D4AF37] px-8 py-4 text-base font-bold text-[#022C22] shadow-lg transition hover:brightness-105"
        >
          Continue to Camera
          <ArrowRight className="h-5 w-5" />
        </button>
      </div>

      {dialog}
    </div>
  );
}
