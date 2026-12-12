import React, { useState, useEffect } from 'react';
import { StorageService } from '../services/storage';
import { AiProvider, AiTier, EnvConfig } from '../types';
import {
  Key, ShieldCheck, Cpu, Clock, CheckCircle2,
  X, Copy, Download, RefreshCw, AlertCircle, Save, Sparkles, Lock, Zap
} from 'lucide-react';

interface EnvConfigModalProps {
  onClose: () => void;
  onSaved?: () => void;
}

interface ProviderServerStatus {
  gemini: { configured: boolean; envVar: string; tiers: AiTier[] };
  openai: { configured: boolean; envVar: string; model: string };
  claude: { configured: boolean; envVar: string; model: string };
}

interface ProviderTestState {
  status: 'idle' | 'testing' | 'success' | 'failed';
  message?: string;
}

export const EnvConfigModal: React.FC<EnvConfigModalProps> = ({
  onClose,
  onSaved,
}) => {
  const [config, setConfig] = useState<EnvConfig>(() => StorageService.getEnvConfig());
  const [serverProviders, setServerProviders] = useState<ProviderServerStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [testStates, setTestStates] = useState<Record<AiProvider, ProviderTestState>>({
    gemini: { status: 'idle' },
    openai: { status: 'idle' },
    claude: { status: 'idle' },
  });
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedEnv, setCopiedEnv] = useState(false);

  const loadServerEnvStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/admin/env-config');
      const data = await res.json();
      if (data.success && data.providers) {
        setServerProviders(data.providers);
      }
      if (data.success && data.settings) {
        setConfig((prev) => ({
          ...prev,
          AI_DEFAULT_PROVIDER: data.settings.defaultProvider || prev.AI_DEFAULT_PROVIDER || 'gemini',
          AI_DEFAULT_TIER: data.settings.defaultTier || prev.AI_DEFAULT_TIER || 'neon',
          GEMINI_USE_PAID_TIERS: String(Boolean(data.settings.usePaidTiers)),
          OPENAI_MODEL: data.settings.openaiModel || prev.OPENAI_MODEL || 'gpt-4o',
          CLAUDE_MODEL: data.settings.claudeModel || prev.CLAUDE_MODEL || 'claude-3-7-sonnet-latest',
          OFFICIAL_EXAM_PUBLIC_DELAY:
            data.settings.officialExamPublicDelay || prev.OFFICIAL_EXAM_PUBLIC_DELAY || '5',
        }));
      }
    } catch {
      // Offline fallback to local config
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadServerEnvStatus();
  }, []);

  const handleChange = (field: keyof EnvConfig, value: string) => {
    setConfig((prev) => ({ ...prev, [field]: value }));
  };

  const handleTestAiProvider = async (provider: AiProvider) => {
    setTestStates((prev) => ({ ...prev, [provider]: { status: 'testing' } }));
    try {
      const res = await fetch('/api/admin/test-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setTestStates((prev) => ({
          ...prev,
          [provider]: {
            status: 'success',
            message: `${data.model} • ${data.latencyMs}ms — "${data.reply || 'OK'}"`,
          },
        }));
      } else {
        setTestStates((prev) => ({
          ...prev,
          [provider]: {
            status: 'failed',
            message: data.error || 'Chưa cấu hình hoặc khóa không hợp lệ.',
          },
        }));
      }
    } catch (err: any) {
      setTestStates((prev) => ({
        ...prev,
        [provider]: {
          status: 'failed',
          message: err?.message || 'Lỗi kết nối máy chủ.',
        },
      }));
    }
  };

  const handleSave = async () => {
    setSaveError(null);
    const safeConfig: EnvConfig = {
      ...config,
      AI_DEFAULT_PROVIDER: config.AI_DEFAULT_PROVIDER || 'gemini',
      AI_DEFAULT_TIER: config.AI_DEFAULT_TIER || 'neon',
      GEMINI_USE_PAID_TIERS: config.GEMINI_USE_PAID_TIERS || 'false',
      OPENAI_MODEL: config.OPENAI_MODEL || 'gpt-4o',
      CLAUDE_MODEL: config.CLAUDE_MODEL || 'claude-3-7-sonnet-latest',
      OFFICIAL_EXAM_PUBLIC_DELAY: config.OFFICIAL_EXAM_PUBLIC_DELAY || '5',
    };

    StorageService.saveEnvConfig(safeConfig);

    try {
      const res = await fetch('/api/admin/env-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(safeConfig),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setSaveError(d.error || 'Không thể đồng bộ cấu hình lên máy chủ.');
        return;
      }
    } catch {
      // Local config saved
    }

    setSaveSuccess(true);
    if (onSaved) onSaved();
    window.setTimeout(() => {
      setSaveSuccess(false);
      onClose();
    }, 1000);
  };

  const generateEnvTemplate = (): string => {
    return `# ============================================================
# CỔNG LUYỆN THI THPTQG & V-ACT 2027 - BIẾN MÔI TRƯỜNG (SECRETS)
# Thêm các khóa API bí mật trong AI Studio → Settings → Secrets
# Tuyệt đối không lưu khóa API trong mã nguồn hoặc trình duyệt!
# ============================================================

# 1. AI STUDIO / GOOGLE GEMINI (4 mức: hydrogen, neon, carbon, argon)
GEMINI_API_KEY=
GEMINI_USE_PAID_TIERS=${config.GEMINI_USE_PAID_TIERS || 'false'}

# 2. CHATGPT / OPENAI PRO API
OPENAI_API_KEY=
OPENAI_MODEL=${config.OPENAI_MODEL || 'gpt-4o'}

# 3. CLAUDE / ANTHROPIC PRO API
ANTHROPIC_API_KEY=
CLAUDE_MODEL=${config.CLAUDE_MODEL || 'claude-3-7-sonnet-latest'}

# 4. ĐIỀU PHỐI MẶC ĐỊNH
AI_DEFAULT_PROVIDER=${config.AI_DEFAULT_PROVIDER || 'gemini'}
AI_DEFAULT_TIER=${config.AI_DEFAULT_TIER || 'neon'}
OFFICIAL_EXAM_PUBLIC_DELAY=${config.OFFICIAL_EXAM_PUBLIC_DELAY || '5'}
`;
  };

  const handleCopyEnv = () => {
    navigator.clipboard.writeText(generateEnvTemplate());
    setCopiedEnv(true);
    window.setTimeout(() => setCopiedEnv(false), 2000);
  };

  const handleDownloadEnv = () => {
    const blob = new Blob([generateEnvTemplate()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '.env.example';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const providerCards: {
    id: AiProvider;
    name: string;
    subtitle: string;
    envVar: string;
    accentClass: string;
    configured: boolean;
  }[] = [
    {
      id: 'gemini',
      name: 'Google Gemini (AI Studio)',
      subtitle: 'Hỗ trợ 4 mức Hydrogen • Neon • Carbon • Argon + OCR hình ảnh/PDF',
      envVar: 'GEMINI_API_KEY',
      accentClass: 'border-amber-500/40 bg-amber-500/5',
      configured: Boolean(serverProviders?.gemini?.configured),
    },
    {
      id: 'openai',
      name: 'ChatGPT (OpenAI Pro)',
      subtitle: `Mô hình: ${config.OPENAI_MODEL || 'gpt-4o'} • Mạnh về giải đề tự nhiên & đọc hiểu Tiếng Anh`,
      envVar: 'OPENAI_API_KEY',
      accentClass: 'border-emerald-500/40 bg-emerald-500/5',
      configured: Boolean(serverProviders?.openai?.configured),
    },
    {
      id: 'claude',
      name: 'Claude (Anthropic Pro)',
      subtitle: `Mô hình: ${config.CLAUDE_MODEL || 'claude-3-7-sonnet-latest'} • Suy luận sâu Ngữ văn, Toán, V-ACT`,
      envVar: 'ANTHROPIC_API_KEY',
      accentClass: 'border-purple-500/40 bg-purple-500/5',
      configured: Boolean(serverProviders?.claude?.configured),
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
      <div className="bg-slate-900 border border-amber-500/40 rounded-3xl max-w-3xl w-full p-6 sm:p-8 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-gradient-to-tr from-amber-500/20 via-sky-500/20 to-transparent border border-amber-500/40 text-amber-400">
              <Key className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg sm:text-xl font-bold text-white">
                  Khóa Môi Trường Đa AI (Gemini • ChatGPT • Claude)
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/40">
                  Bảo Mật Máy Chủ
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Kiểm tra trạng thái khóa bí mật trên máy chủ và chọn mô hình AI mặc định cho hệ thống tạo đề.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Security & Setup Guide Banner */}
        <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-500/35 text-xs text-sky-200 space-y-2">
          <div className="flex items-center gap-2 font-bold text-sky-300">
            <Lock className="w-4 h-4 shrink-0" />
            <span>Cách gắn API Key bảo mật cho Gemini, ChatGPT và Claude:</span>
          </div>
          <p className="leading-relaxed text-slate-200">
            Để bảo vệ API key không bao giờ bị lộ ra trình duyệt, tất cả khóa bí mật được đọc trực tiếp từ máy chủ.
            Hãy mở <strong>AI Studio → Settings (Cài đặt) → Secrets (Biến môi trường bí mật)</strong> và thêm các tên biến sau:
          </p>
          <div className="flex items-center gap-2 flex-wrap font-mono text-[11px] pt-1">
            <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-amber-500/40 text-amber-300">
              GEMINI_API_KEY
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-emerald-500/40 text-emerald-300">
              OPENAI_API_KEY
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-purple-500/40 text-purple-300">
              ANTHROPIC_API_KEY
            </span>
          </div>
        </div>

        {saveSuccess && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Đã đồng bộ cấu hình điều phối đa AI lên máy chủ thành công!</span>
          </div>
        )}

        {saveError && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{saveError}</span>
          </div>
        )}

        {/* Section 1: Server AI Provider Secret Status & Live Connection Ping */}
        <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-400 uppercase tracking-wide">
              <ShieldCheck className="w-4 h-4" />
              <span>1. Trạng Thái Kết Nối Khóa API Máy Chủ</span>
            </div>
            <button
              type="button"
              onClick={loadServerEnvStatus}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loadingStatus ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {providerCards.map((p) => {
              const tState = testStates[p.id];
              return (
                <div
                  key={p.id}
                  className={`p-3.5 rounded-2xl border ${p.accentClass} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white">{p.name}</span>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-950 text-slate-300 border border-slate-700">
                        {p.envVar}
                      </span>
                      {loadingStatus ? (
                        <span className="text-[10px] text-slate-400">Đang kiểm tra...</span>
                      ) : p.configured ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold">
                          ✓ Đã gắn khóa
                        </span>
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 font-semibold">
                          Chưa gắn trong Secrets
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">{p.subtitle}</p>
                    {tState.message && (
                      <p
                        className={`text-[11px] font-medium ${
                          tState.status === 'success' ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {tState.status === 'success' ? '✓ ' : '✕ '}
                        {tState.message}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTestAiProvider(p.id)}
                    disabled={tState.status === 'testing'}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {tState.status === 'testing' ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
                    ) : (
                      <Zap className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    <span>
                      {tState.status === 'testing' ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Section 2: Multi-AI Routing & 4 Gemini Tiers */}
        <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-400 uppercase tracking-wide">
            <Cpu className="w-4 h-4" />
            <span>2. Điều Phối AI Tạo Đề & 4 Mức Độ Gemini Pro</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] text-slate-300 block mb-1 font-semibold">
                Nhà cung cấp AI mặc định:
              </label>
              <select
                value={config.AI_DEFAULT_PROVIDER || 'gemini'}
                onChange={(e) => handleChange('AI_DEFAULT_PROVIDER', e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 font-semibold focus:border-amber-400 focus:outline-none"
              >
                <option value="gemini">Google Gemini (AI Studio)</option>
                <option value="openai">ChatGPT (OpenAI Pro)</option>
                <option value="claude">Claude (Anthropic Pro)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] text-slate-300 block mb-1 font-semibold">
                Cấp độ Gemini mặc định (4 mức):
              </label>
              <select
                value={config.AI_DEFAULT_TIER || 'neon'}
                onChange={(e) => handleChange('AI_DEFAULT_TIER', e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 font-semibold focus:border-amber-400 focus:outline-none"
              >
                <option value="hydrogen">Hydrogen — Siêu tốc & Nhẹ máy</option>
                <option value="neon">Neon — Cân bằng chuẩn xác (Khuyên dùng)</option>
                <option value="carbon">Carbon — Suy luận sâu & V-ACT 120 câu</option>
                <option value="argon">Argon — Tối thượng HSG / Tự luận khó</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] text-slate-300 block mb-1 font-semibold">
                OPENAI_MODEL (ChatGPT):
              </label>
              <input
                type="text"
                value={config.OPENAI_MODEL || 'gpt-4o'}
                onChange={(e) => handleChange('OPENAI_MODEL', e.target.value)}
                placeholder="gpt-4o"
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 font-mono focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] text-slate-300 block mb-1 font-semibold">
                CLAUDE_MODEL (Anthropic):
              </label>
              <input
                type="text"
                value={config.CLAUDE_MODEL || 'claude-3-7-sonnet-latest'}
                onChange={(e) => handleChange('CLAUDE_MODEL', e.target.value)}
                placeholder="claude-3-7-sonnet-latest"
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 font-mono focus:border-purple-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Paid Tier Routing Toggle */}
          <label className="flex items-start gap-3 p-3 rounded-xl bg-slate-900/90 border border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={config.GEMINI_USE_PAID_TIERS === 'true'}
              onChange={(e) =>
                handleChange('GEMINI_USE_PAID_TIERS', e.target.checked ? 'true' : 'false')
              }
              className="mt-0.5 accent-amber-500"
            />
            <div className="text-xs">
              <div className="font-bold text-amber-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Kích hoạt định tuyến trực tiếp mô hình Gemini Pro trả phí (GEMINI_USE_PAID_TIERS)</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                Khi tắt (mặc định miễn phí): cả 4 mức Hydrogen / Neon / Carbon / Argon đều chạy ổn định bằng{' '}
                <code className="text-amber-300">gemini-4-hydrogen</code> kết hợp độ sâu suy luận tăng dần (LOW → XHIGH).
                Chỉ bật tùy chọn này nếu bạn đã gắn khóa Gemini trả phí trong AI Studio Secrets.
              </p>
            </div>
          </label>
        </div>

        {/* Section 3: Exam Delay */}
        <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-purple-400 uppercase tracking-wide">
            <Clock className="w-4 h-4" />
            <span>3. Thời Gian Công Bố Đề Thi Chính Thức</span>
          </div>

          <div>
            <label className="text-[11px] text-slate-300 block mb-1 font-semibold">
              OFFICIAL_EXAM_PUBLIC_DELAY (Độ trễ mở bảng điểm & lời giải chi tiết - số phút):
            </label>
            <input
              type="number"
              min={0}
              max={180}
              value={config.OFFICIAL_EXAM_PUBLIC_DELAY || '5'}
              onChange={(e) => handleChange('OFFICIAL_EXAM_PUBLIC_DELAY', e.target.value)}
              placeholder="5"
              className="w-full sm:w-48 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 font-mono focus:border-purple-400 focus:outline-none"
            />
          </div>
        </div>

        {/* Action bar */}
        <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleCopyEnv}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              title="Sao chép mẫu file .env.example (không chứa khóa bí mật)"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedEnv ? 'Đã Sao Chép!' : 'Sao Chép .env.example'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadEnv}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              title="Tải mẫu file .env.example"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Tải .env.example</span>
            </button>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-amber-500/25 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Lưu Cấu Hình AI</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
