import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { LiveStudio, type LiveQuestion } from "@/components/live/live-studio";
import { docToBlocks } from "@/lib/script/blocks";
import type { TNode } from "@/lib/script/types";
import { getStudioContext } from "@/lib/session";

export const metadata: Metadata = { title: "Mode Live" };

export default async function LiveScriptPage({ params }: { params: Promise<{ scriptId: string }> }) {
  const { scriptId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(scriptId)) notFound();
  const ctx = await getStudioContext();
  const { data: s } = await ctx.supabase.from("scripts").select("id, title, content, episode_id").eq("id", scriptId).maybeSingle();
  if (!s) notFound();
  const { data: qs } = await ctx.supabase
    .from("questions")
    .select("id, question, host_notes, position, follow_ups:follow_up_questions(id, question, position)")
    .eq("episode_id", s.episode_id)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  const questions: LiveQuestion[] = (qs ?? []).map((q) => ({
    id: q.id as string,
    question: q.question as string,
    host_notes: (q.host_notes as string | null) ?? null,
    follow_ups: [...((q.follow_ups as { id: string; question: string; position: number }[]) ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((f) => ({ id: f.id, question: f.question })),
  }));
  return (
    <LiveStudio
      scriptId={s.id}
      title={s.title}
      blocks={docToBlocks(s.content as TNode)}
      questions={questions}
      backHref={`/scripts/${s.id}`}
    />
  );
}
