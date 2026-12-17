import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export const PRIMARY_GEMINI_MODEL = 'gemini-4-hydrogen';
export const LITE_GEMINI_MODEL = 'gemini-3.1-flash-lite';
export const CHATBOT_GEMINI_MODEL = (process.env.CHATBOT_GEMINI_MODEL || '').trim() || LITE_GEMINI_MODEL;
export const CHATBOT_FALLBACK_GEMINI_MODEL =
  CHATBOT_GEMINI_MODEL === PRIMARY_GEMINI_MODEL ? LITE_GEMINI_MODEL : PRIMARY_GEMINI_MODEL;

const PLACEHOLDER_KEY_PATTERNS = [
  /^my_gemini_api_key$/i,
  /^your_gemini_api_key$/i,
  /^your_api_key$/i,
  /^gemini_api_key$/i,
  /^api_key$/i,
  /^replace[_-]?me$/i,
  /^placeholder/i,
  /^dummy/i,
  /^test[_-]?key$/i,
  /^xxx+$/i,
  /^<.*>$/,
];

let cachedKey = '';
let cachedClient: GoogleGenAI | null = null;

const bucketCooldownUntil = new Map<string, number>();
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 45 * 1000;
const TRANSIENT_COOLDOWN_MS = 15 * 1000;

export function getSecretsLocationHint(): string {
  return process.env.VERCEL
    ? 'Vercel Project Settings > Environment Variables'
    : 'Settings > Secrets';
}

export function isPlaceholderApiKey(rawKey: string): boolean {
  const key = rawKey.trim();
  if (!key || key.length < 16) return true;
  if (/\s/.test(key)) return true;
  return PLACEHOLDER_KEY_PATTERNS.some((re) => re.test(key));
}

export function resolveConfiguredGeminiApiKey(): string {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.API_KEY,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed && !isPlaceholderApiKey(trimmed)) {
        return trimmed;
      }
    }
  }
  return '';
}

export function getSharedGeminiClient(): {
  ai: GoogleGenAI | null;
  status?: number;
  code?: string;
  error?: string;
} {
  const apiKey = resolveConfiguredGeminiApiKey();
  if (!apiKey) {
    return {
      ai: null,
      status: 503,
      code: 'MISSING_API_KEY',
      error: `GEMINI_API_KEY is not configured. Add a valid GEMINI_API_KEY in ${getSecretsLocationHint()} to enable Gemini AI.`,
    };
  }

  if (cachedClient && cachedKey === apiKey) {
    return { ai: cachedClient };
  }

  cachedKey = apiKey;
  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return { ai: cachedClient };
}

export function extractErrorStatus(err: any): number {
  const direct = Number(err?.status || err?.statusCode || err?.code || 0);
  if (Number.isFinite(direct) && direct >= 100 && direct <= 599) {
    return direct;
  }
  const msg = String(err?.message || err || '');
  const match = msg.match(/"code"\s*:\s*(\d{3})|\bHTTP\s*(\d{3})\b|\bstatus[:\s]+(\d{3})\b/i);
  if (match) {
    const parsed = Number(match[1] || match[2] || match[3]);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function isApiKeyError(err: any): boolean {
  const status = extractErrorStatus(err);
  const raw = String(err?.message || err || '');
  return (
    status === 401 ||
    status === 403 ||
    /PERMISSION_DENIED/i.test(raw) ||
    /API_KEY_INVALID/i.test(raw) ||
    /API key not valid/i.test(raw) ||
    (status === 400 && /api[\s_-]?key/i.test(raw))
  );
}

export function isRateLimitError(err: any): boolean {
  const status = extractErrorStatus(err);
  const raw = String(err?.message || err || '');
  return (
    status === 429 ||
    /RESOURCE_EXHAUSTED|quota|rate[\s_-]?limit|too many requests/i.test(raw)
  );
}

export function isModelNotFoundError(err: any): boolean {
  const status = extractErrorStatus(err);
  const raw = String(err?.message || err || '');
  return status === 404 || /\bNOT_FOUND\b/i.test(raw);
}

export function isTransientError(err: any): boolean {
  const status = extractErrorStatus(err);
  const raw = String(err?.message || err || '');
  return (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /UNAVAILABLE|DEADLINE_EXCEEDED|INTERNAL|overloaded|temporarily|ECONNRESET|ETIMEDOUT|fetch failed/i.test(raw)
  );
}

export function isToolSchemaComboError(err: any): boolean {
  const status = extractErrorStatus(err);
  const raw = String(err?.message || err || '');
  return status === 400 && /json|schema|tool|mime|search|grounding/i.test(raw) && !isApiKeyError(err);
}

export function extractRetryDelayMs(err: any, fallbackMs: number): number {
  const raw = String(err?.message || err || '');
  const secMatch =
    raw.match(/retry(?:\s+in|\s+after|Delay["'\s:=]+)\s*(\d+(?:\.\d+)?)\s*s/i) ||
    raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (secMatch?.[1]) {
    const secs = Number(secMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(Math.max(Math.ceil(secs * 1000), 500), 6000);
    }
  }
  return fallbackMs;
}

function extractCleanErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      const nestedMsg = parsed?.error?.message || parsed?.message;
      if (typeof nestedMsg === 'string' && nestedMsg.trim()) {
        return nestedMsg.trim();
      }
    } catch {
    }
  }
  return trimmed;
}

export function mapGeminiApiError(
  err: any,
  modelName = PRIMARY_GEMINI_MODEL
): { status: number; code: string; message: string } {
  const raw = String(err?.message || err || 'Unknown AI service error');
  const clean = extractCleanErrorMessage(raw);
  const hint = getSecretsLocationHint();

  if (isApiKeyError(err)) {
    return {
      status: 403,
      code: 'API_KEY_INVALID',
      message: `Gemini API rejected the API key. Please check your GEMINI_API_KEY in ${hint}.`,
    };
  }
  if (isRateLimitError(err)) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message: `Gemini free-tier rate limit reached across available models. Please wait a few seconds and click Retry.`,
    };
  }
  if (isTransientError(err)) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: `Google's free-tier Gemini servers are temporarily busy due to a demand spike. Please click Retry in a moment.`,
    };
  }
  if (isModelNotFoundError(err)) {
    return {
      status: 502,
      code: 'MODEL_NOT_FOUND',
      message: `The AI model (${modelName}) was unavailable (404). Please retry shortly.`,
    };
  }
  return {
    status: 502,
    code: 'AI_REQUEST_FAILED',
    message: clean.length > 260 ? `${clean.slice(0, 260)}...` : clean,
  };
}

