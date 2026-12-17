import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceLang } from '../types/rag';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface UseSpeechInputOptions {
  lang: VoiceLang;
  onTranscriptUpdate: (fullText: string, interimText: string) => void;
  getBaseText: () => string;
}

export function useSpeechInput({
  lang,
  onTranscriptUpdate,
  getBaseText,
}: UseSpeechInputOptions) {
  const [isSupported] = useState(() => Boolean(getSpeechRecognitionCtor()));
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextRef = useRef('');
  const finalizedRef = useRef('');
  const callbacksRef = useRef({ onTranscriptUpdate, getBaseText });
  callbacksRef.current = { onTranscriptUpdate, getBaseText };

  useEffect(() => {
    if (!isListening) {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isListening]);

  const stop = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop race conditions
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimText('');
  }, []);

  const start = useCallback(() => {
    setError(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('当前浏览器暂不支持 Web Speech 语音识别，建议使用 Chrome 或 Edge 浏览器。');
      return;
    }

    stop();

    try {
      const recognition = new Ctor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = lang;

      baseTextRef.current = callbacksRef.current.getBaseText().trim();
      finalizedRef.current = '';

      recognition.onstart = () => {
        setIsListening(true);
        setError(null);
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let interim = '';
        let newlyFinal = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript ?? '';
          if (res.isFinal) {
            newlyFinal += text;
          } else {
            interim += text;
          }
        }

        if (newlyFinal) {
          finalizedRef.current += newlyFinal;
        }

        const prefix = baseTextRef.current ? `${baseTextRef.current} ` : '';
        const combined = `${prefix}${finalizedRef.current}${interim}`.trim();
        setInterimText(interim);
        callbacksRef.current.onTranscriptUpdate(combined, interim);
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setError('麦克风权限被拒绝，请在浏览器地址栏允许麦克风访问后重试。');
        } else if (event.error === 'no-speech') {
          setError('未检测到语音输入，请靠近麦克风重新说话。');
        } else if (event.error === 'network') {
          setError('浏览器语音识别服务需要网络连接，当前离线状态下请使用键盘输入。');
        } else if (event.error !== 'aborted') {
          setError(`语音识别异常（${event.error}），请重试。`);
        }
        setIsListening(false);
        setInterimText('');
      };

      recognition.onend = () => {
        setIsListening(false);
        setInterimText('');
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setError('无法启动麦克风语音识别，请检查设备与浏览器权限。');
      setIsListening(false);
    }
  }, [lang, stop]);

  const toggle = useCallback(() => {
    if (isListening) {
      stop();
    } else {
      start();
    }
  }, [isListening, start, stop]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    interimText,
    elapsedSeconds,
    error,
    clearError: () => setError(null),
    start,
    stop,
    toggle,
  };
}
