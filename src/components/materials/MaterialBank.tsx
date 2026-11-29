"use client";

import Link from "next/link";
import { useId, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { MaterialForm } from "@/components/materials/MaterialForm";
import { KindBadge, MaterialAction, MaterialArtist, MaterialTitle } from "@/components/materials/MaterialText";
import { createMaterial, deleteMaterial, updateMaterial } from "@/lib/actions/materials";
import type { MaterialUse } from "@/lib/data/queries";
import { MATERIAL_KINDS, formatShortDate, materialKindLabel } from "@/lib/format";
import type { Material, MaterialKind } from "@/lib/types";

type Filter = "all" | MaterialKind;

type MainOf = Record<string, { href: string; name: string }[]>;

/**
 * The materials bank: add, filter by kind (all by default), search, edit, delete.
 * `item` (from ?item=): opened on that material, with its usage list expanded.
 */
export function MaterialBank({ materials, usage, mainOf, item }: { materials: Material[]; usage: Record<string, MaterialUse[]>; mainOf: MainOf; item?: string }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  // Next keeps this page (hidden) with its filter and search: arriving at an
  // item clears them, or the item could be filtered out. Runs on every arrival.
  useLayoutEffect(() => {
    if (!item) return;
    const frame = requestAnimationFrame(() => {
      flushSync(() => {
        setQuery("");
        setFilter("all");
      });
      const card = document.getElementById(`item-${item}`);
      const list = card?.querySelector<HTMLDetailsElement>("details[data-usage]");
      if (list) list.open = true;
      card?.scrollIntoView({ block: "start" });
      card?.querySelector("h2")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [item]);

  const counts = MATERIAL_KINDS.reduce((m, k) => ({ ...m, [k]: materials.filter((x) => x.kind === k).length }), {} as Record<MaterialKind, number>);
  const q = query.trim().toLowerCase();
  const visible = materials.filter(
    (m) =>
      (filter === "all" || m.kind === filter) &&
      (!q || [m.title, m.artist, m.style, m.note ?? "", m.link ?? ""].some((f) => f.toLowerCase().includes(q))),
  );

  return (
    <>
      <details className="disclosure mb-8">
        <summary>+ הוספת חומר לבנק</summary>
        <MaterialForm action={createMaterial} submitLabel="הוספה לבנק" label="הוספת חומר לבנק" />
      </details>

      <search className="mb-4 grid gap-3">
        <fieldset>
          <legend className="mb-1 font-medium">הצגה לפי סוג</legend>
          <div className="flex flex-wrap gap-2">
            {(["all", ...MATERIAL_KINDS] as Filter[]).map((f) => (
              <label key={f} htmlFor={`${id}-f-${f}`} className="filter-chip">
                <input
                  type="radio"
                  id={`${id}-f-${f}`}
                  name={`${id}-filter`}
                  value={f}
                  checked={filter === f}
                  onChange={() => setFilter(f)}
                />
                {f === "all" ? "הכול" : materialKindLabel[f]}{" "}
                <span className="text-muted">({f === "all" ? materials.length : counts[f]})</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-q`} className="font-medium">
            חיפוש לפי שם, מבצע/ת, סגנון, הערה או לינק
          </label>
          <input
            id={`${id}-q`}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            dir="auto"
          />
        </div>
      </search>

      {item && !materials.some((m) => m.id === item) && <p className="empty-state mb-4">החומר הזה כבר לא נמצא בבנק.</p>}

      <p role="status" className="mb-3 text-sm text-muted">
        {visible.length === materials.length ? `${materials.length} חומרים בבנק` : `מוצגים ${visible.length} מתוך ${materials.length} חומרים`}
      </p>

      {visible.length === 0 ? (
        <p className="empty-state">
          {q ? (
            <>
              לא נמצאו חומרים עבור ״<bdi>{query.trim()}</bdi>״. אפשר לנסות מילה אחרת, או להוסיף חומר בטופס שלמעלה.
            </>
          ) : (
            "אין עדיין חומרים מהסוג הזה. אפשר להוסיף בטופס שלמעלה."
          )}
        </p>
      ) : (
        <ul className="grid gap-4" role="list">
          {visible.map((m) => (
            <li key={m.id} id={`item-${m.id}`} className="card flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="mb-1">
                  <KindBadge material={m} />
                </p>
                <h2 tabIndex={-1}>
                  <MaterialTitle material={m} />
                </h2>
                {m.kind === "song" ? (
                  <>
                    {m.artist && (
                      <p className="text-muted">
                        <MaterialArtist material={m} />
                      </p>
                    )}
                    {m.style && <p className="mt-1 text-sm text-muted">{m.style}</p>}
                  </>
                ) : (
                  m.link && (
                    <p className="mt-1 truncate text-sm text-muted" dir="ltr">
                      {m.link}
                    </p>
                  )
                )}
                {m.note && (
                  <p className={`mt-3 border-s-2 border-coral ps-3 text-sm ${m.kind === "note" ? "whitespace-pre-line" : ""}`}>
                    <span className="visually-hidden">{m.kind === "note" ? "תוכן: " : "הערה: "}</span>
                    <bdi>{m.note}</bdi>
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <MaterialAction material={m} className="btn btn-secondary btn-compact" />
                <ConfirmDialog
                  triggerLabel="מחיקה"
                  triggerContext={`של ${m.title}`}
                  title={`למחוק את ״${m.title}״ מהבנק?`}
                  description={<p>החומר יוסר גם מכל השיעורים והמפגשים שבהם הוא מופיע.</p>}
                  confirmLabel="מחיקה מהבנק"
                  onConfirm={() => deleteMaterial(m.id)}
                />
              </div>
              <MaterialUsage uses={usage[m.id] ?? []} mainOf={mainOf[m.id] ?? []} title={m.title} />
              <details className="disclosure basis-full">
                <summary>
                  עריכה<span className="visually-hidden"> של {m.title}</span>
                </summary>
                <MaterialForm action={updateMaterial.bind(null, m.id)} material={m} submitLabel="שמירה" label={`עריכת ${m.title}`} />
              </details>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** "Attached to N lessons and M sessions" (cancelled ones aren't counted), expandable to links. */
function MaterialUsage({ uses, mainOf, title }: { uses: MaterialUse[]; mainOf: MainOf[string]; title: string }) {
  if (uses.length === 0 && mainOf.length === 0) return <p className="basis-full text-sm text-muted">עדיין לא צורף לשיעורים או למפגשים.</p>;
  const active = uses.filter((u) => !u.cancelled);
  const lessons = active.filter((u) => u.kind === "lesson").length;
  const sessions = active.length - lessons;
  const parts = [
    lessons ? (lessons === 1 ? "לשיעור אחד" : `ל־${lessons} שיעורים`) : "",
    sessions ? (sessions === 1 ? "למפגש אחד" : `ל־${sessions} מפגשים`) : "",
  ].filter(Boolean);
  return (
    <details data-usage="" className="disclosure basis-full">
      <summary>
        {uses.length === 0 ? <>חומר מרכזי של <bdi>{mainOf.map((p) => p.name).join(", ")}</bdi></> : <>צורף {parts.length ? parts.join(" ו") : "לשיעורים מבוטלים בלבד"}</>}
        <span className="visually-hidden"> — {title}</span>
      </summary>
      <ul className="grid gap-1 px-4 pb-3" role="list">
        {mainOf.map((p) => (
          <li key={p.href}>
            <Link href={p.href} className="tap-link text-brand-strong underline underline-offset-4">
              <span>
                חומר מרכזי של <bdi>{p.name}</bdi>
              </span>
            </Link>
          </li>
        ))}
        {uses.map((u) => (
          <li key={u.href}>
            <Link href={u.href} className="tap-link text-brand-strong underline underline-offset-4">
              <span className={u.cancelled ? "line-through" : undefined}>
                {u.kind === "lesson" ? "שיעור" : "מפגש"} {formatShortDate(u.date)} · {u.label}
              </span>
              {u.cancelled && <span className="ms-2 font-medium text-danger">מבוטל</span>}
              {u.planned && <span className="ms-2 text-muted">מתוכנן</span>}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
