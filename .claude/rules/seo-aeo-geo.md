# SEO / AEO / GEO rules
- Only public marketing pages are indexable. The gallery, `/api/*` and anything showing user pictures: `noindex` + robots disallow.
- Every public page: unique `title` (<=60), meta description (<=155), canonical URL, Open Graph image, single `h1`, `lang` set.
- Structured data (JSON-LD) must match visible content; validate before release.
- Question-led sections use the question as the heading and a direct 40-60 word answer first.
- Maintain one source of truth for product facts (`docs/seo/entity-facts.md`); all copy and `llms.txt` derive from it.
- Never fabricate reviews, ratings, statistics or claims.
- Performance budget: LCP < 2.5s, CLS < 0.1, INP < 200ms on mobile.
