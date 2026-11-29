"use client";

import { useId, useState } from "react";
import { StudentLink } from "@/components/StudentLink";

type DirectorySpace = { id: string; name: string; students: { id: string; name: string }[] };

export function StudentDirectory({ spaces }: { spaces: DirectorySpace[] }) {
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
                  <StudentLink student={st} className="w-full" />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
