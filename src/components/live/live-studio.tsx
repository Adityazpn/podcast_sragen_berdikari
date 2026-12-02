"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Lock,
  LockOpen,
  Maximize,
  Minimize,
  Minus,
  NotebookPen,
  PanelRightClose,
  Plus,
  RotateCcw,
} from "lucide-react";
import { roleLabel, runsText } from "@/lib/script/blocks";
import type { Block, Run } from "@/lib/script/types";
import { cn } from "@/lib/utils";
import { NotePad } from "./note-pad";
import { fullscreenSupported, useLiveLock } from "./use-live-lock";

export interface LiveQuestion {
  id: string;
  question: string;
  host_notes: string | null;
  follow_ups: { id: string; question: string }[];
}

type Source = "script" | "questions";
type MarkStyle = "check" | "fade";
type PadSize = "hidden" | "s" | "m" | "l";
interface Settings {
  source: Source;
  mark: MarkStyle;
  fontSize: number;
  pad: PadSize;
}
const DEFAULTS: Settings = { source: "script", mark: "check", fontSize: 26, pad: "m" };
const SETTINGS_KEY = "live-settings";
const PAD_WIDTH: Record<Exclude<PadSize, "hidden">, string> = { s: "clamp(240px, 24vw, 320px)", m: "clamp(280px, 32vw, 440px)", l: "clamp(320px, 45vw, 640px)" };

interface Item {
  id: string;
  /** dapat dicentang */
  checkable: boolean;
  role?: string;
  runs?: Run[];
  text?: string;
  note?: string | null;
  sub?: boolean;
  list?: boolean;
}
interface Section {
  id: string;
  title: string | null;
  items: Item[];
}

