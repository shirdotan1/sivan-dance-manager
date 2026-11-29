"use client";

import Form from "next/form";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useTransition, type ReactNode } from "react";
import { SEARCH_SPACES, searchHref } from "@/lib/search";

const DEBOUNCE = 400;

/**
 * The search field and the space chips. The URL is the state: typing replaces
 * it after a short pause, a chip pushes it (so Back returns to the previous
 * scope), and `q`/`space` come back from the server with the results.
 */
export function SearchBox({ q, space, children }: { q: string; space: string; children: ReactNode }) {
  const id = useId();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Queries sent and not back yet: an answer to one of them never overwrites newer typing. */
  const sent = useRef<string[]>([]);
  const mounted = useRef(false);

  const typed = () => inputRef.current?.value.trim() ?? "";
  function go(how: "replace" | "push", toSpace = space) {
    clearTimeout(timer.current);
    const value = typed();
    if (value === q && toSpace === space && !sent.current.length) return;
    sent.current.push(value);
    startTransition(() => router[how](searchHref(value, toSpace), { scroll: false }));
  }
  function onInput() {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go("replace"), DEBOUNCE);
  }

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const i = sent.current.indexOf(q);
    if (i >= 0) sent.current.splice(0, i + 1);
    else if (mounted.current) {
      // Back, forward or a link: the URL wins.
      clearTimeout(timer.current);
      sent.current = [];
      el.value = q;
    }
  }, [q, space]);

  // Runs when the page is shown (also again: Next keeps it, hidden, after leaving).
  useEffect(() => {
    const el = inputRef.current;
    if (!mounted.current && el && el.value !== el.defaultValue) el.dispatchEvent(new Event("input", { bubbles: true })); // typed before the page was ready
    mounted.current = true;
    if (el && !el.value) el.focus({ preventScroll: true });
    // Leaving by a link or Back: a search still waiting must not replace the page being opened.
    const stop = (e: Event) => {
      if (e.type === "popstate" || (e.target instanceof Element && e.target.closest("a"))) clearTimeout(timer.current);
    };
    document.addEventListener("click", stop, true);
    window.addEventListener("popstate", stop);
    return () => {
      clearTimeout(timer.current);
      sent.current = [];
      document.removeEventListener("click", stop, true);
      window.removeEventListener("popstate", stop);
    };
  }, []);

  return (
    <>
      <search className="mb-4 grid gap-3">
        <Form
          action="/search"
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            go("replace");
          }}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <label htmlFor={`${id}-q`} className="font-medium">
              מה מחפשים?
            </label>
            <input
              ref={inputRef}
              id={`${id}-q`}
              type="search"
              name="q"
              defaultValue={q}
              maxLength={100}
              onInput={onInput}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="search"
              dir="auto"
            />
          </div>
          {space && <input type="hidden" name="space" value={space} />}
          <button type="submit" className="btn btn-primary">
            חיפוש
          </button>
        </Form>
        <nav aria-label="היקף החיפוש">
          <ul className="flex flex-wrap gap-2" role="list">
            {[{ id: "", label: "הכל" }, ...SEARCH_SPACES].map((s) => (
              <li key={s.id}>
                <Link
                  href={searchHref(q, s.id)}
                  prefetch={false}
                  className="filter-chip no-underline"
                  aria-current={s.id === space ? "true" : undefined}
                  onClick={(e) => {
                    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                    e.preventDefault(); // with what is in the field now
                    go("push", s.id);
                  }}
                >
                  {s.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </search>
      <div aria-busy={pending}>{children}</div>
    </>
  );
}
