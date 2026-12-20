// Supabase Edge Function: Daily Self-Improving AI Pipeline (Scheduled 02:00 AM GMT+7 / 19:00 UTC)
// Deploy with: supabase functions deploy daily-ai-upgrade
// Schedule via pg_cron: SELECT cron.schedule('daily-ai-upgrade', '0 19 * * *', ...);

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';

const RSS_FEEDS = [
  { name: 'VNExpress Giáo Dục', url: 'https://vnexpress.net/rss/giao-duc.rss' },
  { name: 'Giáo Dục & Thời Đại', url: 'https://giaoducthoidai.vn/rss/giao-duc.rss' },
];

function cleanText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function chunkText(text: string, maxChars = 850, overlap = 140): string[] {
  const clean = cleanText(text);
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const chunks: string[] = [];
  let i = 0;
  while (i < clean.length) {
    const end = Math.min(clean.length, i + maxChars);
    const slice = clean.slice(i, end).trim();
    if (slice) chunks.push(slice);
    if (end >= clean.length) break;
    i = Math.max(i + 1, end - overlap);
  }
  return chunks;
}

async function generateGeminiEmbedding(text: string): Promise<number[]> {
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent?key=${GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: { parts: [{ text: text.slice(0, 8000) }] },
        outputDimensionality: 1536,
      }),
    }
  );
  if (!resp.ok) {
    throw new Error(`Gemini embedding failed: ${resp.status}`);
  }
  const data = await resp.json();
  return data?.embedding?.values || [];
}

