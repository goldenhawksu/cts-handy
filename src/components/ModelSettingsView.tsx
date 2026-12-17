import React, { useEffect, useState } from 'react';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import type {
  AppConfig,
  RAGModelId,
  ResponseStyle,
  ThinkingLevel,
  VoiceLang,
} from '../types/rag';
import { estimateStorageUsage } from '../lib/storage';
import { PWAInstallButton } from './PWAInstallButton';

interface ModelSettingsViewProps {
  config: AppConfig;
  isOnline: boolean;
  totalChunks: number;
  totalCollections: number;
  onChangeConfig: (next: AppConfig) => void;
  onResetAllData: () => Promise<void>;
}

const MODEL_OPTIONS: Array<{
  id: RAGModelId;
  name: string;
  summary: string;
  tag: string;
}> = [
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    summary: '推荐默认模型，兼顾长上下文多文档归纳精度与低延迟流式响应。',
    tag: '云端 RAG',
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash Lite',
    summary: '极速轻量云端模型，适合高频检索问答与快速摘要提炼。',
    tag: '极速低延迟',
  },
  {
    id: 'local-extractive',
    name: '本地离线检索合成引擎',
    summary: '100% 浏览器端运行，零网络依赖，在 PWA 断网环境下依然可检索与作答。',
    tag: '纯离线可用',
  },
];

const RESPONSE_STYLES: Array<{ id: ResponseStyle; label: string }> = [
  { id: 'concise', label: '简洁要点' },
  { id: 'academic', label: '严谨学术' },
  { id: 'tutorial', label: '详细教学' },
];

