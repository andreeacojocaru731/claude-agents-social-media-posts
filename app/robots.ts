import type { MetadataRoute } from "next";

// ADR-0003: no public marketing page exists yet; every page shows user pictures.
// seo-specialist: narrow this to the gallery + /api/ once indexable marketing pages are added.
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: ["/", "/api/"] }] };
}
