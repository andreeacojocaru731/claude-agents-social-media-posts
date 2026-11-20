"use client";

import { useRef, useState } from "react";
import type { DuplicateGroup } from "@/lib/services/owner-tools";
import { DeleteConfirm } from "./DeleteConfirm";
import { PictureViewer } from "./PictureViewer";
import { formatAdded, typeLabel } from "./gallery-grid";

type Pic = DuplicateGroup["pictures"][number];

/** Owner page island (ADR-0004 s. 10.2): groups of identical pictures, each with a Delete that uses the US-7 confirmation. */
export function DuplicateGroups({ groups }: { groups: DuplicateGroup[] }) {
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<{ pic: Pic; remaining: number } | null>(null);
  const [viewing, setViewing] = useState<Pic | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const deleteRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  async function confirmDelete() {
    if (!pending) return;
    const id = pending.pic.id;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/pictures/${id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error();
      setGone((g) => new Set(g).add(id));
      setStatus("Picture deleted.");
      setPending(null);
    } catch {
      setError("Could not delete the picture. Please try again.");
      setPending(null);
    } finally {
      setDeleting(false);
    }
  }

  if (groups.length === 0) {
    return (
      <div data-testid="owner-empty" className="rounded-3xl border border-dashed border-line bg-surface p-10 text-center">
        <h2 className="text-lg font-medium">No identical pictures found</h2>
        <p className="mt-1 text-muted">No exact copies found. You are all set.</p>
        <a href="/" className="mt-4 inline-flex min-h-11 items-center rounded-full px-5 underline">
          Back to the gallery
        </a>
      </div>
    );
  }

  return (
    <>
      <p role="status" data-testid="owner-delete-status" className="sr-only">
        {status}
      </p>
      {error && (
        <p role="alert" data-testid="owner-delete-error" className="mb-4 text-sm text-danger">
          {error}
        </p>
      )}
      <ul className="space-y-8">
        {groups.map((g, gi) => {
          const left = g.pictures.filter((p) => !gone.has(p.id));
          return (
            <li key={g.pictures[0].id} data-testid="owner-group">
              <h2 className="mb-3 font-medium">
                Group {gi + 1}: {left.length} {left.length === 1 ? "picture" : "pictures"}
              </h2>
              {left.length <= 1 && (
                <p data-testid="owner-group-done" className="mb-3 text-sm text-muted">
                  Only one copy left. Nothing more to do for this group.
                </p>
              )}
              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {left.map((p, pi) => {
                  const when = formatAdded(p.createdAt);
                  return (
                    <li key={p.id} data-testid="owner-picture" className="overflow-hidden rounded-2xl border border-line bg-surface">
                      <button
                        type="button"
                        onClick={() => setViewing(p)}
                        aria-label={`Open picture ${pi + 1} of ${left.length} in group ${gi + 1}`}
                        data-testid="owner-open"
                        className="block w-full bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- bytes come from our own decrypting API route */}
                        <img
                          src={`/api/pictures/${p.id}/image`}
                          alt={`Picture added ${when}, ${typeLabel(p.mimeType)}`}
                          loading="lazy"
                          className="aspect-square w-full bg-surface object-contain"
                        />
                      </button>
                      <div className="flex items-center justify-between gap-2 p-3">
                        <div className="min-w-0 text-sm">
                          <time dateTime={p.createdAt} className="block truncate">
                            {when}
                          </time>
                          <span className="inline-block rounded-full border border-line px-2 text-xs text-muted">{typeLabel(p.mimeType)}</span>
                        </div>
                        <button
                          ref={(el) => {
                            deleteRefs.current[p.id] = el;
                          }}
                          type="button"
                          onClick={() => setPending({ pic: p, remaining: left.length })}
                          aria-label={`Delete picture ${pi + 1} of ${left.length} in group ${gi + 1}`}
                          data-testid="owner-delete"
                          className="min-h-11 min-w-11 rounded-full border border-line px-3 text-sm text-danger hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>

      {pending && (
        <DeleteConfirm
          id={pending.pic.id}
          question={
            pending.remaining <= 1
              ? "Delete the last copy of this picture?"
              : `Delete the picture added ${formatAdded(pending.pic.createdAt)} (${typeLabel(pending.pic.mimeType)})?`
          }
          warning={pending.remaining <= 1 ? "This is the last copy. The picture will be gone completely." : undefined}
          deleting={deleting}
          onConfirm={confirmDelete}
          onCancel={() => {
            const id = pending.pic.id;
            setPending(null);
            deleteRefs.current[id]?.focus();
          }}
        />
      )}
      {viewing && (
        <PictureViewer
          picture={{ id: viewing.id, title: "", createdAt: viewing.createdAt }}
          label={`Picture added ${formatAdded(viewing.createdAt)}, ${typeLabel(viewing.mimeType)}`}
          onClose={() => setViewing(null)}
        />
      )}
    </>
  );
}