export const ModelSettingsView: React.FC<ModelSettingsViewProps> = ({
  config,
  isOnline,
  totalChunks,
  totalCollections,
  onChangeConfig,
  onResetAllData,
}) => {
  const [storageInfo, setStorageInfo] = useState<{ usedKB: number; quotaMB: number | null }>({
    usedKB: 0,
    quotaMB: null,
  });
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    void estimateStorageUsage().then(setStorageInfo);
  }, [totalChunks]);

  const updateField = <K extends keyof AppConfig>(key: K, value: AppConfig[K]) => {
    const next: AppConfig = { ...config, [key]: value };
    // Ensure thinkingLevel remains valid for the selected model
    if (key === 'model') {
      if (value === 'gemini-4-hydrogen' && next.thinkingLevel === 'minimal') {
        next.thinkingLevel = 'low';
      }
    }
    onChangeConfig(next);
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 1800);
  };

  const allowedThinkingLevels: Array<{ id: ThinkingLevel; label: string }> =
    config.model === 'gemini-4-hydrogen'
      ? [
          { id: 'low', label: '快速 (Low)' },
          { id: 'medium', label: '均衡 (Medium)' },
          { id: 'high', label: '深度 (High)' },
        ]
      : [
          { id: 'minimal', label: '极速 (Minimal)' },
          { id: 'low', label: '轻量 (Low)' },
          { id: 'medium', label: '均衡 (Medium)' },
        ];

  return (
    <div className="flex-1 overflow-y-auto bg-[#F8FAFC] px-4 sm:px-6 lg:px-8 py-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              AI 模型与向量检索配置
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              所有配置实时保存至本地 IndexedDB，重新打开或离线使用时自动生效。
            </p>
          </div>
          {savedFeedback && (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700"
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              配置已自动保存
            </span>
          )}
        </div>

        {/* Section 1: AI Model Selection */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">1. 生成模型选择</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              云端模型由服务端安全代理调用，也可随时切换至本地离线向量引擎。
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3" role="radiogroup" aria-label="选择 RAG 生成模型">
            {MODEL_OPTIONS.map((opt) => {
              const active = config.model === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => updateField('model', opt.id)}
                  className={`rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{opt.name}</span>
                  </div>
                  <p className="mt-1 text-[11px] font-medium text-blue-700">{opt.tag}</p>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">{opt.summary}</p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 border-t border-slate-100">
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-2">
                推理深度（Thinking Level）
              </span>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {allowedThinkingLevels.map((lvl) => (
                  <button
                    key={lvl.id}
                    type="button"
                    disabled={config.model === 'local-extractive'}
                    onClick={() => updateField('thinkingLevel', lvl.id)}
                    className={`flex-1 min-h-[40px] sm:min-h-0 rounded-md px-2 py-2 sm:py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 ${
                      config.thinkingLevel === lvl.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {lvl.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-2">
                回答风格预设
              </span>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {RESPONSE_STYLES.map((style) => (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => updateField('responseStyle', style.id)}
                    className={`flex-1 min-h-[40px] sm:min-h-0 rounded-md px-2 py-2 sm:py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      config.responseStyle === style.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {style.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="system-prompt-input" className="block text-xs font-medium text-slate-700 mb-1.5">
              系统提示词（System Instruction）
            </label>
            <textarea
              id="system-prompt-input"
              rows={3}
              value={config.systemPrompt}
              onChange={(e) => updateField('systemPrompt', e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-base sm:text-sm leading-relaxed text-slate-800 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-8 gap-y-3 pt-1">
            <label className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.streaming}
                onChange={(e) => updateField('streaming', e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>启用 SSE 流式回答输出</span>
            </label>

            <label className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.liveAiExpansion}
                onChange={(e) => updateField('liveAiExpansion', e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>输入问题时同步调用 AI 补充语义联想标签</span>
            </label>
          </div>
        </section>

        {/* Section 2: Vector Retrieval & Chunking */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">2. 向量检索与文档切片参数</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              实时控制向量召回数量、相关度阈值、语义/词法混合权重及上传文档的分块粒度。
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="cfg-topk" className="font-medium text-slate-700">
                  召回片段数量（Top-K）
                </label>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {config.topK} 条
                </span>
              </div>
              <input
                id="cfg-topk"
                type="range"
                min={1}
                max={10}
                step={1}
                value={config.topK}
                onChange={(e) => updateField('topK', Number(e.target.value))}
                className="w-full accent-blue-700 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="cfg-minscore" className="font-medium text-slate-700">
                  最低相似度阈值
                </label>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {Math.round(config.minScore * 100)}%
                </span>
              </div>
              <input
                id="cfg-minscore"
                type="range"
                min={0.05}
                max={0.6}
                step={0.01}
                value={config.minScore}
                onChange={(e) => updateField('minScore', Number(e.target.value))}
                className="w-full accent-blue-700 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="cfg-semantic" className="font-medium text-slate-700">
                  混合检索权重（向量语义 / 词法）
                </label>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {Math.round(config.semanticWeight * 100)}% / {Math.round((1 - config.semanticWeight) * 100)}%
                </span>
              </div>
              <input
                id="cfg-semantic"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={config.semanticWeight}
                onChange={(e) => updateField('semanticWeight', Number(e.target.value))}
                className="w-full accent-blue-700 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-chunksize" className="block text-xs font-medium text-slate-700 mb-1">
                  切片长度（字）
                </label>
                <input
                  id="cfg-chunksize"
                  type="number"
                  min={160}
                  max={1600}
                  step={40}
                  value={config.chunkSize}
                  onChange={(e) => updateField('chunkSize', Math.max(160, Number(e.target.value) || 480))}
                  className="w-full min-h-[40px] sm:min-h-0 rounded-lg border border-slate-200 px-3 py-2 sm:py-1.5 font-mono tabular-nums text-base sm:text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cfg-overlap" className="block text-xs font-medium text-slate-700 mb-1">
                  重叠窗口（字）
                </label>
                <input
                  id="cfg-overlap"
                  type="number"
                  min={0}
                  max={300}
                  step={20}
                  value={config.chunkOverlap}
                  onChange={(e) => updateField('chunkOverlap', Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[40px] sm:min-h-0 rounded-lg border border-slate-200 px-3 py-2 sm:py-1.5 font-mono tabular-nums text-base sm:text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Voice & PWA Offline Storage */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">3. 语音识别与 PWA 离线存储</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                配置语音识别语种、断网自动降级策略及本地离线缓存管理。
              </p>
            </div>
            <PWAInstallButton compact />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label htmlFor="cfg-voice-lang" className="block text-xs font-medium text-slate-700 mb-1.5">
                语音识别默认语言
              </label>
              <select
                id="cfg-voice-lang"
                value={config.voiceLang}
                onChange={(e) => updateField('voiceLang', e.target.value as VoiceLang)}
                className="w-full min-h-[44px] sm:min-h-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base sm:text-xs text-slate-800 focus:border-blue-600 focus:outline-none cursor-pointer"
              >
                <option value="zh-CN">普通话（简体中文 zh-CN）</option>
                <option value="zh-TW">繁體中文（zh-TW）</option>
                <option value="en-US">English（en-US）</option>
              </select>
            </div>

            <div className="flex items-end pb-1">
              <label className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.offlineFallback}
                  onChange={(e) => updateField('offlineFallback', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>断网或云端不可用时自动降级本地向量问答</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
              <span>网络状态：{isOnline ? '在线' : '离线模式'}</span>
              <span aria-hidden="true">·</span>
              <span>本地知识库：{totalCollections} 个集合 / {totalChunks} 条向量</span>
              <span aria-hidden="true">·</span>
              <span>
                已用存储：{storageInfo.usedKB} KB
                {storageInfo.quotaMB ? ` / ${storageInfo.quotaMB} MB` : ''}
              </span>
            </div>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                重置本地缓存与示例知识库
              </button>
            ) : (
              <div className="inline-flex items-center gap-2">
                <span className="text-red-700 font-medium">确认清空并重置？</span>
                <button
                  type="button"
                  onClick={async () => {
                    await onResetAllData();
                    setConfirmReset(false);
                  }}
                  className="rounded bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                >
                  确认重置
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
