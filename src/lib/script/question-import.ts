import type { TNode } from "./types";

/**
 * Impor daftar pertanyaan (teks, CSV, DOCX, atau Question Builder) menjadi
 * blok naskah: setiap pertanyaan menjadi blok HOST diikuti slot GUEST kosong.
 */

export type ImportRole = "question" | "host" | "guest" | "host_note" | "transition";

export interface ImportItem {
  role: ImportRole;
  text: string;
  /** Pertanyaan lanjutan (follow-up) di bawah pertanyaan utama. */
  followUps: string[];
}

export interface ImportSection {
  /** Judul bagian dari file (mis. "Ice Breaking"). Kosong = tanpa judul. */
  title: string;
  /** PART 1–6 yang cocok dengan judul, bila terdeteksi. */
  part: number | null;
  items: ImportItem[];
}

export const PARTS: { n: number; title: string }[] = [
  { n: 1, title: "PART 1 — OPENING" },
  { n: 2, title: "PART 2 — ICE BREAKING" },
  { n: 3, title: "PART 3 — MAIN DISCUSSION" },
  { n: 4, title: "PART 4 — DEEP CONVERSATION" },
  { n: 5, title: "PART 5 — INSIGHT AND TAKEAWAY" },
  { n: 6, title: "PART 6 — CLOSING" },
];

const PART_KEYWORDS: [number, RegExp][] = [
  [1, /\b(opening|pembuka(an)?|pembukaan|intro(duction|duksi)?)\b/i],
  [2, /\b(ice[\s-]?break(ing|er)?|pemanasan|ringan|perkenalan|latar belakang|background)\b/i],
  [4, /\b(deep|mendalam|refleksi|reflection|tantangan|challenge|emosional|emotional)\b/i],
  [5, /\b(insight|takeaway|kesimpulan|pesan|harapan|future|visi|masa depan)\b/i],
  [6, /\b(closing|penutup(an)?|final|akhir)\b/i],
  [3, /\b(main|utama|inti|diskusi|discussion|pembahasan|topik)\b/i],
];

/** Tebak PART dari judul bagian. */
export function detectPart(title: string): number | null {
  const m = title.match(/\b(?:part|bagian|segmen|sesi)\s*(\d)\b/i);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 6) return n;
  }
  for (const [n, re] of PART_KEYWORDS) if (re.test(title)) return n;
  return null;
}

const ROLE_PREFIX: [ImportRole, RegExp][] = [
  ["guest", /^(guest|narasumber|tamu|jawaban|answer)\s*[:：]\s*/i],
  ["host_note", /^(host\s*note|catatan|note|notes)\s*[:：]\s*/i],
  ["transition", /^(transition|transisi)\s*[:：]\s*/i],
  ["host", /^(host|pembawa acara|mc)\s*[:：]\s*/i],
];
const FOLLOW_PREFIX = /^(follow[\s-]?up|lanjutan|pertanyaan lanjutan|pendalaman|->|→|↳|>>)\s*[:：]?\s*/i;
const NUMBERING = /^\s*(?:(?:Q|P|No\.?)\s*\d+\s*[:.)-]?|\d+\s*[.)\]:-]|\(\d+\)|[a-zA-Z][.)]|\([a-zA-Z]\)|[-*•–·▪◦])\s+/;
const QUESTION_HEADER = /^(pertanyaan|question|questions|daftar pertanyaan)$/i;

function clean(s: string) {
  return s.replace(/\s+/g, " ").trim();
}

