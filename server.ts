import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeThinkingLevel(
  model: string,
  requested: unknown
): 'minimal' | 'low' | 'medium' | 'high' {
  const level = typeof requested === 'string' ? requested : 'low';
  if (model === 'gemini-4-hydrogen') {
    if (level === 'low' || level === 'medium' || level === 'high') {
      return level;
    }
    return 'low';
  }
  // gemini-3.5-flash-lite
  if (level === 'minimal' || level === 'low' || level === 'medium' || level === 'high') {
    return level;
  }
  return 'minimal';
}

function buildStyleGuidance(style: unknown): string {
  switch (style) {
    case 'academic':
      return '回答风格：严谨、结构化、逻辑严密，优先给出定义、核心机制与对比结论。';
    case 'tutorial':
      return '回答风格：循序渐进、通俗易懂，适当使用分步说明和工程实践建议。';
    default:
      return '回答风格：简洁凝练、直击要点，使用清晰的小标题或分点列表。';
  }
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('429') ||
        msg.includes('ECONNRESET');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 600 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

function formatErrorMessage(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message: '云端 Gemini API 密钥无效或无权限，请在 Settings > Secrets 面板检查配置，或切换为本地离线引擎。',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: '云端模型请求频率超限，请稍后重试或切换为本地离线向量引擎。',
    };
  }
  if (msg.includes('503') || msg.includes('high demand') || msg.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message: '当前所选云端模型负载较高暂时繁忙，可点击重试、在配置中切换至 Gemini 3.5 Flash Lite，或直接使用本地离线向量引擎作答。',
    };
  }
  return {
    status: 500,
    message: `云端模型调用失败：${msg.slice(0, 220)}`,
  };
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

interface SanitizedImageBlock {
  type: 'image';
  mime_type: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  data: string;
}

