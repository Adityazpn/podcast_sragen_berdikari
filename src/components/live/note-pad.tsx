"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Eraser, PenLine, Plus, Trash2, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Kertas coretan untuk host. Mendukung stylus (tekanan pena, ujung penghapus pena),
 * mouse, dan jari. Coretan disimpan sebagai vektor (relatif terhadap lebar kertas)
 * sehingga tetap rapi saat panel diubah ukurannya, dan disimpan di perangkat ini.
 */

interface Stroke {
  /** pen = tinta, erase = penghapus */
  t: "pen" | "erase";
  c: string;
  w: number;
  /** titik datar [x, y, tekanan, ...], x & y dibagi lebar kertas */
  p: number[];
}
type Page = Stroke[];

const COLORS = ["#111827", "#dc2626", "#2563eb", "#16a34a"];
const SIZES = [2, 4, 8];
const MAX_PAGES = 20;

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, scale: number, from = 0) {
  ctx.globalCompositeOperation = s.t === "erase" ? "destination-out" : "source-over";
  ctx.strokeStyle = s.c;
  ctx.fillStyle = s.c;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const n = s.p.length / 3;
  const width = (pr: number) => (s.t === "erase" ? s.w * 4 : s.w * (0.35 + pr * 1.3)) * (scale / 360);
  if (n === 1 && from === 0) {
    ctx.beginPath();
    ctx.arc(s.p[0]! * scale, s.p[1]! * scale, width(s.p[2]!) / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  for (let i = Math.max(1, from); i < n; i++) {
    const x0 = s.p[(i - 1) * 3]! * scale;
    const y0 = s.p[(i - 1) * 3 + 1]! * scale;
    const x1 = s.p[i * 3]! * scale;
    const y1 = s.p[i * 3 + 1]! * scale;
    ctx.lineWidth = width((s.p[(i - 1) * 3 + 2]! + s.p[i * 3 + 2]!) / 2);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
}

export function NotePad({ storageKey }: { storageKey: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pages, setPages] = useState<Page[]>([[]]);
  const [pageIdx, setPageIdx] = useState(0);
  const [tool, setTool] = useState<"pen" | "erase">("pen");
  const [color, setColor] = useState(COLORS[0]!);
  const [size, setSize] = useState(SIZES[0]!);
  const [penOnly, setPenOnly] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const active = useRef<{ id: number; stroke: Stroke } | null>(null);
  const widthRef = useRef(1);
  const loaded = useRef(false);

  // Muat dari perangkat.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (saved?.pages?.length) {
        setPages(saved.pages);
        setPageIdx(Math.min(saved.page ?? 0, saved.pages.length - 1));
      }
      if (typeof saved?.penOnly === "boolean") setPenOnly(saved.penOnly);
    } catch {}
    loaded.current = true;
  }, [storageKey]);

  useEffect(() => {
    if (!loaded.current) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(storageKey, JSON.stringify({ pages, page: pageIdx, penOnly }));
      } catch {}
    }, 400);
    return () => clearTimeout(t);
  }, [pages, pageIdx, penOnly, storageKey]);

  const redraw = useCallback(() => {
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const s of pagesRef.current[pageIdx] ?? []) drawStroke(ctx, s, widthRef.current);
    if (active.current) drawStroke(ctx, active.current.stroke, widthRef.current);
  }, [pageIdx]);

  // Sesuaikan ukuran kanvas dengan panel (tajam di layar retina).
  useEffect(() => {
    const wrap = wrapRef.current;
    const cv = canvasRef.current;
    if (!wrap || !cv) return;
    const ro = new ResizeObserver(() => {
      const r = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.max(1, Math.round(r.width * dpr));
      cv.height = Math.max(1, Math.round(r.height * dpr));
      cv.style.width = `${r.width}px`;
      cv.style.height = `${r.height}px`;
      widthRef.current = Math.max(1, r.width);
      redraw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [redraw]);

  useEffect(() => redraw(), [pages, redraw]);

  const point = (e: PointerEvent | React.PointerEvent, rect: DOMRect): [number, number, number] => {
    const w = widthRef.current;
    const pr = e.pointerType === "pen" && e.pressure > 0 ? e.pressure : 0.5;
    return [(e.clientX - rect.left) / w, (e.clientY - rect.top) / w, pr];
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "pen" && !penOnly) setPenOnly(true); // stylus terdeteksi → abaikan telapak tangan
    if (penOnly && e.pointerType === "touch") return;
    if (active.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    // Ujung penghapus stylus (button 5) atau tombol samping → hapus.
    const erasing = tool === "erase" || e.button === 5 || (e.buttons & 32) !== 0;
    const rect = e.currentTarget.getBoundingClientRect();
    active.current = {
      id: e.pointerId,
      stroke: { t: erasing ? "erase" : "pen", c: color, w: size, p: point(e, rect) },
    };
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) drawStroke(ctx, active.current.stroke, widthRef.current);
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = active.current;
    if (!a || a.id !== e.pointerId) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    const before = a.stroke.p.length / 3;
    for (const ev of events.length ? events : [e.nativeEvent]) a.stroke.p.push(...point(ev, rect));
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) drawStroke(ctx, a.stroke, widthRef.current, before);
  };

  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = active.current;
    if (!a || a.id !== e.pointerId) return;
    active.current = null;
    const stroke = a.stroke;
    setPages((prev) => prev.map((pg, i) => (i === pageIdx ? [...pg, stroke] : pg)));
  };

  const undo = () => setPages((prev) => prev.map((pg, i) => (i === pageIdx ? pg.slice(0, -1) : pg)));
  const clear = () => {
    setPages((prev) => prev.map((pg, i) => (i === pageIdx ? [] : pg)));
    setConfirmClear(false);
  };
  const addPage = () => {
    if (pages.length >= MAX_PAGES) return;
    setPages((prev) => [...prev, []]);
    setPageIdx(pages.length);
  };

  const btn = "flex size-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70";
  const empty = (pages[pageIdx]?.length ?? 0) === 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#fbfaf5] text-slate-800">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 px-1.5 py-1">
        <button type="button" className={cn(btn, tool === "pen" && "bg-slate-800 text-white hover:bg-slate-800")} onClick={() => setTool("pen")} aria-label="Pena" title="Pena">
          <PenLine className="size-4" />
        </button>
        <button type="button" className={cn(btn, tool === "erase" && "bg-slate-800 text-white hover:bg-slate-800")} onClick={() => setTool("erase")} aria-label="Penghapus" title="Penghapus">
          <Eraser className="size-4" />
        </button>
        <span className="mx-0.5 h-5 w-px bg-slate-200" />
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => {
              setColor(c);
              setTool("pen");
            }}
            className={cn("flex size-7 items-center justify-center rounded-full", color === c && tool === "pen" && "ring-2 ring-slate-400")}
            aria-label={`Warna ${c}`}
          >
            <span className="size-5 rounded-full" style={{ background: c }} />
          </button>
        ))}
        <span className="mx-0.5 h-5 w-px bg-slate-200" />
        {SIZES.map((sz) => (
          <button key={sz} type="button" onClick={() => setSize(sz)} className={cn(btn, size === sz && "bg-slate-200")} aria-label={`Tebal ${sz}`}>
            <span className="rounded-full bg-slate-700" style={{ width: sz + 3, height: sz + 3 }} />
          </button>
        ))}
        <span className="mx-0.5 h-5 w-px bg-slate-200" />
        <button type="button" className={btn} onClick={undo} disabled={empty} aria-label="Urungkan" title="Urungkan">
          <Undo2 className="size-4" />
        </button>
        {confirmClear ? (
          <span className="flex items-center gap-1 text-xs">
            <button type="button" className="rounded-md bg-red-600 px-2 py-1.5 font-semibold text-white" onClick={clear}>
              Hapus semua
            </button>
            <button type="button" className="rounded-md px-2 py-1.5 hover:bg-slate-200" onClick={() => setConfirmClear(false)}>
              Batal
            </button>
          </span>
        ) : (
          <button type="button" className={btn} onClick={() => setConfirmClear(true)} disabled={empty} aria-label="Bersihkan halaman" title="Bersihkan halaman">
            <Trash2 className="size-4" />
          </button>
        )}
      </div>

      <div
        ref={wrapRef}
        className="relative min-h-0 flex-1 overflow-hidden"
        style={{
          backgroundImage: "repeating-linear-gradient(to bottom, transparent 0, transparent 31px, #e5e7eb 31px, #e5e7eb 32px)",
        }}
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 touch-none select-none"
          style={{ cursor: tool === "erase" ? "cell" : "crosshair" }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onContextMenu={(e) => e.preventDefault()}
        />
        {empty && (
          <p className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-slate-400">Coret-coret di sini dengan stylus, jari, atau mouse</p>
        )}
      </div>

      <div className="flex items-center gap-1 border-t border-slate-200 px-2 py-1 text-xs text-slate-500">
        <button type="button" className={btn} onClick={() => setPageIdx((i) => Math.max(0, i - 1))} disabled={pageIdx === 0} aria-label="Halaman sebelumnya">
          <ChevronLeft className="size-4" />
        </button>
        <span className="tabular-nums">
          Hal. {pageIdx + 1}/{pages.length}
        </span>
        <button type="button" className={btn} onClick={() => setPageIdx((i) => Math.min(pages.length - 1, i + 1))} disabled={pageIdx >= pages.length - 1} aria-label="Halaman berikutnya">
          <ChevronRight className="size-4" />
        </button>
        <button type="button" className={btn} onClick={addPage} disabled={pages.length >= MAX_PAGES} aria-label="Halaman baru" title="Halaman baru">
          <Plus className="size-4" />
        </button>
        <label className="ml-auto flex items-center gap-1.5 pr-1" title="Saat aktif, sentuhan jari/telapak tangan diabaikan; hanya stylus yang menulis.">
          <input type="checkbox" checked={penOnly} onChange={(e) => setPenOnly(e.target.checked)} className="size-4 accent-slate-700" />
          Hanya stylus
        </label>
      </div>
    </div>
  );
}
