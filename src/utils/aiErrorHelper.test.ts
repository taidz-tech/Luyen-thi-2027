import test from 'node:test';
import assert from 'node:assert/strict';
import { formatUpstreamAiError } from './aiErrorHelper.ts';

test('formats OpenAI 401 invalid API key error cleanly as single line', () => {
  const raw = JSON.stringify({
    error: {
      message: 'Incorrect API key provided: sk-xxx.',
      type: 'invalid_request_error',
      code: 'invalid_api_key',
    },
  });
  const formatted = formatUpstreamAiError('openai', 401, raw);
  assert.match(formatted, /OPENAI_API_KEY/);
  assert.match(formatted, /401/);
  assert.equal(formatted.includes('\n'), false);
});

test('formats Anthropic 400 low credit balance error cleanly', () => {
  const raw = JSON.stringify({
    type: 'error',
    error: {
      type: 'invalid_request_error',
      message:
        'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.',
    },
  });
  const formatted = formatUpstreamAiError('claude', 400, raw);
  assert.match(formatted, /credit/i);
  assert.match(formatted, /Anthropic|Claude/);
  assert.equal(formatted.includes('\n'), false);
});

test('formats Gemini 403 invalid key and 429 quota errors cleanly', () => {
  const invalidMsg = formatUpstreamAiError('gemini', 403, 'API_KEY_INVALID');
  assert.match(invalidMsg, /GEMINI_API_KEY/);

  const quotaMsg = formatUpstreamAiError('gemini', 429, 'RESOURCE_EXHAUSTED');
  assert.match(quotaMsg, /429/);
});
