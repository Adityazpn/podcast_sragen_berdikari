"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/**
 * Layar penuh + kunci untuk Mode Live.
 *
 * Browser TIDAK mengizinkan situs memblokir Esc sepenuhnya (demi keamanan pengguna).
 * Yang dilakukan di sini adalah "sebaik mungkin":
 *  - Keyboard Lock API (Chrome/Edge desktop): Esc harus DITAHAN ±2 detik untuk keluar,
 *    jadi tekanan Esc tak sengaja tidak lagi mengeluarkan layar penuh.
 *  - Jika layar penuh tetap lepas saat terkunci, overlay penuh muncul; satu ketukan di
 *    mana saja langsung masuk layar penuh lagi (browser mewajibkan ketukan pengguna).
 *  - Tombol Back, refresh (F5/Ctrl+R), menu klik kanan, dan menutup tab dicegah/ditanya.
 *  - Layar dijaga tetap menyala (Screen Wake Lock) selama Live.
 */

type KeyboardLock = { lock?: (codes?: string[]) => Promise<void>; unlock?: () => void };
type WakeLockSentinel = { release: () => Promise<void> };

const fsElement = () =>
  document.fullscreenElement ?? (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement ?? null;

export const fullscreenSupported = () =>
  typeof document !== "undefined" &&
  !!(document.fullscreenEnabled || (document as unknown as { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled);

export function useLiveLock(rootRef: RefObject<HTMLElement | null>) {
  const [isFull, setIsFull] = useState(false);
  const [locked, setLocked] = useState(false);
  const [keyboardLocked, setKeyboardLocked] = useState(false);
  const [escHint, setEscHint] = useState(0);
  const lockedRef = useRef(false);
  lockedRef.current = locked;

  const lockKeys = useCallback(async () => {
    const kb = (navigator as unknown as { keyboard?: KeyboardLock }).keyboard;
    if (!kb?.lock || !fsElement()) return setKeyboardLocked(false);
    try {
      await kb.lock(["Escape", "F11"]);
      setKeyboardLocked(true);
    } catch {
      setKeyboardLocked(false);
    }
  }, []);

  const unlockKeys = useCallback(() => {
    (navigator as unknown as { keyboard?: KeyboardLock }).keyboard?.unlock?.();
    setKeyboardLocked(false);
  }, []);

  const enterFull = useCallback(async () => {
    const el = rootRef.current as (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
    if (!el) return false;
    try {
      if (!fsElement()) {
        if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: "hide" });
        else await el.webkitRequestFullscreen?.();
      }
      if (lockedRef.current) await lockKeys();
      return true;
    } catch {
      return false;
    }
  }, [rootRef, lockKeys]);

  const exitFull = useCallback(async () => {
    unlockKeys();
    const d = document as Document & { webkitExitFullscreen?: () => Promise<void> };
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await d.webkitExitFullscreen?.();
    } catch {}
  }, [unlockKeys]);

  const lock = useCallback(async () => {
    lockedRef.current = true;
    setLocked(true);
    await enterFull();
    await lockKeys();
  }, [enterFull, lockKeys]);

  const unlock = useCallback(() => {
    lockedRef.current = false;
    setLocked(false);
    unlockKeys();
  }, [unlockKeys]);

  // Status layar penuh.
  useEffect(() => {
    const onChange = () => {
      const full = !!fsElement();
      setIsFull(full);
      if (full && lockedRef.current) void lockKeys();
      if (!full) setKeyboardLocked(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, [lockKeys]);

  // Selama terkunci: cegah navigasi & tombol berbahaya.
  useEffect(() => {
    if (!locked) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    history.pushState({ liveLock: true }, "");
    const onPop = () => history.pushState({ liveLock: true }, "");
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      const mod = e.ctrlKey || e.metaKey;
      if (k === "Escape") {
        // Hanya sampai di sini bila Keyboard Lock aktif (Esc ditangkap halaman).
        e.preventDefault();
        setEscHint(Date.now());
        return;
      }
      if (
        k === "F5" ||
        k === "F11" ||
        (mod && ["r", "R", "p", "P", "s", "S", "l", "L"].includes(k)) ||
        (e.altKey && (k === "ArrowLeft" || k === "ArrowRight")) ||
        k === "BrowserBack"
      ) {
        e.preventDefault();
        setEscHint(Date.now());
      }
    };
    const onContext = (e: MouseEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onContext);
    const html = document.documentElement;
    const prevOverscroll = html.style.overscrollBehavior;
    html.style.overscrollBehavior = "none";
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onContext);
      html.style.overscrollBehavior = prevOverscroll;
    };
  }, [locked]);

  // Jaga layar tetap menyala selama halaman Live terbuka.
  useEffect(() => {
    let sentinel: WakeLockSentinel | null = null;
    const request = async () => {
      try {
        const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinel> } }).wakeLock;
        if (wl && document.visibilityState === "visible") sentinel = await wl.request("screen");
      } catch {}
    };
    void request();
    const onVis = () => document.visibilityState === "visible" && void request();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      void sentinel?.release().catch(() => {});
    };
  }, []);

  // Lepas semua saat halaman ditinggalkan.
  useEffect(() => () => unlockKeys(), [unlockKeys]);

  return { isFull, locked, keyboardLocked, escHint, enterFull, exitFull, lock, unlock };
}
