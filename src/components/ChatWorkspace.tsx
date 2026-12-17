import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Camera,
  Check,
  Copy,
  ImagePlus,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AppConfig,
  AssociativeTag,
  ChatImageAttachment,
  ChatMessage,
  RetrievalHit,
  VectorChunk,
} from '../types/rag';
import { extractLiveKeywords, hybridRetrieve } from '../lib/vectorEngine';
import {
  compressImageFileToAttachment,
  MAX_ATTACHED_IMAGES,
} from '../lib/imageUtils';
import { useSpeechInput } from '../hooks/useSpeechInput';
import { MarkdownContent } from './MarkdownContent';
import { CameraCaptureModal } from './CameraCaptureModal';

interface ChatWorkspaceProps {
  activeCollectionName: string;
  scopedChunks: VectorChunk[];
  messages: ChatMessage[];
  config: AppConfig;
  isOnline: boolean;
  isSending: boolean;
  onSendQuestion: (
    query: string,
    hits: RetrievalHit[],
    selectedTags: string[],
    images?: ChatImageAttachment[],
    forceOffline?: boolean
  ) => Promise<void>;
}

const QUICK_PROMPTS = [
  'HNSW 和 IVF 向量索引有什么区别？',
  '混合检索如何结合向量与 BM25？',
  '断网离线时如何通过 IndexedDB 检索？',
];