async function rewriteGoldenExplanation(promptSnippet: string, subject: string, previousExplanation: string): Promise<string> {
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Bạn là chuyên gia sư phạm luyện thi THPTQG & ĐGNL V-ACT 2027 môn ${subject}.
Câu hỏi sau đây có >60% học sinh làm sai hoặc bị đánh giá chưa dễ hiểu.
Hãy viết lại một LỜI GIẢI MẪU CHUẨN (Golden Context): cực kỳ dễ hiểu, chia từng bước nhỏ, dùng KaTeX $...$, vạch rõ bẫy sai thường gặp và mẹo kiểm tra nhanh.\n\nCÂU HỎI:\n${promptSnippet}\n\nLỜI GIẢI CŨ:\n${previousExplanation || '(Chưa có)'}`,
              },
            ],
          },
        ],
      }),
    }
  );
  if (!resp.ok) throw new Error(`Gemini rewrite failed: ${resp.status}`);
  const data = await resp.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

function calibrateDifficulty(total: number, correct: number): 'easy' | 'medium' | 'hard' | 'very_hard' {
  const rate = total > 0 ? correct / total : 0.5;
  if (rate >= 0.8) return 'easy';
  if (rate >= 0.55) return 'medium';
  if (rate >= 0.3) return 'hard';
  return 'very_hard';
}

Deno.serve(async (req) => {
  if (CRON_SECRET) {
    const authHeader = req.headers.get('Authorization') || '';
    if (authHeader !== `Bearer ${CRON_SECRET}`) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
    }
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  let ingestedChunks = 0;
  let goldenContextsCreated = 0;
  let difficultiesCalibrated = 0;

  // JOB 1: Knowledge Ingestion from RSS + new documents/exams
  for (const feed of RSS_FEEDS) {
    try {
      const xmlResp = await fetch(feed.url, { signal: AbortSignal.timeout(8000) });
      if (!xmlResp.ok) continue;
      const xml = await xmlResp.text();
      const items = (xml.match(/<item\b[\s\S]*?<\/item>/gi) || []).slice(0, 5);
      for (const itemXml of items) {
        const title = cleanText((itemXml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
        const summary = cleanText((itemXml.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i) || [])[1] || '');
        const fullText = `${title}\n\n${summary}`.trim();
        if (!fullText) continue;
        const chunks = chunkText(fullText);
        for (let idx = 0; idx < chunks.length; idx++) {
          const id = `rss_${btoa(unescape(encodeURIComponent(title.slice(0, 48)))).replace(/[^a-zA-Z0-9]/g, '')}_${idx}`;
          const embedding = await generateGeminiEmbedding(chunks[idx]);
          if (embedding.length === 1536) {
            await supabase.from('KnowledgeBase').upsert({
              id,
              source_type: 'rss',
              source_id: feed.name,
              subject: 'Tổng hợp',
              title,
              content: chunks[idx],
              chunk_index: idx,
              is_golden_context: false,
              embedding,
              updated_at: new Date().toISOString(),
            });
            ingestedChunks++;
          }
        }
      }
    } catch {
      // Ignore transient RSS timeout
    }
  }

  // JOB 2: Feedback Loop (>60% daily wrong OR thumbs down -> Golden Context)
  const { data: statsRows } = await supabase.from('question_attempt_stats').select('*');
  const { data: downRows } = await supabase
    .from('tutor_feedback')
    .select('*')
    .eq('rating', 'down')
    .eq('resolved_in_loop', false);

  const candidateIds = new Map<string, { subject: string; prompt: string; prev: string }>();
  for (const row of statsRows || []) {
    const attempts = row.daily_attempts || row.total_attempts || 0;
    const wrong = row.daily_wrong_count || row.wrong_count || 0;
    if (attempts >= 2 && wrong / attempts > 0.6) {
      candidateIds.set(row.question_id, {
        subject: row.subject || 'Tổng hợp',
        prompt: row.prompt_snippet || row.question_id,
        prev: '',
      });
    }
  }
  for (const fb of downRows || []) {
    const existing = candidateIds.get(fb.question_id);
    candidateIds.set(fb.question_id, {
      subject: fb.subject || existing?.subject || 'Tổng hợp',
      prompt: fb.question_prompt || existing?.prompt || fb.question_id,
      prev: fb.previous_explanation || existing?.prev || '',
    });
  }

  for (const [questionId, info] of candidateIds.entries()) {
    try {
      const golden = await rewriteGoldenExplanation(info.prompt, info.subject, info.prev);
      if (!golden) continue;
      const embedding = await generateGeminiEmbedding(`${info.prompt}\n\n${golden}`);
      if (embedding.length === 1536) {
        await supabase.from('KnowledgeBase').upsert({
          id: `golden_${questionId}`,
          source_type: 'golden_context',
          source_id: questionId,
          subject: info.subject,
          question_id: questionId,
          title: `Golden Context: ${info.subject} (${questionId})`,
          content: golden,
          chunk_index: 0,
          is_golden_context: true,
          embedding,
          updated_at: new Date().toISOString(),
        });
        goldenContextsCreated++;
      }
      await supabase
        .from('tutor_feedback')
        .update({ resolved_in_loop: true })
        .eq('question_id', questionId)
        .eq('rating', 'down');
    } catch {
      // Continue loop
    }
  }

  // JOB 3: Difficulty Calibration from actual global accuracy rates
  for (const row of statsRows || []) {
    if ((row.total_attempts || 0) < 3) continue;
    const nextDiff = calibrateDifficulty(row.total_attempts, row.correct_count);
    if (nextDiff !== row.calibrated_difficulty) {
      await supabase
        .from('question_attempt_stats')
        .update({ calibrated_difficulty: nextDiff, daily_attempts: 0, daily_wrong_count: 0 })
        .eq('question_id', row.question_id);
      difficultiesCalibrated++;
    } else if ((row.daily_attempts || 0) > 0) {
      await supabase
        .from('question_attempt_stats')
        .update({ daily_attempts: 0, daily_wrong_count: 0 })
        .eq('question_id', row.question_id);
    }
  }

  await supabase.from('ai_pipeline_runs').insert({
    run_date: new Date().toISOString().slice(0, 10),
    triggered_by: 'supabase_edge_cron',
    ingested_chunks: ingestedChunks,
    golden_contexts_created: goldenContextsCreated,
    difficulties_calibrated: difficultiesCalibrated,
    summary: `Ingested ${ingestedChunks} chunks, created ${goldenContextsCreated} Golden Contexts, calibrated ${difficultiesCalibrated} questions.`,
  });

  return new Response(
    JSON.stringify({
      success: true,
      ingestedChunks,
      goldenContextsCreated,
      difficultiesCalibrated,
    }),
    { headers: { 'Content-Type': 'application/json' } }
  );
});
