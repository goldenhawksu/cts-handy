import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  History,
  Plus,
  Settings,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AppConfig,
  ChatImageAttachment,
  ChatMessage,
  ChatSession,
  RetrievalHit,
  VectorChunk,
  VectorCollection,
  WorkspaceView,
} from './types/rag';
import { DEFAULT_CONFIG } from './lib/seedData';
import {
  loadWorkspaceState,
  resetWorkspaceToDefaults,
  saveActiveCollectionId,
  saveChunks,
  saveCollections,
  saveConfig,
  saveSessions,
} from './lib/storage';
import { synthesizeOfflineAnswer } from './lib/vectorEngine';
import { useOnlineStatus } from './hooks/usePWA';
import { ChatWorkspace } from './components/ChatWorkspace';
import { ConfigPage } from './components/ConfigPage';

const MODEL_DISPLAY_NAMES: Record<AppConfig['model'], string> = {
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
  'local-extractive': '本地离线引擎',
};

function createEmptySession(): ChatSession {
  const now = new Date().toISOString();
  return {
    id: `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: '新对话',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

function getViewFromHash(): WorkspaceView {
  return window.location.hash.startsWith('#/config') ? 'config' : 'chat';
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [hydrated, setHydrated] = useState(false);
  const [activeView, setActiveView] = useState<WorkspaceView>(() => getViewFromHash());
  const [historyOpen, setHistoryOpen] = useState(false);

  const [collections, setCollections] = useState<VectorCollection[]>([]);
  const [chunks, setChunks] = useState<VectorChunk[]>([]);
  const [activeCollectionId, setActiveCollectionId] = useState<string>('all');
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [isSending, setIsSending] = useState(false);

  const triggerUploadRef = useRef<(() => void) | null>(null);

  const navigateView = (next: WorkspaceView) => {
    setActiveView(next);
    const targetHash = next === 'config' ? '#/config' : '#/';
    if (window.location.hash !== targetHash) {
      window.history.pushState(null, '', targetHash);
    }
  };

  useEffect(() => {
    const handleHashChange = () => {
      setActiveView(getViewFromHash());
    };
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('popstate', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('popstate', handleHashChange);
    };
  }, []);

  useEffect(() => {
    void loadWorkspaceState().then((state) => {
      setCollections(state.collections);
      setChunks(state.chunks);
      setConfig(state.config);
      setActiveCollectionId(state.activeCollectionId);
      if (state.sessions.length > 0) {
        setSessions(state.sessions);
        setActiveSessionId(state.sessions[0].id);
      } else {
        const first = createEmptySession();
        setSessions([first]);
        setActiveSessionId(first.id);
      }
      setHydrated(true);
    });
  }, []);

  const activeSession = useMemo(() => {
    return sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? null;
  }, [sessions, activeSessionId]);

  const scopedChunks = useMemo(() => {
    if (activeCollectionId === 'all') return chunks;
    return chunks.filter((c) => c.collectionId === activeCollectionId);
  }, [chunks, activeCollectionId]);

  const activeCollectionName = useMemo(() => {
    if (activeCollectionId === 'all') return '全部向量库';
    return collections.find((c) => c.id === activeCollectionId)?.name ?? '全部向量库';
  }, [collections, activeCollectionId]);

  const updateSessionsState = (
    updater: (prev: ChatSession[]) => ChatSession[],
    persist = true
  ) => {
    setSessions((prev) => {
      const next = updater(prev);
      if (persist) {
        void saveSessions(next);
      }
      return next;
    });
  };

  const handleNewSession = () => {
    const fresh = createEmptySession();
    updateSessionsState((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setHistoryOpen(false);
    if (activeView !== 'chat') {
      navigateView('chat');
    }
  };

  const handleDeleteSession = (id: string) => {
    updateSessionsState((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const fallback = createEmptySession();
        setActiveSessionId(fallback.id);
        return [fallback];
      }
      if (activeSessionId === id) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleSelectCollection = (id: string) => {
    setActiveCollectionId(id);
    void saveActiveCollectionId(id);
  };

  const handleCreateCollection = (name: string, description: string): VectorCollection => {
    const now = new Date().toISOString();
    const created: VectorCollection = {
      id: `col-${Date.now().toString(36)}`,
      name,
      description,
      createdAt: now,
      updatedAt: now,
    };
    setCollections((prev) => {
      const next = [...prev, created];
      void saveCollections(next);
      return next;
    });
    return created;
  };

  const handleDeleteCollection = (id: string) => {
    setCollections((prev) => {
      const next = prev.filter((c) => c.id !== id);
      void saveCollections(next);
      return next;
    });
    setChunks((prev) => {
      const next = prev.filter((c) => c.collectionId !== id);
      void saveChunks(next);
      return next;
    });
    if (activeCollectionId === id) {
      handleSelectCollection('all');
    }
  };

  const handleAddChunks = (newChunks: VectorChunk[]) => {
    setChunks((prev) => {
      const next = [...newChunks, ...prev];
      void saveChunks(next);
      return next;
    });
  };

  const handleDeleteChunk = (chunkId: string) => {
    setChunks((prev) => {
      const next = prev.filter((c) => c.id !== chunkId);
      void saveChunks(next);
      return next;
    });
  };

  const handleUpdateChunks = (updater: (prev: VectorChunk[]) => VectorChunk[]) => {
    setChunks((prev) => {
      const next = updater(prev);
      void saveChunks(next);
      return next;
    });
  };

  const handleChangeConfig = (next: AppConfig) => {
    setConfig(next);
    void saveConfig(next);
  };

  const handleResetAllData = async () => {
    const fresh = await resetWorkspaceToDefaults();
    setCollections(fresh.collections);
    setChunks(fresh.chunks);
    setConfig(fresh.config);
    setActiveCollectionId(fresh.activeCollectionId);
    const first = createEmptySession();
    setSessions([first]);
    setActiveSessionId(first.id);
    void saveSessions([first]);
  };

  const handleSendQuestion = async (
    query: string,
    hits: RetrievalHit[],
    selectedTags: string[],
    images: ChatImageAttachment[] = [],
    forceOffline = false
  ) => {
    if (!activeSession) return;
    const sessionId = activeSession.id;
    const now = new Date().toISOString();
    const displayQuery =
      query.trim() ||
      (images.length > 0 ? `请分析附带的 ${images.length} 张现场图片` : '');

    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now().toString(36)}`,
      role: 'user',
      content: displayQuery,
      timestamp: now,
      selectedTags,
      images: images.length > 0 ? images : undefined,
    };

    const assistantMsgId = `msg-a-${Date.now().toString(36)}`;
    const useOffline =
      forceOffline || !isOnline || config.model === 'local-extractive';

    const assistantPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: now,
      citations: hits,
      modelUsed: useOffline ? '本地离线引擎' : MODEL_DISPLAY_NAMES[config.model],
      mode: useOffline ? 'offline' : 'cloud',
    };

    const priorHistory = activeSession.messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    updateSessionsState((prev) =>
      prev.map((sess) => {
        if (sess.id !== sessionId) return sess;
        const isFirst = sess.messages.length === 0;
        return {
          ...sess,
          title: isFirst ? displayQuery.slice(0, 22) : sess.title,
          updatedAt: now,
          messages: forceOffline
            ? [...sess.messages, assistantPlaceholder]
            : [...sess.messages, userMsg, assistantPlaceholder],
        };
      })
    );

    const patchAssistantMessage = (patch: Partial<ChatMessage>, persist = true) => {
      updateSessionsState(
        (prev) =>
          prev.map((sess) => {
            if (sess.id !== sessionId) return sess;
            return {
              ...sess,
              updatedAt: new Date().toISOString(),
              messages: sess.messages.map((m) =>
                m.id === assistantMsgId ? { ...m, ...patch } : m
              ),
            };
          }),
        persist
      );
    };

    if (useOffline) {
      const baseOffline = synthesizeOfflineAnswer(displayQuery, hits);
      const imageNote =
        images.length > 0
          ? `\n\n> 注：当前处于本地离线引擎，已妥善保存您附带的 ${images.length} 张现场图片；恢复联网后点击重试即可由云端多模态模型直接识别画面细节。`
          : '';
      patchAssistantMessage({
        content: `${baseOffline}${imageNote}`,
        mode: 'offline',
        modelUsed: '本地离线引擎',
      });
      return;
    }

    setIsSending(true);
    try {
      const payload = {
        query: query.trim(),
        images: images.map((img) => ({
          mimeType: img.mimeType,
          data: img.base64,
          name: img.name,
        })),
        contexts: hits.map((h, idx) => ({
          index: idx + 1,
          title: h.chunk.title,
          source: h.chunk.source,
          content: h.chunk.content,
          score: h.score,
        })),
        history: priorHistory,
        selectedTags,
        model: config.model,
        thinkingLevel: config.thinkingLevel,
        responseStyle: config.responseStyle,
        systemPrompt: config.systemPrompt,
        streaming: config.streaming,
      };

      const res = await fetch('/api/rag/answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `请求失败 (${res.status})`);
      }

      if (config.streaming && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawEvent of events) {
            const line = rawEvent.trim();
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            try {
              const evt = JSON.parse(jsonStr) as {
                type: string;
                text?: string;
                message?: string;
              };
              if (evt.type === 'delta' && evt.text) {
                accumulated += evt.text;
                patchAssistantMessage({ content: accumulated }, false);
              } else if (evt.type === 'error') {
                throw new Error(evt.message || '流式生成中断');
              }
            } catch (parseErr) {
              if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
                throw parseErr;
              }
            }
          }
        }

        if (!accumulated.trim()) {
          throw new Error('模型未返回有效文本内容，请重试。');
        }
        patchAssistantMessage({ content: accumulated }, true);
      } else {
        const data = (await res.json()) as { text?: string; error?: string };
        if (!data.text) {
          throw new Error(data.error || '模型未返回有效回答。');
        }
        patchAssistantMessage({ content: data.text });
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : '云端模型调用异常';
      if (!navigator.onLine && config.offlineFallback) {
        patchAssistantMessage({
          content: synthesizeOfflineAnswer(displayQuery, hits),
          mode: 'offline',
          modelUsed: '本地离线引擎（断网降级）',
        });
      } else {
        patchAssistantMessage({
          error: errMsg,
        });
      }
    } finally {
      setIsSending(false);
    }
  };

  if (!hydrated) {
    return (
      <div className="flex h-dvh items-center justify-center bg-[#F8FAFC] text-sm text-slate-500">
        正在加载本地向量工作台...
      </div>
    );
  }

  // Dedicated Standalone Configuration Page (#/config)
  if (activeView === 'config') {
    return (
      <ConfigPage
        collections={collections}
        chunks={chunks}
        config={config}
        isOnline={isOnline}
        onBackToChat={() => navigateView('chat')}
        onCreateCollection={handleCreateCollection}
        onDeleteCollection={handleDeleteCollection}
        onAddChunks={handleAddChunks}
        onDeleteChunk={handleDeleteChunk}
        onUpdateChunks={handleUpdateChunks}
        onUseCollectionInChat={(colId) => {
          handleSelectCollection(colId);
          navigateView('chat');
        }}
        onChangeConfig={handleChangeConfig}
        onResetAllData={handleResetAllData}
        triggerUploadRef={triggerUploadRef}
      />
    );
  }

  // Ultra-Clean Primary Field-Engineer Q&A Page
  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#F8FAFC] text-slate-900">
      {/* Minimal Single-Row Header */}
      <header className="pt-safe border-b border-slate-200 bg-white/95 backdrop-blur-md shrink-0 z-20">
        <div className="mx-auto flex h-12 sm:h-14 max-w-4xl items-center justify-between gap-2 px-3 sm:px-6">
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              aria-label="历史会话"
              title="历史会话"
              className="flex min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px] -ml-1.5 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 active:scale-95 transition-all cursor-pointer shrink-0"
            >
              <History className="w-5 h-5 sm:w-4 sm:h-4" aria-hidden="true" />
            </button>

            <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              灵枢<span className="hidden sm:inline"> RAG</span>
            </span>

            {/* Inline Vector Library Scope Picker */}
            <select
              aria-label="选择检索向量库"
              value={activeCollectionId}
              onChange={(e) => handleSelectCollection(e.target.value)}
              className="min-h-[36px] sm:min-h-0 min-w-0 flex-1 max-w-[136px] sm:max-w-[200px] rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-base sm:text-xs font-medium text-slate-700 focus:border-blue-600 focus:bg-white focus:outline-none truncate cursor-pointer"
            >
              <option value="all">全部向量库</option>
              {collections.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleNewSession}
              aria-label="新建对话"
              title="新建对话"
              className="inline-flex min-h-[38px] min-w-[38px] sm:min-h-[36px] sm:min-w-0 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 sm:px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">新对话</span>
            </button>

            <button
              type="button"
              onClick={() => navigateView('config')}
              aria-label="打开独立配置中心"
              className="inline-flex min-h-[38px] sm:min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              <span>配置</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Q&A Surface */}
      <main className="flex flex-1 flex-col min-h-0 overflow-hidden">
        <ChatWorkspace
          activeCollectionName={activeCollectionName}
          scopedChunks={scopedChunks}
          messages={activeSession?.messages ?? []}
          config={config}
          isOnline={isOnline}
          isSending={isSending}
          onSendQuestion={handleSendQuestion}
        />
      </main>

      {/* On-Demand Session History Drawer */}
      {historyOpen && (
        <>
          <div
            className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setHistoryOpen(false)}
            aria-hidden="true"
          />
          <aside
            aria-label="历史会话记录"
            className="fixed inset-y-0 left-0 z-40 flex w-[280px] sm:w-[300px] flex-col border-r border-slate-200 bg-white pt-safe pb-safe shadow-2xl"
          >
            <div className="flex h-12 sm:h-14 items-center justify-between border-b border-slate-200 px-4 shrink-0">
              <span className="text-sm font-semibold text-slate-900">历史会话</span>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="关闭历史会话"
                className="flex min-h-[40px] min-w-[40px] -mr-2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-slate-100">
              <button
                type="button"
                onClick={handleNewSession}
                className="flex w-full min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 active:scale-[0.98] transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>新建现场问答</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {sessions.map((sess) => {
                const isCurrent = sess.id === activeSession?.id;
                return (
                  <div
                    key={sess.id}
                    className={`group flex min-h-[42px] items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                      isCurrent
                        ? 'bg-slate-100 text-slate-900 font-medium'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSessionId(sess.id);
                        setHistoryOpen(false);
                      }}
                      className="flex-1 truncate text-left py-0.5 cursor-pointer"
                    >
                      {sess.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSession(sess.id)}
                      aria-label={`删除会话 ${sess.title}`}
                      className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-slate-200 p-3 bg-slate-50/70">
              <button
                type="button"
                onClick={() => {
                  setHistoryOpen(false);
                  navigateView('config');
                }}
                className="flex w-full min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                <span>前往独立配置中心</span>
              </button>
            </div>
          </aside>
        </>
      )}

      {/* Non-intrusive Offline Banner */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-4 left-3 right-3 sm:right-auto sm:left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">当前离线 — 自动使用本地向量库检索</span>
        </div>
      )}
    </div>
  );
}