const MODEL_LABELS: Record<AppConfig['model'], string> = {
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
  'local-extractive': '本地离线引擎',
};

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  activeCollectionName,
  scopedChunks,
  messages,
  config,
  isOnline,
  isSending,
  onSendQuestion,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [attachedImages, setAttachedImages] = useState<ChatImageAttachment[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<ChatImageAttachment | null>(null);
  const [isDraggingImage, setIsDraggingImage] = useState(false);

  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [aiIntent, setAiIntent] = useState('');
  const [aiTags, setAiTags] = useState<AssociativeTag[]>([]);
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false);
  const [inspectedMessageId, setInspectedMessageId] = useState<string | null>(null);
  const [highlightedCitationIdx, setHighlightedCitationIdx] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showInspector, setShowInspector] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const inputValueRef = useRef(inputValue);
  inputValueRef.current = inputValue;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Auto-grow textarea height smoothly without exceeding 120px
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(120, Math.max(44, el.scrollHeight))}px`;
  }, [inputValue]);

  const speech = useSpeechInput({
    lang: config.voiceLang,
    getBaseText: () => inputValueRef.current,
    onTranscriptUpdate: (fullText) => {
      setInputValue(fullText);
    },
  });

  // Fast 100ms debounce for synchronous local vector retrieval as the engineer types/speaks
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(inputValue.trim());
    }, 100);
    return () => window.clearTimeout(timer);
  }, [inputValue]);

  const liveHits = useMemo(() => {
    if (!debouncedQuery && selectedTags.length === 0) return [];
    return hybridRetrieve(debouncedQuery, scopedChunks, {
      topK: config.topK,
      minScore: Math.max(0.08, config.minScore * 0.8),
      semanticWeight: config.semanticWeight,
      activeTags: selectedTags,
    });
  }, [debouncedQuery, selectedTags, scopedChunks, config.topK, config.minScore, config.semanticWeight]);

  const vectorTags = useMemo(() => {
    if (liveHits.length > 0) {
      return extractLiveKeywords(debouncedQuery, liveHits, selectedTags, 8);
    }
    if (!debouncedQuery && scopedChunks.length > 0) {
      const freq = new Map<string, number>();
      for (const chunk of scopedChunks) {
        for (const kw of chunk.keywords) {
          freq.set(kw, (freq.get(kw) ?? 0) + 1);
        }
      }
      return [...freq.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([label, docCount]) => ({
          label,
          source: 'vector' as const,
          score: 0.75,
          docCount,
        }));
    }
    return [];
  }, [debouncedQuery, liveHits, selectedTags, scopedChunks]);

  // Stable key for attached images so live AI analysis triggers once per new photo
  const imageKey = useMemo(
    () => attachedImages.map((img) => img.id).join(','),
    [attachedImages]
  );

  // Online AI semantic + visual query parsing & associative tag expansion
  useEffect(() => {
    const hasImages = attachedImages.length > 0;
    if (
      !isOnline ||
      !config.liveAiExpansion ||
      config.model === 'local-extractive' ||
      (debouncedQuery.length < 3 && !hasImages)
    ) {
      setAiIntent('');
      setAiTags([]);
      setIsAnalyzingAi(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsAnalyzingAi(true);
      try {
        const res = await fetch('/api/rag/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            query: debouncedQuery,
            images: attachedImages.slice(0, 2).map((img) => ({
              mimeType: img.mimeType,
              data: img.base64,
            })),
            candidateTitles: liveHits.map((h) => h.chunk.title),
            existingTags: vectorTags.map((t) => t.label),
          }),
        });
        if (!res.ok) {
          setAiIntent('');
          setAiTags([]);
          return;
        }
        const data = (await res.json()) as { intent?: string; tags?: string[] };
        setAiIntent(data.intent ?? '');
        const existingLower = new Set(vectorTags.map((t) => t.label.toLowerCase()));
        const extra = (data.tags ?? [])
          .filter((label) => !existingLower.has(label.toLowerCase()))
          .map((label) => ({
            label,
            source: 'ai' as const,
            score: 0.85,
            docCount: 0,
          }));
        setAiTags(extra);
      } catch {
        // Ignore abort / network cancellation silently during typing
      } finally {
        setIsAnalyzingAi(false);
      }
    }, hasImages && debouncedQuery.length < 3 ? 250 : 480);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    debouncedQuery,
    imageKey,
    isOnline,
    config.liveAiExpansion,
    config.model,
    liveHits,
    vectorTags,
  ]);

  const mergedTags = useMemo(() => {
    const seen = new Set<string>();
    const combined: AssociativeTag[] = [];
    for (const tag of [...aiTags, ...vectorTags]) {
      const k = tag.label.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        combined.push(tag);
      }
    }
    return combined.slice(0, 10);
  }, [vectorTags, aiTags]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  const appendImages = async (
    files: File[] | FileList,
    source: ChatImageAttachment['source']
  ) => {
    setImageError(null);
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) {
      setImageError('请选择图片文件（JPG / PNG / WebP）');
      return;
    }

    const remainingSlots = MAX_ATTACHED_IMAGES - attachedImages.length;
    if (remainingSlots <= 0) {
      setImageError(`单次提问最多附带 ${MAX_ATTACHED_IMAGES} 张现场图片`);
      return;
    }

    const toProcess = list.slice(0, remainingSlots);
    const added: ChatImageAttachment[] = [];
    for (const file of toProcess) {
      try {
        const attachment = await compressImageFileToAttachment(file, {
          name: file.name,
          source,
        });
        added.push(attachment);
      } catch (err) {
        setImageError(err instanceof Error ? err.message : '图片处理失败');
      }
    }
    if (added.length > 0) {
      setAttachedImages((prev) => [...prev, ...added].slice(0, MAX_ATTACHED_IMAGES));
    }
  };

  const handleCameraCaptured = (attachment: ChatImageAttachment) => {
    setImageError(null);
    setAttachedImages((prev) => {
      if (prev.length >= MAX_ATTACHED_IMAGES) {
        setImageError(`单次提问最多附带 ${MAX_ATTACHED_IMAGES} 张现场图片`);
        return prev;
      }
      return [...prev, attachment];
    });
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageFiles = items
      .filter((item) => item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (imageFiles.length > 0) {
      e.preventDefault();
      void appendImages(imageFiles, 'paste');
    }
  };

  const handleToggleTag = (label: string) => {
    const isAlreadySelected = selectedTags.includes(label);
    if (isAlreadySelected) {
      setSelectedTags((prev) => prev.filter((t) => t !== label));
    } else {
      setSelectedTags((prev) => [...prev, label]);
      setInputValue((prev) => {
        const trimmed = prev.trim();
        if (!trimmed) return label;
        if (trimmed.toLowerCase().includes(label.toLowerCase())) return prev;
        return `${trimmed} ${label}`;
      });
      inputRef.current?.focus();
    }
  };

  const handleSubmit = async (customQuery?: string) => {
    const rawText = (customQuery ?? inputValue).trim();
    const imagesForTurn = customQuery ? [] : [...attachedImages];
    if ((!rawText && imagesForTurn.length === 0) || isSending) return;
    if (speech.isListening) {
      speech.stop();
    }

    const retrievalText = [rawText, ...selectedTags].filter(Boolean).join(' ');
    const finalHits = retrievalText
      ? hybridRetrieve(retrievalText, scopedChunks, {
          topK: config.topK,
          minScore: config.minScore,
          semanticWeight: config.semanticWeight,
          activeTags: selectedTags,
        })
      : [];

    const tagsForTurn = [...selectedTags];
    setInputValue('');
    setSelectedTags([]);
    setAttachedImages([]);
    setImageError(null);
    setAiIntent('');
    setAiTags([]);
    setInspectedMessageId(null);
    setHighlightedCitationIdx(null);

    await onSendQuestion(rawText, finalHits, tagsForTurn, imagesForTurn);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const inspectedMessage = useMemo(() => {
    if (inspectedMessageId) {
      return messages.find((m) => m.id === inspectedMessageId) ?? null;
    }
    if (debouncedQuery || selectedTags.length > 0) {
      return null;
    }
    const lastAssistant = [...messages]
      .reverse()
      .find((m) => m.role === 'assistant' && m.citations && m.citations.length > 0);
    return lastAssistant ?? null;
  }, [inspectedMessageId, messages, debouncedQuery, selectedTags.length]);

  const railMode: 'live' | 'citations' =
    inspectedMessage && !debouncedQuery && selectedTags.length === 0
      ? 'citations'
      : liveHits.length > 0
      ? 'live'
      : inspectedMessage
      ? 'citations'
      : 'live';

  const railHits: RetrievalHit[] =
    railMode === 'citations' ? inspectedMessage?.citations ?? [] : liveHits;

  const handleFeedScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 160 && messages.length > 0);
  };

  const canSend = (Boolean(inputValue.trim()) || attachedImages.length > 0) && !isSending;

  return (
    <div className="relative flex flex-1 flex-col min-h-0 bg-[#F8FAFC]">
      {/* Hidden Gallery / File Image Input */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        multiple
        aria-label="上传现场图片"
        onChange={(e) => {
          if (e.target.files) {
            void appendImages(e.target.files, 'upload');
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Conversation Feed (Ultra-Clean Single-Column Focus) */}
      <div
        ref={scrollContainerRef}
        onScroll={handleFeedScroll}
        className="flex-1 overflow-y-auto px-3.5 sm:px-6 py-4 sm:py-6"
      >
        <div className="mx-auto max-w-3xl">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center pt-10 sm:pt-16 pb-6">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                现场智能问答
              </h1>
              <p className="mt-2.5 max-w-md text-sm text-slate-500 leading-relaxed">
                支持文字、语音、图片与摄像头直拍，实时检索「{activeCollectionName}」并联想关键词。
              </p>

              {/* Fast 3-way Field Input Shortcuts on Empty State */}
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 shadow-2xs hover:border-blue-300 hover:text-blue-700 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  <span>拍照识图提问</span>
                </button>
                <button
                  type="button"
                  onClick={speech.toggle}
                  className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium shadow-2xs active:scale-[0.98] transition-all cursor-pointer ${
                    speech.isListening
                      ? 'border-red-300 bg-red-600 text-white'
                      : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:text-blue-700'
                  }`}
                >
                  {speech.isListening ? (
                    <MicOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Mic className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  )}
                  <span>{speech.isListening ? '停止语音' : '语音快速提问'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 shadow-2xs hover:border-blue-300 hover:text-blue-700 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  <span>上传现场图片</span>
                </button>
              </div>

              {/* Compact 1-Line Example Queries */}
              <div className="mt-8 w-full max-w-xl space-y-2">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSubmit(prompt)}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200/90 bg-white px-4 py-2.5 text-left text-sm text-slate-700 hover:border-blue-300 hover:text-blue-900 active:scale-[0.99] transition-all cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6 pb-4">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const isInspected = inspectedMessage?.id === msg.id && showInspector;
                return (
                  <article
                    key={msg.id}
                    className={
                      isUser
                        ? 'flex justify-end'
                        : 'border-b border-slate-200/80 pb-6 last:border-b-0'
                    }
                  >
                    {isUser ? (
                      <div className="max-w-[88%] sm:max-w-[82%] rounded-2xl rounded-br-md bg-slate-900 px-3.5 sm:px-4 py-2.5 sm:py-3 text-sm leading-relaxed text-white space-y-2">
                        {msg.images && msg.images.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {msg.images.map((img) => (
                              <button
                                key={img.id}
                                type="button"
                                onClick={() => setLightboxImage(img)}
                                className="group relative overflow-hidden rounded-lg border border-white/20 cursor-pointer"
                                aria-label={`查看大图 ${img.name}`}
                              >
                                <img
                                  src={img.dataUrl}
                                  alt={img.name}
                                  className="h-24 w-24 sm:h-28 sm:w-28 object-cover transition-transform group-hover:scale-105"
                                />
                                {img.source === 'camera' && (
                                  <span className="absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-white">
                                    拍照
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                        {msg.content && (
                          <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                        )}
                        {msg.selectedTags && msg.selectedTags.length > 0 && (
                          <p className="border-t border-white/15 pt-1.5 text-[11px] text-slate-300">
                            聚焦：{msg.selectedTags.join(' · ')}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs text-slate-500">
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                            <span className="font-semibold text-slate-900 whitespace-nowrap">
                              灵枢回答
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="whitespace-nowrap">
                              {msg.modelUsed || MODEL_LABELS[config.model]}
                            </span>
                            {msg.mode === 'offline' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="whitespace-nowrap text-amber-700">本地离线</span>
                              </>
                            )}
                            {msg.citations && msg.citations.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInspectedMessageId(msg.id);
                                    setHighlightedCitationIdx(null);
                                    setShowInspector(true);
                                  }}
                                  className={`font-medium transition-colors whitespace-nowrap cursor-pointer ${
                                    isInspected
                                      ? 'text-blue-700 underline underline-offset-2'
                                      : 'text-blue-700/90 hover:text-blue-800'
                                  }`}
                                >
                                  溯源 ({msg.citations.length})
                                </button>
                              </>
                            )}
                          </div>

                          {msg.content && (
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg.id, msg.content)}
                              className="inline-flex min-h-[32px] items-center gap-1 px-1.5 text-xs text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
                              aria-label="复制回答内容"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>已复制</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>复制</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        {msg.error ? (
                          <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 text-sm text-red-800 space-y-2.5">
                            <p className="font-medium leading-relaxed">{msg.error}</p>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const prevUser = [...messages]
                                    .slice(0, messages.indexOf(msg))
                                    .reverse()
                                    .find((m) => m.role === 'user');
                                  if (prevUser) {
                                    void onSendQuestion(
                                      prevUser.content,
                                      msg.citations ?? [],
                                      prevUser.selectedTags ?? [],
                                      prevUser.images ?? [],
                                      false
                                    );
                                  }
                                }}
                                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-white border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                重试云端
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const prevUser = [...messages]
                                    .slice(0, messages.indexOf(msg))
                                    .reverse()
                                    .find((m) => m.role === 'user');
                                  if (prevUser) {
                                    void onSendQuestion(
                                      prevUser.content,
                                      msg.citations ?? [],
                                      prevUser.selectedTags ?? [],
                                      prevUser.images ?? [],
                                      true
                                    );
                                  }
                                }}
                                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-white border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                改用离线引擎
                              </button>
                            </div>
                          </div>
                        ) : msg.content ? (
                          <MarkdownContent
                            content={msg.content}
                            onCitationClick={(idx) => {
                              setInspectedMessageId(msg.id);
                              setHighlightedCitationIdx(idx);
                              setShowInspector(true);
                            }}
                          />
                        ) : (
                          <div className="space-y-2 py-2" aria-label="正在生成回答">
                            <div className="h-3.5 w-3/4 rounded bg-slate-200 animate-pulse" />
                            <div className="h-3.5 w-11/12 rounded bg-slate-200 animate-pulse" />
                            <div className="h-3.5 w-2/3 rounded bg-slate-200 animate-pulse" />
                          </div>
                        )}

                        {msg.citations && msg.citations.length > 0 && (
                          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
                            {msg.citations.map((hit, idx) => (
                              <button
                                key={hit.chunk.id}
                                type="button"
                                onClick={() => {
                                  setInspectedMessageId(msg.id);
                                  setHighlightedCitationIdx(idx + 1);
                                  setShowInspector(true);
                                }}
                                className="inline-flex items-center gap-1 text-slate-600 hover:text-blue-700 transition-colors cursor-pointer"
                              >
                                <span className="font-mono text-[11px] font-semibold text-blue-700">
                                  [{idx + 1}]
                                </span>
                                <span className="max-w-[160px] truncate">{hit.chunk.title}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>
      </div>

      {/* Scroll-to-bottom floating helper */}
      {showScrollBottom && (
        <div className="pointer-events-none absolute bottom-[188px] right-4 sm:right-8 z-10">
          <button
            type="button"
            onClick={() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })}
            aria-label="滚动至最新回答"
            className="pointer-events-auto inline-flex min-h-[36px] items-center gap-1 rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-md backdrop-blur hover:bg-slate-50 active:scale-95 transition-all cursor-pointer"
          >
            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
            <span>回到底部</span>
          </button>
        </div>
      )}

      {/* Field-Engineer Rapid Multimodal Composer + Live Associative Tags */}
      <div className="pb-safe border-t border-slate-200 bg-white px-3 sm:px-6 py-2.5 sm:py-3.5 shrink-0">
        <div className="mx-auto max-w-3xl">
          {/* Voice Live Recording Bar */}
          {speech.isListening && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/80 px-3 py-2 text-xs text-red-800">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-block h-2 w-2 rounded-full bg-red-600 animate-pulse shrink-0" />
                <span className="font-medium whitespace-nowrap">
                  正在听写 · <span className="font-mono tabular-nums">{speech.elapsedSeconds}s</span>
                </span>
                {speech.interimText && (
                  <span className="text-red-600 truncate">「{speech.interimText}」</span>
                )}
              </div>
              <button
                type="button"
                onClick={speech.stop}
                className="font-medium text-red-700 hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                结束
              </button>
            </div>
          )}

          {/* Voice or Image Error Notice */}
          {(speech.error || imageError) && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <span className="leading-snug">{imageError || speech.error}</span>
              <button
                type="button"
                onClick={() => {
                  speech.clearError();
                  setImageError(null);
                }}
                aria-label="关闭提示"
                className="flex min-h-[32px] min-w-[32px] items-center justify-center text-amber-600 hover:text-amber-900 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Main Input Surface with Image Drop Support */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingImage(true);
            }}
            onDragLeave={() => setIsDraggingImage(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingImage(false);
              if (e.dataTransfer.files?.length) {
                void appendImages(e.dataTransfer.files, 'upload');
              }
            }}
            className={`rounded-2xl border bg-white transition-all ${
              isDraggingImage
                ? 'border-blue-600 ring-2 ring-blue-600/20 bg-blue-50/20'
                : 'border-slate-300 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15'
            }`}
          >
            {/* Attached Photo Strip */}
            {attachedImages.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar px-3 pt-2.5 pb-1">
                {attachedImages.map((img) => (
                  <div key={img.id} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setLightboxImage(img)}
                      aria-label={`预览图片 ${img.name}`}
                      className="block h-16 w-16 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 cursor-pointer"
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.name}
                        className="h-full w-full object-cover"
                      />
                    </button>
                    <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-slate-900/75 px-1 text-[9px] text-white">
                      {img.source === 'camera' ? '拍照' : '图片'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachedImages((prev) => prev.filter((item) => item.id !== img.id))
                      }
                      aria-label={`移除图片 ${img.name}`}
                      className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-white shadow hover:bg-red-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {attachedImages.length < MAX_ATTACHED_IMAGES && (
                  <button
                    type="button"
                    onClick={() => setCameraOpen(true)}
                    aria-label="继续拍照添加图片"
                    className="flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-[10px] text-slate-500 hover:border-blue-400 hover:text-blue-700 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    <span>再拍一张</span>
                  </button>
                )}
              </div>
            )}

            {/* Textarea */}
            <div className="relative flex items-start">
              <textarea
                ref={inputRef}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                rows={1}
                placeholder={
                  attachedImages.length > 0
                    ? '补充现场问题描述，或直接点击发送分析图片...'
                    : '输入问题、语音听写，或拍照上传现场图片...'
                }
                aria-label="问题输入框"
                className="w-full min-h-[44px] max-h-[120px] resize-none bg-transparent pl-3.5 pr-9 pt-2.5 pb-1 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none leading-relaxed"
              />
              {inputValue.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setInputValue('');
                    inputRef.current?.focus();
                  }}
                  aria-label="清空输入内容"
                  className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Selected focus tags strip (if any) */}
            {selectedTags.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 pb-1">
                {selectedTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleToggleTag(tag)}
                    className="inline-flex min-h-[26px] items-center gap-1 rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0 cursor-pointer"
                    aria-label={`移除聚焦标签 ${tag}`}
                  >
                    <span>{tag}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}

            {/* One-Tap Multimodal Action Toolbar: Camera | Photo | Voice  ...  Send */}
            <div className="flex items-center justify-between gap-1.5 px-2 sm:px-2.5 pb-2 pt-1">
              <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  aria-label="摄像头拍照输入"
                  title="摄像头拍照"
                  className="inline-flex min-h-[40px] sm:min-h-[36px] items-center justify-center gap-1 sm:gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700 active:scale-[0.97] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Camera className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                  <span>拍照</span>
                </button>

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  aria-label="从相册或本地上传图片"
                  title="上传图片"
                  className="inline-flex min-h-[40px] sm:min-h-[36px] items-center justify-center gap-1 sm:gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700 active:scale-[0.97] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                  <span>图片</span>
                </button>

                <button
                  type="button"
                  onClick={speech.toggle}
                  aria-label={speech.isListening ? '停止语音输入' : '语音输入'}
                  aria-pressed={speech.isListening}
                  title={speech.isSupported ? '语音输入' : '当前浏览器不支持语音识别'}
                  className={`inline-flex min-h-[40px] sm:min-h-[36px] items-center justify-center gap-1 sm:gap-1.5 rounded-xl border px-2.5 sm:px-3 py-1.5 text-xs font-medium active:scale-[0.97] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    speech.isListening
                      ? 'border-red-300 bg-red-600 text-white hover:bg-red-700'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700'
                  }`}
                >
                  {speech.isListening ? (
                    <>
                      <MicOff className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                      <span>停止</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                      <span>语音</span>
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={!canSend}
                aria-label="发送问题"
                className="inline-flex min-h-[40px] sm:min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3.5 sm:px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowUp className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                <span>{isSending ? '思考中' : '发送'}</span>
              </button>
            </div>
          </div>

          {/* Real-Time Associative Keyword Tags Directly Below Composer */}
          <div
            className="mt-2 space-y-1.5"
            data-testid="associative-keywords-panel"
            aria-live="polite"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
              <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
                <span className="font-medium text-slate-700 whitespace-nowrap shrink-0">
                  {debouncedQuery || attachedImages.length > 0 ? '实时联想' : '常用标签'}
                </span>
                {(debouncedQuery || aiIntent || isAnalyzingAi) && (
                  <span aria-hidden="true" className="shrink-0">
                    ·
                  </span>
                )}
                {debouncedQuery ? (
                  <span className="font-mono tabular-nums text-slate-500 truncate">
                    {liveHits[0] ? `${Math.round(liveHits[0].score * 100)}%` : '0 命中'}
                    {aiIntent ? ` · ${aiIntent}` : ''}
                  </span>
                ) : aiIntent ? (
                  <span className="text-blue-700 truncate">{aiIntent}</span>
                ) : isAnalyzingAi ? (
                  <span className="text-slate-400 truncate">正在解析图片与关键词...</span>
                ) : null}
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                {railHits.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowInspector(true)}
                    aria-label={`查看 ${railHits.length} 条命中向量片段`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>命中 {railHits.length}</span>
                  </button>
                )}
                {selectedTags.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedTags([])}
                    className="text-xs text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    清除
                  </button>
                )}
              </div>
            </div>

            {mergedTags.length > 0 && (
              <div
                className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar py-0.5 -mx-0.5 px-0.5"
                role="group"
                aria-label="联想关键词标签"
              >
                {mergedTags.map((tag) => {
                  const isSelected = selectedTags.includes(tag.label);
                  return (
                    <button
                      key={`${tag.source}-${tag.label}`}
                      type="button"
                      onClick={() => handleToggleTag(tag.label)}
                      aria-pressed={isSelected}
                      className={`inline-flex min-h-[34px] sm:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium active:scale-[0.97] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                        isSelected
                          ? 'border-blue-600 bg-blue-700 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-800'
                      }`}
                    >
                      {tag.source === 'ai' && (
                        <Sparkles
                          className={`w-3 h-3 shrink-0 ${
                            isSelected ? 'text-blue-200' : 'text-blue-600'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      <span>{tag.label}</span>
                      {tag.docCount > 0 && (
                        <span
                          className={`font-mono tabular-nums text-[10px] ${
                            isSelected ? 'text-blue-200' : 'text-slate-400'
                          }`}
                        >
                          {tag.docCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* On-Demand Citation & Retrieval Drawer (Bottom Sheet on Mobile, Right Slide-Over on Desktop) */}
      {showInspector && (
        <>
          <div
            className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setShowInspector(false)}
            aria-hidden="true"
          />
          <aside
            aria-label="实时向量检索与引用溯源"
            className="fixed inset-x-0 bottom-0 sm:inset-y-0 sm:left-auto sm:right-0 sm:w-[390px] z-40 flex max-h-[80dvh] sm:max-h-none flex-col rounded-t-2xl sm:rounded-none border-t sm:border-t-0 sm:border-l border-slate-200 bg-white pb-safe shadow-2xl"
          >
            <div
              className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-slate-300 sm:hidden shrink-0"
              aria-hidden="true"
            />
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 shrink-0">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {railMode === 'citations' ? '回答引用溯源' : '实时向量检索命中'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                  {railMode === 'citations'
                    ? `共引用 ${railHits.length} 条片段`
                    : `命中 ${railHits.length} / ${scopedChunks.length} 条`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInspector(false)}
                aria-label="关闭检索面板"
                className="flex min-h-[40px] min-w-[40px] -mr-2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {railHits.length === 0 ? (
                <div className="p-6 text-xs text-slate-500">暂无命中的知识片段。</div>
              ) : (
                railHits.map((hit, idx) => {
                  const rank = idx + 1;
                  const isHighlighted = highlightedCitationIdx === rank;
                  return (
                    <div
                      key={`${hit.chunk.id}-${rank}`}
                      className={`p-4 transition-colors ${
                        isHighlighted ? 'bg-blue-50/70' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-blue-700">
                              [{rank}]
                            </span>
                            <h3 className="text-xs font-semibold text-slate-900 truncate">
                              {hit.chunk.title}
                            </h3>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                            {hit.chunk.source} · {hit.chunk.vectorDim}d{' '}
                            {hit.chunk.vectorMode === 'gemini' ? '云端' : '本地'}
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-xs font-semibold text-slate-800 shrink-0">
                          {(hit.score * 100).toFixed(0)}%
                        </span>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-slate-600 whitespace-pre-wrap">
                        {hit.chunk.content}
                      </p>

                      {hit.chunk.keywords.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500">
                          {hit.chunk.keywords.slice(0, 4).map((kw) => (
                            <button
                              key={kw}
                              type="button"
                              onClick={() => {
                                handleToggleTag(kw);
                                setShowInspector(false);
                              }}
                              className="py-0.5 hover:text-blue-700 hover:underline underline-offset-2 cursor-pointer"
                            >
                              #{kw}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </>
      )}

      {/* Live Camera Capture Modal */}
      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={handleCameraCaptured}
      />

      {/* Fullscreen Image Lightbox Preview */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="查看现场图片"
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="关闭大图预览"
            className="absolute right-4 top-4 pt-safe flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage.dataUrl}
            alt={lightboxImage.name}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85dvh] max-w-full rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};
