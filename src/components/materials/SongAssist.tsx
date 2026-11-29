"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { searchLinks, titleToFill, youtubeId, type Suggestion } from "@/lib/songs/suggest";
import type { MaterialKind } from "@/lib/types";

const DEBOUNCE = 400;

/** Sets an uncontrolled field and tells the form about it (onInput), like typing would. */
export function fill(el: HTMLInputElement | null, value: string) {
  if (!el) return;
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, { signal });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null; // a lookup is a convenience: it never gets in the way
  }
}

/**
 * The title input. For songs it suggests titles while typing (a combobox);
 * choosing fills the title and the artist. Without suggestions it is a
 * plain input.
 */
export function TitleInput({
  id,
  kind,
  name,
  required,
  defaultValue,
  titleRef,
  artistRef,
}: {
  id: string;
  kind: MaterialKind;
  name?: string;
  required?: boolean;
  defaultValue?: string;
  titleRef: RefObject<HTMLInputElement | null>;
  artistRef: RefObject<HTMLInputElement | null>;
}) {
  const listId = useId();
  const [options, setOptions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const pending = useRef<{ timer?: ReturnType<typeof setTimeout>; abort?: AbortController }>({});
  const picking = useRef(false);
  const isSong = kind === "song";
  const list = isSong ? options : [];

  const stop = () => {
    clearTimeout(pending.current.timer);
    pending.current.abort?.abort();
  };
  const close = () => {
    stop();
    setOptions([]);
    setActive(-1);
  };
  useEffect(() => {
    const p = pending.current;
    return () => {
      clearTimeout(p.timer);
      p.abort?.abort();
    };
  }, []);

  function onInput(value: string) {
    if (picking.current) return;
    close();
    if (!isSong || value.trim().length < 2) return;
    const abort = new AbortController();
    pending.current.abort = abort;
    pending.current.timer = setTimeout(async () => {
      const r = await getJson<{ results: Suggestion[] }>(`/api/songs/search?q=${encodeURIComponent(value)}`, abort.signal);
      // Only for the text still in the field, while it is still the field in use.
      if (abort.signal.aborted || titleRef.current?.value !== value || document.activeElement !== titleRef.current) return;
      setOptions(r?.results ?? []);
    }, DEBOUNCE);
  }

  function pick(s: Suggestion) {
    const typed = titleRef.current?.value ?? "";
    picking.current = true;
    fill(titleRef.current, titleToFill(typed, s));
    picking.current = false;
    fill(artistRef.current, s.artist);
    close();
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!list.length || e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = list.length;
      setActive((a) => (e.key === "ArrowDown" ? (a + 1) % n : a <= 0 ? n - 1 : a - 1));
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault(); // choose; don't submit the form…
      e.stopPropagation(); // …and don't add the material yet
      pick(list[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  }

  return (
    <>
      <input
        ref={titleRef}
        id={id}
        name={name}
        required={required}
        dir="auto"
        autoComplete="off"
        enterKeyHint="next"
        defaultValue={defaultValue}
        onInput={(e) => onInput(e.currentTarget.value)}
        onKeyDown={onKeyDown}
        onBlur={close}
        {...(isSong && {
          role: "combobox",
          "aria-autocomplete": "list" as const,
          "aria-expanded": list.length > 0,
          "aria-controls": listId,
          "aria-activedescendant": active >= 0 && list[active] ? `${listId}-${active}` : undefined,
        })}
      />
      {list.length > 0 && (
        <ul id={listId} role="listbox" aria-label="הצעות" className="song-options">
          {list.map((s, i) => (
            <li
              key={`${s.title}|${s.artist}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // Keep the focus in the field: blur closes the list before the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(s)}
            >
              <bdi className="font-medium">{s.title}</bdi>
              {s.artist && (
                <span className="text-sm text-muted">
                  {" — "}
                  <bdi>{s.artist}</bdi>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <span role="status" className="visually-hidden">
        {list.length > 0 ? `${list.length} הצעות. חיצים למעבר, אנטר לבחירה.` : ""}
      </span>
    </>
  );
}

/** Links to the services' search pages, built from the title and artist (songs). */
export function SearchLinks({ title, artist }: { title: string; artist: string }) {
  const links = searchLinks(title, artist);
  if (!links) return null;
  const cls = "tap-link text-sm text-brand-strong underline underline-offset-4";
  return (
    <p className="flex flex-wrap gap-x-4">
      <a href={links.youtube} target="_blank" rel="noopener noreferrer" className={cls}>
        חיפוש ביוטיוב<span className="visually-hidden"> (נפתח בלשונית חדשה)</span>
      </a>
      <a href={links.spotify} target="_blank" rel="noopener noreferrer" className={cls}>
        חיפוש בספוטיפיי<span className="visually-hidden"> (נפתח בלשונית חדשה)</span>
      </a>
    </p>
  );
}

/**
 * A pasted YouTube link's title: fills an empty title of a video; for a song
 * it is only offered (video titles carry more than the song's name).
 */
export function useYouTubeTitle(titleRef: RefObject<HTMLInputElement | null>) {
  const [offer, setOffer] = useState("");
  const [filled, setFilled] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const reset = () => {
    abortRef.current?.abort();
    setOffer("");
    setFilled(false);
  };
  async function onLink(link: string, kind: MaterialKind) {
    reset();
    const id = kind === "song" || kind === "video" ? youtubeId(link) : null;
    if (!id) return;
    const abort = new AbortController();
    abortRef.current = abort;
    const title = (await getJson<{ title: string }>(`/api/songs/youtube?v=${id}`, abort.signal))?.title;
    if (abort.signal.aborted || !title) return;
    if (kind === "song") return setOffer(title);
    if (titleRef.current?.value.trim()) return; // typed meanwhile: hers wins
    fill(titleRef.current, title);
    setFilled(true);
  }
  const node = (
    <>
      {offer && (
        <button
          type="button"
          className="tap-link text-start text-sm text-brand-strong underline underline-offset-4"
          onClick={() => {
            fill(titleRef.current, offer);
            setOffer("");
          }}
        >
          <span>
            שם מיוטיוב: <bdi>{offer}</bdi> — שימוש בשם הזה
          </span>
        </button>
      )}
      <p role="status" className="text-sm text-success empty:hidden">
        {filled ? "השם מולא מיוטיוב. אפשר לשנות." : ""}
      </p>
    </>
  );
  return { onLink, reset, node };
}