function sanitizeImageBlocks(rawImages: unknown, maxCount = 4): SanitizedImageBlock[] {
  if (!Array.isArray(rawImages)) return [];
  const valid: SanitizedImageBlock[] = [];
  for (const item of rawImages) {
    if (valid.length >= maxCount) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as { mimeType?: unknown; data?: unknown };
    const mime = typeof rec.mimeType === 'string' ? rec.mimeType.trim() : '';
    const data = typeof rec.data === 'string' ? rec.data.trim() : '';
    if (
      ALLOWED_IMAGE_MIMES.has(mime) &&
      data.length >= 16 &&
      data.length <= 8_000_000 &&
      /^[A-Za-z0-9+/=]+$/.test(data)
    ) {
      valid.push({
        type: 'image',
        mime_type: mime as SanitizedImageBlock['mime_type'],
        data,
      });
    }
  }
  return valid;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      cloudConfigured: Boolean(getGeminiClient()),
      models: Array.from(ALLOWED_MODELS),
    });
  });

  /**
   * Real-time AI query & image analysis + associative keyword suggestions while composing.
   */
  app.post('/api/rag/analyze', async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const imageBlocks = sanitizeImageBlocks(req.body?.images, 2);
    const candidateTitles = Array.isArray(req.body?.candidateTitles)
      ? req.body.candidateTitles.slice(0, 8).map((t: unknown) => String(t).slice(0, 80))
      : [];
    const existingTags = Array.isArray(req.body?.existingTags)
      ? req.body.existingTags.slice(0, 10).map((t: unknown) => String(t).slice(0, 40))
      : [];

    if (query.length < 2 && imageBlocks.length === 0) {
      res.json({ intent: '', tags: [] });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: '云端 GEMINI_API_KEY 未配置',
        intent: '',
        tags: [],
      });
      return;
    }

    try {
      const prompt = [
        query
          ? `现场工程师正在输入检索问题：「${query}」`
          : '现场工程师刚刚拍摄/上传了现场照片，尚未补充文字描述。',
        imageBlocks.length > 0
          ? `附带 ${imageBlocks.length} 张现场图片，请结合画面中的设备部件、报错代码、仪表数值、指示灯或文档文字提炼检索关键词。`
          : '',
        candidateTitles.length > 0
          ? `本地向量库初步命中的文档标题：${candidateTitles.join('；')}`
          : '本地向量库暂无强命中标题。',
        existingTags.length > 0
          ? `已有向量关键词标签（请尽量补充不同维度的高价值关联词）：${existingTags.join('、')}`
          : '',
        '请用 15 字以内概括用户的检索意图（intent），并生成 3 到 5 个简短精准的中文或中英专业联想关键词标签（tags，每个 2-10 字），便于工程师一键点击补充检索。',
      ]
        .filter(Boolean)
        .join('\n');

      const inputPayload =
        imageBlocks.length > 0
          ? [...imageBlocks, { type: 'text' as const, text: prompt }]
          : prompt;

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: inputPayload,
        system_instruction: '你是实时搜索与现场视觉意图解析器，只输出严格符合 JSON Schema 的结果。',
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              intent: {
                type: 'string',
                description: '15字以内的用户检索意图或图片核心要点摘要',
              },
              tags: {
                type: 'array',
                items: { type: 'string' },
                description: '3到5个简短的联想关键词标签',
              },
            },
            required: ['intent', 'tags'],
          },
        },
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw) as { intent?: string; tags?: string[] };
      const tags = Array.isArray(parsed.tags)
        ? parsed.tags
            .map((t) => String(t).trim())
            .filter((t) => t.length >= 2 && t.length <= 16)
            .slice(0, 5)
        : [];
      res.json({
        intent: typeof parsed.intent === 'string' ? parsed.intent.trim() : '',
        tags,
      });
    } catch (err) {
      const formatted = formatErrorMessage(err);
      res.status(formatted.status).json({ error: formatted.message, intent: '', tags: [] });
    }
  });

  /**
   * Multimodal RAG Q&A generation endpoint supporting text + up to 4 images with SSE streaming or JSON.
   */
  app.post('/api/rag/answer', async (req, res) => {
    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const imageBlocks = sanitizeImageBlocks(req.body?.images, 4);

    if (!rawQuery && imageBlocks.length === 0) {
      res.status(400).json({ error: '请输入有效的问题内容或附带现场图片。' });
      return;
    }

    const query =
      rawQuery ||
      '请识别并分析附带现场图片中的设备状态、报错信息、接线或关键参数，并结合向量库给出排查建议。';

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: '云端 GEMINI_API_KEY 未配置，请切换至本地离线向量引擎或在 Settings > Secrets 检查密钥。',
      });
      return;
    }

    const requestedModel =
      typeof req.body?.model === 'string' && ALLOWED_MODELS.has(req.body.model)
        ? req.body.model
        : 'gemini-4-hydrogen';
    const thinkingLevel = normalizeThinkingLevel(requestedModel, req.body?.thinkingLevel);
    const streaming = Boolean(req.body?.streaming);
    const customSystem =
      typeof req.body?.systemPrompt === 'string' && req.body.systemPrompt.trim()
        ? req.body.systemPrompt.trim()
        : '你是「灵枢 RAG」现场工程与知识库问答助手，请基于提供的参考片段与现场图片给出准确、可操作、有引用的回答。';

    const contexts = Array.isArray(req.body?.contexts) ? req.body.contexts.slice(0, 10) : [];
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
    const selectedTags = Array.isArray(req.body?.selectedTags)
      ? req.body.selectedTags.map((t: unknown) => String(t)).filter(Boolean)
      : [];

    const contextBlock =
      contexts.length > 0
        ? contexts
            .map(
              (c: { index?: number; title?: string; source?: string; content?: string; score?: number }, idx: number) =>
                `[${c.index ?? idx + 1}] 标题：${c.title ?? '未命名'}（来源：${c.source ?? '知识库'}，相关度：${Math.round((Number(c.score) || 0) * 100)}%）\n${c.content ?? ''}`
            )
            .join('\n\n')
        : '（当前向量库未检索到高于阈值的参考片段）';

    const historyBlock =
      history.length > 0
        ? history
            .map(
              (h: { role?: string; content?: string }) =>
                `${h.role === 'user' ? '用户' : '助手'}：${String(h.content ?? '').slice(0, 400)}`
            )
            .join('\n')
        : '';

    const fullSystem = `${customSystem}\n${buildStyleGuidance(req.body?.responseStyle)}`;
    const userPrompt = [
      historyBlock ? `【最近对话上下文】\n${historyBlock}` : '',
      `【向量数据库检索片段】\n${contextBlock}`,
      selectedTags.length > 0 ? `【用户重点关注的联想关键词】${selectedTags.join('、')}` : '',
      imageBlocks.length > 0
        ? `【现场附件】共 ${imageBlocks.length} 张现场照片/截图，请先准确读取画面关键细节再结合知识库作答。`
        : '',
      `【当前问题】\n${query}`,
      '请结合检索片段与现场图片作答，并在对应论断末尾标注引用编号如 [1]、[2]。若检索片段不足以回答某些细节，请坦诚说明并给出稳妥的现场排查步骤。',
    ]
      .filter(Boolean)
      .join('\n\n');

    const inputPayload =
      imageBlocks.length > 0
        ? [...imageBlocks, { type: 'text' as const, text: userPrompt }]
        : userPrompt;

    if (streaming) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      try {
        const stream = await withRetry(() =>
          ai.interactions.create({
            model: requestedModel,
            input: inputPayload,
            system_instruction: fullSystem,
            generation_config: { thinking_level: thinkingLevel },
            stream: true,
            store: false,
          })
        );

        for await (const event of stream) {
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            res.write(`data: ${JSON.stringify({ type: 'delta', text: event.delta.text })}\n\n`);
          }
        }
        res.write(`data: ${JSON.stringify({ type: 'done', model: requestedModel })}\n\n`);
        res.end();
      } catch (err) {
        const formatted = formatErrorMessage(err);
        res.write(`data: ${JSON.stringify({ type: 'error', message: formatted.message })}\n\n`);
        res.end();
      }
      return;
    }

    try {
      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: requestedModel,
          input: inputPayload,
          system_instruction: fullSystem,
          generation_config: { thinking_level: thinkingLevel },
          store: false,
        })
      );
      res.json({
        text: interaction.output_text ?? '',
        model: requestedModel,
      });
    } catch (err) {
      const formatted = formatErrorMessage(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  /**
   * Batch embeddings using gemini-embedding-2 for cloud vectorization of user chunks.
   */
  app.post('/api/embeddings', async (req, res) => {
    const texts = Array.isArray(req.body?.texts)
      ? req.body.texts.map((t: unknown) => String(t ?? '').trim()).filter(Boolean).slice(0, 32)
      : [];

    if (texts.length === 0) {
      res.status(400).json({ error: '请提供至少一条待向量化的文本内容。' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: '云端 GEMINI_API_KEY 未配置，当前仅支持本地 256 维离线向量。',
      });
      return;
    }

    try {
      const result = await withRetry(() =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: texts,
        })
      );
      const embeddings = (result.embeddings ?? []).map((e) => e.values ?? []);
      const dim = embeddings[0]?.length ?? 0;
      res.json({ embeddings, dim, model: 'gemini-embedding-2' });
    } catch (err) {
      const formatted = formatErrorMessage(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (IS_PROD && fs.existsSync(path.resolve(__dirname, 'dist'))) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
