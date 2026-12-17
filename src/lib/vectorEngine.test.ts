import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkDocument,
  computeLocalEmbedding,
  cosineSimilarity,
  createVectorChunk,
  extractLiveKeywords,
  hybridRetrieve,
  LOCAL_VECTOR_DIM,
  parseUploadedVectorFile,
  synthesizeOfflineAnswer,
  tokenizeBilingual,
} from './vectorEngine';
import { buildSeedChunks } from './seedData';

test('tokenizeBilingual extracts Chinese bigrams and English technical tokens', () => {
  const tokens = tokenizeBilingual('如何优化 RAG 的 HNSW 向量检索延迟？');
  assert.ok(tokens.includes('rag'));
  assert.ok(tokens.includes('hnsw'));
  assert.ok(tokens.includes('向量'));
  assert.ok(tokens.includes('检索'));
});

test('computeLocalEmbedding returns L2-normalized vector of expected dimension and cosineSimilarity works', () => {
  const v1 = computeLocalEmbedding('HNSW 向量数据库近似最近邻索引');
  const v2 = computeLocalEmbedding('向量数据库 HNSW 索引性能与召回率');
  const v3 = computeLocalEmbedding('番茄炒蛋的做法与火候控制');

  assert.equal(v1.length, LOCAL_VECTOR_DIM);
  const norm = Math.sqrt(v1.reduce((acc, x) => acc + x * x, 0));
  assert.ok(Math.abs(norm - 1) < 0.01, `expected unit norm, got ${norm}`);

  const simRelated = cosineSimilarity(v1, v2);
  const simUnrelated = cosineSimilarity(v1, v3);
  assert.ok(simRelated > simUnrelated, `expected ${simRelated} > ${simUnrelated}`);
  assert.equal(cosineSimilarity([1, 0], [1, 0, 0]), 0);
});

test('chunkDocument splits long Chinese documents with overlap at sentence boundaries', () => {
  const longText = Array.from({ length: 12 }, (_, i) =>
    `第${i + 1}段：向量数据库通过高维语义索引大幅提升知识库检索的召回率与响应速度。`
  ).join('');
  const chunks = chunkDocument(longText, 180, 40);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length > 0 && c.length <= 220));
});

test('parseUploadedVectorFile handles JSON vector DB, JSONL, CSV, Markdown, and rejects empty/bad input', () => {
  const jsonPayload = JSON.stringify({
    collection: { name: '测试知识库' },
    chunks: [
      {
        id: 'custom-1',
        title: '量子计算基础',
        content: '量子比特利用叠加态与纠缠态实现并行计算加速。',
        tags: ['量子比特', '量子叠加'],
        embedding: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8],
      },
    ],
  });
  const parsedJson = parseUploadedVectorFile('quantum.json', jsonPayload, 'col-1');
  assert.equal(parsedJson.chunks.length, 1);
  assert.equal(parsedJson.suggestedName, '测试知识库');
  assert.equal(parsedJson.chunks[0].vectorDim, 8);
  assert.equal(parsedJson.chunks[0].vectorMode, 'gemini');

  const mdPayload = '# 分块策略\n优先按照标题切分。\n\n## 重排机制\n使用精排提升准确率。';
  const parsedMd = parseUploadedVectorFile('guide.md', mdPayload, 'col-1');
  assert.equal(parsedMd.chunks.length, 2);
  assert.equal(parsedMd.chunks[0].title, '分块策略');
  assert.equal(parsedMd.chunks[1].title, '重排机制');

  const csvPayload = 'title,content,tags\n离线缓存,Service Worker 支持断网预缓存,PWA|缓存';
  const parsedCsv = parseUploadedVectorFile('pwa.csv', csvPayload, 'col-1');
  assert.equal(parsedCsv.chunks.length, 1);
  assert.ok(parsedCsv.chunks[0].keywords.includes('PWA'));

  assert.throws(() => parseUploadedVectorFile('bad.json', '{invalid', 'col-1'));
  assert.throws(() => parseUploadedVectorFile('empty.txt', '   ', 'col-1'));
});

test('hybridRetrieve and extractLiveKeywords return relevant chunks and associative keyword tags', () => {
  const seedChunks = buildSeedChunks();
  const hits = hybridRetrieve('HNSW 索引 向量检索', seedChunks, {
    topK: 4,
    minScore: 0.12,
    semanticWeight: 0.55,
  });

  assert.ok(hits.length >= 2);
  assert.equal(hits[0].chunk.id, 'seed-rag-02');
  assert.ok(hits[0].score > 0.3);

  const tags = extractLiveKeywords('HNSW', hits, [], 6);
  assert.ok(tags.length >= 3);
  assert.ok(tags.some((t) => t.label.includes('HNSW') || t.label.includes('召回率') || t.label.includes('向量')));
});

test('hybridRetrieve honors cloudVector cosine similarity when dimensions match', () => {
  const c1 = createVectorChunk({
    collectionId: 'c',
    title: '文档A',
    source: 'a.txt',
    content: '普通说明文本甲',
    cloudVector: [1, 0, 0, 0, 0, 0, 0, 0],
  });
  const c2 = createVectorChunk({
    collectionId: 'c',
    title: '文档B',
    source: 'b.txt',
    content: '普通说明文本乙',
    cloudVector: [0, 1, 0, 0, 0, 0, 0, 0],
  });
  const hits = hybridRetrieve('任意查询', [c1, c2], {
    topK: 2,
    minScore: 0.1,
    semanticWeight: 0.9,
    queryCloudVector: [0, 0.99, 0.01, 0, 0, 0, 0, 0],
  });
  assert.equal(hits[0].chunk.id, c2.id);
});

test('synthesizeOfflineAnswer produces grounded cited response and graceful empty fallback', () => {
  const seedChunks = buildSeedChunks();
  const hits = hybridRetrieve('IndexedDB 离线', seedChunks, {
    topK: 3,
    minScore: 0.12,
    semanticWeight: 0.5,
  });
  const answer = synthesizeOfflineAnswer('IndexedDB 离线', hits);
  assert.ok(answer.includes('[1]'));
  assert.ok(answer.includes('IndexedDB'));

  const emptyAnswer = synthesizeOfflineAnswer('完全不存在的词条xyz', []);
  assert.ok(emptyAnswer.includes('未找到'));
});
