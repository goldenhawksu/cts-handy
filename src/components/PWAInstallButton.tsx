import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWA';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, offlineReady, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Automatically suppress when already running in standalone PWA mode
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 hover:border-slate-300 active:scale-[0.98] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0 cursor-pointer ${
          compact
            ? 'min-h-[40px] px-3.5 py-2 text-xs font-medium'
            : 'w-full min-h-[44px] px-3.5 py-2.5 text-xs font-medium'
        }`}
        aria-label={isInstallable ? '安装 PWA 离线应用' : '查看 PWA 安装与离线说明'}
      >
        <Download className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
        <span>{isInstallable ? '安装离线应用' : '安装 PWA 应用'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-[2px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white p-5 sm:p-6 pb-safe shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 sm:hidden" aria-hidden="true" />
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3
                  id="pwa-guide-title"
                  className="text-base font-semibold text-slate-900"
                >
                  安装「灵枢 RAG」离线应用
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  支持 Service Worker 静态预缓存与 IndexedDB 本地向量库离线检索
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="关闭安装引导"
                className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm text-slate-700">
              {isIOS ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                  <div className="flex items-center gap-2 font-medium text-slate-900">
                    <Smartphone className="w-4 h-4 text-blue-700" />
                    <span>iPhone / iPad Safari 安装步骤</span>
                  </div>
                  <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-600 leading-relaxed">
                    <li>点击 Safari 底部工具栏中的<strong>分享</strong>按钮。</li>
                    <li>向上滑动菜单并选择<strong>「添加到主屏幕」</strong>。</li>
                    <li>确认名称「灵枢RAG」并点击右上角<strong>添加</strong>。</li>
                  </ol>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                  <div className="flex items-center gap-2 font-medium text-slate-900">
                    <Download className="w-4 h-4 text-blue-700" />
                    <span>Android / 桌面端 Chrome 安装步骤</span>
                  </div>
                  <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-600 leading-relaxed">
                    <li>在独立浏览器标签页打开本应用地址（预览内嵌窗口可能拦截原生安装弹窗）。</li>
                    <li>点击浏览器菜单中的<strong>「安装应用」</strong>或<strong>「添加到主屏幕」</strong>。</li>
                    <li>安装后即可全屏独立运行，断网时自动启用本地向量检索与离线回答。</li>
                  </ol>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                <span className="flex items-center gap-1.5">
                  <WifiOff className="w-3.5 h-3.5 text-slate-500" />
                  离线缓存状态
                </span>
                <span className="font-mono font-medium text-slate-900">
                  {offlineReady ? 'Service Worker 已就绪' : '按需注册中'}
                </span>
              </div>
            </div>

            <div className="mt-5 pb-2 sm:pb-0 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full sm:w-auto min-h-[44px] rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-medium text-white hover:bg-slate-800 active:scale-[0.98] transition-all cursor-pointer"
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
