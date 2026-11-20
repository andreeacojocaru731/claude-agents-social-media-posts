export default function Loading() {
  return (
    <main data-testid="owner-loading" className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
      <p role="status" className="sr-only">
        Loading identical pictures…
      </p>
      <div aria-hidden="true" className="space-y-4">
        <div className="h-9 w-64 animate-pulse rounded-xl bg-line motion-reduce:animate-none" />
        <div className="h-48 animate-pulse rounded-2xl bg-line motion-reduce:animate-none" />
        <div className="h-48 animate-pulse rounded-2xl bg-line motion-reduce:animate-none" />
      </div>
    </main>
  );
}
