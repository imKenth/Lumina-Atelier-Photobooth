import { AlertTriangle, Info } from 'lucide-react';
import { Button, Modal } from './UiComponents.jsx';

const TONES = {
  danger: {
    icon: AlertTriangle,
    iconClass: 'bg-rose-50 text-rose-600 ring-1 ring-rose-200',
    button: 'danger',
  },
  warning: {
    icon: AlertTriangle,
    iconClass:
      'bg-amber-50 text-amber-600 ring-1 ring-amber-200',
    button: 'gold',
  },
  info: {
    icon: Info,
    iconClass:
      'bg-emerald-50 text-[#064E3B] ring-1 ring-emerald-600/20',
    button: 'primary',
  },
};

/**
 * Shared destructive-action confirmation used across customer and admin flows.
 */
export default function ConfirmDialog({
  open,
  onCancel,
  onConfirm,
  title = 'Are you sure?',
  subtitle,
  message,
  details,
  confirmLabel = 'Continue',
  cancelLabel = 'Cancel',
  tone = 'danger',
}) {
  if (!open) return null;

  const variant = TONES[tone] || TONES.danger;
  const Icon = variant.icon;

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      subtitle={subtitle}
      maxWidth="max-w-md"
      role="alertdialog"
      ariaLabel={title}
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={variant.button} size="sm" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${variant.iconClass}`}
        >
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0 space-y-2">
          <p className="text-sm leading-relaxed text-slate-700">{message}</p>
          {details && <p className="text-xs leading-relaxed text-slate-500">{details}</p>}
        </div>
      </div>
    </Modal>
  );
}
