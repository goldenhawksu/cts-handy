import type { AppConfig, VectorChunk, VectorCollection } from '../types/rag';
import { createVectorChunk } from './vectorEngine';

export const DEFAULT_CONFIG: AppConfig = {
  model: 'gemini-4-hydrogen',
  thinkingLevel: 'low',
  responseStyle: 'concise',
  systemPrompt:
    '你是「灵枢 RAG」专业知识库问答助手。请严格依据检索到的向量知识片段回答用户问题，使用清晰的中文结构化表达，并在引用事实时使用 [1]、[2] 标注对应片段编号。若知识库未覆盖部分内容，请明确指出。',
  streaming: true,
  liveAiExpansion: true,
  topK: 4,
  minScore: 0.14,
  semanticWeight: 0.55,
  chunkSize: 480,
  chunkOverlap: 80,
  voiceLang: 'zh-CN',
  offlineFallback: true,
};

export const SEED_COLLECTIONS: VectorCollection[] = [
  {
    id: 'col-rag-arch',
    name: 'RAG 架构与向量检索手册',
    description: '涵盖 HNSW 索引、混合检索、文档分块策略、重排与幻觉抑制等核心工程实践。',
    createdAt: '2026-09-10T08:00:00.000Z',
    updatedAt: '2026-12-01T10:30:00.000Z',
  },
  {
    id: 'col-pwa-voice',
    name: 'PWA 离线工程与语音交互指南',
    description: '涵盖 Service Worker 缓存策略、IndexedDB 本地向量库、Web Speech 语音输入与跨端安装规范。',
    createdAt: '2026-10-02T09:15:00.000Z',
    updatedAt: '2026-12-08T14:20:00.000Z',
  },
];

interface SeedDoc {
  id: string;
  collectionId: string;
  title: string;
  source: string;
  keywords: string[];
  content: string;
}

