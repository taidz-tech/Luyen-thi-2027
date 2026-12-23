import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { formatUpstreamAiError } from '../src/utils/aiErrorHelper.ts';

export type AiTierKey = 'hydrogen' | 'neon' | 'carbon' | 'argon';
export type AiProviderKey = 'gemini' | 'openai' | 'claude';

export interface SemanticCacheEntry {
  exam: any;
  telemetry: any;
  timestamp: number;
}
export const semanticCache = new Map<string, SemanticCacheEntry>();
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// Lazily initialise/refresh Gemini client server-side from process.env.GEMINI_API_KEY
let cachedGeminiKey: string | undefined;
let cachedGeminiClient: GoogleGenAI | null = null;
export function getGeminiClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY;
  if (!cachedGeminiClient || cachedGeminiKey !== key) {
    cachedGeminiKey = key;
    cachedGeminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedGeminiClient;
}

// Non-secret runtime settings configurable by admin (API keys stay exclusively in server process.env / Secrets)
export const runtimeAiSettings: {
  defaultProvider: AiProviderKey;
  defaultTier: AiTierKey;
  usePaidTiers: boolean;
  openaiModel: string;
  claudeModel: string;
  officialExamPublicDelay: string;
} = {
  defaultProvider: (process.env.AI_DEFAULT_PROVIDER as AiProviderKey) || 'gemini',
  defaultTier: 'neon',
  usePaidTiers: process.env.GEMINI_USE_PAID_TIERS === 'true',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o',
  claudeModel: process.env.CLAUDE_MODEL || 'claude-3-7-sonnet-latest',
  officialExamPublicDelay: process.env.OFFICIAL_EXAM_PUBLIC_DELAY || '5',
};

export function resolveGeminiTierConfig(tier: AiTierKey = 'neon'): {
  model: string;
  thinkingLevel: ThinkingLevel;
  tierLabel: string;
} {
  const paid = runtimeAiSettings.usePaidTiers;
  switch (tier) {
    case 'hydrogen':
      return {
        model: 'gemini-4-hydrogen',
        thinkingLevel: ThinkingLevel.LOW,
        tierLabel: 'Gemini 4 Hydrogen (Siêu tốc • Chính xác cao)',
      };
    case 'carbon':
      return {
        model: paid ? 'gemini-4-carbon' : 'gemini-4-hydrogen',
        thinkingLevel: ThinkingLevel.MEDIUM,
        tierLabel: paid ? 'Gemini 4 Carbon (Chuyên sâu)' : 'Gemini 4 Carbon Mode (Hydrogen Deep-Thinking)',
      };
    case 'argon':
      return {
        model: paid ? 'gemini-4-argon' : 'gemini-4-hydrogen',
        thinkingLevel: ThinkingLevel.HIGH,
        tierLabel: paid ? 'Gemini 4 Argon (Đỉnh cao VDC)' : 'Gemini 4 Argon Mode (Hydrogen Max-Thinking)',
      };
    case 'neon':
    default:
      return {
        model: paid ? 'gemini-4-neon' : 'gemini-4-hydrogen',
        thinkingLevel: ThinkingLevel.LOW,
        tierLabel: paid ? 'Gemini 4 Neon (Chuẩn Pro)' : 'Gemini 4 Neon Mode (Hydrogen Pro-Fast)',
      };
  }
}

export function isRetryableGeminiError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return false;
  }
  const msg = String(err?.message || '').toUpperCase();
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('INVALID_ARGUMENT')) {
    return false;
  }
  return (
    status === 429 ||
    status >= 500 ||
    status === 0 ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('TIMEOUT') ||
    msg.includes('ECONNRESET') ||
    msg.includes('FETCH FAILED') ||
    msg.includes('EMPTY_RESPONSE')
  );
}

export async function callGeminiWithBackoff(
  client: GoogleGenAI,
  request: {
    model: string;
    contents: any;
    config: Record<string, any>;
  },
  maxAttempts = 3
): Promise<string> {
  let lastErr: any = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await client.models.generateContent(request);
      if (res.text && res.text.trim().length > 0) {
        return res.text;
      }
      lastErr = new Error('EMPTY_RESPONSE: Gemini returned empty text.');
    } catch (err: any) {
      lastErr = err;
      if (!isRetryableGeminiError(err)) {
        throw err;
      }
    }

    if (attempt < maxAttempts) {
      const baseDelay = attempt === 1 ? 900 : 2200;
      const jitter = Math.floor(Math.random() * 450);
      await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
    }
  }
  throw lastErr || new Error('Gemini request failed after retries.');
}

