import type { Express, Request, Response } from 'express';
import {
  getMoetRubricStatus,
  getSelfImproveStatus,
  ingestDocumentOrTextToRag,
  recordAttemptTelemetry,
  recordTutorFeedback,
  refreshMoetRubricFromWeb,
  runDailySelfImprovementPipeline,
  syncCatalogSnapshot,
} from '../../src/services/aiKnowledgeRag.ts';
import { getGeminiClient } from '../aiClient.ts';

export function registerSelfImproveRoutes(app: Express) {
const handleCronDailyAiUpgrade = async (req: Request, res: Response) => {
  try {
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && cronSecret.trim().length > 0) {
      const authHeader = String(req.headers.authorization || '');
      const xSecret = String(req.headers['x-cron-secret'] || '');
      if (authHeader !== `Bearer ${cronSecret}` && xSecret !== cronSecret) {
        res.status(401).json({ error: 'Unauthorized cron trigger.' });
        return;
      }
    }

    const runLog = await runDailySelfImprovementPipeline({
      triggeredBy: req.method === 'GET' ? 'vercel_cron' : 'manual_admin',
      getGeminiClient,
      extraNotes: Array.isArray(req.body?.extraNotes) ? req.body.extraNotes : undefined,
    });

    res.json({
      success: true,
      runLog,
      status: getSelfImproveStatus(),
    });
  } catch (error: any) {
    console.error('[Daily AI Upgrade Pipeline] Error:', error);
    res.status(500).json({ error: 'Không thể chạy tiến trình nâng cấp AI tự động.', details: error?.message });
  }
};

app.get('/api/cron/daily-ai-upgrade', handleCronDailyAiUpgrade);
app.post('/api/cron/daily-ai-upgrade', handleCronDailyAiUpgrade);

app.post('/api/ai/run-daily-upgrade', async (req, res) => {
  try {
    const runLog = await runDailySelfImprovementPipeline({
      triggeredBy: 'manual_admin',
      getGeminiClient,
      extraNotes: Array.isArray(req.body?.extraNotes) ? req.body.extraNotes : undefined,
    });
    res.json({
      success: true,
      runLog,
      status: getSelfImproveStatus(),
    });
  } catch (error: any) {
    console.error('[Manual AI Upgrade] Error:', error);
    res.status(500).json({ error: 'Chưa thể chạy nâng cấp AI lúc này.', details: error?.message });
  }
});

app.get('/api/ai/self-improve-status', (_req, res) => {
  res.json({ success: true, status: getSelfImproveStatus() });
});

app.post('/api/ai/sync-catalog', (req, res) => {
  try {
    const result = syncCatalogSnapshot({
      documents: Array.isArray(req.body?.documents) ? req.body.documents : undefined,
      exams: Array.isArray(req.body?.exams) ? req.body.exams : undefined,
    });
    res.json({ success: true, ...result });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Sync catalog failed.' });
  }
});

app.post('/api/ai/ingest-knowledge', async (req, res) => {
  try {
    const { sourceType, sourceId, subject, title, text, isGoldenContext } = req.body || {};
    if (!title || !text) {
      res.status(400).json({ error: 'Thiếu tiêu đề hoặc nội dung cần nạp vào KnowledgeBase.' });
      return;
    }
    const result = await ingestDocumentOrTextToRag(
      {
        sourceType: sourceType || 'document',
        sourceId: sourceId || `doc_${Date.now()}`,
        subject: subject || 'Tổng hợp',
        title,
        text,
        isGoldenContext: Boolean(isGoldenContext),
      },
      getGeminiClient
    );
    res.json({ success: true, ...result });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Ingest knowledge failed.' });
  }
});

app.post('/api/ai/tutor-feedback', (req, res) => {
  try {
    const { questionId, examId, subject, rating, questionPrompt, previousExplanation, userComment } = req.body || {};
    if (!questionId || (rating !== 'up' && rating !== 'down')) {
      res.status(400).json({ error: 'Thiếu questionId hoặc đánh giá rating (up/down).' });
      return;
    }
    const record = recordTutorFeedback({
      questionId,
      examId,
      subject: subject || 'Tổng hợp',
      rating,
      questionPrompt,
      previousExplanation,
      userComment,
    });
    res.json({ success: true, record });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Feedback save failed.' });
  }
});

app.post('/api/ai/attempt-telemetry', (req, res) => {
  try {
    const results = Array.isArray(req.body?.results) ? req.body.results : [];
    const summary = recordAttemptTelemetry(results);
    res.json({ success: true, ...summary });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Telemetry save failed.' });
  }
});

}
