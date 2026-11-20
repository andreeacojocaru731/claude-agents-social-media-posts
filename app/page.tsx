import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { GallerySection } from "@/components/GallerySection";
import { GallerySkeleton } from "@/components/GallerySkeleton";
import { UploadForm } from "@/components/UploadForm";

export const dynamic = "force-dynamic";

// ADR-0003: the gallery shows user pictures and must never be indexed.
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // The upload form's fields (file, title) end up in the address bar when the form is submitted before the page's
  // JavaScript has loaded (a plain GET submit). The gallery has no query parameters of its own: clean the address.
  const query = await searchParams;
  if ("file" in query || "title" in query) redirect("/");

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Picture Vault</h1>
        <p className="mt-2 text-muted">Your pictures, stored encrypted in the database.</p>
      </header>
      <UploadForm />
      <section aria-labelledby="gallery-heading" className="mt-10">
        <h2 id="gallery-heading" className="mb-4 text-lg font-medium">
          Your pictures
        </h2>
        <Suspense fallback={<GallerySkeleton />}>
          <GallerySection />
        </Suspense>
      </section>
    </main>
  );
}
