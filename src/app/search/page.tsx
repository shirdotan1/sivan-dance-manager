import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SearchBox } from "@/components/SearchBox";
import { searchAll } from "@/lib/data/search";
import { parseQuery, readSearchParams } from "@/lib/search";
import { requireUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "חיפוש" };

/** Search over everything. The URL holds it all (?q=, ?space=): a pasted link shows the same results. */
export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <>
      <h1 className="mb-4">חיפוש</h1>
      <Suspense fallback={<p className="text-muted">טוען…</p>}>
        <Search searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Search({ searchParams }: Pick<PageProps<"/search">, "searchParams">) {
  await requireUser();
  const { q, space } = readSearchParams(await searchParams);
  return (
    <SearchBox q={q} space={space}>
      <Results q={q} space={space} />
    </SearchBox>
  );
}

async function Results({ q, space }: { q: string; space: string }) {
  const groups = await searchAll(q, space);
  const query = parseQuery(q);
  const total = groups?.reduce((n, g) => n + g.hits.length, 0) ?? 0;
  return (
    <>
      <p role="status" className="mb-4 text-sm text-muted">
        {!groups
          ? query.state === "short"
            ? query.phone
              ? "חיפוש מספר מתחיל משלוש ספרות."
              : "החיפוש מתחיל משני תווים."
            : "אפשר לחפש תלמידה, הורה, טלפון, שיר, הערה, קבוצה, פרויקט או כיתוב של תמונה."
          : total === 0
            ? space
              ? "לא נמצאו תוצאות. אפשר לנסות ניסוח אחר, או לחפש בהכל."
              : "לא נמצאו תוצאות. אפשר לנסות ניסוח אחר או קצר יותר."
            : total === 1
              ? "מוצגת תוצאה אחת"
              : `מוצגות ${total} תוצאות`}
      </p>
      {groups?.map((g) => (
        <section key={g.id} aria-labelledby={`search-${g.id}`} className="card card-section">
          <h2 id={`search-${g.id}`} className="mb-2">
            {g.title}
          </h2>
          <ul className="divider-list" role="list">
            {g.hits.map((h) => (
              <li key={h.key}>
                <Link href={h.href} prefetch={false} className="block px-1 py-2 no-underline hover:bg-brand-soft">
                  <span className="flex flex-wrap items-center gap-2">
                    <bdi className="min-w-0 font-medium wrap-anywhere text-brand-strong underline underline-offset-4">{h.title}</bdi>
                    {h.mark && <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-sm font-medium">{h.mark}</span>}
                  </span>
                  <span className="block text-sm wrap-anywhere text-muted">
                    {h.context.map((c, i) => (
                      <span key={i}>
                        {i > 0 && " · "}
                        <bdi>{c}</bdi>
                      </span>
                    ))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {g.more && <p className="mt-2 text-sm text-muted">יש עוד תוצאות — כדאי לצמצם את החיפוש</p>}
        </section>
      ))}
    </>
  );
}
