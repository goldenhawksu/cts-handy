import React, { useState } from 'react';
import {
  ArrowLeft,
  Database,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  AppConfig,
  ConfigSectionTab,
  VectorChunk,
  VectorCollection,
} from '../types/rag';
import { DEFAULT_CONFIG } from '../lib/seedData';
import { VectorDatabaseManager } from './VectorDatabaseManager';
import { ModelSettingsView } from './ModelSettingsView';
import { PWAInstallButton } from './PWAInstallButton';

interface ConfigPageProps {
  collections: VectorCollection[];
  chunks: VectorChunk[];
  config: AppConfig;
  isOnline: boolean;
  onBackToChat: () => void;
  onCreateCollection: (name: string, description: string) => VectorCollection;
  onDeleteCollection: (id: string) => void;
  onAddChunks: (newChunks: VectorChunk[]) => void;
  onDeleteChunk: (chunkId: string) => void;
  onUpdateChunks: (updater: (prev: VectorChunk[]) => VectorChunk[]) => void;
  onUseCollectionInChat: (collectionId: string) => void;
  onChangeConfig: (next: AppConfig) => void;
  onResetAllData: () => Promise<void>;
  triggerUploadRef: React.MutableRefObject<(() => void) | null>;
}

export const ConfigPage: React.FC<ConfigPageProps> = ({
  collections,
  chunks,
  config,
  isOnline,
  onBackToChat,
  onCreateCollection,
  onDeleteCollection,
  onAddChunks,
  onDeleteChunk,
  onUpdateChunks,
  onUseCollectionInChat,
  onChangeConfig,
  onResetAllData,
  triggerUploadRef,
}) => {
  const [activeTab, setActiveTab] = useState<ConfigSectionTab>('vectors');

  return (
    <div className="flex h-dvh w-full flex-col bg-[#F8FAFC] text-slate-900">
      {/* Standalone Configuration Page Header */}
      <header className="pt-safe border-b border-slate-200 bg-white/95 backdrop-blur-md shrink-0 z-20">
        <div className="mx-auto flex h-12 sm:h-14 max-w-6xl items-center justify-between gap-3 px-3 sm:px-6">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToChat}
              className="inline-flex min-h-[40px] sm:min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
              <span>返回问答</span>
            </button>
            <h1 className="text-sm sm:text-base font-semibold tracking-tight text-slate-900 truncate">
              配置中心
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeTab === 'vectors' && (
              <button
                type="button"
                onClick={() => triggerUploadRef.current?.()}
                className="inline-flex min-h-[38px] sm:min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 sm:px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>上传向量库</span>
              </button>
            )}
            {activeTab === 'models' && (
              <button
                type="button"
                onClick={() => onChangeConfig(DEFAULT_CONFIG)}
                className="inline-flex min-h-[38px] sm:min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>恢复默认</span>
              </button>
            )}
          </div>
        </div>

        {/* Clean Section Switcher Tabs */}
        <div className="mx-auto max-w-6xl px-3 sm:px-6">
          <nav
            aria-label="配置中心分区"
            className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar -mb-px"
          >
            <button
              type="button"
              onClick={() => setActiveTab('vectors')}
              aria-current={activeTab === 'vectors' ? 'page' : undefined}
              className={`inline-flex min-h-[42px] items-center gap-1.5 border-b-2 px-3 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'vectors'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <Database className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>向量数据库 ({chunks.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('models')}
              aria-current={activeTab === 'models' ? 'page' : undefined}
              className={`inline-flex min-h-[42px] items-center gap-1.5 border-b-2 px-3 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'models'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>AI 模型与检索</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('offline')}
              aria-current={activeTab === 'offline' ? 'page' : undefined}
              className={`inline-flex min-h-[42px] items-center gap-1.5 border-b-2 px-3 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'offline'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>离线 PWA</span>
            </button>
          </nav>
        </div>
      </header>

      {/* Active Configuration Section */}
      <main className="flex flex-1 flex-col min-h-0 overflow-hidden pb-safe">
        {activeTab === 'vectors' && (
          <VectorDatabaseManager
            collections={collections}
            chunks={chunks}
            config={config}
            isOnline={isOnline}
            onCreateCollection={onCreateCollection}
            onDeleteCollection={onDeleteCollection}
            onAddChunks={onAddChunks}
            onDeleteChunk={onDeleteChunk}
            onUpdateChunks={onUpdateChunks}
            onUseCollectionInChat={onUseCollectionInChat}
            triggerUploadRef={triggerUploadRef}
          />
        )}

        {activeTab === 'models' && (
          <ModelSettingsView
            config={config}
            isOnline={isOnline}
            totalChunks={chunks.length}
            totalCollections={collections.length}
            onChangeConfig={onChangeConfig}
            onResetAllData={onResetAllData}
          />
        )}

        {activeTab === 'offline' && (
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
            <div className="mx-auto max-w-2xl space-y-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">离线 PWA 与现场设备支持</h2>
                <p className="mt-1 text-sm text-slate-600">
                  安装至手机主屏幕或桌面后，可在无网厂区/机房环境下继续检索本地向量库并查看历史记录。
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {isOnline ? (
                      <Wifi className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                    ) : (
                      <WifiOff className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                    )}
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        {isOnline ? '网络已连接（云端多模态 + 本地混合检索）' : '离线模式（PWA 本地向量检索）'}
                      </p>
                      <p className="text-xs text-slate-500">
                        本地 IndexedDB 已缓存 {collections.length} 个向量库、共 {chunks.length} 条知识片段
                      </p>
                    </div>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-4">
                  <PWAInstallButton />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  <span>现场输入能力说明</span>
                </div>
                <ul className="space-y-2 text-xs leading-relaxed text-slate-600 list-disc pl-4">
                  <li>
                    <strong>摄像头拍照</strong>：默认优先调用后置摄像头，自动压缩高像素现场照片以便弱网快速发送；若系统限制实时预览，可一键回退至手机原生相机。
                  </li>
                  <li>
                    <strong>语音输入</strong>：使用浏览器实时语音转写，说话过程中同步触发本地向量检索与关键词联想。
                  </li>
                  <li>
                    <strong>图片上传与粘贴</strong>：支持从相册多选（最多 4 张）、拖拽上传或直接粘贴剪贴板截图。
                  </li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