export async function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Request aborted'), { name: 'AbortError' }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface GeminiAttemptSpec {
  model: string;
  useSearch: boolean;
}

function bucketKey(spec: GeminiAttemptSpec): string {
  return `${spec.model}:${spec.useSearch ? 'search' : 'plain'}`;
}

export function markBucketRateLimited(spec: GeminiAttemptSpec, cooldownMs = DEFAULT_RATE_LIMIT_COOLDOWN_MS): void {
  bucketCooldownUntil.set(bucketKey(spec), Date.now() + cooldownMs);
}

export function markBucketTemporarilyUnavailable(spec: GeminiAttemptSpec, cooldownMs = TRANSIENT_COOLDOWN_MS): void {
  bucketCooldownUntil.set(bucketKey(spec), Date.now() + cooldownMs);
}

export function isBucketCoolingDown(spec: GeminiAttemptSpec): boolean {
  const until = bucketCooldownUntil.get(bucketKey(spec));
  if (!until) return false;
  if (Date.now() >= until) {
    bucketCooldownUntil.delete(bucketKey(spec));
    return false;
  }
  return true;
}

export function buildModelCascade(preferSearch: boolean, preferFast = false): GeminiAttemptSpec[] {
  const ordered: GeminiAttemptSpec[] = preferFast
    ? preferSearch
      ? [
          { model: LITE_GEMINI_MODEL, useSearch: true },
          { model: LITE_GEMINI_MODEL, useSearch: false },
          { model: PRIMARY_GEMINI_MODEL, useSearch: false },
        ]
      : [
          { model: LITE_GEMINI_MODEL, useSearch: false },
          { model: PRIMARY_GEMINI_MODEL, useSearch: false },
        ]
    : preferSearch
      ? [
          { model: PRIMARY_GEMINI_MODEL, useSearch: true },
          { model: LITE_GEMINI_MODEL, useSearch: true },
          { model: PRIMARY_GEMINI_MODEL, useSearch: false },
          { model: LITE_GEMINI_MODEL, useSearch: false },
        ]
      : [
          { model: PRIMARY_GEMINI_MODEL, useSearch: false },
          { model: LITE_GEMINI_MODEL, useSearch: false },
        ];

  const ready = ordered.filter((spec) => !isBucketCoolingDown(spec));
  const cooling = ordered.filter((spec) => isBucketCoolingDown(spec));
  return [...ready, ...cooling];
}

export function buildChatbotModelCascade(preferSearch: boolean): GeminiAttemptSpec[] {
  const ordered: GeminiAttemptSpec[] = preferSearch
    ? [
        { model: CHATBOT_GEMINI_MODEL, useSearch: true },
        { model: CHATBOT_GEMINI_MODEL, useSearch: false },
        { model: CHATBOT_FALLBACK_GEMINI_MODEL, useSearch: false },
      ]
    : [
        { model: CHATBOT_GEMINI_MODEL, useSearch: false },
        { model: CHATBOT_FALLBACK_GEMINI_MODEL, useSearch: false },
      ];

  const ready = ordered.filter((spec) => !isBucketCoolingDown(spec));
  const cooling = ordered.filter((spec) => isBucketCoolingDown(spec));
  return [...ready, ...cooling];
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label = 'Gemini API request'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms (DEADLINE_EXCEEDED)`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function buildThinkingConfigForModel(model: string): { thinkingLevel: ThinkingLevel } | undefined {
  if (model === PRIMARY_GEMINI_MODEL) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  if (model === LITE_GEMINI_MODEL) {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  return undefined;
}
