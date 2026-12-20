-- Migration: Enable pgvector extension & create KnowledgeBase + Feedback Loop + Difficulty Calibration tables
-- Compatible with Gemini gemini-embedding-2 (outputDimensionality: 1536) and HNSW cosine similarity index.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. KnowledgeBase: Vector RAG store for RSS feeds, PDF/Markdown documents, Exams, and Golden Context
CREATE TABLE IF NOT EXISTS public."KnowledgeBase" (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL CHECK (source_type IN ('rss', 'document', 'exam', 'golden_context')),
  source_id TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT 'Tổng hợp',
  question_id TEXT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  chunk_index INTEGER NOT NULL DEFAULT 0,
  is_golden_context BOOLEAN NOT NULL DEFAULT FALSE,
  embedding VECTOR(1536) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_base_embedding_hnsw
  ON public."KnowledgeBase" USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_knowledge_base_subject_golden
  ON public."KnowledgeBase" (subject, is_golden_context, question_id);

-- 2. Tutor Feedback table (thumbs up / thumbs down from Gia Sư AI)
CREATE TABLE IF NOT EXISTS public.tutor_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id TEXT NOT NULL,
  exam_id TEXT NULL,
  subject TEXT NOT NULL DEFAULT 'Tổng hợp',
  rating TEXT NOT NULL CHECK (rating IN ('up', 'down')),
  question_prompt TEXT NULL,
  previous_explanation TEXT NULL,
  user_comment TEXT NULL,
  resolved_in_loop BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tutor_feedback_unresolved
  ON public.tutor_feedback (rating, resolved_in_loop, created_at DESC);

-- 3. Global Question Attempt Stats & Auto-Calibrated Difficulty
CREATE TABLE IF NOT EXISTS public.question_attempt_stats (
  question_id TEXT PRIMARY KEY,
  exam_id TEXT NULL,
  subject TEXT NOT NULL DEFAULT 'Tổng hợp',
  prompt_snippet TEXT NULL,
  current_difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (current_difficulty IN ('easy', 'medium', 'hard', 'very_hard')),
  calibrated_difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (calibrated_difficulty IN ('easy', 'medium', 'hard', 'very_hard')),
  total_attempts INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  daily_attempts INTEGER NOT NULL DEFAULT 0,
  daily_wrong_count INTEGER NOT NULL DEFAULT 0,
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Daily Pipeline Run Audit Log
CREATE TABLE IF NOT EXISTS public.ai_pipeline_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_date TEXT NOT NULL,
  triggered_by TEXT NOT NULL DEFAULT 'cron',
  ingested_chunks INTEGER NOT NULL DEFAULT 0,
  golden_contexts_created INTEGER NOT NULL DEFAULT 0,
  difficulties_calibrated INTEGER NOT NULL DEFAULT 0,
  summary TEXT NULL,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Vector RAG Similarity Search Function (prioritizes Golden Context & exact question match)
CREATE OR REPLACE FUNCTION public.match_knowledge_base(
  query_embedding VECTOR(1536),
  match_count INTEGER DEFAULT 4,
  filter_subject TEXT DEFAULT NULL,
  target_question_id TEXT DEFAULT NULL,
  min_similarity DOUBLE PRECISION DEFAULT 0.25
)
RETURNS TABLE (
  id TEXT,
  source_type TEXT,
  source_id TEXT,
  subject TEXT,
  question_id TEXT,
  title TEXT,
  content TEXT,
  is_golden_context BOOLEAN,
  similarity DOUBLE PRECISION
)
LANGUAGE SQL STABLE
AS $$
  SELECT
    kb.id,
    kb.source_type,
    kb.source_id,
    kb.subject,
    kb.question_id,
    kb.title,
    kb.content,
    kb.is_golden_context,
    (
      (1 - (kb.embedding <=> query_embedding))
      + CASE WHEN kb.is_golden_context THEN 0.16 ELSE 0 END
      + CASE WHEN target_question_id IS NOT NULL AND kb.question_id = target_question_id THEN 0.55 ELSE 0 END
      + CASE WHEN filter_subject IS NOT NULL AND LOWER(kb.subject) = LOWER(filter_subject) THEN 0.08 ELSE 0 END
    ) AS similarity
  FROM public."KnowledgeBase" kb
  WHERE (1 - (kb.embedding <=> query_embedding)) >= min_similarity
     OR (target_question_id IS NOT NULL AND kb.question_id = target_question_id)
  ORDER BY similarity DESC
  LIMIT GREATEST(1, match_count);
$$;