const SEED_DOCS: SeedDoc[] = [
  {
    id: 'seed-rag-01',
    collectionId: 'col-rag-arch',
    title: 'RAG 检索增强生成核心流程',
    source: 'RAG架构白皮书.md',
    keywords: ['RAG 流程', '向量检索', '上下文注入', '知识库问答', '幻觉抑制'],
    content:
      '检索增强生成（RAG, Retrieval-Augmented Generation）分为离线索引与在线问答两个阶段。离线阶段将原始文档清洗、切片并转换为高维向量写入向量数据库；在线阶段将用户提问同步向量化，通过相似度检索召回 Top-K 最相关片段，再将片段作为上下文注入大语言模型提示词中，显著降低模型幻觉并实现可追溯的引用回答。',
  },
  {
    id: 'seed-rag-02',
    collectionId: 'col-rag-arch',
    title: 'HNSW 与 IVF 向量索引算法对比',
    source: '向量索引性能评测.md',
    keywords: ['HNSW 索引', 'IVF 倒排索引', '近似最近邻', '召回率', '检索延迟'],
    content:
      '向量数据库常用的近似最近邻（ANN）索引包括 HNSW（分层可导航小世界图）与 IVF（倒排文件索引）。HNSW 通过多层图结构在毫秒级实现 95% 以上的高召回率，适合中小规模及低延迟在线问答，但内存占用较高；IVF-PQ 通过聚类分区与乘积量化压缩内存，更适合亿级向量检索场景。',
  },
  {
    id: 'seed-rag-03',
    collectionId: 'col-rag-arch',
    title: '混合检索（向量语义 + BM25 关键词）',
    source: '混合检索实践.md',
    keywords: ['混合检索', 'BM25', '余弦相似度', '倒数排名融合', '语义检索'],
    content:
      '纯向量语义检索擅长理解同义表达和模糊意图，但在专有名词、错误码、型号编号等精确词匹配上容易漏召回。生产级 RAG 系统通常采用混合检索（Hybrid Search），将向量余弦相似度与 BM25 词法匹配按权重或 RRF（倒数排名融合）合并，兼顾语义泛化能力与精准关键词命中。',
  },
  {
    id: 'seed-rag-04',
    collectionId: 'col-rag-arch',
    title: '文档分块策略与重叠窗口设置',
    source: '文档切片规范.md',
    keywords: ['文档分块', 'Chunk Size', '重叠窗口', '语义边界', 'Markdown 标题'],
    content:
      '合理的文档分块（Chunking）直接决定检索精度。推荐优先按 Markdown 标题层级与自然段落切分，单个片段长度控制在 300 至 600 字之间，并保留 10%–20% 的重叠窗口（Overlap），防止关键主语或结论在切分边界被截断。过大的切片会稀释向量语义焦点，过小的切片则缺少完整上下文。',
  },
  {
    id: 'seed-rag-05',
    collectionId: 'col-rag-arch',
    title: '查询改写与实时联想关键词扩展',
    source: '查询理解优化.md',
    keywords: ['查询改写', '联想关键词', '意图解析', '多路召回', '交互式检索'],
    content:
      '用户输入的问题往往简短或存在口语化歧义。通过在用户输入或语音转写的同时进行实时查询解析，结合向量库高频实体提取联想关键词标签，用户点选标签即可快速明确检索范围、补充专业术语并触发二次精准召回，显著提升首轮回答的命中率。',
  },
  {
    id: 'seed-rag-06',
    collectionId: 'col-rag-arch',
    title: 'Embedding 向量模型与余弦相似度度量',
    source: 'Embedding选型指南.md',
    keywords: ['Embedding 模型', '余弦相似度', '向量维度', 'L2 归一化', '语义空间'],
    content:
      '文本嵌入（Embedding）将语义相近的句子映射到高维向量空间中相邻的位置。对向量进行 L2 归一化后，余弦相似度等价于向量点积运算，计算效率极高。主流云端模型如 gemini-embedding-2 支持多语言与多模态表征，而客户端轻量哈希向量则可在无网络环境下保障即时本地检索。',
  },
  {
    id: 'seed-rag-07',
    collectionId: 'col-rag-arch',
    title: '重排（Rerank）与上下文窗口压缩',
    source: 'RAG精排指南.md',
    keywords: ['Rerank 重排', 'Top-K 召回', '相似度阈值', '上下文压缩', '精排模型'],
    content:
      '在粗排召回 10 至 20 条候选片段后，可以通过交叉编码器重排或设定合理的相似度阈值（Min Score）剔除噪声片段，仅保留 Top-3 至 Top-5 高置信度证据输入给大模型，既能节省 Token 成本，又能避免无关片段干扰生成质量。',
  },
  {
    id: 'seed-rag-08',
    collectionId: 'col-rag-arch',
    title: '引用溯源与降低大模型幻觉的提示词工程',
    source: '可信问答规范.md',
    keywords: ['引用溯源', '提示词工程', '拒答机制', '证据对齐', '系统提示词'],
    content:
      '为了确保 RAG 回答可验证，应在系统提示词中要求模型仅基于提供的参考片段作答，为每条核心论断附加 [1]、[2] 编号来源，并在检索结果不足时明确提示知识库未覆盖，而非自行编造数据。前端应配合展示可展开的原文片段与相关度得分。',
  },
  {
    id: 'seed-pwa-01',
    collectionId: 'col-pwa-voice',
    title: 'PWA Service Worker 离线缓存架构',
    source: 'PWA离线工程指南.md',
    keywords: ['PWA', 'Service Worker', 'Workbox', '离线缓存', '预缓存'],
    content:
      '渐进式 Web 应用（PWA）通过 Service Worker 拦截网络请求并管理本地缓存。借助 vite-plugin-pwa 与 Workbox，可将应用外壳（HTML/JS/CSS/图标）预缓存至浏览器 Cache Storage，并对字体与静态资源采用 CacheFirst 策略，确保用户在断网或弱网环境下依然能秒开完整工作台。',
  },
  {
    id: 'seed-pwa-02',
    collectionId: 'col-pwa-voice',
    title: 'IndexedDB 本地向量数据库持久化方案',
    source: '浏览器本地存储.md',
    keywords: ['IndexedDB', '本地向量库', '离线持久化', 'JSON 导入导出', '容量管理'],
    content:
      '相比容量受限于 5MB 且同步阻塞主线程的 localStorage，IndexedDB 支持异步读写数百 MB 的结构化数据，非常适合在浏览器中持久化存储用户上传的向量数据库、分块文本与多轮会话记录。结合 JSON/JSONL 导入导出功能，用户可在不同设备间自由迁移自定义向量知识库。',
  },
  {
    id: 'seed-pwa-03',
    collectionId: 'col-pwa-voice',
    title: 'Web Speech API 实时语音输入与流式识别',
    source: '语音交互规范.md',
    keywords: ['语音输入', 'Web Speech API', '实时转写', '麦克风权限', '多语言识别'],
    content:
      '浏览器内置的 Web Speech API（SpeechRecognition / webkitSpeechRecognition）支持开启 interimResults 实时返回识别中的中间文本。将实时语音转写结果直接同步到输入框并联动本地向量检索，可在说话过程中动态刷新下方的联想关键词标签，实现低延迟的声控知识库查询体验。',
  },
  {
    id: 'seed-pwa-04',
    collectionId: 'col-pwa-voice',
    title: 'PWA 离线降级与混合云端推理策略',
    source: '离线容灾设计.md',
    keywords: ['离线降级', '网络监测', '本地检索合成', '无网可用', '在线状态'],
    content:
      '完善的离线 RAG 应用应监听浏览器的 online 与 offline 事件。当网络畅通时，优先使用云端 Gemini 模型结合检索片段进行深度总结；当检测到离线状态或用户手动切换至本地引擎时，自动无缝降级至浏览器端 256 维向量检索与本地证据合成引擎，保障核心问答与检索流程永不中断。',
  },
  {
    id: 'seed-pwa-05',
    collectionId: 'col-pwa-voice',
    title: 'Web App Manifest 与跨平台安装规范',
    source: 'PWA安装标准.md',
    keywords: ['Manifest', '应用安装', 'Standalone 模式', 'Maskable 图标', 'iOS 添加主屏幕'],
    content:
      '要让 PWA 在 Chromium 桌面端、Android 与 iOS Safari 上均可安装，Web App Manifest 需包含 id、start_url、scope、display: standalone 以及 192px/512px 与带安全边距的 maskable PNG 图标；同时在应用内监听 beforeinstallprompt 事件提供显式安装按钮，并为 iOS Safari 提供添加到主屏幕引导。',
  },
];

export function buildSeedChunks(): VectorChunk[] {
  return SEED_DOCS.map((doc) =>
    createVectorChunk({
      id: doc.id,
      collectionId: doc.collectionId,
      title: doc.title,
      source: doc.source,
      content: doc.content,
      keywords: doc.keywords,
    })
  );
}
