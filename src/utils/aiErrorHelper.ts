export type AiProviderId = 'gemini' | 'openai' | 'claude';

function extractProviderMessage(rawBody: string): { message: string; code: string } {
  if (!rawBody) return { message: '', code: '' };
  const trimmed = rawBody.trim();
  try {
    const parsed = JSON.parse(trimmed);
    const errObj = parsed?.error || parsed;
    const msg =
      typeof errObj?.message === 'string'
        ? errObj.message
        : typeof parsed?.message === 'string'
        ? parsed.message
        : '';
    const code =
      typeof errObj?.code === 'string'
        ? errObj.code
        : typeof errObj?.type === 'string'
        ? errObj.type
        : '';
    return {
      message: msg.replace(/\s+/g, ' ').trim(),
      code: code.trim(),
    };
  } catch {
    return {
      message: trimmed.replace(/\s+/g, ' ').slice(0, 180),
      code: '',
    };
  }
}

/**
 * Converts raw OpenAI / Anthropic / Gemini upstream HTTP error payloads into
 * clean single-line Vietnamese diagnostics without leaking multi-line JSON to logs.
 */
export function formatUpstreamAiError(
  provider: AiProviderId,
  status: number,
  rawBody: string
): string {
  const { message, code } = extractProviderMessage(rawBody);
  const combined = `${message} ${code}`.toLowerCase();

  if (provider === 'openai') {
    if (status === 401 || combined.includes('invalid_api_key') || combined.includes('incorrect api key')) {
      return 'Khóa OPENAI_API_KEY không hợp lệ hoặc đã hết hạn (401). Hãy kiểm tra lại khóa trong AI Studio → Settings → Secrets.';
    }
    if (status === 429 || combined.includes('insufficient_quota') || combined.includes('rate_limit')) {
      return 'Tài khoản OpenAI đã hết hạn mức (quota) hoặc vượt giới hạn tốc độ (429). Hãy kiểm tra gói thanh toán OpenAI hoặc chuyển sang Gemini.';
    }
    if (status === 404 || combined.includes('model_not_found')) {
      return 'Tên mô hình OpenAI không tồn tại hoặc tài khoản chưa được cấp quyền. Hãy kiểm tra lại OPENAI_MODEL (ví dụ: gpt-4o).';
    }
    return `ChatGPT (OpenAI) phản hồi lỗi ${status}${message ? `: ${message.slice(0, 140)}` : ''}.`;
  }

  if (provider === 'claude') {
    if (combined.includes('credit balance is too low') || combined.includes('billing') || combined.includes('purchase credits')) {
      return 'Tài khoản Anthropic (Claude) đã hết số dư credit. Vui lòng nạp thêm credit tại console.anthropic.com hoặc sử dụng Gemini.';
    }
    if (status === 401 || combined.includes('authentication_error') || combined.includes('invalid x-api-key')) {
      return 'Khóa ANTHROPIC_API_KEY không hợp lệ hoặc đã bị thu hồi (401). Hãy kiểm tra lại trong AI Studio → Settings → Secrets.';
    }
    if (status === 429 || status === 529 || combined.includes('rate_limit') || combined.includes('overloaded')) {
      return 'Hệ thống Claude đang quá tải hoặc vượt giới hạn tốc độ. Vui lòng thử lại sau hoặc chuyển sang Gemini.';
    }
    if (status === 404 || combined.includes('not_found_error')) {
      return 'Tên mô hình Claude không tồn tại. Hãy kiểm tra lại CLAUDE_MODEL (ví dụ: claude-3-7-sonnet-latest).';
    }
    return `Claude (Anthropic) phản hồi lỗi ${status}${message ? `: ${message.slice(0, 140)}` : ''}.`;
  }

  // Gemini diagnostics
  if (
    status === 401 ||
    status === 403 ||
    combined.includes('api_key_invalid') ||
    combined.includes('permission_denied')
  ) {
    return 'Khóa GEMINI_API_KEY không hợp lệ hoặc chưa được cấp quyền. Hãy kiểm tra lại trong AI Studio → Settings → Secrets.';
  }
  if (status === 429 || combined.includes('resource_exhausted') || combined.includes('quota')) {
    return 'Gemini đang đạt giới hạn tốc độ hoặc mô hình yêu cầu khóa trả phí (429). Hãy dùng mức Hydrogen hoặc kiểm tra Settings → Secrets.';
  }
  if (status === 404 || combined.includes('not_found')) {
    return 'Mô hình Gemini không khả dụng. Hệ thống sẽ tự động sử dụng gemini-4-hydrogen.';
  }
  return `Gemini phản hồi lỗi${status ? ` ${status}` : ''}${message ? `: ${message.slice(0, 140)}` : ''}.`;
}
