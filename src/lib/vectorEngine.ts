import type {
  AssociativeTag,
  RetrievalHit,
  VectorChunk,
} from '../types/rag';

export const LOCAL_VECTOR_DIM = 256;

const CJK_STOPWORDS = new Set([
  '的',
  '了',
  '在',
  '是',
  '我',
  '有',
  '和',
  '就',
  '不',
  '人',
  '都',
  '一',
  '一个',
  '上',
  '也',
  '很',
  '到',
  '说',
  '要',
  '去',
  '你',
  '会',
  '着',
  '没有',
  '看',
  '好',
  '自己',
  '这',
  '那',
  '中',
  '为',
  '以',
  '及',
  '与',
  '或',
  '对',
  '从',
  '如何',
  '什么',
  '怎么',
  '为什么',
  '可以',
  '通过',
  '进行',
  '使用',
  '以及',
  '并且',
  '或者',
  '其中',
  '如果',
  '需要',
  '支持',
  '提供',
  '包括',
  '基于',
  '用于',
]);

const EN_STOPWORDS = new Set([
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'to',
  'of',
  'and',
  'a',
  'in',
  'that',
  'have',
  'it',
  'for',
  'not',
  'on',
  'with',
  'as',
  'you',
  'do',
  'at',
  'this',
  'but',
  'by',
  'from',
  'or',
  'an',
  'how',
  'what',
  'why',
  'when',
  'can',
  'will',
]);