function isHeading(raw: string): string | null {
  const t = raw.trim();
  const md = t.match(/^#{1,6}\s+(.+)$/);
  if (md) return clean(md[1]);
  const bracket = t.match(/^\[(.+)\]$/);
  if (bracket) return clean(bracket[1]);
  if (/^(part|bagian|segmen|sesi)\s*\d+\b/i.test(t) && !t.endsWith("?")) return clean(t.replace(/[:：]\s*$/, ""));
  // Baris pendek diakhiri titik dua tanpa tanda tanya, mis. "Ice Breaking:"
  if (/[:：]$/.test(t) && !t.includes("?") && t.length <= 60 && !ROLE_PREFIX.some(([, re]) => re.test(t)))
    return clean(t.slice(0, -1));
  // Baris HURUF BESAR semua tanpa tanda tanya, mis. "OPENING"
  if (t.length <= 50 && !t.includes("?") && /[A-Z]/.test(t) && t === t.toUpperCase() && /^[A-Z0-9 &/—–\-().]+$/.test(t))
    return clean(t);
  return null;
}

/** Parse teks bebas (satu pertanyaan per baris). Baris menjorok = pertanyaan lanjutan. */
export function parseQuestionText(input: string): ImportSection[] {
  const sections: ImportSection[] = [{ title: "", part: null, items: [] }];
  const cur = () => sections[sections.length - 1];
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const indent = (raw.match(/^[ \t]*/)?.[0] ?? "").replace(/\t/g, "    ").length;
    const heading = indent === 0 ? isHeading(raw) : null;
    if (heading) {
      if (QUESTION_HEADER.test(heading)) continue;
      sections.push({ title: heading, part: detectPart(heading), items: [] });
      continue;
    }
    let text = raw.trim();
    const items = cur().items;
    const last = items[items.length - 1];

    const fu = text.match(FOLLOW_PREFIX);
    if (fu || (indent >= 2 && last && (last.role === "question" || last.role === "host"))) {
      const t = clean(text.slice(fu ? fu[0].length : 0).replace(NUMBERING, ""));
      if (t && last && (last.role === "question" || last.role === "host")) {
        last.followUps.push(t);
        continue;
      }
      if (t) items.push({ role: "question", text: t, followUps: [] });
      continue;
    }

    text = text.replace(NUMBERING, "");
    let role: ImportRole = "question";
    for (const [r, re] of ROLE_PREFIX) {
      const m = text.match(re);
      if (m) {
        role = r;
        text = text.slice(m[0].length);
        break;
      }
    }
    text = clean(text);
    if (!text && role === "question") continue;
    items.push({ role, text, followUps: [] });
  }
  return sections.filter((s) => s.items.length > 0 || s.title);
}

/** Pecah CSV/TSV sederhana (mendukung tanda kutip). */
export function splitCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = { ",": 0, ";": 0, "\t": 0 } as Record<string, number>;
  for (const ch of first) if (ch in counts) counts[ch]++;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const delim = best[1] > 0 ? best[0] : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/**
 * CSV: bila baris pertama berisi kolom "pertanyaan"/"question", kolom lain yang dikenali:
 * part/bagian/segmen/kategori, catatan/note, follow up/lanjutan, jawaban/guest.
 * Tanpa header: kolom pertama = pertanyaan (atau judul bagian bila kolom 2 kosong & formatnya judul).
 */
export function parseQuestionCsv(input: string): ImportSection[] {
  const rows = splitCsv(input);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const find = (re: RegExp) => header.findIndex((h) => re.test(h));
  const qi = find(/^(pertanyaan|question|questions|daftar pertanyaan|teks|text)$/);
  if (qi < 0) {
    // Tanpa header: tiap baris diperlakukan seperti teks biasa (kolom pertama yang terisi).
    return parseQuestionText(rows.map((r) => r.find((c) => c.trim()) ?? "").join("\n"));
  }
  const si = find(/^(part|bagian|segmen|sesi|section|kategori|category|tahap)$/);
  const ni = find(/^(catatan|note|notes|catatan host|host note)$/);
  const fi = find(/(follow|lanjutan|pendalaman)/);
  const gi = find(/^(jawaban|guest|narasumber|poin jawaban|answer)$/);

  const sections: ImportSection[] = [];
  const sectionFor = (title: string) => {
    const last = sections[sections.length - 1];
    if (last && last.title === title) return last;
    const s: ImportSection = { title, part: title ? detectPart(title) : null, items: [] };
    sections.push(s);
    return s;
  };
  let currentTitle = "";
  for (const r of rows.slice(1)) {
    const q = clean(r[qi] ?? "").replace(NUMBERING, "");
    if (si >= 0 && clean(r[si] ?? "")) currentTitle = clean(r[si]);
    if (!q) continue;
    const sec = sectionFor(currentTitle);
    sec.items.push({
      role: "question",
      text: q,
      followUps: fi >= 0 ? (r[fi] ?? "").split(/\s*(?:\||;|\n)\s*/).map(clean).filter(Boolean) : [],
    });
    if (gi >= 0 && clean(r[gi] ?? "")) sec.items.push({ role: "guest", text: clean(r[gi]), followUps: [] });
    if (ni >= 0 && clean(r[ni] ?? "")) sec.items.push({ role: "host_note", text: clean(r[ni]), followUps: [] });
  }
  return sections;
}

export function countQuestions(sections: ImportSection[]) {
  return sections.reduce((n, s) => n + s.items.filter((i) => i.role === "question" || i.role === "host").length, 0);
}

// ---------- Konversi ke node Tiptap ----------

