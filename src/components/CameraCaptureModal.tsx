import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';
import type { ChatImageAttachment } from '../types/rag';
import {
  captureVideoFrameToAttachment,
  compressImageFileToAttachment,
} from '../lib/imageUtils';

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (attachment: ChatImageAttachment) => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  onClose,
  onCapture,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isStarting, setIsStarting] = useState(false);
  const [streamReady, setStreamReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captured, setCaptured] = useState<ChatImageAttachment | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamReady(false);
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setCameraError(null);
      setIsStarting(true);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setIsStarting(false);
        setCameraError('当前浏览器不支持实时摄像头预览，可使用下方「系统相机」直接拍照上传。');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch {
          // Fallback to any available video device if facingMode constraint fails
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
          setStreamReady(true);
        }
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError('未获得摄像头权限，请在浏览器地址栏允许访问摄像头，或使用系统相机拍照。');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('未检测到可用摄像头设备，可使用下方按钮调用系统相机或从相册选图。');
        } else {
          setCameraError('无法开启实时摄像头，请重试或改用系统相机拍照。');
        }
      } finally {
        setIsStarting(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      setCaptured(null);
      setCameraError(null);
      return;
    }
    if (!captured) {
      void startCamera(facingMode);
    }
    return () => {
      stopStream();
    };
  }, [open, facingMode, captured, startCamera, stopStream]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleShutter = () => {
    if (!videoRef.current) return;
    try {
      const attachment = captureVideoFrameToAttachment(videoRef.current);
      stopStream();
      setCaptured(attachment);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : '拍照失败，请重试');
    }
  };

  const handleConfirm = () => {
    if (!captured) return;
    onCapture(captured);
    setCaptured(null);
    onClose();
  };

  const handleNativeFallbackFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const attachment = await compressImageFileToAttachment(file, {
        name: file.name,
        source: 'camera',
      });
      onCapture(attachment);
      onClose();
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : '图片读取失败');
    } finally {
      if (nativeCameraInputRef.current) {
        nativeCameraInputRef.current.value = '';
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="现场摄像头拍照"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 sm:p-6"
    >
      <div className="relative flex h-dvh w-full flex-col bg-slate-950 text-white sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl sm:overflow-hidden sm:rounded-2xl sm:border sm:border-slate-800 sm:shadow-2xl">
        {/* Hidden native camera fallback input for mobile iOS/Android */}
        <input
          ref={nativeCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="调用系统相机拍照"
          onChange={(e) => void handleNativeFallbackFile(e.target.files)}
          className="hidden"
        />

        {/* Top Bar */}
        <div className="pt-safe flex items-center justify-between border-b border-white/10 px-4 py-3 shrink-0">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-blue-400" aria-hidden="true" />
            <span className="text-sm font-semibold">
              {captured ? '确认现场照片' : '摄像头拍照输入'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {!captured && !cameraError && (
              <button
                type="button"
                onClick={() =>
                  setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }
                aria-label="切换前后摄像头"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 active:scale-95 transition-all cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{facingMode === 'environment' ? '后置' : '前置'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭摄像头"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Viewfinder / Preview Stage */}
        <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black min-h-[300px] sm:aspect-[4/3]">
          {captured ? (
            <img
              src={captured.dataUrl}
              alt="现场拍摄预览"
              className="max-h-full max-w-full object-contain"
            />
          ) : cameraError ? (
            <div className="max-w-sm px-6 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-slate-300">
                <Camera className="w-6 h-6" aria-hidden="true" />
              </div>
              <p className="text-sm leading-relaxed text-slate-200">{cameraError}</p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void startCamera(facingMode)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  重试开启
                </button>
                <button
                  type="button"
                  onClick={() => nativeCameraInputRef.current?.click()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  调用系统相机 / 选图
                </button>
              </div>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                autoPlay
                muted
                className="h-full w-full object-cover"
              />
              {/* Subtle corner framing reticle for field equipment / nameplate alignment */}
              <div
                className="pointer-events-none absolute inset-8 sm:inset-12 border border-white/20 rounded-xl"
                aria-hidden="true"
              >
                <span className="absolute -top-px -left-px h-5 w-5 border-t-2 border-l-2 border-blue-400 rounded-tl-xl" />
                <span className="absolute -top-px -right-px h-5 w-5 border-t-2 border-r-2 border-blue-400 rounded-tr-xl" />
                <span className="absolute -bottom-px -left-px h-5 w-5 border-b-2 border-l-2 border-blue-400 rounded-bl-xl" />
                <span className="absolute -bottom-px -right-px h-5 w-5 border-b-2 border-r-2 border-blue-400 rounded-br-xl" />
              </div>
              {isStarting && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-slate-200">
                  正在开启摄像头...
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom Controls */}
        <div className="pb-safe flex items-center justify-center gap-4 border-t border-white/10 bg-slate-950 px-5 py-4 shrink-0">
          {captured ? (
            <div className="flex w-full max-w-sm items-center gap-3">
              <button
                type="button"
                onClick={() => setCaptured(null)}
                className="flex-1 inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/20 active:scale-[0.98] transition-all cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                重拍
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="flex-1 inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 active:scale-[0.98] transition-all cursor-pointer"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                使用照片
              </button>
            </div>
          ) : (
            <div className="flex w-full items-center justify-between max-w-sm">
              <button
                type="button"
                onClick={() => nativeCameraInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>系统相机</span>
              </button>

              <button
                type="button"
                onClick={handleShutter}
                disabled={!streamReady || Boolean(cameraError)}
                aria-label="拍摄现场照片"
                className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-white/20 p-1 hover:bg-white/30 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                <span className="h-full w-full rounded-full bg-white" />
              </button>

              <div className="w-[84px] text-right text-[11px] text-slate-400 whitespace-nowrap">
                对准目标
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
