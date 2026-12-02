import { createElement, useCallback, useRef, useState } from 'react';
import ConfirmDialog from '../components/ui/ConfirmDialog.jsx';

/**
 * Promise-based confirmation hook.
 *
 * const { confirm, dialog } = useConfirmDialog();
 * const ok = await confirm({ title, message, confirmLabel });
 * if (!ok) return;
 *
 * {dialog} must be rendered in the component tree.
 */
export function useConfirmDialog() {
  const [request, setRequest] = useState(null);
  const pendingRef = useRef(null);

  const confirm = useCallback((options) => {
    if (pendingRef.current) {
      pendingRef.current.resolve(false);
    }

    return new Promise((resolve) => {
      const next = { ...options, resolve };
      pendingRef.current = next;
      setRequest(next);
    });
  }, []);

  const settle = useCallback((result) => {
    const current = pendingRef.current;
    if (!current) return;
    pendingRef.current = null;
    current.resolve(result);
    setRequest(null);
  }, []);

  const dialog = createElement(ConfirmDialog, {
    open: Boolean(request),
    title: request?.title,
    subtitle: request?.subtitle,
    message: request?.message,
    details: request?.details,
    confirmLabel: request?.confirmLabel,
    cancelLabel: request?.cancelLabel,
    tone: request?.tone,
    onCancel: () => settle(false),
    onConfirm: () => settle(true),
  });

  return { confirm, dialog };
}
