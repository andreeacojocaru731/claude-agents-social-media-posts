"use client";

import { useEffect, useRef } from "react";
import type { PictureDto } from "@/lib/services/pictures";
import { formatAdded } from "./gallery-grid";

/**
 * Full-size viewer overlay (docs/design/duplicate-upload.md s. 2). Shared by the gallery tiles and the duplicate
 * notice. No navigation and no URL change: the page behind keeps its scroll position.
 */
export function PictureViewer({
  picture: p,
  label,
  onClose,
  returnFocusRef,
}: {
  picture: Pick<PictureDto, "id" | "title" | "createdAt">;
  label: string;
  onClose: () => void;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const returnRef = useRef(returnFocusRef);
  returnRef.current = returnFocusRef;
  const src = `/api/pictures/${p.id}/image`;
  const added = formatAdded(p.createdAt);

  function finish() {
    onCloseRef.current();
    const target = returnRef.current?.current;
    if (target && document.contains(target)) target.focus();
    else (document.querySelector('[data-testid="file-input"]') as HTMLElement | null)?.focus();
  }
  const finishRef = useRef(finish);
  finishRef.current = finish;

  useEffect(() => {
    closeRef.current?.focus();
    const scrollY = window.scrollY;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finishRef.current();
      // Close is the only focusable element: keep focus on it.
      if (e.key === "Tab") {
        e.preventDefault();
        closeRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      window.scrollTo(0, scrollY);
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-testid="viewer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={finish}
    >
      <div className="max-h-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element -- bytes come from our own decrypting API route */}
        <img src={src} alt={label} className="max-h-[80vh] rounded-2xl bg-surface object-contain" />
        <div className="mt-3 flex items-center justify-between gap-4 text-white">
          <div className="min-w-0">
            <span className="block truncate">{p.title || "Untitled"}</span>
            {added && (
              <time dateTime={p.createdAt} data-testid="viewer-date" className="block truncate text-sm text-white/80">
                {added}
              </time>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={finish}
            data-testid="viewer-close"
            className="min-h-11 rounded-full bg-white/15 px-5 hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
