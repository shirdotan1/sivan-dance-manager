"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { FieldError } from "@/components/forms/FieldError";
import { KindPicker } from "@/components/materials/KindPicker";
import { MaterialLinkField } from "@/components/materials/MaterialLinkField";
import { KindBadge, MaterialAction, MaterialArtist, MaterialTitle } from "@/components/materials/MaterialText";
import { fill, SearchLinks, TitleInput, useYouTubeTitle } from "@/components/materials/SongAssist";
import { guessLang, materialKindLabel, materialLinkError, titleFromLink } from "@/lib/format";
import type { Material, MaterialKind } from "@/lib/types";

/** A material: from the bank, or a new one (kind + title and/or link) created on save. */
export type MaterialEntry = { id: string } | { kind: MaterialKind; title: string; artist: string; link: string; key: string };

const isExisting = (e: MaterialEntry): e is { id: string } => "id" in e;

/**
 * Materials inside the lesson/session form: pick from the bank, or add a new
 * one quickly (song pre-selected; joins the bank on save). Submitted as JSON.
 */
export function MaterialsField({
  bank,
  initialIds,
  legend,
  error: serverError,
}: {
  bank: Material[];
  initialIds: string[];
  legend: string;
  /** Server error for this section (shown under the legend). */
  error?: string;
}) {
  const id = useId();
  const [entries, setEntries] = useState<MaterialEntry[]>(() => initialIds.map((mid) => ({ id: mid })));
  const [kind, setKind] = useState<MaterialKind>("song");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const pickRef = useRef<HTMLSelectElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const artistRef = useRef<HTMLInputElement>(null);
  const linkRef = useRef<HTMLInputElement | null>(null);
  const youtube = useYouTubeTitle(titleRef);
  // What the search links are built from (kept in step with the fields).
  const [names, setNames] = useState({ title: "", artist: "" });

  const ids = entries.filter(isExisting).map((e) => e.id);
  const available = bank.filter((m) => !ids.includes(m.id));
  /** Display shape for an entry (new materials get a provisional Material). */
  const asMaterial = (e: MaterialEntry): Material | undefined =>
    isExisting(e)
      ? bank.find((m) => m.id === e.id)
      : {
          id: e.key,
          kind: e.kind,
          title: e.title || titleFromLink(e.link, e.kind),
          artist: e.artist,
          style: "",
          ...(e.link ? { link: e.link } : {}),
          titleLang: guessLang(e.title),
          artistLang: guessLang(e.artist),
        };

  const addExisting = () => {
    const m = bank.find((x) => x.id === pickRef.current?.value);
    if (!m || ids.includes(m.id)) return;
    setEntries((prev) => [...prev, { id: m.id }]);
    setStatus(`״${m.title}״ נוסף.`);
  };

  const addNew = () => {
    const title = (titleRef.current?.value ?? "").trim();
    const artist = kind === "song" ? (artistRef.current?.value ?? "").trim() : "";
    const link = (linkRef.current?.value ?? "").trim();
    if (!title && !link) {
      setError("יש להזין שם או להדביק לינק.");
      titleRef.current?.focus();
      return;
    }
    const linkError = materialLinkError(kind, link);
    if (linkError) {
      setError(linkError);
      linkRef.current?.focus();
      return;
    }
    setError("");
    setEntries((prev) => [...prev, { kind, title, artist, link, key: crypto.randomUUID() }]);
    setStatus(`${materialKindLabel[kind]} ״${title || titleFromLink(link, kind)}״ נוסף ויישמר גם בבנק החומרים.`);
    fill(titleRef.current, ""); // like typing: the suggestions close too
    if (artistRef.current) artistRef.current.value = "";
    if (linkRef.current) linkRef.current.value = "";
    setNames({ title: "", artist: "" });
    youtube.reset();
  };

  /** Enter in the quick-add fields adds the material instead of submitting the form (IME-safe). */
  const onEnter = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing && (e.target as HTMLElement).tagName === "INPUT") {
      e.preventDefault();
      addNew();
    }
  };

  const remove = (entry: MaterialEntry) => {
    setEntries((prev) => prev.filter((e) => e !== entry));
    setStatus(`״${asMaterial(entry)?.title ?? "החומר"}״ הוסר.`);
  };

  return (
    <fieldset
      id="materials"
      tabIndex={-1}
      className="card card-section"
      aria-invalid={serverError ? true : undefined}
      aria-describedby={serverError ? "materials-error" : undefined}
    >
      <legend className="card-legend">
        {legend} ({entries.length})
      </legend>
      <FieldError id="materials-error" message={serverError} />
      <input
        type="hidden"
        name="materials"
        value={JSON.stringify(entries.map((e) => (isExisting(e) ? { id: e.id } : { kind: e.kind, title: e.title, artist: e.artist, link: e.link })))}
      />

      {entries.length === 0 ? (
        <p className="empty-state mb-5">עדיין לא נבחרו חומרים. אפשר לבחור מהבנק או להוסיף חומר חדש.</p>
      ) : (
        <ul className="divider-list mb-5" role="list">
          {entries.map((entry) => {
            const m = asMaterial(entry);
            if (!m) return null;
            return (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    <KindBadge material={m} />
                    <MaterialTitle material={m} />
                    {!isExisting(entry) && <span className="text-sm font-normal text-muted">(חדש)</span>}
                  </span>
                  {m.kind === "song" && (m.artist || m.style) && (
                    <span className="text-sm text-muted">
                      {m.artist && <MaterialArtist material={m} />}
                      {m.artist && m.style && " · "}
                      {m.style}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  <MaterialAction material={m} className="tap-link text-sm text-brand-strong underline underline-offset-4" />
                  <button type="button" className="btn btn-secondary btn-compact" onClick={() => remove(entry)}>
                    הסרה
                    <span className="visually-hidden">
                      {" "}
                      של <MaterialTitle material={m} />
                    </span>
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {available.length > 0 && (
        <div className="mb-4 flex flex-col gap-1">
          <label htmlFor={`${id}-pick`} className="font-medium">
            חומר מהבנק
          </label>
          <div className="flex gap-2">
            <select ref={pickRef} id={`${id}-pick`} className="min-w-0 flex-1">
              {available.map((m) => (
                <option key={m.id} value={m.id}>
                  {`${materialKindLabel[m.kind]}: ${m.title}${m.kind === "song" && m.artist ? ` — ${m.artist}` : ""}`}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-secondary btn-compact" onClick={addExisting}>
              הוספה<span className="visually-hidden"> של חומר מהבנק</span>
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-3 rounded-2xl border border-border p-4" onKeyDown={onEnter}>
        <p className="font-medium">
          חומר חדש (לא מהבנק)
          <span className="block text-sm font-normal text-muted">מספיק שם או לינק. החומר יישמר גם בבנק.</span>
        </p>
        <KindPicker
          value={kind}
          onChange={(k) => {
            setKind(k); // the link field starts over with the new kind's rules
            youtube.reset();
          }}
          name="" legend="סוג החומר החדש" />
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-new-title`} className="font-medium">
            {kind === "song" ? "שם השיר" : "כותרת"}
          </label>
          <div
            className="contents"
            onInput={(e) => {
              const title = (e.target as HTMLInputElement).value;
              setNames((n) => ({ ...n, title }));
            }}
          >
            <TitleInput id={`${id}-new-title`} kind={kind} titleRef={titleRef} artistRef={artistRef} />
          </div>
        </div>
        {kind === "song" && (
          <>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-new-artist`} className="font-medium">
                מבצע/ת <span className="font-normal text-muted">(לא חובה)</span>
              </label>
              <input
                ref={artistRef}
                id={`${id}-new-artist`}
                dir="auto"
                autoComplete="off"
                enterKeyHint="next"
                defaultValue={names.artist}
                onInput={(e) => {
                  const artist = e.currentTarget.value;
                  setNames((n) => ({ ...n, artist }));
                }}
              />
            </div>
            <SearchLinks title={names.title} artist={names.artist} />
          </>
        )}
        <div className="contents" onInput={(e) => void youtube.onLink((e.target as HTMLInputElement).value, kind)}>
        <MaterialLinkField
          key={kind}
          kind={kind}
          name=""
          inputRef={(el) => {
            linkRef.current = el;
          }}
        />
        </div>
        {youtube.node}
        <div>
          <button type="button" className="btn btn-secondary" onClick={addNew}>
            הוספת החומר
          </button>
        </div>
        <p role="alert" className="text-sm font-medium text-danger empty:hidden">
          {error}
        </p>
      </div>

      <p role="status" className="mt-3 text-sm text-success empty:hidden">
        {status}
      </p>
    </fieldset>
  );
}