/** ID stabil berbasis isi, agar tanda "sudah" tetap menempel walau naskah disunting. */
function hash(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function scriptSections(blocks: Block[]): Section[] {
  const out: Section[] = [];
  const seen = new Map<string, number>();
  const idFor = (key: string) => {
    const base = hash(key);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}-${n}`;
  };
  let cur: Section = { id: "sec-0", title: null, items: [] };
  for (const b of blocks) {
    if (b.kind === "heading") {
      if (cur.items.length || cur.title) out.push(cur);
      cur = { id: `sec-${out.length + 1}`, title: runsText(b.runs).trim() || "(tanpa judul)", items: [] };
      continue;
    }
    if (b.kind === "dialogue") {
      const text = runsText(b.runs).trim();
      if (!text) {
        if (b.role === "guest") cur.items.push({ id: idFor(`guest-empty-${cur.id}-${cur.items.length}`), checkable: false, role: "guest" });
        continue;
      }
      cur.items.push({ id: idFor(`${b.role}:${text}`), checkable: b.role !== "guest", role: b.role, runs: b.runs });
    } else if (b.kind === "list") {
      for (const it of b.items) {
        const text = runsText(it).trim();
        if (text) cur.items.push({ id: idFor(`li:${text}`), checkable: true, runs: it, list: true });
      }
    } else if (b.kind === "paragraph" || b.kind === "quote") {
      const text = runsText(b.runs).trim();
      if (text) cur.items.push({ id: idFor(`p:${text}`), checkable: true, runs: b.runs });
    }
  }
  if (cur.items.length || cur.title) out.push(cur);
  return out;
}

function questionSections(qs: LiveQuestion[]): Section[] {
  const items: Item[] = [];
  qs.forEach((q) => {
    items.push({ id: `q-${q.id}`, checkable: true, text: q.question, note: q.host_notes });
    q.follow_ups.forEach((f) => items.push({ id: `f-${f.id}`, checkable: true, text: f.question, sub: true }));
  });
  return items.length ? [{ id: "sec-q", title: "Daftar pertanyaan", items }] : [];
}

function RunsView({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map((r, i) => (
        <span key={i} className={cn(r.bold && "font-bold", r.italic && "italic", r.underline && "underline", r.highlight && "rounded bg-yellow-300/30 px-1")}>
          {r.text}
        </span>
      ))}
    </>
  );
}

const ROLE_STYLE: Record<string, { label: string; text: string; bar: string }> = {
  host: { label: "text-indigo-300", text: "text-white", bar: "border-indigo-400" },
  guest: { label: "text-emerald-300", text: "text-emerald-100/90", bar: "border-emerald-500" },
  host_note: { label: "text-amber-300", text: "text-amber-100/90 italic", bar: "border-amber-400" },
  transition: { label: "text-slate-400", text: "text-slate-200", bar: "border-slate-500" },
};

/** Tombol yang harus ditekan-tahan agar aksi berjalan (mencegah tersentuh tak sengaja). */
function HoldButton({ onDone, ms = 1500, className, children, label }: { onDone: () => void; ms?: number; className?: string; children: React.ReactNode; label: string }) {
  const [progress, setProgress] = useState(0);
  const raf = useRef(0);
  const start = useRef(0);
  const stop = () => {
    cancelAnimationFrame(raf.current);
    setProgress(0);
  };
  const begin = (e: React.PointerEvent) => {
    e.preventDefault();
    start.current = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start.current) / ms);
      setProgress(p);
      if (p >= 1) {
        setProgress(0);
        onDone();
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      className={cn("relative overflow-hidden select-none touch-none", className)}
    >
      <span className="absolute inset-y-0 left-0 bg-white/25" style={{ width: `${progress * 100}%` }} aria-hidden />
      <span className="relative flex items-center gap-1.5">{children}</span>
    </button>
  );
}

export function LiveStudio({
  scriptId,
  title,
  blocks,
  questions,
  backHref,
}: {
  scriptId: string;
  title: string;
  blocks: Block[];
  questions: LiveQuestion[];
  backHref: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const { isFull, locked, keyboardLocked, escHint, enterFull, exitFull, lock, unlock } = useLiveLock(rootRef);
  const [s, setS] = useState<Settings>(DEFAULTS);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [started, setStarted] = useState(false);
  const [canFull, setCanFull] = useState(true);
  const [showEscHint, setShowEscHint] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const doneKey = `live-done-${scriptId}`;

  useEffect(() => {
    setCanFull(fullscreenSupported());
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
      if (saved) setS({ ...DEFAULTS, ...saved });
      const d = JSON.parse(localStorage.getItem(doneKey) ?? "null");
      if (d && typeof d === "object") setDone(d);
    } catch {}
  }, [doneKey]);
  const update = (patch: Partial<Settings>) =>
    setS((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  const setDoneSaved = (fn: (prev: Record<string, boolean>) => Record<string, boolean>) =>
    setDone((prev) => {
      const next = fn(prev);
      try {
        localStorage.setItem(doneKey, JSON.stringify(next));
      } catch {}
      return next;
    });

  useEffect(() => {
    if (!escHint) return;
    setShowEscHint(true);
    const t = setTimeout(() => setShowEscHint(false), 2500);
    return () => clearTimeout(t);
  }, [escHint]);

  const scriptSecs = useMemo(() => scriptSections(blocks), [blocks]);
  const questionSecs = useMemo(() => questionSections(questions), [questions]);
  const sections = s.source === "script" ? scriptSecs : questionSecs;
  const checkable = sections.flatMap((x) => x.items.filter((i) => i.checkable));
  const doneCount = checkable.filter((i) => done[i.id]).length;
  const nextId = checkable.find((i) => !done[i.id])?.id;

  const toggle = (id: string) => setDoneSaved((prev) => ({ ...prev, [id]: !prev[id] }));
  const resetMarks = () => {
    const ids = new Set(checkable.map((i) => i.id));
    setDoneSaved((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !ids.has(k))));
    setConfirmReset(false);
  };

  const startLive = async (withLock: boolean) => {
    setStarted(true);
    if (withLock) await lock();
    else await enterFull();
  };

  const tb = "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-white/80 hover:bg-white/10 disabled:opacity-40";
  const seg = (active: boolean) => cn("rounded-md px-2.5 py-1 text-sm", active ? "bg-white text-black" : "text-white/70 hover:bg-white/10");

  return (
    <div ref={rootRef} className="fixed inset-0 z-50 flex flex-col bg-neutral-950 text-white" style={{ overscrollBehavior: "none" }}>
      {/* Bilah atas */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/10 bg-black px-3 py-2">
        {!locked && (
          <Link href={backHref} className={tb} onClick={() => void exitFull()}>
            <ArrowLeft className="size-4" /> Keluar
          </Link>
        )}
        <span className="flex items-center gap-2">
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-500 opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-red-500" />
          </span>
          <span className="text-xs font-bold tracking-widest text-red-400">LIVE</span>
        </span>
        <span className="hidden max-w-72 truncate text-sm font-medium text-white/80 lg:inline">{title}</span>

        <span className="flex rounded-lg bg-white/10 p-0.5" role="group" aria-label="Sumber">
          <button type="button" className={seg(s.source === "script")} onClick={() => update({ source: "script" })}>
            Naskah
          </button>
          <button type="button" className={seg(s.source === "questions")} onClick={() => update({ source: "questions" })}>
            Pertanyaan
          </button>
        </span>

        <span className="flex items-center gap-1.5">
          <span className="text-xs text-white/50">Tanda selesai:</span>
          <span className="flex rounded-lg bg-white/10 p-0.5" role="group" aria-label="Gaya tanda selesai">
            <button type="button" className={seg(s.mark === "check")} onClick={() => update({ mark: "check" })}>
              Checkbox
            </button>
            <button type="button" className={seg(s.mark === "fade")} onClick={() => update({ mark: "fade" })}>
              Pudarkan
            </button>
          </span>
        </span>

        <span className="flex items-center">
          <button type="button" className={tb} onClick={() => update({ fontSize: Math.max(16, s.fontSize - 2) })} aria-label="Perkecil huruf">
            <Minus className="size-4" />
          </button>
          <span className="w-8 text-center text-xs tabular-nums text-white/60">{s.fontSize}</span>
          <button type="button" className={tb} onClick={() => update({ fontSize: Math.min(64, s.fontSize + 2) })} aria-label="Perbesar huruf">
            <Plus className="size-4" />
          </button>
        </span>

        <span className="text-sm tabular-nums text-white/70">
          {doneCount}/{checkable.length} selesai
        </span>
        {confirmReset ? (
          <span className="flex items-center gap-1 text-sm">
            <button type="button" className="rounded-md bg-red-600 px-2 py-1 font-semibold" onClick={resetMarks}>
              Reset tanda
            </button>
            <button type="button" className="rounded-md px-2 py-1 hover:bg-white/10" onClick={() => setConfirmReset(false)}>
              Batal
            </button>
          </span>
        ) : (
          <button type="button" className={tb} onClick={() => setConfirmReset(true)} disabled={doneCount === 0} title="Hapus semua tanda selesai">
            <RotateCcw className="size-4" />
          </button>
        )}

        <span className="ml-auto flex items-center gap-1">
          <button
            type="button"
            className={tb}
            onClick={() => update({ pad: s.pad === "hidden" ? "m" : s.pad === "m" ? "l" : s.pad === "l" ? "s" : "hidden" })}
            title="Ukuran catatan: sedang → besar → kecil → sembunyi"
          >
            {s.pad === "hidden" ? <NotebookPen className="size-4" /> : <PanelRightClose className="size-4" />}
            <span className="hidden sm:inline">Catatan{s.pad !== "hidden" ? ` (${s.pad.toUpperCase()})` : ""}</span>
          </button>
          {!locked && canFull && (
            <button type="button" className={tb} onClick={() => void (isFull ? exitFull() : enterFull())} title="Layar penuh">
              {isFull ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
            </button>
          )}
          {locked ? (
            <HoldButton onDone={unlock} label="Tahan 1,5 detik untuk membuka kunci" className="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-semibold text-black">
              <Lock className="size-4" /> Terkunci · tahan untuk buka
            </HoldButton>
          ) : (
            <button type="button" onClick={() => void lock()} className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20">
              <LockOpen className="size-4" /> Kunci layar
            </button>
          )}
        </span>
      </div>

      {/* Isi */}
      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 flex-1 overflow-y-auto" style={{ overscrollBehavior: "contain" }}>
          <div className="mx-auto max-w-5xl px-5 pb-[40vh] pt-6 leading-snug" style={{ fontSize: s.fontSize }}>
            {sections.length === 0 ? (
              <p className="mt-20 text-center text-white/50" style={{ fontSize: 18 }}>
                {s.source === "script" ? "Naskah masih kosong." : "Belum ada pertanyaan untuk episode ini (isi di Question Builder)."}
              </p>
            ) : (
              sections.map((sec) => {
                const own = sec.items.filter((i) => i.checkable);
                const ownDone = own.filter((i) => done[i.id]).length;
                return (
                  <section key={sec.id} className="mb-[0.8em]">
                    {sec.title && (
                      <h2 className="sticky top-0 z-10 -mx-5 mb-[0.3em] flex items-baseline justify-between gap-3 bg-neutral-950/95 px-5 py-2 text-[0.62em] font-bold uppercase tracking-wide text-indigo-300 backdrop-blur">
                        <span>{sec.title}</span>
                        {own.length > 0 && (
                          <span className={cn("text-[0.8em] font-medium tabular-nums", ownDone === own.length ? "text-emerald-400" : "text-white/40")}>
                            {ownDone}/{own.length}
                          </span>
                        )}
                      </h2>
                    )}
                    {sec.items.map((it, idx) => {
                      if (!it.checkable) {
                        return (
                          <p key={it.id} className="my-[0.35em] pl-[1.6em] text-[0.45em] font-bold tracking-widest text-emerald-400/70">
                            {roleLabel(it.role ?? "guest")} — (jawaban narasumber)
                          </p>
                        );
                      }
                      const isDone = !!done[it.id];
                      const isNext = it.id === nextId;
                      const st = it.role ? (ROLE_STYLE[it.role] ?? ROLE_STYLE.host!) : null;
                      const qNumber = s.source === "questions" && !it.sub ? sec.items.slice(0, idx + 1).filter((x) => !x.sub).length : null;
                      return (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => toggle(it.id)}
                          aria-pressed={isDone}
                          className={cn(
                            "my-[0.25em] flex w-full items-start gap-[0.5em] rounded-xl border-l-4 px-[0.5em] py-[0.35em] text-left transition-all duration-300",
                            st?.bar ?? "border-transparent",
                            it.sub && "ml-[1.4em] w-[calc(100%-1.4em)] text-[0.85em]",
                            isNext && !isDone ? "bg-white/[0.07] ring-1 ring-indigo-400/50" : "hover:bg-white/[0.04]",
                            isDone && s.mark === "fade" && "opacity-25",
                            isDone && s.mark === "check" && "opacity-70",
                          )}
                        >
                          {s.mark === "check" && (
                            <span
                              className={cn(
                                "mt-[0.12em] flex size-[1.05em] shrink-0 items-center justify-center rounded-md border-2 transition-colors",
                                isDone ? "border-emerald-500 bg-emerald-500 text-black" : "border-white/40",
                              )}
                              aria-hidden
                            >
                              {isDone && <Check className="size-[0.75em]" strokeWidth={3.5} />}
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            {st && it.role && (
                              <span className={cn("mb-[0.1em] block text-[0.42em] font-bold tracking-widest", st.label)}>
                                {roleLabel(it.role)}
                                {isNext && !isDone && <span className="ml-2 text-indigo-300/80">· BERIKUTNYA</span>}
                              </span>
                            )}
                            {!st && isNext && !isDone && <span className="mb-[0.1em] block text-[0.42em] font-bold tracking-widest text-indigo-300/80">BERIKUTNYA</span>}
                            <span className={cn("block whitespace-pre-line", st?.text ?? "text-white", isDone && s.mark === "check" && "line-through decoration-white/40")}>
                              {qNumber != null && <span className="mr-[0.4em] text-white/40 tabular-nums">{qNumber}.</span>}
                              {it.sub && <span className="mr-[0.4em] text-white/40">↳</span>}
                              {it.list && <span className="mr-[0.4em] text-white/40">•</span>}
                              {it.runs ? <RunsView runs={it.runs} /> : it.text}
                            </span>
                            {it.note && <span className="mt-[0.15em] block text-[0.6em] italic text-amber-200/80">Catatan host: {it.note}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </section>
                );
              })
            )}
          </div>
        </div>

        {s.pad !== "hidden" && (
          <aside className="flex min-h-0 shrink-0 flex-col border-l border-white/10" style={{ width: PAD_WIDTH[s.pad] }}>
            <NotePad storageKey={`live-notes-${scriptId}`} />
          </aside>
        )}
      </div>

      {/* Petunjuk saat Esc ditangkap / tombol dicegah */}
      {showEscHint && locked && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-30 -translate-x-1/2 rounded-full bg-amber-500 px-4 py-2 text-sm font-semibold text-black shadow-lg">
          Layar terkunci. Tahan tombol kunci 1,5 detik untuk membuka.
        </div>
      )}

      {/* Layar penuh lepas saat terkunci → satu ketukan untuk kembali */}
      {locked && canFull && !isFull && started && (
        <button
          type="button"
          onClick={() => void enterFull()}
          className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-black/90 text-center backdrop-blur"
        >
          <Maximize className="size-12 text-amber-400" />
          <span className="text-2xl font-bold">Layar penuh terlepas</span>
          <span className="text-white/70">Ketuk di mana saja untuk kembali ke layar penuh. Mode masih terkunci.</span>
        </button>
      )}

      {/* Layar awal: browser hanya mengizinkan layar penuh setelah ketukan pengguna */}
      {!started && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/85 p-6 backdrop-blur">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-neutral-900 p-6 text-center">
            <p className="mb-1 text-xs font-bold tracking-widest text-red-400">MODE LIVE</p>
            <h2 className="mb-2 text-xl font-bold">{title}</h2>
            <p className="mb-5 text-sm text-white/60">
              Ketuk item untuk menandai selesai. Panel kanan untuk coretan stylus. Mode terkunci menyembunyikan tombol keluar dan mencegah keluar layar penuh tak
              sengaja.
            </p>
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => void startLive(true)} className="flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 font-semibold hover:bg-red-500">
                <Lock className="size-4" /> Mulai Live (layar penuh + kunci)
              </button>
              <button type="button" onClick={() => void startLive(false)} className="rounded-xl bg-white/10 px-4 py-3 font-semibold hover:bg-white/15">
                Mulai tanpa kunci
              </button>
            </div>
            {!canFull && <p className="mt-4 text-xs text-amber-300">Browser ini tidak mendukung layar penuh (mis. Safari iPhone). Kunci tetap menyembunyikan tombol keluar.</p>}
          </div>
        </div>
      )}

      {locked && isFull && (
        <span className="pointer-events-none absolute bottom-2 left-3 z-20 text-[11px] text-white/30">
          {keyboardLocked ? "Kunci aktif · Esc perlu ditahan lama oleh browser" : "Kunci aktif"}
        </span>
      )}
    </div>
  );
}