const txt = (text: string): TNode[] => (text ? [{ type: "text", text }] : []);
const h = (text: string, level = 2): TNode => ({ type: "heading", attrs: { level }, content: txt(text) });
const d = (role: string, text = ""): TNode => ({ type: "dialogue", attrs: { role }, content: txt(text) });

function itemsToNodes(items: ImportItem[]): TNode[] {
  const out: TNode[] = [];
  items.forEach((it, i) => {
    if (it.role === "question" || it.role === "host") {
      out.push(d("host", it.text));
      // Slot jawaban narasumber, kecuali file sudah memberi baris GUEST setelahnya.
      // Baris "HOST:" eksplisit tanpa tanda tanya dianggap teks host biasa (tanpa slot).
      const next = items[i + 1];
      const wantsGuest = it.role === "question" || it.text.includes("?");
      if (wantsGuest && next?.role !== "guest") out.push(d("guest"));
      for (const f of it.followUps) out.push(d("host_note", `Pertanyaan lanjutan: ${f}`));
    } else {
      out.push(d(it.role, it.text));
    }
  });
  return out;
}

/** Sisipkan apa adanya (judul bagian dari file menjadi heading). */
export function sectionsToNodes(sections: ImportSection[]): TNode[] {
  const out: TNode[] = [];
  for (const s of sections) {
    if (s.title) out.push(h(s.title, /^part\s*\d/i.test(s.title) ? 2 : 3));
    out.push(...itemsToNodes(s.items));
  }
  return out;
}

/**
 * Buat naskah lengkap 6 PART dan masukkan pertanyaan ke PART yang sesuai.
 * Bagian tanpa PART yang dikenali masuk ke PART 3 — MAIN DISCUSSION.
 */
export function sectionsToPartsDoc(sections: ImportSection[]): TNode {
  const byPart = new Map<number, ImportSection[]>();
  for (const s of sections) {
    const p = s.part ?? 3;
    byPart.set(p, [...(byPart.get(p) ?? []), s]);
  }
  const content: TNode[] = [];
  for (const { n, title } of PARTS) {
    content.push(h(title));
    if (n === 1) content.push(h("Greeting", 3), d("host"), h("Opening Hook", 3), d("host"), h("Guest Introduction", 3), d("host"));
    const secs = byPart.get(n) ?? [];
    if (secs.length) {
      for (const s of secs) {
        // Judul yang hanya mengulang nama PART tidak perlu jadi subjudul.
        const redundant = !s.title || /^(part|bagian|segmen|sesi)\s*\d/i.test(s.title) || (s.part === n && PARTS[n - 1].title.toLowerCase().includes(s.title.toLowerCase()));
        if (!redundant) content.push(h(s.title, 3));
        content.push(...itemsToNodes(s.items));
      }
    } else if (n !== 1 && n !== 6) {
      content.push(d("host"), d("guest"));
    }
    if (n === 6) content.push(h("Ucapan terima kasih", 3), d("host"), h("Call to Action", 3), d("host"), h("Farewell", 3), d("host"));
    else content.push(d("transition"));
  }
  return { type: "doc", content };
}

export const SAMPLE_TXT = `# Opening
Apa kabar hari ini, dan bagaimana perjalanan ke studio?

# Ice Breaking
1. Kalau tidak sedang bekerja, biasanya Anda menghabiskan waktu untuk apa?
2. Apa makanan khas Sragen favorit Anda?

# Main Discussion
1. Bagaimana awal mula Anda memulai usaha ini?
   - Siapa yang paling berperan di awal?
   - Apa modal pertama yang Anda gunakan?
2. Apa tantangan terbesar dalam lima tahun terakhir?
CATATAN: tanyakan data omzet bila narasumber bersedia

# Deep Conversation
Momen apa yang paling membuat Anda hampir menyerah?

# Insight
Apa pesan Anda untuk anak muda Sragen?

# Closing
Satu kalimat untuk menggambarkan Sragen Berdikari?
`;

export const SAMPLE_CSV = `bagian,pertanyaan,follow up,catatan
Opening,"Apa kabar hari ini, dan bagaimana perjalanan ke studio?",,
Ice Breaking,Apa makanan khas Sragen favorit Anda?,,
Main Discussion,Bagaimana awal mula Anda memulai usaha ini?,Siapa yang paling berperan di awal? | Apa modal pertama yang Anda gunakan?,
Main Discussion,Apa tantangan terbesar dalam lima tahun terakhir?,,Tanyakan data omzet bila bersedia
Deep Conversation,Momen apa yang paling membuat Anda hampir menyerah?,,
Insight,Apa pesan Anda untuk anak muda Sragen?,,
Closing,Satu kalimat untuk menggambarkan Sragen Berdikari?,,
`;
