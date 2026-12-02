"use client";

import { useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Download, FileUp, ListChecks, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { getEpisodeQuestionsForScript } from "@/app/(app)/scripts/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { docxToText } from "@/lib/script/docx-text";
import {
  countQuestions,
  parseQuestionCsv,
  parseQuestionText,
  PARTS,
  SAMPLE_CSV,
  SAMPLE_TXT,
  sectionsToNodes,
  sectionsToPartsDoc,
  type ImportSection,
} from "@/lib/script/question-import";
import { cn } from "@/lib/utils";

type Mode = "parts" | "cursor";
const MAX_FILE = 5 * 1024 * 1024;

function downloadSample(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function QuestionImportDialog({
  scriptId,
  editor,
  open,
  onOpenChange,
}: {
  scriptId: string;
  editor: Editor | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [sections, setSections] = useState<ImportSection[] | null>(null);
  const [source, setSource] = useState("");
  const [mode, setMode] = useState<Mode>("parts");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setText("");
    setSections(null);
    setSource("");
  };

  const applyParsed = (secs: ImportSection[], from: string) => {
    if (countQuestions(secs) === 0) {
      toast.error("Tidak ada pertanyaan yang terbaca. Pastikan satu pertanyaan per baris.");
      return;
    }
    setSections(secs);
    setSource(from);
  };

  const onFile = async (file: File) => {
    if (file.size > MAX_FILE) return toast.error("File terlalu besar (maks. 5 MB).");
    const name = file.name.toLowerCase();
    setBusy(true);
    try {
      if (name.endsWith(".docx")) {
        const t = await docxToText(file);
        setText(t);
        applyParsed(parseQuestionText(t), file.name);
      } else if (name.endsWith(".csv") || name.endsWith(".tsv")) {
        const t = await file.text();
        setText(t);
        applyParsed(parseQuestionCsv(t), file.name);
      } else if (name.endsWith(".txt") || name.endsWith(".md") || file.type.startsWith("text/")) {
        const t = await file.text();
        setText(t);
        applyParsed(parseQuestionText(t), file.name);
      } else if (name.endsWith(".doc")) {
        toast.error("Format .doc lama belum didukung. Simpan ulang sebagai .docx di Word.");
      } else if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
        toast.error("Untuk Excel, simpan sebagai CSV (File → Save As → CSV) lalu upload lagi.");
      } else {
        toast.error("Format belum didukung. Gunakan .txt, .docx, atau .csv.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal membaca file.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const fromQuestionBuilder = async () => {
    setBusy(true);
    const res = await getEpisodeQuestionsForScript(scriptId);
    setBusy(false);
    if (res.error) return toast.error(res.error);
    if (!res.sections?.length) return toast.error("Question Builder episode ini belum berisi pertanyaan.");
    setText("");
    applyParsed(res.sections, "Question Builder");
  };

  const fromPaste = () => {
    const looksCsv = /^[^\n]*(pertanyaan|question)[^\n]*[,;\t]/i.test(text.trim());
    applyParsed(looksCsv ? parseQuestionCsv(text) : parseQuestionText(text), "Teks yang ditempel");
  };

  const insert = () => {
    if (!editor || !sections) return;
    const n = countQuestions(sections);
    if (mode === "parts") {
      editor.chain().focus().setContent(sectionsToPartsDoc(sections), { emitUpdate: true }).run();
      toast.success(`${n} pertanyaan dimasukkan ke kerangka 6 PART. Bisa dibatalkan dengan Ctrl+Z.`);
    } else {
      editor.chain().focus().insertContent(sectionsToNodes(sections)).run();
      toast.success(`${n} pertanyaan disisipkan di posisi kursor`);
    }
    reset();
    onOpenChange(false);
  };

  const partLabel = (p: number | null) => (p ? PARTS[p - 1].title : "PART 3 — MAIN DISCUSSION");

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent
        title="Template pertanyaan"
        description="Upload daftar pertanyaan Anda. Setiap pertanyaan otomatis menjadi blok HOST dengan slot GUEST untuk jawaban narasumber."
        className="max-h-[90vh] max-w-3xl overflow-y-auto"
      >
        {!sections ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                className="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border p-5 text-center text-sm hover:bg-muted disabled:opacity-50"
              >
                {busy ? <Loader2 className="size-6 animate-spin text-secondary" /> : <FileUp className="size-6 text-accent" />}
                <span className="font-medium">Upload file pertanyaan</span>
                <span className="text-xs text-secondary">.txt, .docx (Word), .csv</span>
              </button>
              <button
                type="button"
                onClick={fromQuestionBuilder}
                disabled={busy}
                className="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border p-5 text-center text-sm hover:bg-muted disabled:opacity-50"
              >
                <ListChecks className="size-6 text-accent" />
                <span className="font-medium">Ambil dari Question Builder</span>
                <span className="text-xs text-secondary">Pertanyaan episode ini, dikelompokkan per kategori</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.md,.csv,.tsv,.docx,text/plain,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onFile(f);
                }}
              />
            </div>

            <div>
              <label htmlFor="qi-paste" className="mb-1.5 block text-sm font-medium">
                Atau tempel daftar pertanyaan
              </label>
              <Textarea
                id="qi-paste"
                rows={8}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={"# Ice Breaking\n1. Apa makanan khas Sragen favorit Anda?\n\n# Main Discussion\n2. Bagaimana awal mula usaha Anda?\n   - Siapa yang paling berperan di awal?"}
                className="font-mono text-xs"
              />
              <div className="mt-2 flex justify-end">
                <Button variant="accent" onClick={fromPaste} disabled={!text.trim()}>
                  Lanjut
                </Button>
              </div>
            </div>

            <div className="rounded-lg bg-muted/60 p-3 text-xs text-secondary">
              <p className="mb-1 font-semibold text-primary">Cara menulis file</p>
              <ul className="list-disc space-y-0.5 pl-4">
                <li>Satu pertanyaan per baris. Nomor dan bullet di depan otomatis dibuang.</li>
                <li>
                  Judul bagian ditulis <code># Ice Breaking</code>, <code>PART 3</code>, atau <code>Closing:</code>. Nama bagian
                  seperti Opening, Ice Breaking, Main, Deep, Insight, Closing otomatis masuk ke PART yang sesuai.
                </li>
                <li>Baris menjorok (atau diawali <code>Follow up:</code>) menjadi pertanyaan lanjutan.</li>
                <li>
                  Awali dengan <code>CATATAN:</code>, <code>TRANSISI:</code>, atau <code>GUEST:</code> untuk blok lain.
                </li>
                <li>Di Word, gunakan gaya Heading untuk judul bagian dan daftar bertingkat untuk pertanyaan lanjutan.</li>
              </ul>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => downloadSample("contoh-pertanyaan.txt", SAMPLE_TXT, "text/plain;charset=utf-8")}>
                  <Download /> Contoh .txt
                </Button>
                <Button size="sm" variant="outline" onClick={() => downloadSample("contoh-pertanyaan.csv", SAMPLE_CSV, "text/csv;charset=utf-8")}>
                  <Download /> Contoh .csv (Excel)
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm">
              <b>{countQuestions(sections)} pertanyaan</b> terbaca dari <b>{source}</b>.
            </p>

            <div className="max-h-[38vh] space-y-3 overflow-y-auto rounded-lg border border-border p-3 text-sm">
              {sections.map((s, si) => (
                <div key={si}>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-secondary">
                    {mode === "parts" ? partLabel(s.part) : ""}
                    {s.title && mode === "parts" ? " · " : ""}
                    {s.title}
                  </p>
                  <ol className="space-y-1">
                    {s.items.map((it, ii) => (
                      <li key={ii} className="leading-snug">
                        {it.role === "question" || it.role === "host" ? (
                          <>
                            <span className="mr-1.5 text-[10px] font-bold text-indigo-600">HOST</span>
                            {it.text}
                            {it.followUps.map((f, fi) => (
                              <div key={fi} className="ml-6 text-xs text-secondary">
                                ↳ {f}
                              </div>
                            ))}
                          </>
                        ) : (
                          <span className="text-xs text-secondary">
                            <span className="mr-1.5 font-bold">{it.role === "host_note" ? "HOST NOTE" : it.role.toUpperCase()}</span>
                            {it.text}
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>

            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-1.5 text-sm font-medium">Masukkan ke naskah</legend>
              {(
                [
                  ["parts", "Isi kerangka 6 PART", "Naskah diganti dengan struktur 6 PART lengkap, pertanyaan masuk ke PART yang sesuai. Isi lama bisa dikembalikan lewat Ctrl+Z atau Riwayat versi."],
                  ["cursor", "Sisipkan di posisi kursor", "Isi naskah sekarang tetap. Pertanyaan ditambahkan di tempat kursor berada."],
                ] as [Mode, string, string][]
              ).map(([v, label, desc]) => (
                <label
                  key={v}
                  className={cn(
                    "cursor-pointer rounded-lg border p-3 text-sm",
                    mode === v ? "border-accent bg-accent-soft" : "border-border hover:bg-muted",
                  )}
                >
                  <input type="radio" name="qi-mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="sr-only" />
                  <span className="font-medium">{label}</span>
                  <span className="mt-0.5 block text-xs text-secondary">{desc}</span>
                </label>
              ))}
            </fieldset>

            <div className="flex justify-between gap-2">
              <Button variant="ghost" onClick={() => setSections(null)}>
                Kembali
              </Button>
              <Button variant="accent" onClick={insert} disabled={!editor}>
                Masukkan {countQuestions(sections)} pertanyaan
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