export function extractTextFromContents(contents: any): string {
  if (typeof contents === 'string') return contents;
  if (contents && Array.isArray(contents.parts)) {
    return contents.parts
      .filter((p: any) => typeof p?.text === 'string')
      .map((p: any) => p.text)
      .join('\n\n');
  }
  return String(contents || '');
}

/**
 * Unified Multi-AI Provider Execution Engine
 * Supports:
 * - Gemini 4 tiers (hydrogen / neon / carbon / argon) via server-side @google/genai (process.env.GEMINI_API_KEY)
 * - ChatGPT (OpenAI) via server-side process.env.OPENAI_API_KEY
 * - Claude (Anthropic) via server-side process.env.ANTHROPIC_API_KEY
 */
export async function generateExamContent(params: {
  contents: any;
  systemInstruction: string;
  responseMimeType?: string;
  aiTier?: AiTierKey;
  aiProvider?: AiProviderKey;
  allowFallback?: boolean;
}): Promise<{
  text: string | undefined;
  modelUsed: string;
  providerUsed: AiProviderKey;
  tierLabel: string;
  fallbackNotice?: string;
}> {
  const { contents, systemInstruction, responseMimeType } = params;
  const allowFallback = params.allowFallback !== false;
  const requestedProvider: AiProviderKey = params.aiProvider || runtimeAiSettings.defaultProvider || 'gemini';
  const requestedTier: AiTierKey = params.aiTier || runtimeAiSettings.defaultTier || 'neon';
  let fallbackNotice: string | undefined;

  // Route 1: OpenAI ChatGPT (text requests when OPENAI_API_KEY is configured in server Secrets)
  if (requestedProvider === 'openai' && process.env.OPENAI_API_KEY) {
    const textPayload = extractTextFromContents(contents);
    const hasBinaryInline = contents?.parts?.some((p: any) => p?.inlineData);
    if (!hasBinaryInline && textPayload) {
      try {
        const openaiResp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          },
          body: JSON.stringify({
            model: runtimeAiSettings.openaiModel || 'gpt-4o',
            response_format: responseMimeType === 'application/json' ? { type: 'json_object' } : undefined,
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: textPayload },
            ],
          }),
          signal: AbortSignal.timeout(allowFallback ? 120000 : 25000),
        });
        if (openaiResp.ok) {
          const data: any = await openaiResp.json();
          const text = data?.choices?.[0]?.message?.content;
          if (text) {
            return {
              text,
              modelUsed: runtimeAiSettings.openaiModel || 'gpt-4o',
              providerUsed: 'openai',
              tierLabel: `ChatGPT (${runtimeAiSettings.openaiModel || 'gpt-4o'})`,
            };
          }
        } else {
          const errBody = await openaiResp.text().catch(() => '');
          const friendly = formatUpstreamAiError('openai', openaiResp.status, errBody);
          if (!allowFallback) {
            throw new Error(friendly);
          }
          fallbackNotice = `${friendly} Hệ thống đã tự động chuyển sang Gemini để xử lý tiếp.`;
          console.info(`[AI Router] OpenAI unavailable (HTTP ${openaiResp.status}); switched to Gemini.`);
        }
      } catch (err: any) {
        if (!allowFallback) {
          throw err instanceof Error ? err : new Error(formatUpstreamAiError('openai', 0, String(err || '')));
        }
        const friendly = formatUpstreamAiError('openai', 0, err?.message || '');
        fallbackNotice = `${friendly} Hệ thống đã tự động chuyển sang Gemini để xử lý tiếp.`;
        console.info('[AI Router] OpenAI request could not complete; switched to Gemini.');
      }
    }
  }

  // Route 2: Anthropic Claude (text requests when ANTHROPIC_API_KEY is configured in server Secrets)
  if (requestedProvider === 'claude' && process.env.ANTHROPIC_API_KEY) {
    const textPayload = extractTextFromContents(contents);
    const hasBinaryInline = contents?.parts?.some((p: any) => p?.inlineData);
    if (!hasBinaryInline && textPayload) {
      try {
        const claudeResp = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': process.env.ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: runtimeAiSettings.claudeModel || 'claude-3-7-sonnet-latest',
            max_tokens: allowFallback ? 8192 : 128,
            system: systemInstruction,
            messages: [{ role: 'user', content: textPayload }],
          }),
          signal: AbortSignal.timeout(allowFallback ? 120000 : 25000),
        });
        if (claudeResp.ok) {
          const data: any = await claudeResp.json();
          const text = data?.content?.map((c: any) => c?.text || '').join('');
          if (text) {
            return {
              text,
              modelUsed: runtimeAiSettings.claudeModel || 'claude-3-7-sonnet-latest',
              providerUsed: 'claude',
              tierLabel: `Claude (${runtimeAiSettings.claudeModel || 'claude-3-7-sonnet-latest'})`,
            };
          }
        } else {
          const errBody = await claudeResp.text().catch(() => '');
          const friendly = formatUpstreamAiError('claude', claudeResp.status, errBody);
          if (!allowFallback) {
            throw new Error(friendly);
          }
          fallbackNotice = `${friendly} Hệ thống đã tự động chuyển sang Gemini để xử lý tiếp.`;
          console.info(`[AI Router] Claude unavailable (HTTP ${claudeResp.status}); switched to Gemini.`);
        }
      } catch (err: any) {
        if (!allowFallback) {
          throw err instanceof Error ? err : new Error(formatUpstreamAiError('claude', 0, String(err || '')));
        }
        const friendly = formatUpstreamAiError('claude', 0, err?.message || '');
        fallbackNotice = `${friendly} Hệ thống đã tự động chuyển sang Gemini để xử lý tiếp.`;
        console.info('[AI Router] Claude request could not complete; switched to Gemini.');
      }
    }
  }

  // Route 3: Gemini 4 Tiered Engine (Primary AI Studio integration with exponential-backoff retry)
  const tierConfig = resolveGeminiTierConfig(requestedTier);
  const geminiClient = getGeminiClient();

  try {
    const text = await callGeminiWithBackoff(
      geminiClient,
      {
        model: tierConfig.model,
        contents,
        config: {
          systemInstruction,
          responseMimeType: responseMimeType || 'application/json',
          thinkingConfig: {
            thinkingLevel: tierConfig.thinkingLevel,
          },
        },
      },
      3
    );
    return {
      text,
      modelUsed: tierConfig.model,
      providerUsed: 'gemini',
      tierLabel: tierConfig.tierLabel,
      fallbackNotice,
    };
  } catch (err: any) {
    if (!allowFallback || !isRetryableGeminiError(err)) {
      if (tierConfig.model === 'gemini-4-hydrogen') {
        throw new Error(formatUpstreamAiError('gemini', err?.status || 0, err?.message || ''));
      }
    }
    console.info(`[AI Router] Gemini ${tierConfig.model} falling back cleanly after retries.`);
  }

  // Fallback 1: gemini-4-hydrogen (standard free-tier reliable model, if primary was a different paid model)
  if (tierConfig.model !== 'gemini-4-hydrogen') {
    try {
      const text = await callGeminiWithBackoff(
        geminiClient,
        {
          model: 'gemini-4-hydrogen',
          contents,
          config: {
            systemInstruction,
            responseMimeType: responseMimeType || 'application/json',
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.LOW,
            },
          },
        },
        2
      );
      return {
        text,
        modelUsed: 'gemini-4-hydrogen',
        providerUsed: 'gemini',
        tierLabel: 'Gemini 4 Hydrogen (Fallback)',
        fallbackNotice,
      };
    } catch {
      console.info('[AI Router] gemini-4-hydrogen fallback unavailable; trying gemini-3.5-flash-lite.');
    }
  }

  // Fallback 2: gemini-3.5-flash-lite
  try {
    const text = await callGeminiWithBackoff(
      geminiClient,
      {
        model: 'gemini-3.5-flash-lite',
        contents,
        config: {
          systemInstruction,
          responseMimeType: responseMimeType || 'application/json',
        },
      },
      2
    );
    return {
      text,
      modelUsed: 'gemini-3.5-flash-lite',
      providerUsed: 'gemini',
      tierLabel: 'Gemini 3.5 Flash Lite',
      fallbackNotice,
    };
  } catch (err: any) {
    throw new Error(formatUpstreamAiError('gemini', err?.status || 0, err?.message || ''));
  }
}
