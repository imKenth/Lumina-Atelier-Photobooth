import { useEffect, useRef } from 'react';
import { EDITOR_BACKGROUNDS, THEME_FRAMES } from '../../data/editorAssets.js';
import { renderTemplateCompositionToCanvas } from '../../services/canvasExportEngine.js';

/**
 * Live composition preview.
 *
 * This intentionally uses the same canvas renderer as the editor and final
 * export. The previous DOM preview read different config keys and filter ids,
 * which made the preview disagree with the printed composition.
 */
export function PhotoStripPreview({
  template,
  capturedSlots = [],
  editorConfig = {},
  compact = false,
}) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !template) return undefined;

    const signal = { cancelled: false };
    renderTemplateCompositionToCanvas(canvas, {
      template,
      capturedPhotos: capturedSlots,
      editorConfig,
      exportScale: compact ? 0.24 : 0.36,
      signal,
    }).catch((err) => {
      if (!signal.cancelled) console.warn('Preview render failed:', err);
    });

    return () => {
      signal.cancelled = true;
    };
  }, [capturedSlots, compact, editorConfig, template]);

  const background =
    EDITOR_BACKGROUNDS.find((item) => item.id === editorConfig.backgroundId) ||
    EDITOR_BACKGROUNDS[0];
  const frame =
    THEME_FRAMES.find((item) => item.id === editorConfig.frameId) || THEME_FRAMES[0];
  const isLandscape = template?.orientation === 'Landscape';

  return (
    <div
      className={`overflow-hidden rounded-2xl border-2 p-2.5 shadow-lg transition-all ${
        isLandscape ? 'w-full max-w-md' : compact ? 'w-56' : 'w-full max-w-[280px]'
      }`}
      style={{
        backgroundColor: background.value,
        borderColor: frame.borderColor || '#D4AF37',
      }}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`${template?.name || 'Photo'} composition preview`}
        className="mx-auto block h-auto w-full rounded-lg shadow-sm"
      />
    </div>
  );
}

export default PhotoStripPreview;
