export type RAGModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-3.5-flash-lite'
  | 'local-extractive';

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export type ResponseStyle = 'academic' | 'concise' | 'tutorial';

export type VoiceLang = 'zh-CN' | 'en-US' | 'zh-TW';

export type WorkspaceView = 'chat' | 'config';

export type ConfigSectionTab = 'vectors' | 'models' | 'offline';

export interface ChatImageAttachment {
  id: string;
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  /** Base64 payload without the data:...;base64, prefix */
  base64: string;
  /** Full data URL for local preview & IndexedDB persistence */
  dataUrl: string;
  source: 'camera' | 'upload' | 'paste';
  width?: number;
  height?: number;
}

export interface VectorCollection {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface VectorChunk {
  id: string;
  collectionId: string;
  title: string;
  source: string;
  content: string;
  keywords: string[];
  localVector: number[];
  cloudVector?: number[];
  vectorDim: number;
  vectorMode: 'local' | 'gemini';
  updatedAt: string;
}

export interface RetrievalHit {
  chunk: VectorChunk;
  score: number;
  semanticScore: number;
  lexicalScore: number;
  matchedTerms: string[];
}

export interface AssociativeTag {
  label: string;
  source: 'vector' | 'ai';
  score: number;
  docCount: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  citations?: RetrievalHit[];
  modelUsed?: string;
  mode?: 'cloud' | 'offline';
  selectedTags?: string[];
  images?: ChatImageAttachment[];
  error?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface AppConfig {
  model: RAGModelId;
  thinkingLevel: ThinkingLevel;
  responseStyle: ResponseStyle;
  systemPrompt: string;
  streaming: boolean;
  liveAiExpansion: boolean;
  topK: number;
  minScore: number;
  semanticWeight: number;
  chunkSize: number;
  chunkOverlap: number;
  voiceLang: VoiceLang;
  offlineFallback: boolean;
}

export interface VectorExportBundle {
  version: '1.0';
  exportedAt: string;
  collection: VectorCollection;
  chunks: VectorChunk[];
}
