"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ToggleEvent } from "react";
import { SpaceMark } from "@/components/SpaceMark";
import { PRIVATE_SPACE, STUDIOS } from "@/lib/mobileNav";

/**
 * Straight to a space from the header, without passing through home. Links in
 * a native popover (Escape, outside click and focus return are the browser's):
 * navigation, so Tab walks through them and there are no menu roles.
 * `icon`: the phone's button, next to the logo.
 */
export function SpacesMenu({ icon, className }: { icon?: boolean; className: string }) {
  const pathname = usePathname();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const inside = (spaceId: string) => pathname === `/spaces/${spaceId}` || pathname.startsWith(`/spaces/${spaceId}/`);
  const close = () => list.current?.hidePopover();

  // Back and forward too: the header stays mounted between pages.
  useEffect(() => list.current?.hidePopover(), [pathname]);

  function onToggle(e: ToggleEvent<HTMLUListElement>) {
    setOpen(e.newState === "open");
    if (e.newState !== "open" || CSS.supports("position-area", "block-end")) return;
    // No anchor positioning: under the button, inside the viewport.
    const at = button.current!.getBoundingClientRect();
    const el = e.currentTarget;
    const left = Math.min(at.right - el.offsetWidth, innerWidth - el.offsetWidth - 8);
    Object.assign(el.style, { top: `${at.bottom}px`, left: `${Math.max(8, left)}px` });
  }

  return (
    <div
      className="contents"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        aria-expanded={open}
        aria-label={icon ? "המרחבים שלי" : undefined}
        aria-current={pathname.startsWith("/spaces/") ? "true" : undefined}
        className={className}
      >
        {icon ? (
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
          </svg>
        ) : (
          <>
            המרחבים שלי
            <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" className="ms-1 flex-none" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m4 6 4 4 4-4" />
            </svg>
          </>
        )}
      </button>
      <ul ref={list} id={id} popover="auto" role="list" aria-label="המרחבים שלי" className="spaces-menu" onToggle={onToggle}>
        {[...STUDIOS, PRIVATE_SPACE].map((s) => (
          <li key={s.id}>
            <Link
              href={`/spaces/${s.id}`}
              className="spaces-menu-item"
              aria-current={!inside(s.id) ? undefined : pathname === `/spaces/${s.id}` ? "page" : "true"}
              onClick={close}
            >
              <SpaceMark spaceId={s.id} />
              {s.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
