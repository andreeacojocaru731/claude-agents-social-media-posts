"use client";

import { useEffect, useRef } from "react";

/**
 * US-7 delete confirmation, shared by the gallery tiles and the owner duplicates page.
 * Cancel (button, Escape, click outside) keeps the picture; focus starts on Cancel and stays inside.
 */
export function DeleteConfirm({
  id,
  question,
  detail = "This permanently removes the picture. It cannot be undone.",
  warning,
  deleting,
  onConfirm,
  onCancel,
}: {
  id: string;
  question: string;
  detail?: string;
  /** Extra emphasised warning (e.g. last copy of a picture). */
  warning?: string;
  deleting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !deleting && onCancel();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [deleting, onCancel]);

  // Keep keyboard focus inside the two-button confirmation.
  function trapTab(e: React.KeyboardEvent) {
    if (e.key !== "Tab") return;
    const first = cancelRef.current;
    const last = confirmRef.current;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`confirm-${id}`}
      data-testid="delete-confirm"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={() => !deleting && onCancel()}
      onKeyDown={trapTab}
    >
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5" onClick={(e) => e.stopPropagation()}>
        <p id={`confirm-${id}`} className="font-medium">
          {question}
        </p>
        {warning && (
          <p data-testid="owner-delete-last-warning" className="mt-2 text-sm font-medium text-danger">
            {warning}
          </p>
        )}
        <p className="mt-1 text-sm text-muted">{detail}</p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            ref={cancelRef}
            type="button"
            autoFocus
            onClick={onCancel}
            disabled={deleting}
            data-testid="delete-cancel"
            className="min-h-11 rounded-full border border-line px-5 hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            disabled={deleting}
            aria-busy={deleting}
            data-testid="delete-confirm-button"
            className="min-h-11 rounded-full bg-danger px-5 font-medium text-danger-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger focus-visible:ring-offset-2 disabled:opacity-50"
          >
            {deleting ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}
