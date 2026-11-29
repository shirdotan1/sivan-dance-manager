"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { signOut } from "@/app/login/actions";
import { todayIso } from "@/lib/format";
import { destinationOf, PRIVATE_SPACE, quickAddOptions, STUDIOS, type Destination, type QuickAddOption, type QuickAddProject } from "@/lib/mobileNav";

/**
 * Phones only (globals.css hides it from 640px): a pinned bar with five
 * destinations, labels always visible. Hidden while typing, so it never sits
 * on the keyboard. "+" lists ways to add, the one that fits the page first;
 * "עוד" holds what the bar has no room for.
 */
export function BottomNav() {
  const pathname = usePathname();
  const addRef = useRef<HTMLDialogElement>(null);
  const moreRef = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<QuickAddOption[]>([]);
  const [failed, setFailed] = useState(false);
  if (pathname === "/login") return null;
  const current = destinationOf(pathname);

  async function openAdd() {
    const show = (projects: QuickAddProject[]) => setOptions(quickAddOptions(pathname, window.location.search, todayIso(), projects));
    show([]);
    setFailed(false);
    addRef.current?.showModal();
    try {
      const res = await fetch("/api/quick-add");
      if (!res.ok) throw new Error(String(res.status));
      show(((await res.json()) as { projects: QuickAddProject[] }).projects);
    } catch {
      setFailed(true);
    }
  }
  const close = () => {
    addRef.current?.close();
    moreRef.current?.close();
  };

  return (
    <>
      <nav aria-label="סרגל תחתון" className="bottom-nav">
        <ul role="list">
          <li>
            <Item href="/" is="today" current={current} icon="M4 11 12 4l8 7v9h-5v-6H9v6H4z">
              היום
            </Item>
          </li>
          <li>
            <Item href="/calendar" is="calendar" current={current} icon="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4">
              לוח שנה
            </Item>
          </li>
          <li>
            <button type="button" className="bottom-nav-item" data-add="" aria-label="הוספה מהירה" aria-haspopup="dialog" onClick={openAdd}>
              <Icon d="M12 5v14M5 12h14" />
              <span>הוספה</span>
            </button>
          </li>
          <li>
            <Item href="/students" is="students" current={current} icon="M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.5-7 8-7s8 3 8 7">
              תלמידות
            </Item>
          </li>
          <li>
            <button
              type="button"
              className="bottom-nav-item"
              aria-haspopup="dialog"
              aria-current={current === "more" ? "true" : undefined}
              onClick={() => moreRef.current?.showModal()}
            >
              <Icon d="M5 7h14M5 12h14M5 17h14" />
              <span>עוד</span>
            </button>
          </li>
        </ul>
      </nav>

      <Sheet dialogRef={addRef} title="הוספה מהירה">
        {options.map((o) => (
          <li key={o.href}>
            <Link href={o.href} className="sheet-item" onClick={close} prefetch={false}>
              {o.label}
            </Link>
          </li>
        ))}
        {failed && (
          <li>
            <p role="status" className="text-sm text-muted">
              הפרויקטים לא נטענו, ולכן אין כאן מפגש חדש. אפשר להוסיף מפגש מעמוד הפרויקט.
            </p>
          </li>
        )}
      </Sheet>

      <Sheet dialogRef={moreRef} title="עוד">
        <li>
          <Link href="/search" className="sheet-item" onClick={close}>
            חיפוש
          </Link>
        </li>
        {[...STUDIOS, PRIVATE_SPACE].map((s) => (
          <li key={s.id}>
            <Link href={`/spaces/${s.id}`} className="sheet-item" onClick={close}>
              {s.name}
            </Link>
          </li>
        ))}
        <li>
          <Link href="/materials" className="sheet-item" onClick={close}>
            בנק חומרים
          </Link>
        </li>
        <li>
          <Link href={`/spaces/${PRIVATE_SPACE.id}/payments`} className="sheet-item" onClick={close}>
            תשלומים פתוחים
          </Link>
        </li>
        <li>
          <a href="/export" download className="sheet-item" onClick={close}>
            ייצוא כל הנתונים
          </a>
        </li>
        <li>
          <form action={signOut}>
            <button type="submit" className="sheet-item">
              יציאה
            </button>
          </form>
        </li>
      </Sheet>
    </>
  );
}

function Item({ href, is, current, icon, children }: { href: string; is: Destination; current: Destination; icon: string; children: ReactNode }) {
  const pathname = usePathname();
  return (
    <Link href={href} className="bottom-nav-item" aria-current={is !== current ? undefined : pathname === href ? "page" : "true"}>
      <Icon d={icon} />
      <span>{children}</span>
    </Link>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** A modal sheet above the bottom edge: native dialog, light dismiss with a fallback (Safari). */
function Sheet({ dialogRef, title, children }: { dialogRef: RefObject<HTMLDialogElement | null>; title: string; children: ReactNode }) {
  const id = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    const onClick = (e: MouseEvent) => {
      const r = dialog.getBoundingClientRect();
      if (e.target === dialog && !(r.top <= e.clientY && e.clientY <= r.bottom && r.left <= e.clientX && e.clientX <= r.right)) dialog.close();
    };
    dialog.addEventListener("click", onClick);
    return () => dialog.removeEventListener("click", onClick);
  }, [dialogRef]);
  return (
    <dialog ref={dialogRef} aria-labelledby={id} className="confirm-dialog bottom-sheet" {...({ closedby: "any" } as object)}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 id={id}>{title}</h2>
        <button type="button" className="btn btn-secondary btn-compact" onClick={() => dialogRef.current?.close()}>
          סגירה
        </button>
      </div>
      <ul className="divider-list" role="list">
        {children}
      </ul>
    </dialog>
  );
}
