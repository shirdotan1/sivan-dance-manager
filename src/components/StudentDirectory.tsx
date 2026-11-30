"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { formatShortDate } from "@/lib/format";
import { STUDENT_SORTS, studentSortHref, type DirectoryStudent, type StudentSort } from "@/lib/studentSort";

type DirectorySpace = { id: string; name: string; isPrivate: boolean; students: DirectoryStudent[] };

/** "3 שיעורים · אחרון 16.11.26" (sessions in the private space). */
function Numbers({ student, isPrivate }: { student: DirectoryStudent; isPrivate: boolean }) {
  if (!student.last) return <>{isPrivate ? "עדיין אין מפגשים שהתקיימו" : "עדיין אין שיעורים שהתקיימו"}</>;
  const n = student.held;
  return (
    <>
      {isPrivate ? (n === 1 ? "מפגש אחד" : `${n} מפגשים`) : n === 1 ? "שיעור אחד" : `${n} שיעורים`} · אחרון{" "}
      <time dateTime={student.last}>{formatShortDate(student.last)}</time>
    </>
  );
}

/** The students arrive sorted; the name search narrows them and keeps their order. */
export function StudentDirectory({ spaces, sort }: { spaces: DirectorySpace[]; sort: StudentSort }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = spaces.map((s) => ({ ...s, students: s.students.filter((st) => st.name.toLowerCase().includes(q)) })).filter((s) => !q || s.students.length > 0);

  return (
    <>
      <search className="mb-4 flex flex-col gap-1">
        <label htmlFor={`${id}-q`} className="font-medium">
          חיפוש בשם
        </label>
        <input
          id={`${id}-q`}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
          enterKeyHint="search"
          dir="auto"
        />
      </search>
      {/* The sort is in the URL; the name typed above stays while it changes. */}
      <nav aria-label="מיון התלמידות" className="mb-4 flex flex-wrap items-center gap-2">
        <span className="font-medium">מיון לפי</span>
        {STUDENT_SORTS.map((s) => (
          <Link key={s.id} href={studentSortHref(s.id)} prefetch={false} scroll={false} className="filter-chip no-underline" aria-current={s.id === sort ? "true" : undefined}>
            {s.label}
          </Link>
        ))}
      </nav>
      <p role="status" className="visually-hidden">
        {q ? `נמצאו ${shown.reduce((n, s) => n + s.students.length, 0)} תלמידות` : ""}
      </p>
      {shown.length === 0 && (
        <p className="empty-state">
          לא נמצאה תלמידה בשם ״<bdi>{query.trim()}</bdi>״.
        </p>
      )}
      {shown.map((s) => (
        <section key={s.id} aria-labelledby={`${id}-${s.id}`} className="card card-section">
          <h2 id={`${id}-${s.id}`} className="mb-2">
            {s.name}
          </h2>
          {s.students.length === 0 ? (
            <p className="empty-state">אין תלמידות פעילות במרחב הזה.</p>
          ) : (
            <ul className="divider-list" role="list">
              {s.students.map((st) => (
                <li key={st.id}>
                  <Link href={`/students/${st.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 py-1 no-underline hover:bg-brand-soft">
                    <span className="min-w-0 font-medium wrap-anywhere text-brand-strong underline-offset-4 hover:underline">
                      <bdi>{st.name}</bdi>
                    </span>
                    <span className="text-sm text-muted">
                      <Numbers student={st} isPrivate={s.isPrivate} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