const CJK_REGEX = /[\u4e00-\u9fff]+/g;
const LATIN_REGEX = /[a-z0-9][a-z0-9_\-.+#]*/gi;

/**
 * Bilingual tokenizer producing normalized Latin words + CJK unigrams & bigrams
 * so both Chinese and English queries match accurately offline without external dictionaries.
 */
export function tokenizeBilingual(text: string): string[] {
  const normalized = text.toLowerCase().trim();
  if (!normalized) return [];

  const tokens: string[] = [];

  const latinMatches = normalized.match(LATIN_REGEX) ?? [];
  for (const raw of latinMatches) {
    const cleaned = raw.replace(/^[._-]+|[._-]+$/g, '');
    if (cleaned.length >= 2 && !EN_STOPWORDS.has(cleaned)) {
      tokens.push(cleaned);
    }
  }

  const cjkSegments = normalized.match(CJK_REGEX) ?? [];
  for (const seg of cjkSegments) {
    if (seg.length === 1) {
      if (!CJK_STOPWORDS.has(seg)) tokens.push(seg);
      continue;
    }
    for (let i = 0; i < seg.length; i++) {
      const ch = seg[i];
      if (!CJK_STOPWORDS.has(ch)) {
        tokens.push(ch);
      }
      if (i + 1 < seg.length) {
        const bi = seg.slice(i, i + 2);
        if (!CJK_STOPWORDS.has(bi)) {
          tokens.push(bi);
        }
      }
      if (i + 2 < seg.length) {
        const tri = seg.slice(i, i + 3);
        tokens.push(tri);
      }
    }
  }

  return tokens;
}

function fnv1aHash(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic 256-dimensional signed feature-hashing vector with L2 normalization.
 * Runs synchronously in sub-millisecond time for 100% offline PWA vector retrieval.
 */
export function computeLocalEmbedding(text: string, dim = LOCAL_VECTOR_DIM): number[] {
  const vec = new Float64Array(dim);
  const tokens = tokenizeBilingual(text);
  if (tokens.length === 0) {
    return Array.from(vec);
  }

  const counts = new Map<string, number>();
  for (const t of tokens) {
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }

  for (const [token, count] of counts.entries()) {
    // Sublinear TF weighting; favor multi-char bigrams/Latin terms over single chars
    const lengthBoost = token.length >= 2 ? 1.45 : 0.75;
    const weight = (1 + Math.log(count)) * lengthBoost;
    const h1 = fnv1aHash(token, 2166136261);
    const h2 = fnv1aHash(token, 374761393);
    const idx1 = h1 % dim;
    const sign1 = (h1 & 1) === 0 ? 1 : -1;
    const idx2 = h2 % dim;
    const sign2 = (h2 & 1) === 0 ? 1 : -1;

    vec[idx1] += sign1 * weight;
    vec[idx2] += sign2 * (weight * 0.65);
  }

  let normSq = 0;
  for (let i = 0; i < dim; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return Array.from(vec);

  const normalized = new Array<number>(dim);
  for (let i = 0; i < dim; i++) {
    normalized[i] = Number((vec[i] / norm).toFixed(6));
  }
  return normalized;
}

/**
 * Safe cosine similarity supporting arbitrary vector lengths.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Splits long text into overlapping chunks respecting paragraph & sentence boundaries.
 */
export function chunkDocument(
  rawText: string,
  chunkSize = 480,
  chunkOverlap = 80
): string[] {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const safeSize = Math.max(100, Math.min(2400, Math.round(chunkSize)));
  const safeOverlap = Math.max(0, Math.min(Math.floor(safeSize * 0.5), Math.round(chunkOverlap)));

  if (cleaned.length <= safeSize) {
    return [cleaned];
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < cleaned.length) {
    let end = Math.min(cleaned.length, start + safeSize);

    if (end < cleaned.length) {
      const windowSlice = cleaned.slice(start, end);
      const breakCandidates = [
        windowSlice.lastIndexOf('\n\n'),
        windowSlice.lastIndexOf('。'),
        windowSlice.lastIndexOf('！'),
        windowSlice.lastIndexOf('？'),
        windowSlice.lastIndexOf('. '),
        windowSlice.lastIndexOf('\n'),
      ];
      const bestBreak = Math.max(...breakCandidates);
      if (bestBreak > safeSize * 0.45) {
        end = start + bestBreak + 1;
      }
    }

    const piece = cleaned.slice(start, end).trim();
    if (piece.length > 0) {
      chunks.push(piece);
    }

    if (end >= cleaned.length) break;
    const nextStart = end - safeOverlap;
    start = nextStart > start ? nextStart : end;
  }

  return chunks;
}

/**
 * Extracts crisp human-readable keyword tags from title, content, and optional explicit tags.
 */
export function extractDocumentKeywords(
  title: string,
  content: string,
  explicitTags: string[] = []
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushTag = (raw: string) => {
    const tag = raw.trim().replace(/^[#*\-\s`"'「」【】()]+|[#*\-\s`"'「」【】().,;:!?。，；：！？]+$/g, '');
    if (!tag || tag.length < 2 || tag.length > 18) return;
    const key = tag.toLowerCase();
    if (seen.has(key) || CJK_STOPWORDS.has(key) || EN_STOPWORDS.has(key)) return;
    seen.add(key);
    result.push(tag);
  };

  for (const t of explicitTags) pushTag(t);

  // 1. Technical acronyms and Latin phrases (e.g., HNSW, RAG, IndexedDB, Service Worker, BM25)
  const techMatches = `${title} ${content}`.match(
    /\b(?:[A-Z]{2,}[A-Za-z0-9-]*|[A-Za-z]+[A-Z][A-Za-z0-9]*(?:\s+[A-Z][A-Za-z]+)?)\b/g
  );
  if (techMatches) {
    const freq = new Map<string, number>();
    for (const m of techMatches) {
      const key = m.trim();
      if (key.length >= 2 && key.length <= 18) {
        freq.set(key, (freq.get(key) ?? 0) + 1);
      }
    }
    const sortedTech = [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);
    for (const k of sortedTech.slice(0, 4)) pushTag(k);
  }

  // 2. Quoted or emphasized Chinese phrases (「...」, 《...》, `...`, **...**)
  const quotedMatches = `${title} ${content}`.matchAll(
    /(?:「([^」]{2,12})」|【([^】]{2,12})】|`([^`]{2,16})`|\*\*([^*]{2,14})\*\*)/g
  );
  for (const m of quotedMatches) {
    const candidate = m[1] || m[2] || m[3] || m[4];
    if (candidate) pushTag(candidate);
    if (result.length >= 8) break;
  }

  // 3. Clean title clauses split by punctuation / conjunctions
  const titleParts = title
    .split(/[：:、，,/\-|·\s与和及]+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2 && p.length <= 12);
  for (const part of titleParts) {
    pushTag(part);
    if (result.length >= 8) break;
  }

  // 4. Frequent 2-4 char Chinese sequences in content
  if (result.length < 6) {
    const cjkRuns = content.match(/[\u4e00-\u9fff]{2,6}/g) ?? [];
    const freq = new Map<string, number>();
    for (const run of cjkRuns) {
      const slice = run.length > 4 ? run.slice(0, 4) : run;
      if (!CJK_STOPWORDS.has(slice)) {
        freq.set(slice, (freq.get(slice) ?? 0) + 1);
      }
    }
    const sortedCjk = [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);
    for (const k of sortedCjk) {
      pushTag(k);
      if (result.length >= 7) break;
    }
  }

  return result.slice(0, 8);
}

function makeChunkId(prefix = 'chk'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createVectorChunk(params: {
  id?: string;
  collectionId: string;
  title: string;
  source: string;
  content: string;
  keywords?: string[];
  cloudVector?: number[];
}): VectorChunk {
  const keywords = extractDocumentKeywords(
    params.title,
    params.content,
    params.keywords ?? []
  );
  const localVector = computeLocalEmbedding(
    `${params.title}\n${keywords.join(' ')}\n${params.content}`
  );
  const hasCloud = Array.isArray(params.cloudVector) && params.cloudVector.length > 0;
  return {
    id: params.id || makeChunkId(),
    collectionId: params.collectionId,
    title: params.title.trim() || '未命名片段',
    source: params.source.trim() || '手动录入',
    content: params.content.trim(),
    keywords,
    localVector,
    cloudVector: hasCloud ? params.cloudVector : undefined,
    vectorDim: hasCloud ? params.cloudVector!.length : localVector.length,
    vectorMode: hasCloud ? 'gemini' : 'local',
    updatedAt: new Date().toISOString(),
  };
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function extractNumericVector(raw: unknown): number[] | undefined {
  if (Array.isArray(raw) && raw.length >= 8 && raw.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return raw as number[];
  }
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length >= 8 && parsed.every((n) => typeof n === 'number')) {
        return parsed;
      }
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function normalizeRecordToChunks(
  record: Record<string, unknown>,
  index: number,
  filename: string,
  collectionId: string,
  chunkSize: number,
  chunkOverlap: number
): VectorChunk[] {
  const contentRaw =
    record.content ??
    record.text ??
    record.page_content ??
    record.body ??
    record.passage ??
    record.document ??
    '';
  const content = typeof contentRaw === 'string' ? contentRaw.trim() : '';
  if (!content) return [];

  const metadata =
    record.metadata && typeof record.metadata === 'object'
      ? (record.metadata as Record<string, unknown>)
      : {};

  const titleRaw =
    record.title ??
    record.name ??
    metadata.title ??
    metadata.heading ??
    `${filename.replace(/\.[^.]+$/, '')} #${index + 1}`;
  const title = String(titleRaw).trim();

  const sourceRaw = record.source ?? metadata.source ?? filename;
  const source = String(sourceRaw).trim();

  const rawTags = record.keywords ?? record.tags ?? metadata.keywords ?? metadata.tags;
  let tags: string[] = [];
  if (Array.isArray(rawTags)) {
    tags = rawTags.map((t) => String(t).trim()).filter(Boolean);
  } else if (typeof rawTags === 'string') {
    tags = rawTags
      .split(/[,，;；|]/)
      .map((t) => t.trim())
      .filter(Boolean);
  }

  const precomputedVec =
    extractNumericVector(record.cloudVector) ??
    extractNumericVector(record.embedding) ??
    extractNumericVector(record.vector) ??
    extractNumericVector(record.values);

  // If record already ships with a vector embedding, preserve it as a single vector record
  if (precomputedVec) {
    const localVec =
      extractNumericVector(record.localVector) ??
      computeLocalEmbedding(`${title}\n${tags.join(' ')}\n${content}`);
    const isCustomDim = precomputedVec.length !== LOCAL_VECTOR_DIM || Boolean(record.cloudVector);
    return [
      {
        id: typeof record.id === 'string' && record.id.trim() ? record.id.trim() : makeChunkId('vec'),
        collectionId,
        title,
        source,
        content,
        keywords: extractDocumentKeywords(title, content, tags),
        localVector: localVec.length === LOCAL_VECTOR_DIM ? localVec : computeLocalEmbedding(`${title}\n${content}`),
        cloudVector: isCustomDim ? precomputedVec : undefined,
        vectorDim: precomputedVec.length,
        vectorMode: isCustomDim ? 'gemini' : 'local',
        updatedAt:
          typeof record.updatedAt === 'string' ? record.updatedAt : new Date().toISOString(),
      },
    ];
  }

  const slices = chunkDocument(content, chunkSize, chunkOverlap);
  return slices.map((slice, sIdx) =>
    createVectorChunk({
      collectionId,
      title: slices.length > 1 ? `${title} (${sIdx + 1}/${slices.length})` : title,
      source,
      content: slice,
      keywords: tags,
    })
  );
}

/**
 * Parses user-uploaded vector database files (.json, .jsonl, .csv, .md, .txt)
 * into indexed VectorChunk arrays.
 */
export function parseUploadedVectorFile(
  filename: string,
  rawContent: string,
  collectionId: string,
  options: { chunkSize?: number; chunkOverlap?: number } = {}
): {
  chunks: VectorChunk[];
  detectedFormat: string;
  suggestedName?: string;
} {
  const trimmed = rawContent.trim();
  if (!trimmed) {
    throw new Error('上传的文件内容为空，请检查后重试。');
  }

  const chunkSize = options.chunkSize ?? 480;
  const chunkOverlap = options.chunkOverlap ?? 80;
  const ext = filename.toLowerCase().split('.').pop() ?? 'txt';

  if (ext === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('JSON 文件格式无效，请确认为合法的 JSON 向量库或文档数组。');
    }

    let records: unknown[] = [];
    let suggestedName: string | undefined;

    if (Array.isArray(parsed)) {
      records = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (obj.collection && typeof obj.collection === 'object') {
        const col = obj.collection as Record<string, unknown>;
        if (typeof col.name === 'string' && col.name.trim()) {
          suggestedName = col.name.trim();
        }
      }
      const list =
        obj.chunks ?? obj.documents ?? obj.records ?? obj.items ?? obj.vectors ?? obj.data;
      if (Array.isArray(list)) {
        records = list;
      } else if (obj.content || obj.text) {
        records = [obj];
      }
    }

    const chunks: VectorChunk[] = [];
    records.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        chunks.push(
          ...normalizeRecordToChunks(
            item as Record<string, unknown>,
            idx,
            filename,
            collectionId,
            chunkSize,
            chunkOverlap
          )
        );
      } else if (typeof item === 'string' && item.trim()) {
        chunks.push(
          createVectorChunk({
            collectionId,
            title: `${filename.replace(/\.[^.]+$/, '')} #${idx + 1}`,
            source: filename,
            content: item,
          })
        );
      }
    });

    if (chunks.length === 0) {
      throw new Error('JSON 中未找到可解析的 content / text 字段。');
    }

    const hasPrecomputed = chunks.some((c) => c.cloudVector && c.cloudVector.length > 0);
    return {
      chunks,
      detectedFormat: hasPrecomputed ? '预计算向量库 (JSON)' : '结构化知识库 (JSON)',
      suggestedName,
    };
  }

  if (ext === 'jsonl') {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const chunks: VectorChunk[] = [];
    lines.forEach((line, idx) => {
      try {
        const obj = JSON.parse(line);
        if (obj && typeof obj === 'object') {
          chunks.push(
            ...normalizeRecordToChunks(
              obj as Record<string, unknown>,
              idx,
              filename,
              collectionId,
              chunkSize,
              chunkOverlap
            )
          );
        }
      } catch {
        throw new Error(`JSONL 第 ${idx + 1} 行解析失败，请检查 JSON 语法。`);
      }
    });
    if (chunks.length === 0) {
      throw new Error('JSONL 文件中未包含有效的文档内容。');
    }
    return { chunks, detectedFormat: '行式向量库 (JSONL)' };
  }

  if (ext === 'csv') {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      throw new Error('CSV 文件至少需要表头行和一条数据记录。');
    }
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const contentCol = headers.findIndex((h) =>
      ['content', 'text', 'body', 'passage', '内容', '正文'].includes(h)
    );
    const titleCol = headers.findIndex((h) =>
      ['title', 'name', 'heading', '标题', '名称'].includes(h)
    );
    const tagsCol = headers.findIndex((h) =>
      ['tags', 'keywords', '标签', '关键词'].includes(h)
    );
    const vecCol = headers.findIndex((h) =>
      ['embedding', 'vector', '向量'].includes(h)
    );

    const effectiveContentCol = contentCol >= 0 ? contentCol : headers.length - 1;
    const chunks: VectorChunk[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cells = parseCsvLine(lines[i]);
      const content = cells[effectiveContentCol] ?? '';
      if (!content.trim()) continue;
      const record: Record<string, unknown> = {
        title: titleCol >= 0 && cells[titleCol] ? cells[titleCol] : `${filename} #${i}`,
        content,
        tags: tagsCol >= 0 ? cells[tagsCol] : undefined,
        embedding: vecCol >= 0 ? cells[vecCol] : undefined,
        source: filename,
      };
      chunks.push(
        ...normalizeRecordToChunks(
          record,
          i - 1,
          filename,
          collectionId,
          chunkSize,
          chunkOverlap
        )
      );
    }

    if (chunks.length === 0) {
      throw new Error('CSV 文件中未解析到有效文本记录。');
    }
    return { chunks, detectedFormat: '表格知识库 (CSV)' };
  }

  // Markdown / Plain text: split by Markdown headings first
  const baseName = filename.replace(/\.[^.]+$/, '');
  const sections: Array<{ title: string; body: string }> = [];
  const lines = trimmed.split(/\r?\n/);
  let currentTitle = baseName;
  let buffer: string[] = [];

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      const body = buffer.join('\n').trim();
      if (body) {
        sections.push({ title: currentTitle, body });
      }
      currentTitle = headingMatch[1].trim();
      buffer = [];
    } else {
      buffer.push(line);
    }
  }
  const trailingBody = buffer.join('\n').trim();
  if (trailingBody) {
    sections.push({ title: currentTitle, body: trailingBody });
  }
  if (sections.length === 0) {
    sections.push({ title: baseName, body: trimmed });
  }

  const chunks: VectorChunk[] = [];
  for (const sec of sections) {
    const pieces = chunkDocument(sec.body, chunkSize, chunkOverlap);
    pieces.forEach((piece, idx) => {
      chunks.push(
        createVectorChunk({
          collectionId,
          title: pieces.length > 1 ? `${sec.title} (${idx + 1}/${pieces.length})` : sec.title,
          source: filename,
          content: piece,
        })
      );
    });
  }

  return {
    chunks,
    detectedFormat: ext === 'md' ? 'Markdown 文档切片' : '纯文本文档切片',
  };
}

