"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { PictureDto } from "@/lib/services/pictures";
import { DeleteConfirm } from "./DeleteConfirm";
import { PictureViewer } from "./PictureViewer";
import { formatAdded, labelFor } from "./gallery-grid";

/** One gallery tile: thumbnail, open-in-viewer and delete (with confirmation). Images come from the API, never from the DB directly. */
export function PictureCard({ picture: p, position }: { picture: PictureDto; position: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const src = `/api/pictures/${p.id}/image`;
  const label = labelFor(p, position);
  const added = formatAdded(p.createdAt);

  function cancel() {
    setConfirming(false);
    deleteRef.current?.focus();
  }

  async function remove() {
    setError(null);
    setDeleting(true);
    try {
      const res = await fetch(`/api/pictures/${p.id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error();
      setConfirming(false);
      setOpen(false);
      setRemoved(true); // hides cards that were added by "Load more" (client state)
      router.refresh(); // re-renders the server-rendered first page
    } catch {
      setConfirming(false);
      setError("Could not delete the picture. Please try again.");
      deleteRef.current?.focus();
    } finally {
      setDeleting(false);
    }
  }

  if (removed) return null;

  return (
    <li data-testid="picture-card" className="group overflow-hidden rounded-2xl border border-line bg-surface">
      <button
        ref={openerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Open ${label}`}
        data-testid="open-picture"
        className="block w-full bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- bytes come from our own decrypting API route */}
        <img
          src={src}
          alt={label}
          loading="lazy"
          decoding="async"
          className="aspect-square w-full object-cover transition group-hover:scale-[1.03] motion-reduce:transition-none"
        />
      </button>
      <div className="flex items-center justify-between gap-2 p-3">
        <div className="min-w-0">
          <span className="block truncate text-sm" title={p.title} data-testid="picture-title">
            {p.title || "Untitled"}
          </span>
          {added && (
            <time dateTime={p.createdAt} data-testid="picture-date" className="block truncate text-xs text-muted">
              {added}
            </time>
          )}
        </div>
        <button
          ref={deleteRef}
          type="button"
          onClick={() => setConfirming(true)}
          disabled={deleting}
          aria-label={`Delete ${label}`}
          data-testid="delete-button"
          className="min-h-11 min-w-11 rounded-full px-2 text-sm text-danger hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger disabled:opacity-50"
        >
          Delete
        </button>
      </div>
      {error && (
        <p role="alert" data-testid="delete-error" className="px-3 pb-3 text-sm text-danger">
          {error}
        </p>
      )}

      {confirming && (
        <DeleteConfirm
          id={p.id}
          question={`Delete “${p.title || "Untitled picture"}”?`}
          deleting={deleting}
          onConfirm={remove}
          onCancel={cancel}
        />
      )}

      {open && <PictureViewer picture={p} label={label} onClose={() => setOpen(false)} returnFocusRef={openerRef} />}
    </li>
  );
}
