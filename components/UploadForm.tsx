"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { PictureDto } from "@/lib/services/pictures";
import { PictureViewer } from "./PictureViewer";
import { formatAdded } from "./gallery-grid";

const MAX_BYTES = 4 * 1024 * 1024;

/** US-17: the picture is already stored. `picture` is looked up by id; the title is shown as plain text only. */
type Notice = {
  id: string;
  picture: PictureDto | null;
  /** Title the user submitted (trimmed), to decide between the two messages. */
  submittedTitle: string;
  state: "found" | "gone" | "open-failed";
};

function noticeText(n: Notice): string {
  if (n.state === "gone") return "That picture is no longer in your gallery. You can add it now.";
  if (n.state === "open-failed") return "We could not open that picture. Please try again.";
  const stored = n.picture?.title ?? "";
  if (stored !== "" && stored !== n.submittedTitle) {
    return `You already have this picture, saved as “${stored}”. Nothing was changed.`;
  }
  return "You already have this picture in your gallery. Nothing was added.";
}

export function UploadForm() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showing, setShowing] = useState(false);
  const [viewer, setViewer] = useState<PictureDto | null>(null);
  const [busy, setBusy] = useState(false);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    setError(null);
    setNotice(null);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(f && f.type.startsWith("image/") ? URL.createObjectURL(f) : null);
  }

  async function lookup(id: string): Promise<{ picture: PictureDto | null; gone: boolean }> {
    try {
      const res = await fetch(`/api/pictures/${id}`, { cache: "no-store" });
      if (res.status === 404) return { picture: null, gone: true };
      if (!res.ok) return { picture: null, gone: false };
      return { picture: (await res.json()) as PictureDto, gone: false };
    } catch {
      return { picture: null, gone: false };
    }
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const data = new FormData(e.currentTarget);
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) return setError("Please choose a picture.");
    if (file.size > MAX_BYTES) return setError("Picture is too large (max 4MB).");
    const submittedTitle = String(data.get("title") ?? "").trim();
    setBusy(true);
    try {
      const res = await fetch("/api/pictures", { method: "POST", body: data });
      if (res.status === 409) {
        // ADR-0004: never display the API's `error` text; use the id to look the picture up.
        const body = (await res.json().catch(() => ({}))) as { id?: unknown };
        if (typeof body.id === "string") {
          const found = await lookup(body.id);
          setNotice({ id: body.id, picture: found.picture, submittedTitle, state: found.gone ? "gone" : "found" });
          if (found.gone) router.refresh();
          return;
        }
        throw new Error("Could not save the picture.");
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Could not save the picture.");
      }
      formRef.current?.reset();
      setPreview(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function onShow() {
    if (!notice) return;
    setShowing(true);
    try {
      // Always look it up again: the picture may have been deleted since the notice appeared.
      const found = await lookup(notice.id);
      if (found.picture) {
        setNotice({ ...notice, picture: found.picture });
        setViewer(found.picture);
      } else if (found.gone) {
        setNotice({ ...notice, picture: null, state: "gone" });
        router.refresh();
        requestAnimationFrame(() => addRef.current?.focus());
      } else {
        setNotice({ ...notice, state: "open-failed" });
      }
    } finally {
      setShowing(false);
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      data-testid="upload-form"
      className="rounded-3xl border border-line bg-surface p-5 shadow-sm sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
          Picture
          <input
            name="file"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml"
            onChange={onFile}
            data-testid="file-input"
            className="rounded-xl border border-line bg-bg p-2 text-sm file:mr-3 file:rounded-full file:border-0 file:bg-accent file:px-4 file:py-2 file:font-medium file:text-accent-fg"
          />
        </label>
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
          Title (optional)
          <input
            name="title"
            type="text"
            maxLength={120}
            placeholder="Sunset at the beach"
            onInput={() => setNotice(null)}
            data-testid="title-input"
            className="rounded-xl border border-line bg-bg px-3 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </label>
        <button
          ref={addRef}
          type="submit"
          disabled={busy}
          data-testid="upload-button"
          className="min-h-11 rounded-full bg-accent px-6 font-medium text-accent-fg transition hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-60"
        >
          {busy ? "Saving…" : "Add picture"}
        </button>
      </div>
      {preview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="Preview of the selected picture" className="mt-4 h-32 rounded-xl object-cover" />
      )}
      {notice && (
        <div
          role="alert"
          data-testid="duplicate-notice"
          data-state={notice.state}
          className="mt-4 flex flex-col gap-3 rounded-2xl border border-l-4 border-accent/40 border-l-accent bg-accent/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <p data-testid="duplicate-message" className="break-words text-sm text-fg">
            {noticeText(notice)}
          </p>
          {notice.state !== "gone" && (
            <button
              ref={showRef}
              type="button"
              onClick={onShow}
              disabled={showing}
              aria-busy={showing}
              data-testid="duplicate-show"
              className="min-h-11 min-w-11 shrink-0 rounded-full border-2 border-accent bg-transparent px-5 font-medium text-fg hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 active:opacity-80 disabled:opacity-60"
            >
              Show it
            </button>
          )}
        </div>
      )}
      <p className="mt-3 text-xs text-muted">
        JPEG, PNG, WebP, GIF or SVG, up to 4MB (SVG up to 2MB). The same picture can only be added once.
      </p>
      <p role="alert" data-testid="upload-error" className="mt-1 min-h-5 text-sm text-danger">
        {error}
      </p>
      {viewer && (
        <PictureViewer
          picture={viewer}
          label={`${viewer.title || "Untitled picture"}, added ${formatAdded(viewer.createdAt)}`}
          onClose={() => setViewer(null)}
          returnFocusRef={showRef}
        />
      )}
    </form>
  );
}