export interface HybridRetrieveOptions {
  topK: number;
  minScore: number;
  semanticWeight: number;
  queryCloudVector?: number[];
  activeTags?: string[];
}

/**
 * Hybrid vector + lexical retrieval supporting both cloud Gemini embeddings
 * and local 256-dim embeddings seamlessly.
 */
export function hybridRetrieve(
  query: string,
  chunks: VectorChunk[],
  options: HybridRetrieveOptions
): RetrievalHit[] {
  const trimmed = query.trim();
  const activeTags = (options.activeTags ?? []).map((t) => t.trim()).filter(Boolean);
  const effectiveQuery = [trimmed, ...activeTags].filter(Boolean).join(' ');

  if (!effectiveQuery || chunks.length === 0) {
    return [];
  }

  const queryTokens = Array.from(new Set(tokenizeBilingual(effectiveQuery)));
  const queryLocalVec = computeLocalEmbedding(effectiveQuery);
  const semanticWeight = Math.max(0, Math.min(1, options.semanticWeight));
  const lexicalWeight = 1 - semanticWeight;

  const hits: RetrievalHit[] = [];

  for (const chunk of chunks) {
    // 1. Semantic cosine similarity (prefer matching-dimension cloud vectors when available)
    let rawSemantic = 0;
    if (
      options.queryCloudVector &&
      chunk.cloudVector &&
      options.queryCloudVector.length === chunk.cloudVector.length
    ) {
      rawSemantic = Math.max(0, cosineSimilarity(options.queryCloudVector, chunk.cloudVector));
    } else {
      rawSemantic = Math.max(0, cosineSimilarity(queryLocalVec, chunk.localVector));
    }

    // 2. Lexical + keyword + substring overlap
    const searchable = `${chunk.title} ${chunk.keywords.join(' ')} ${chunk.content}`.toLowerCase();
    const titleLower = chunk.title.toLowerCase();
    const matchedTerms: string[] = [];
    let matchedWeight = 0;
    let totalWeight = 0;

    for (const token of queryTokens) {
      const w = token.length >= 2 ? 1.5 : 0.7;
      totalWeight += w;
      if (searchable.includes(token)) {
        matchedWeight += titleLower.includes(token) ? w * 1.25 : w;
        if (token.length >= 2 && matchedTerms.length < 6) {
          matchedTerms.push(token);
        }
      }
    }

    const lexicalScore = totalWeight > 0 ? Math.min(1, matchedWeight / totalWeight) : 0;

    // 3. Direct tag match bonus for user-selected associative keyword tags
    let tagBonus = 0;
    for (const tag of activeTags) {
      const tl = tag.toLowerCase();
      if (
        chunk.keywords.some((k) => k.toLowerCase() === tl) ||
        searchable.includes(tl)
      ) {
        tagBonus += 0.14;
      }
    }
    tagBonus = Math.min(0.28, tagBonus);

    // Exact phrase match bonus
    const phraseBonus =
      trimmed.length >= 2 && searchable.includes(trimmed.toLowerCase()) ? 0.12 : 0;

    const score = Math.min(
      0.99,
      Number(
        (rawSemantic * semanticWeight + lexicalScore * lexicalWeight + tagBonus + phraseBonus).toFixed(4)
      )
    );

    if (score >= options.minScore) {
      hits.push({
        chunk,
        score,
        semanticScore: Number(rawSemantic.toFixed(4)),
        lexicalScore: Number(lexicalScore.toFixed(4)),
        matchedTerms: Array.from(new Set(matchedTerms)),
      });
    }
  }

  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, Math.max(1, options.topK));
}

