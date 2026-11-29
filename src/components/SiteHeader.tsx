"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/login/actions";

const links = [
  { href: "/", label: "המרחבים שלי" },
  { href: "/calendar", label: "לוח שנה" },
  { href: "/materials", label: "בנק חומרים" },
  { href: "/search", label: "חיפוש" },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const onLogin = pathname === "/login";

  return (
    <header className="safe-header sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur-md">
      <a href="#content" className="skip-link visually-hidden">
        דילוג לתוכן הראשי
      </a>
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
        <Link href="/" className="text-lg font-extrabold tracking-wide text-foreground no-underline">
          השיעורים של סיון
        </Link>
        {!onLogin && (
          <Link
            href="/search"
            aria-label="חיפוש"
            aria-current={pathname === "/search" ? "page" : undefined}
            className="-my-2 inline-flex size-11 items-center justify-center rounded-full text-brand-strong hover:bg-brand-soft active:bg-brand-soft sm:hidden"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5" />
            </svg>
          </Link>
        )}
        {!onLogin && (
        <nav aria-label="ראשי" className="max-sm:hidden">
          <ul className="flex flex-wrap gap-1">
            {links.map(({ href, label }) => {
              const current =
                href === "/" ? pathname === "/" || pathname.startsWith("/spaces") : pathname.startsWith(href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={current ? "page" : undefined}
                    className="relative inline-flex items-center rounded-full px-2.5 md:px-4 font-medium text-muted transition-colors hover:bg-brand-soft hover:text-brand-strong active:bg-brand-soft aria-[current=page]:font-bold aria-[current=page]:text-brand-strong aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-2.5 md:aria-[current=page]:after:inset-x-4 aria-[current=page]:after:bottom-1.5 aria-[current=page]:after:h-[3px] aria-[current=page]:after:rounded-full aria-[current=page]:after:bg-coral"
                  >
                    {label}
                  </Link>
                </li>
              );
            })}
            <li>
              <form action={signOut}>
                <button
                  type="submit"
                  className="inline-flex items-center rounded-full px-2.5 md:px-4 font-medium text-muted hover:bg-brand-soft hover:text-brand-strong active:bg-brand-soft"
                >
                  יציאה
                </button>
              </form>
            </li>
          </ul>
        </nav>
        )}
      </div>
    </header>
  );
}

/** Static header shell (prerendered) shown until the pathname-aware header streams in. */
export function SiteHeaderFallback() {
  return (
    <header className="safe-header sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
        <Link href="/" className="text-lg font-extrabold tracking-wide text-foreground no-underline">
          השיעורים של סיון
        </Link>
      </div>
    </header>
  );
}
