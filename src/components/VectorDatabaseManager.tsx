import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  FileJson,
  FolderPlus,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AppConfig,
  VectorChunk,
  VectorCollection,
  VectorExportBundle,
} from '../types/rag';
import {
  chunkDocument,
  createVectorChunk,
  parseUploadedVectorFile,
} from '../lib/vectorEngine';

interface VectorDatabaseManagerProps {
  collections: VectorCollection[];
  chunks: VectorChunk[];
  config: AppConfig;
  isOnline: boolean;
  onCreateCollection: (name: string, description: string) => VectorCollection;
  onDeleteCollection: (id: string) => void;
  onAddChunks: (newChunks: VectorChunk[]) => void;
  onDeleteChunk: (chunkId: string) => void;
  onUpdateChunks: (updater: (prev: VectorChunk[]) => VectorChunk[]) => void;
  onUseCollectionInChat: (collectionId: string) => void;
  triggerUploadRef?: React.MutableRefObject<(() => void) | null>;
}

export const VectorDatabaseManager: React.FC<VectorDatabaseManagerProps> = ({
  collections,
  chunks,
  config,
  isOnline,
  onCreateCollection,
  onDeleteCollection,
  onAddChunks,
  onDeleteChunk,
  onUpdateChunks,
  onUseCollectionInChat,
  triggerUploadRef,
}) => {
  const [selectedColId, setSelectedColId] = useState<string>(
    collections[0]?.id ?? 'all'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showNewColForm, setShowNewColForm] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColDesc, setNewColDesc] = useState('');
  const [colFormError, setColFormError] = useState('');

  const [showAddDocForm, setShowAddDocForm] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docSource, setDocSource] = useState('');
  const [docTags, setDocTags] = useState('');
  const [docContent, setDocContent] = useState('');
  const [docFormError, setDocFormError] = useState('');

  const [inspectedChunk, setInspectedChunk] = useState<VectorChunk | null>(null);
  const [isVectorizing, setIsVectorizing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (triggerUploadRef) {
    triggerUploadRef.current = () => {
      fileInputRef.current?.click();
    };
  }

  const effectiveColId = useMemo(() => {
    if (selectedColId === 'all') return 'all';
    const exists = collections.some((c) => c.id === selectedColId);
    return exists ? selectedColId : collections[0]?.id ?? 'all';
  }, [selectedColId, collections]);

  const targetWriteCollectionId =
    effectiveColId === 'all' ? collections[0]?.id ?? 'col-custom' : effectiveColId;

  const filteredChunks = useMemo(() => {
    const byCol =
      effectiveColId === 'all'
        ? chunks
        : chunks.filter((c) => c.collectionId === effectiveColId);

    const q = searchQuery.trim().toLowerCase();
    if (!q) return byCol;
    return byCol.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.source.toLowerCase().includes(q) ||
        c.content.toLowerCase().includes(q) ||
        c.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [chunks, effectiveColId, searchQuery]);

  const cloudVectorCount = useMemo(
    () => filteredChunks.filter((c) => c.vectorMode === 'gemini').length,
    [filteredChunks]
  );

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setStatusNotice(null);

    let totalImported = 0;
    const formatLabels: string[] = [];

    try {
      for (const file of Array.from(fileList)) {
        const text = await file.text();
        let targetCol = targetWriteCollectionId;

        const parsed = parseUploadedVectorFile(file.name, text, targetCol, {
          chunkSize: config.chunkSize,
          chunkOverlap: config.chunkOverlap,
        });

        // If uploaded JSON bundle specifies a new collection name and user is viewing "all", create it automatically
        if (parsed.suggestedName && effectiveColId === 'all') {
          const existing = collections.find((c) => c.name === parsed.suggestedName);
          if (existing) {
            targetCol = existing.id;
          } else {
            const created = onCreateCollection(
              parsed.suggestedName,
              `从文件 ${file.name} 导入的向量知识库`
            );
            targetCol = created.id;
            setSelectedColId(created.id);
          }
          parsed.chunks.forEach((c) => {
            c.collectionId = targetCol;
          });
        }

        onAddChunks(parsed.chunks);
        totalImported += parsed.chunks.length;
        formatLabels.push(parsed.detectedFormat);
      }

      setStatusNotice({
        type: 'success',
        text: `成功导入 ${totalImported} 条向量片段（${Array.from(new Set(formatLabels)).join('、')}），已持久化至本地 IndexedDB 并可立即用于实时检索。`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text: err instanceof Error ? err.message : '文件解析失败，请确认文件格式正确。',
      });
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleCreateCollectionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newColName.trim();
    if (!name) {
      setColFormError('请输入向量库名称。');
      return;
    }
    const created = onCreateCollection(
      name,
      newColDesc.trim() || '自定义本地向量知识库'
    );
    setSelectedColId(created.id);
    setNewColName('');
    setNewColDesc('');
    setColFormError('');
    setShowNewColForm(false);
    setStatusNotice({
      type: 'success',
      text: `已创建新向量库「${created.name}」。`,
    });
  };

  const handleAddDocumentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = docTitle.trim();
    const content = docContent.trim();
    if (!title || !content) {
      setDocFormError('文档标题与正文内容均为必填项。');
      return;
    }

    const explicitTags = docTags
      .split(/[,，、;；]/)
      .map((t) => t.trim())
      .filter(Boolean);

    const slices = chunkDocument(content, config.chunkSize, config.chunkOverlap);
    const createdChunks = slices.map((slice, idx) =>
      createVectorChunk({
        collectionId: targetWriteCollectionId,
        title: slices.length > 1 ? `${title} (${idx + 1}/${slices.length})` : title,
        source: docSource.trim() || '手动录入',
        content: slice,
        keywords: explicitTags,
      })
    );

    onAddChunks(createdChunks);
    setDocTitle('');
    setDocSource('');
    setDocTags('');
    setDocContent('');
    setDocFormError('');
    setShowAddDocForm(false);
    setStatusNotice({
      type: 'success',
      text: `已添加「${title}」，自动切分并生成 ${createdChunks.length} 条本地向量片段。`,
    });
  };

  const handleExportVectorDB = () => {
    const activeCol =
      collections.find((c) => c.id === effectiveColId) ?? {
        id: 'all-collections',
        name: '灵枢全量向量库',
        description: '导出的全部本地向量知识片段',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

    const bundle: VectorExportBundle = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      collection: activeCol,
      chunks: filteredChunks,
    };

    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeCol.name.replace(/\s+/g, '_')}_vectors.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadSampleTemplate = () => {
    const sample = {
      version: '1.0',
      collection: {
        name: '示例自定义向量库',
        description: '可按此结构上传自定义文本或预计算 embedding 向量',
      },
      chunks: [
        {
          id: 'sample-01',
          title: '企业内网部署规范',
          source: '运维手册.md',
          tags: ['内网部署', '离线向量库', '数据安全'],
          content:
            '灵枢 RAG 支持将专有知识库导出为 JSON 向量包，通过浏览器本地 IndexedDB 离线加载，敏感文档无需离开内网环境。',
        },
        {
          id: 'sample-02',
          title: '向量维度与检索调优',
          source: '检索调优.md',
          tags: ['向量维度', '混合权重', '召回阈值'],
          content:
            '若上传的 JSON 记录包含 embedding 浮点数组字段，系统将自动保留原有向量维度用于余弦相似度匹配；未提供时自动计算 256 维本地混合向量。',
        },
      ],
    };
    const blob = new Blob([JSON.stringify(sample, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'lingshu_vector_template.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCloudVectorize = async () => {
    if (!isOnline) {
      setStatusNotice({
        type: 'error',
        text: '当前处于离线状态，无法调用云端 Gemini 向量化服务。本地 256 维向量已自动就绪。',
      });
      return;
    }
    const candidates = filteredChunks.filter((c) => c.vectorMode !== 'gemini').slice(0, 24);
    if (candidates.length === 0) {
      setStatusNotice({
        type: 'success',
        text: '当前视图下的片段均已完成云端 Gemini 向量化。',
      });
      return;
    }

    setIsVectorizing(true);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/embeddings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          texts: candidates.map((c) => `${c.title}\n${c.keywords.join(' ')}\n${c.content}`),
        }),
      });
      const data = (await res.json()) as {
        embeddings?: number[][];
        dim?: number;
        error?: string;
      };
      if (!res.ok || !data.embeddings) {
        throw new Error(data.error || '云端向量化请求失败');
      }

      const vecMap = new Map<string, number[]>();
      candidates.forEach((c, idx) => {
        const emb = data.embeddings?.[idx];
        if (emb && emb.length > 0) {
          vecMap.set(c.id, emb);
        }
      });

      onUpdateChunks((prev) =>
        prev.map((chunk) => {
          const emb = vecMap.get(chunk.id);
          if (!emb) return chunk;
          return {
            ...chunk,
            cloudVector: emb,
            vectorDim: emb.length,
            vectorMode: 'gemini',
            updatedAt: new Date().toISOString(),
          };
        })
      );

      setStatusNotice({
        type: 'success',
        text: `已使用 gemini-embedding-2 为 ${vecMap.size} 条片段生成 ${data.dim ?? ''} 维云端语义向量。`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text: err instanceof Error ? err.message : '云端向量化失败。',
      });
    } finally {
      setIsVectorizing(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#F8FAFC] px-4 sm:px-6 lg:px-8 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Overview & Collection Controls */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              向量数据库自主管理
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              支持自主上传 JSON / JSONL 向量库或 Markdown / CSV / TXT 文档，离线自动切片编码并持久化至浏览器 IndexedDB。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowNewColForm((v) => !v)}
              className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
              新建向量库
            </button>
            <button
              type="button"
              onClick={() => setShowAddDocForm((v) => !v)}
              className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              手动录入
            </button>
            <button
              type="button"
              onClick={handleExportVectorDB}
              disabled={filteredChunks.length === 0}
              className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              导出 JSON
            </button>
          </div>
        </div>

        {/* Status feedback */}
        {statusNotice && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
              statusNotice.type === 'success'
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                : 'border-red-200 bg-red-50/70 text-red-900'
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              {statusNotice.type === 'success' && (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              )}
              {statusNotice.text}
            </span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="关闭通知"
              className="p-0.5 hover:opacity-75 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Create New Collection Form */}
        {showNewColForm && (
          <form
            onSubmit={handleCreateCollectionSubmit}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">新建向量知识库</h2>
              <button
                type="button"
                onClick={() => {
                  setShowNewColForm(false);
                  setColFormError('');
                }}
                aria-label="关闭新建表单"
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="new-col-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  向量库名称 *
                </label>
                <input
                  id="new-col-name"
                  type="text"
                  value={newColName}
                  onChange={(e) => {
                    setNewColName(e.target.value);
                    setColFormError('');
                  }}
                  placeholder="例如：产品研发技术规范库"
                  className="w-full min-h-[42px] sm:min-h-0 rounded-lg border border-slate-200 px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="new-col-desc"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  用途说明
                </label>
                <input
                  id="new-col-desc"
                  type="text"
                  value={newColDesc}
                  onChange={(e) => setNewColDesc(e.target.value)}
                  placeholder="简要描述收录的文档领域与适用问答场景"
                  className="w-full min-h-[42px] sm:min-h-0 rounded-lg border border-slate-200 px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            {colFormError && <p className="text-xs text-red-600">{colFormError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewColForm(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                确认创建
              </button>
            </div>
          </form>
        )}

        {/* Manual Document Entry Form */}
        {showAddDocForm && (
          <form
            onSubmit={handleAddDocumentSubmit}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                手动录入知识片段（写入当前选中向量库）
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowAddDocForm(false);
                  setDocFormError('');
                }}
                aria-label="关闭手动录入表单"
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="doc-title" className="block text-xs font-medium text-slate-700 mb-1">
                  标题 *
                </label>
                <input
                  id="doc-title"
                  type="text"
                  value={docTitle}
                  onChange={(e) => {
                    setDocTitle(e.target.value);
                    setDocFormError('');
                  }}
                  placeholder="例如：分布式缓存一致性方案"
                  className="w-full min-h-[42px] sm:min-h-0 rounded-lg border border-slate-200 px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="doc-source" className="block text-xs font-medium text-slate-700 mb-1">
                  来源文件名
                </label>
                <input
                  id="doc-source"
                  type="text"
                  value={docSource}
                  onChange={(e) => setDocSource(e.target.value)}
                  placeholder="例如：架构设计手册.md"
                  className="w-full min-h-[42px] sm:min-h-0 rounded-lg border border-slate-200 px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="doc-tags" className="block text-xs font-medium text-slate-700 mb-1">
                  关键词标签（逗号分隔）
                </label>
                <input
                  id="doc-tags"
                  type="text"
                  value={docTags}
                  onChange={(e) => setDocTags(e.target.value)}
                  placeholder="Redis, 缓存双写, 最终一致性"
                  className="w-full min-h-[42px] sm:min-h-0 rounded-lg border border-slate-200 px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label htmlFor="doc-content" className="block text-xs font-medium text-slate-700 mb-1">
                知识正文 *（超过 {config.chunkSize} 字将按配置自动重叠切分）
              </label>
              <textarea
                id="doc-content"
                rows={4}
                value={docContent}
                onChange={(e) => {
                  setDocContent(e.target.value);
                  setDocFormError('');
                }}
                placeholder="粘贴或输入要索引的知识文本..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            {docFormError && <p className="text-xs text-red-600">{docFormError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddDocForm(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                生成向量并写入
              </button>
            </div>
          </form>
        )}

        {/* Collection Switcher + Upload Dropzone Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Collections List */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 flex flex-col">
            <div className="flex items-center justify-between px-4 py-3">
              <h2 className="text-xs font-semibold text-slate-900">
                知识库集合 ({collections.length})
              </h2>
              <button
                type="button"
                onClick={() => setSelectedColId('all')}
                className={`text-xs font-medium cursor-pointer ${
                  effectiveColId === 'all'
                    ? 'text-blue-700 underline underline-offset-4'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                查看全部 ({chunks.length})
              </button>
            </div>
            <div className="divide-y divide-slate-100 flex-1">
              {collections.map((col) => {
                const count = chunks.filter((c) => c.collectionId === col.id).length;
                const isSelected = effectiveColId === col.id;
                return (
                  <div
                    key={col.id}
                    className={`flex items-start justify-between gap-3 px-4 py-3.5 transition-colors ${
                      isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedColId(col.id)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-sm font-medium truncate ${
                            isSelected ? 'text-blue-800' : 'text-slate-900'
                          }`}
                        >
                          {col.name}
                        </span>
                        <span className="font-mono tabular-nums text-xs text-slate-400 shrink-0">
                          {count} 条
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 line-clamp-1">
                        {col.description}
                      </p>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUseCollectionInChat(col.id)}
                        className="rounded px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100/70 whitespace-nowrap cursor-pointer"
                      >
                        用于问答
                      </button>
                      {collections.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteCollection(col.id)}
                          aria-label={`删除向量库 ${col.name}`}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Vector File Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleFiles(e.dataTransfer.files);
            }}
            className={`lg:col-span-7 rounded-xl border border-dashed p-6 flex flex-col justify-between transition-colors ${
              isDragging
                ? 'border-blue-600 bg-blue-50/50'
                : 'border-slate-300 bg-white'
            }`}
          >
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Upload className="w-4 h-4 text-blue-700" aria-hidden="true" />
                <span>上传自定义向量数据库或知识文档</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                拖拽文件至此或点击选择文件。支持导入带预计算 <code className="font-mono text-slate-800">embedding</code> 数组的{' '}
                <code className="font-mono text-slate-800">.json</code> /{' '}
                <code className="font-mono text-slate-800">.jsonl</code> 向量库文件，也支持直接上传{' '}
                <code className="font-mono text-slate-800">.md</code> /{' '}
                <code className="font-mono text-slate-800">.csv</code> /{' '}
                <code className="font-mono text-slate-800">.txt</code> 原始文档自动切片并构建 256 维本地向量。
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".json,.jsonl,.csv,.md,.txt"
                  aria-label="选择要上传的向量数据库文件"
                  onChange={(e) => void handleFiles(e.target.files)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  选择本地文件导入
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSampleTemplate}
                  className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
                  下载 JSON 向量模板
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleCloudVectorize()}
                disabled={isVectorizing || !isOnline || filteredChunks.length === 0}
                className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                {isVectorizing ? '云端向量化中...' : 'Gemini 云端向量增强'}
              </button>
            </div>
          </div>
        </div>

        {/* High-Density Indexed Chunk Table */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span className="text-sm font-semibold text-slate-900">已索引向量片段</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                共 {filteredChunks.length} 条
              </span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                云端向量 {cloudVectorCount} / 本地向量 {filteredChunks.length - cloudVectorCount}
              </span>
            </div>

            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="筛选标题、来源或关键词..."
                aria-label="筛选已索引向量片段"
                className="w-full min-h-[40px] sm:min-h-0 rounded-lg border border-slate-200 bg-slate-50 pl-9 sm:pl-8 pr-3 py-2 sm:py-1.5 text-base sm:text-xs text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {filteredChunks.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700">当前筛选条件下暂无向量片段</p>
              <p className="text-xs text-slate-500">
                可上传 JSON / Markdown / CSV 文件，或点击上方「手动录入」添加首条知识片段。
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Touch-Friendly Stacked Card List (Zero Horizontal Table Overflow on iPhone/Android) */}
              <div className="md:hidden divide-y divide-slate-100">
                {filteredChunks.map((chunk) => (
                  <div key={chunk.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setInspectedChunk(chunk)}
                        className="text-left text-sm font-semibold text-slate-900 hover:text-blue-700 leading-snug cursor-pointer"
                      >
                        {chunk.title}
                      </button>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                        {chunk.vectorDim}d · {chunk.vectorMode === 'gemini' ? 'Gemini' : '本地'}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-600 line-clamp-2">
                      {chunk.content}
                    </p>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-[11px] text-slate-500 truncate min-w-0">
                        {chunk.source}
                        {chunk.keywords.length > 0 ? ` · ${chunk.keywords.slice(0, 3).join(' / ')}` : ''}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => setInspectedChunk(chunk)}
                          className="min-h-[36px] px-1 text-xs font-medium text-blue-700 cursor-pointer"
                        >
                          详情
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteChunk(chunk.id)}
                          aria-label={`删除片段 ${chunk.title}`}
                          className="min-h-[36px] px-1 text-xs text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop High-Density Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                      <th className="py-2.5 pl-5 pr-3">片段标题与摘要</th>
                      <th className="py-2.5 px-3">联想关键词</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">来源</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">向量规格</th>
                      <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredChunks.map((chunk) => (
                      <tr key={chunk.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 pl-5 pr-3 max-w-[320px]">
                          <button
                            type="button"
                            onClick={() => setInspectedChunk(chunk)}
                            className="text-left font-medium text-slate-900 hover:text-blue-700 transition-colors cursor-pointer block truncate max-w-full"
                          >
                            {chunk.title}
                          </button>
                          <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                            {chunk.content}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-slate-600 max-w-[220px]">
                          <span className="truncate block">
                            {chunk.keywords.slice(0, 4).join(' · ') || '—'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-500 whitespace-nowrap max-w-[140px] truncate">
                          {chunk.source}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {chunk.vectorDim}d · {chunk.vectorMode === 'gemini' ? 'Gemini' : '本地'}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setInspectedChunk(chunk)}
                              className="text-blue-700 hover:underline font-medium cursor-pointer"
                            >
                              详情
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteChunk(chunk.id)}
                              aria-label={`删除片段 ${chunk.title}`}
                              className="text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              删除
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Chunk Detail Inspector (Bottom Sheet on Mobile, Centered Dialog on Desktop) */}
      {inspectedChunk && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-[2px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chunk-modal-title"
          onClick={() => setInspectedChunk(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white p-5 sm:p-6 pb-safe shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-slate-300 sm:hidden" aria-hidden="true" />
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h3 id="chunk-modal-title" className="text-base font-semibold text-slate-900">
                  {inspectedChunk.title}
                </h3>
                <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums break-all">
                  ID: {inspectedChunk.id} · 来源: {inspectedChunk.source} · {inspectedChunk.vectorDim} 维{' '}
                  {inspectedChunk.vectorMode === 'gemini' ? 'Gemini 向量' : '本地混合向量'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedChunk(null)}
                aria-label="关闭片段详情"
                className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-60 sm:max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">
              {inspectedChunk.content}
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-medium text-slate-700">关联检索关键词</p>
              <p className="text-slate-600">{inspectedChunk.keywords.join(' · ') || '无'}</p>
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-medium text-slate-700">向量分量预览（前 8 维）</p>
              <p className="font-mono text-[11px] text-slate-500 bg-slate-50 rounded-md border border-slate-200 px-3 py-2 overflow-x-auto">
                [
                {(inspectedChunk.cloudVector ?? inspectedChunk.localVector)
                  .slice(0, 8)
                  .map((v) => v.toFixed(4))
                  .join(', ')}
                , ...]
              </p>
            </div>

            <div className="flex justify-end pb-2 sm:pb-0">
              <button
                type="button"
                onClick={() => setInspectedChunk(null)}
                className="w-full sm:w-auto min-h-[44px] rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