/**
 * Generates real-time associative keyword tags directly from retrieved vector chunks
 * as the user types or speaks.
 */
export function extractLiveKeywords(
  query: string,
  hits: RetrievalHit[],
  selectedTags: string[] = [],
  maxTags = 8
): AssociativeTag[] {
  if (hits.length === 0) return [];

  const queryLower = query.trim().toLowerCase();
  const selectedSet = new Set(selectedTags.map((t) => t.toLowerCase()));
  const scoreMap = new Map<string, { label: string; score: number; docCount: number }>();

  for (const hit of hits) {
    const candidates = hit.chunk.keywords.length > 0
      ? hit.chunk.keywords
      : extractDocumentKeywords(hit.chunk.title, hit.chunk.content);

    const seenInDoc = new Set<string>();
    for (const rawLabel of candidates) {
      const label = rawLabel.trim();
      const key = label.toLowerCase();
      if (!label || key.length < 2) continue;
      // Skip tags that are literally the exact entire input text unless already selected
      if (key === queryLower && !selectedSet.has(key)) continue;
      if (seenInDoc.has(key)) continue;
      seenInDoc.add(key);

      const prev = scoreMap.get(key);
      const boost = selectedSet.has(key) ? 0.25 : 0;
      if (prev) {
        prev.score += hit.score + boost;
        prev.docCount += 1;
      } else {
        scoreMap.set(key, {
          label,
          score: hit.score + boost,
          docCount: 1,
        });
      }
    }
  }

  const sorted = [...scoreMap.values()].sort(
    (a, b) => b.score - a.score || b.docCount - a.docCount || b.label.length - a.label.length
  );

  const deduped: typeof sorted = [];
  for (const item of sorted) {
    const lower = item.label.toLowerCase();
    const isRedundantSub =
      !selectedSet.has(lower) &&
      deduped.some((existing) => {
        const exLower = existing.label.toLowerCase();
        return exLower.includes(lower) && exLower.length > lower.length;
      });
    if (!isRedundantSub) {
      deduped.push(item);
    }
    if (deduped.length >= maxTags) break;
  }

  return deduped.map((item) => ({
    label: item.label,
    source: 'vector' as const,
    score: Number(Math.min(0.99, item.score).toFixed(2)),
    docCount: item.docCount,
  }));
}

