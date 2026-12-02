"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, MessageSquareText } from "lucide-react";
import { toast } from "sonner";
import { addGeneratedQuestions, briefGuestWithChatGPT, saveGuestBrief, type GuestBrief } from "@/app/(app)/ai/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { QUESTION_CATEGORIES, labelOf } from "@/lib/constants";
import { cn } from "@/lib/utils";

type Q = GuestBrief["questions"][number] & { keep: boolean };
type EpisodeOption = { id: string; title: string };

function ChatGptBadge() {
  return (
    <p className="flex items-center gap-1.5 text-xs text-secondary">
      <MessageSquareText className="size-3.5 text-accent" /> Draf dari ChatGPT. Selalu tinjau dan edit sebelum dipakai.
    </p>
  );
}

export function AiGuestBrief({ guestId, enabled, episodes }: { guestId: string; enabled: boolean; episodes: EpisodeOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(12);
  const [instruction, setInstruction] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [summary, setSummary] = useState("");
  const [points, setPoints] = useState<string[]>([]);
  const [items, setItems] = useState<Q[] | null>(null);
  const [episodeId, setEpisodeId] = useState(episodes[0]?.id ?? "");

  const kept = items?.filter((q) => q.keep && q.question.trim()) ?? [];
  const current = (): GuestBrief => ({
    summary,
    key_points: points,
    questions: kept.map((q) => ({ question: q.question.trim(), category: q.category, purpose: q.purpose, follow_ups: q.follow_ups })),
  });

  const run = async () => {
    setLoading(true);
    const res = await briefGuestWithChatGPT(guestId, { count, instruction });
    setLoading(false);
    if (res.error || !res.brief) return toast.error(res.error ?? "Gagal membuat rangkuman.");
    if (res.note) toast.info(res.note);
    setSummary(res.brief.summary);
    setPoints(res.brief.key_points);
    setItems(res.brief.questions.map((q) => ({ ...q, keep: true })));
  };

  const copy = async () => {
    const b = current();
    const text =
      `RANGKUMAN BIODATA\n${b.summary}\n\n` +
      (b.key_points.length ? `POIN PENTING\n${b.key_points.map((p) => `• ${p}`).join("\n")}\n\n` : "") +
      `DAFTAR PERTANYAAN\n${b.questions
        .map((q, i) => `${i + 1}. ${q.question}${q.follow_ups.length ? "\n" + q.follow_ups.map((f) => `   ↳ ${f}`).join("\n") : ""}`)
        .join("\n")}`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Disalin ke clipboard");
    } catch {
      toast.error("Gagal menyalin. Salin manual dari layar.");
    }
  };

  const save = async () => {
    setSaving(true);
    const res = await saveGuestBrief(guestId, current());
    setSaving(false);
    if (res.error) return toast.error(res.error);
    toast.success("Rangkuman disimpan ke Research Notes");
    router.refresh();
  };

  const addToEpisode = async () => {
    if (!episodeId || kept.length === 0) return;
    setAdding(true);
    const res = await addGeneratedQuestions(episodeId, current().questions);
    setAdding(false);
    if (res.error) return toast.error(res.error);
    toast.success(`${kept.length} pertanyaan ditambahkan ke Question Builder`, {
      action: { label: "Buka", onClick: () => router.push(`/questions/${episodeId}`) },
    });
  };

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <MessageSquareText /> Rangkum + Pertanyaan
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Rangkum biodata & buat daftar pertanyaan"
          description="ChatGPT membaca biodata, episode, dan catatan riset narasumber ini."
          className="max-w-3xl"
        >
          {!enabled ? (
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm">
              <p className="font-medium">ChatGPT belum terhubung</p>
              <p className="mt-1 text-secondary">
                Admin perlu menambahkan <code className="rounded bg-muted px-1">OPENAI_API_KEY</code> di Vercel (Settings → Environment Variables),
                lalu deploy ulang. Kunci dibuat di platform.openai.com → API keys.
              </p>
            </div>
          ) : items === null ? (
            <div className="space-y-4">
              <Field label="Jumlah pertanyaan" htmlFor="brief-count">
                <Input id="brief-count" type="number" min={3} max={30} value={count} onChange={(e) => setCount(Number(e.target.value))} className="w-28" />
              </Field>
              <Field label="Fokus / instruksi tambahan (opsional)" htmlFor="brief-ins">
                <Textarea
                  id="brief-ins"
                  rows={3}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder="Contoh: episode tentang UMKM batik Sragen, gaya santai, hindari topik politik"
                />
              </Field>
              <div className="flex items-center justify-between gap-3">
                <ChatGptBadge />
                <Button onClick={run} loading={loading}>
                  {loading ? "Merangkum…" : "Rangkum & buat pertanyaan"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="max-h-[58vh] space-y-4 overflow-y-auto pr-1 text-sm">
                <Field label="Rangkuman biodata" htmlFor="brief-summary">
                  <Textarea id="brief-summary" rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} />
                </Field>
                {points.length > 0 && (
                  <div>
                    <p className="mb-1 font-medium">Poin penting</p>
                    <ul className="list-disc space-y-0.5 pl-5 text-secondary">
                      {points.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div>
                  <p className="mb-1.5 font-medium">Daftar pertanyaan ({kept.length} dipilih)</p>
                  <div className="space-y-2">
                    {items.length === 0 && <p className="text-secondary">Tidak ada pertanyaan. Coba ubah instruksi.</p>}
                    {items.map((q, i) => (
                      <div key={i} className={cn("rounded-lg border p-3", q.keep ? "border-accent/40" : "border-border opacity-60")}>
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            className="mt-1 accent-accent"
                            checked={q.keep}
                            aria-label="Pilih pertanyaan"
                            onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, keep: e.target.checked } : x)))}
                          />
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <Textarea
                              rows={2}
                              value={q.question}
                              onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, question: e.target.value } : x)))}
                            />
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-secondary">
                              <Badge tone="accent">{labelOf(QUESTION_CATEGORIES, q.category)}</Badge>
                              {q.purpose}
                            </div>
                            {q.follow_ups.length > 0 && (
                              <ul className="list-disc pl-5 text-xs text-secondary">
                                {q.follow_ups.map((f, k) => (
                                  <li key={k}>{f}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <ChatGptBadge />
              {episodes.length > 0 ? (
                <div className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-end">
                  <Field label="Tambahkan pertanyaan ke episode" htmlFor="brief-ep" className="flex-1">
                    <NativeSelect id="brief-ep" value={episodeId} onChange={(e) => setEpisodeId(e.target.value)}>
                      {episodes.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.title}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Button onClick={addToEpisode} loading={adding} disabled={kept.length === 0}>
                    Tambahkan {kept.length} pertanyaan
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-secondary">Hubungkan narasumber ini ke sebuah episode agar pertanyaan bisa langsung masuk ke Question Builder.</p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" onClick={() => setItems(null)}>
                  Ubah permintaan
                </Button>
                <Button variant="outline" onClick={run} loading={loading}>
                  Buat ulang
                </Button>
                <Button variant="outline" onClick={copy}>
                  <Copy /> Salin
                </Button>
                <Button variant="outline" onClick={save} loading={saving}>
                  Simpan ke Research Notes
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
