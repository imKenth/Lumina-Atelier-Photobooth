import { X } from 'lucide-react';

export function Card({ children, className = '' }) {
  return (
    <div
      className={`rounded-2xl border border-emerald-950/10 bg-white shadow-sm ${className}`}
    >
      {children}
    </div>
  );
}

const BADGE_STYLES = {
  emerald: 'bg-emerald-50 text-[#064E3B] ring-1 ring-emerald-600/20',
  gold: 'bg-[#FEF9E7] text-[#926B07] ring-1 ring-[#C9A227]/35',
  slate: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200',
  rose: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
  amber: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
};

export function Badge({ children, variant = 'emerald', className = '' }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        BADGE_STYLES[variant] || BADGE_STYLES.emerald
      } ${className}`}
    >
      {children}
    </span>
  );
}

const BUTTON_VARIANTS = {
  primary:
    'bg-[#064E3B] text-white hover:bg-[#065F46] shadow-sm ring-1 ring-[#064E3B]',
  gold:
    'bg-[#C9A227] text-white hover:bg-[#B38E1E] shadow-sm ring-1 ring-[#C9A227]',
  secondary:
    'bg-white text-[#064E3B] hover:bg-emerald-50/70 ring-1 ring-emerald-950/15',
  outline:
    'bg-white text-slate-700 hover:bg-slate-50 hover:text-[#064E3B] ring-1 ring-slate-200',
  ghost: 'bg-transparent text-slate-600 hover:bg-slate-100 hover:text-[#064E3B]',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 shadow-sm',
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}) {
  const sizes = {
    sm: 'px-3 py-1.5 text-xs rounded-xl',
    md: 'px-4 py-2.5 text-sm rounded-xl',
    lg: 'px-6 py-3.5 text-base rounded-2xl',
    xl: 'px-8 py-4 text-lg rounded-2xl',
  };

  return (
    <button
      type={type}
      className={`inline-flex cursor-pointer items-center justify-center gap-2 font-semibold transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 ${
        BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary
      } ${sizes[size] || sizes.md} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function StatCard({
  title,
  label,
  value,
  trend,
  sub,
  icon: Icon,
  accent = 'emerald',
}) {
  const heading = title || label;
  const note = trend || sub;
  const iconBg =
    accent === 'gold'
      ? 'bg-[#FEF9E7] text-[#C9A227] ring-1 ring-[#C9A227]/30'
      : 'bg-emerald-50 text-[#064E3B] ring-1 ring-emerald-600/15';

  return (
    <Card className="p-5 transition hover:border-[#C9A227]/40">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
            {heading}
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-[#0F172A]">
            {value}
          </p>
          {note && (
            <p className="mt-1.5 text-xs font-medium text-[#059669]">{note}</p>
          )}
        </div>
        {Icon && (
          <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${iconBg}`}>
            <Icon className="h-5 w-5" />
          </div>
        )}
      </div>
    </Card>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#064E3B]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <Card className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {Icon && (
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-[#064E3B] ring-1 ring-[#C9A227]/30">
          <Icon className="h-7 w-7" />
        </div>
      )}
      <h3 className="mt-4 text-base font-semibold text-[#0F172A]">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = 'max-w-lg',
  role = 'dialog',
  ariaLabel,
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role={role}
      aria-modal="true"
      aria-label={ariaLabel}
    >
      <div className={`w-full ${maxWidth} rounded-2xl border border-emerald-950/10 bg-white shadow-2xl`}>
        <div className="flex items-start justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h3 className="text-lg font-semibold text-[#064E3B]">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 px-6 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