/**
 * Offline extractive RAG answer synthesizer used when running in offline PWA mode
 * or when the user selects the local-extractive engine.
 */
export function synthesizeOfflineAnswer(
  query: string,
  hits: RetrievalHit[]
): string {
  if (hits.length === 0) {
    return `当前处于本地向量检索模式，但在已激活的向量数据库中未找到与「${query}」相似度达标的片段。\n\n建议：\n1. 在下方调整或点选更相关的联想关键词标签；\n2. 前往「模型与检索配置」适当降低相似度阈值；\n3. 前往「向量库管理」导入对应领域的知识库文档。`;
  }

  const lines: string[] = [
    `基于本地向量库检索到 **${hits.length}** 条高相关知识片段，为您汇总与「${query}」直接相关的核心要点：\n`,
  ];

  hits.forEach((hit, idx) => {
    const num = idx + 1;
    const summary =
      hit.chunk.content.length > 260
        ? `${hit.chunk.content.slice(0, 260)}…`
        : hit.chunk.content;
    lines.push(
      `### ${num}. ${hit.chunk.title} [${num}]\n${summary}\n- **来源**：${hit.chunk.source} · **关联关键词**：${hit.chunk.keywords.slice(0, 4).join(' / ')} · **相关度**：${Math.round(hit.score * 100)}%\n`
    );
  });

  lines.push(
    `> 以上回答由本地 PWA 离线向量引擎实时检索并引用生成。联网后可切换为 Gemini 云端模型进行更深入的跨文档归纳推理。`
  );

  return lines.join('\n');
}
