import { GoogleGenAI, Type, type Content } from '@google/genai';
import {
  answerChatWithLivePublicData,
  buildLivePublicNewsSummary,
  fetchLivePublicCompanyProfile,
} from './liveCompanyResearch.js';
import {
  CHATBOT_GEMINI_MODEL,
  CHATBOT_FALLBACK_GEMINI_MODEL,
  buildChatbotModelCascade,
  buildThinkingConfigForModel,
  getSharedGeminiClient,
  isApiKeyError,
  isModelNotFoundError,
  isRateLimitError,
  isToolSchemaComboError,
  isTransientError,
  mapGeminiApiError,
  markBucketRateLimited,
  markBucketTemporarilyUnavailable,
  sleepWithSignal,
  withTimeout,
  type GeminiAttemptSpec,
} from './geminiClient.js';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface CompanyMetricItem {
  label: string;
  value: string;
  note: string;
}

export interface CompanySegmentItem {
  segment: string;
  description: string;
  shareApprox: string;
}

export interface CompanyCompetitorItem {
  name: string;
  ticker: string;
  positioning: string;
}

export interface CompanyBusinessProfile {
  companyName: string;
  ticker: string;
  sector: string;
  headquarters: string;
  foundedAndLeadership: string;
  whatTheyMake: string;
  businessModelSummary: string;
  revenueSegments: CompanySegmentItem[];
  keyMetrics: CompanyMetricItem[];
  majorCompetitors: CompanyCompetitorItem[];
  keyStrengths: string[];
  keyRisks: string[];
  sources: GroundingSource[];
  model: string;
  generatedAt: string;
}

export interface ActiveStockContext {
  symbol?: string;
  longName?: string;
  market?: string;
  sector?: string;
  latestPrice?: number;
  changePct?: number;
  currencySymbol?: string;
  signal?: string;
  rsi14?: number | null;
  sma20?: number | null;
  sma50?: number | null;
  sma200?: number | null;
  ema20?: number | null;
  bbUpper?: number | null;
  bbLower?: number | null;
  supertrend?: number | null;
  macd?: number | null;
  macdSignal?: number | null;
  macdHist?: number | null;
  pivotP?: number | null;
  fib382?: number | null;
  fib618?: number | null;
  volume?: number | null;
  dayOpen?: number | null;
  dayHigh?: number | null;
  dayLow?: number | null;
  week52High?: number | null;
  week52Low?: number | null;
  patterns?: string[];
  chartTimeframe?: string;
  chartType?: string;
  activeOverlays?: string[];
  activeOscillator?: string;
  headlines?: string[];
}

export interface ChatTurnMessage {
  role: 'user' | 'model';
  text: string;
}

export interface HeadlineInput {
  title: string;
  publisher?: string;
  link?: string;
  time?: number | null;
}

export interface NewsSummaryPoint {
  headline: string;
  summary: string;
  impact: 'Positive' | 'Neutral' | 'Negative';
  sourcePublisher: string;
  sourceUrl: string;
}

export interface ActiveStockNewsSummary {
  companyName: string;
  symbol: string;
  market: string;
  overallTone: 'Positive' | 'Mixed' | 'Neutral' | 'Cautious';
  headlineCount: number;
  points: NewsSummaryPoint[];
  headlinesUsed: Array<{ title: string; publisher: string; link: string; time: number | null }>;
  sources: GroundingSource[];
  model: string;
  generatedAt: string;
}

const AI_MODEL = CHATBOT_GEMINI_MODEL;
const PROFILE_CACHE_TTL_MS = 30 * 60 * 1000;
const NEWS_SUMMARY_CACHE_TTL_MS = 10 * 60 * 1000;
const CHAT_QUICK_CACHE_TTL_MS = 2 * 60 * 1000;
const profileCache = new Map<string, { at: number; data: CompanyBusinessProfile }>();
const newsSummaryCache = new Map<string, { at: number; data: ActiveStockNewsSummary }>();
const chatQuickCache = new Map<string, { at: number; text: string; sources: GroundingSource[]; model: string }>();
const inFlightProfiles = new Map<
  string,
  Promise<{ status: number; payload: { ok: boolean; profile?: CompanyBusinessProfile; error?: string; code?: string } }>
>();
const inFlightNews = new Map<
  string,
  Promise<{ status: number; payload: { ok: boolean; summary?: ActiveStockNewsSummary; error?: string; code?: string } }>
>();

function getGeminiClient() {
  return getSharedGeminiClient();
}

export function mapChatbotGeminiError(err: any): { status: number; code: string; message: string } {
  return mapGeminiApiError(err, AI_MODEL);
}

const LIVE_WEB_GROUNDING_RE =
  /\b(breaking\s+news|latest\s+news|today(?:'s)?\s+news|live\s+news|recent\s+announcement|order\s+win|upcoming\s+ipo|ipo\s+date|allotment\s+date|listing\s+date|rbi\s+policy|fed\s+rate\s+decision|budget\s+202[5-9])\b/i;

function shouldUseSearchGroundingForChat(messages: ChatTurnMessage[]): boolean {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.text?.trim() || '';
  if (!lastUser) return false;
  if (/^(hi|hello|hey|namaste|thanks|thank you|ok|okay|good morning|good evening)\b[!.\s]*$/i.test(lastUser)) {
    return false;
  }
  return LIVE_WEB_GROUNDING_RE.test(lastUser);
}

function shouldUseSearchGroundingForProfile(company: string): boolean {
  return /\b(ipo|sme|upcoming|202[5-9])\b/i.test(company);
}

function buildResilientChatbotPlan(preferSearch: boolean): Array<{ spec: GeminiAttemptSpec; delayBeforeMs: number; timeoutMs: number }> {
  const round1 = buildChatbotModelCascade(preferSearch).map((spec) => ({
    spec,
    delayBeforeMs: 0,
    timeoutMs: spec.useSearch ? 7500 : 6500,
  }));

  const backoffJitter1 = 850 + Math.floor(Math.random() * 300);
  const backoffJitter2 = 1750 + Math.floor(Math.random() * 400);

  const round2: Array<{ spec: GeminiAttemptSpec; delayBeforeMs: number; timeoutMs: number }> = [
    {
      spec: { model: CHATBOT_GEMINI_MODEL, useSearch: false },
      delayBeforeMs: backoffJitter1,
      timeoutMs: 8000,
    },
    {
      spec: { model: CHATBOT_FALLBACK_GEMINI_MODEL, useSearch: false },
      delayBeforeMs: backoffJitter2,
      timeoutMs: 9000,
    },
  ];

  return [...round1, ...round2];
}

async function generateStructuredWithCascade(params: {
  ai: GoogleGenAI;
  prompt: string;
  jsonFallbackPrompt: string;
  systemInstruction: string;
  responseSchema: Record<string, any>;
  preferSearch: boolean;
}): Promise<{ response: any; model: string }> {
  const plan = buildResilientChatbotPlan(params.preferSearch);
  let lastErr: any = null;

  for (let i = 0; i < plan.length; i++) {
    const { spec, delayBeforeMs, timeoutMs } = plan[i];
    if (delayBeforeMs > 0) {
      await sleepWithSignal(delayBeforeMs);
    }

    const thinkingConfig = buildThinkingConfigForModel(spec.model);
    const baseConfig: Record<string, any> = {
      systemInstruction: params.systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: params.responseSchema,
      ...(thinkingConfig ? { thinkingConfig } : {}),
      ...(spec.useSearch ? { tools: [{ googleSearch: {} }] } : {}),
    };

    try {
      const response = await withTimeout(
        params.ai.models.generateContent({
          model: spec.model,
          contents: params.prompt,
          config: baseConfig,
        }),
        timeoutMs,
        `${spec.model}${spec.useSearch ? ' (search)' : ''}`
      );
      return { response, model: spec.model };
    } catch (err: any) {
      lastErr = err;

      if (isApiKeyError(err)) {
        throw err;
      }

      if (spec.useSearch && isToolSchemaComboError(err)) {
        try {
          const response = await withTimeout(
            params.ai.models.generateContent({
              model: spec.model,
              contents: params.jsonFallbackPrompt,
              config: {
                systemInstruction: params.systemInstruction,
                ...(thinkingConfig ? { thinkingConfig } : {}),
                tools: [{ googleSearch: {} }],
              },
            }),
            timeoutMs,
            `${spec.model} (search-json)`
          );
          return { response, model: spec.model };
        } catch (fallbackErr: any) {
          lastErr = fallbackErr;
          if (isApiKeyError(fallbackErr)) throw fallbackErr;
          if (isRateLimitError(fallbackErr)) {
            markBucketRateLimited(spec);
          } else if (isTransientError(fallbackErr)) {
            markBucketTemporarilyUnavailable(spec);
          }
        }
      } else if (isRateLimitError(err)) {
        markBucketRateLimited(spec);
      } else if (isTransientError(err)) {
        markBucketTemporarilyUnavailable(spec);
      } else if (!isModelNotFoundError(err)) {
        throw err;
      }
    }
  }

  throw lastErr || new Error('Gemini request failed across available models.');
}

function extractGroundingSources(response: any): GroundingSource[] {
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const c of chunks) {
    const uri = c?.web?.uri;
    const title = c?.web?.title;
    if (typeof uri === 'string' && uri.startsWith('http') && !seen.has(uri)) {
      seen.add(uri);
      sources.push({
        uri,
        title: typeof title === 'string' && title.trim() ? title.trim() : uri,
      });
    }
  }
  return sources.slice(0, 8);
}

function extractJsonObject(raw: string): any {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('AI returned an unexpected response format.');
  }
}

function formatActiveStockNote(ctx?: ActiveStockContext | null): string {
  if (!ctx?.symbol) return '';
  const curr = ctx.currencySymbol || (ctx.market === 'US' ? '$' : '₹');
  const fmt = (n?: number | null) =>
    typeof n === 'number' && Number.isFinite(n) ? `${curr}${n.toFixed(2)}` : null;

  const parts: string[] = [
    `Active Stock in PredictX Dashboard: ${ctx.longName ? `${ctx.longName} (${ctx.symbol})` : ctx.symbol}`,
  ];
  if (ctx.market) parts.push(`Exchange/Market: ${ctx.market}`);
  if (ctx.sector) parts.push(`Sector: ${ctx.sector}`);
  if (typeof ctx.latestPrice === 'number' && Number.isFinite(ctx.latestPrice)) {
    const pct =
      typeof ctx.changePct === 'number' && Number.isFinite(ctx.changePct)
        ? ` (${ctx.changePct >= 0 ? '+' : ''}${ctx.changePct.toFixed(2)}% today)`
        : '';
    parts.push(`Live Price: ${curr}${ctx.latestPrice.toFixed(2)}${pct}`);
  }
  if (ctx.dayOpen != null && ctx.dayHigh != null && ctx.dayLow != null) {
    parts.push(`Latest Candle OHLC: Open ${fmt(ctx.dayOpen)}, High ${fmt(ctx.dayHigh)}, Low ${fmt(ctx.dayLow)}, Close ${fmt(ctx.latestPrice)}`);
  }
  if (ctx.week52High != null && ctx.week52Low != null) {
    parts.push(`52-Week Range: ${fmt(ctx.week52Low)} – ${fmt(ctx.week52High)}`);
  }
  if (ctx.signal) parts.push(`Technical Signal: ${ctx.signal}`);
  if (ctx.chartTimeframe || ctx.chartType) {
    const ov = Array.isArray(ctx.activeOverlays) && ctx.activeOverlays.length > 0 ? ` · Overlays: ${ctx.activeOverlays.join(', ')}` : '';
    const osc = ctx.activeOscillator ? ` · Oscillator: ${ctx.activeOscillator}` : '';
    parts.push(`Active Chart View: ${ctx.chartTimeframe || 'Daily'} ${ctx.chartType || 'Candlestick'}${ov}${osc}`);
  }
  const maBits = [
    ctx.sma20 != null ? `SMA20 ${fmt(ctx.sma20)}` : null,
    ctx.sma50 != null ? `SMA50 ${fmt(ctx.sma50)}` : null,
    ctx.sma200 != null ? `SMA200 ${fmt(ctx.sma200)}` : null,
    ctx.ema20 != null ? `EMA20 ${fmt(ctx.ema20)}` : null,
  ].filter(Boolean);
  if (maBits.length > 0) parts.push(`Moving Averages: ${maBits.join(' | ')}`);

  const bandBits = [
    ctx.bbUpper != null && ctx.bbLower != null ? `Bollinger Bands: ${fmt(ctx.bbLower)} – ${fmt(ctx.bbUpper)}` : null,
    ctx.supertrend != null ? `Supertrend: ${fmt(ctx.supertrend)}` : null,
    ctx.pivotP != null ? `Pivot: ${fmt(ctx.pivotP)}` : null,
    ctx.fib382 != null && ctx.fib618 != null ? `Fib 38.2%/61.8%: ${fmt(ctx.fib382)} / ${fmt(ctx.fib618)}` : null,
  ].filter(Boolean);
  if (bandBits.length > 0) parts.push(`Trend & Levels: ${bandBits.join(' | ')}`);

  const momBits = [
    typeof ctx.rsi14 === 'number' && Number.isFinite(ctx.rsi14) ? `RSI(14): ${ctx.rsi14.toFixed(1)}` : null,
    typeof ctx.macd === 'number' && Number.isFinite(ctx.macd)
      ? `MACD: ${ctx.macd.toFixed(2)}${typeof ctx.macdSignal === 'number' ? ` / Signal ${ctx.macdSignal.toFixed(2)}` : ''}${typeof ctx.macdHist === 'number' ? ` (Hist ${ctx.macdHist >= 0 ? '+' : ''}${ctx.macdHist.toFixed(2)})` : ''}`
      : null,
    typeof ctx.volume === 'number' && Number.isFinite(ctx.volume) ? `Volume: ${Math.round(ctx.volume).toLocaleString('en-IN')}` : null,
  ].filter(Boolean);
  if (momBits.length > 0) parts.push(`Momentum & Volume: ${momBits.join(' | ')}`);

  if (Array.isArray(ctx.patterns) && ctx.patterns.length > 0) {
    parts.push(`Detected Chart Patterns: ${ctx.patterns.slice(0, 4).join(' | ')}`);
  }
  if (Array.isArray(ctx.headlines) && ctx.headlines.length > 0) {
    parts.push(`Recent Headlines: ${ctx.headlines.slice(0, 3).join(' | ')}`);
  }
  return parts.join('\n');
}

const COMPANY_PROFILE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    companyName: { type: Type.STRING, description: 'Full official company name.' },
    ticker: {
      type: Type.STRING,
      description: 'Primary stock ticker & exchange (e.g. NSE: TATAMOTORS, NASDAQ: NVDA, or Unlisted / Upcoming IPO).',
    },
    sector: { type: Type.STRING, description: 'Primary industry and sector.' },
    headquarters: { type: Type.STRING, description: 'City and country of headquarters.' },
    foundedAndLeadership: {
      type: Type.STRING,
      description: 'Founding year and key current leadership (CEO / MD / Founder).',
    },
    whatTheyMake: {
      type: Type.STRING,
      description:
        'Plain-language explanation (2-4 sentences) of what products, goods, or services the company actually makes, manufactures, or delivers.',
    },
    businessModelSummary: {
      type: Type.STRING,
      description:
        'Detailed explanation (3-5 sentences) of how the company makes money, its target customers (B2B/B2C), distribution, and competitive moat.',
    },
    revenueSegments: {
      type: Type.ARRAY,
      description: '3 to 5 major revenue streams or business verticals.',
      items: {
        type: Type.OBJECT,
        properties: {
          segment: { type: Type.STRING },
          description: { type: Type.STRING },
          shareApprox: { type: Type.STRING, description: 'Approximate revenue share or role (e.g. ~42% of revenue, Core Growth Driver).' },
        },
        required: ['segment', 'description', 'shareApprox'],
      },
    },
    keyMetrics: {
      type: Type.ARRAY,
      description:
        '6 key business & financial metrics (e.g. Market Cap, Annual Revenue, Net Profit & Margin, P/E Ratio, ROE / ROCE, Debt-to-Equity) with explicit currency units and fiscal year.',
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          value: { type: Type.STRING },
          note: { type: Type.STRING, description: 'Brief context such as FY25, TTM, or YoY growth.' },
        },
        required: ['label', 'value', 'note'],
      },
    },
    majorCompetitors: {
      type: Type.ARRAY,
      description: '4 to 6 major direct competitors with ticker and concise positioning comparison.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          ticker: { type: Type.STRING },
          positioning: { type: Type.STRING, description: '1-sentence comparison of how this competitor overlaps or differs.' },
        },
        required: ['name', 'ticker', 'positioning'],
      },
    },
    keyStrengths: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 concise business strengths or moats.',
    },
    keyRisks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 concise business or financial risks.',
    },
  },
  required: [
    'companyName',
    'ticker',
    'sector',
    'headquarters',
    'foundedAndLeadership',
    'whatTheyMake',
    'businessModelSummary',
    'revenueSegments',
    'keyMetrics',
    'majorCompetitors',
    'keyStrengths',
    'keyRisks',
  ],
};

export async function fetchCompanyBusinessProfile(
  rawCompany: string,
  activeStock?: ActiveStockContext | null,
  force = false
): Promise<{ status: number; payload: { ok: boolean; profile?: CompanyBusinessProfile; error?: string; code?: string } }> {
  const company = rawCompany.trim().slice(0, 140);
  if (!company) {
    return {
      status: 400,
      payload: { ok: false, code: 'INVALID_INPUT', error: 'Please enter a company name or stock ticker to research.' },
    };
  }

  const cacheKey = company.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!force) {
    const cached = profileCache.get(cacheKey);
    if (cached && Date.now() - cached.at < PROFILE_CACHE_TTL_MS) {
      return { status: 200, payload: { ok: true, profile: cached.data } };
    }
  }

  const existingInFlight = !force ? inFlightProfiles.get(cacheKey) : undefined;
  if (existingInFlight) {
    return existingInFlight;
  }

  const runProfileFetch = async (): Promise<{
    status: number;
    payload: { ok: boolean; profile?: CompanyBusinessProfile; error?: string; code?: string };
  }> => {
    const { ai } = getGeminiClient();
    if (!ai) {
      const liveResult = await fetchLivePublicCompanyProfile(company, activeStock);
      if (liveResult.payload.ok && liveResult.payload.profile) {
        profileCache.set(cacheKey, { at: Date.now(), data: liveResult.payload.profile });
      }
      return liveResult;
    }

    const contextBlock = formatActiveStockNote(activeStock);
    const prompt = [
      `Concise equity research profile for: "${company}".`,
      contextBlock ? `\nDashboard context (only if same company):\n${contextBlock}` : '',
      `Keep every field sharp and concise (1-2 sentences each):`,
      `1. What they make/sell. 2. Business model & moat. 3. 3-4 major revenue segments.`,
      `4. 6 key metrics with units (₹ Cr / $B / %) and period; say "Not disclosed" if unknown.`,
      `5. 4 direct competitors with ticker & 1-line positioning. 6. 3 strengths and 3 risks.`,
    ]
      .filter(Boolean)
      .join('\n');

    const jsonFallbackPrompt = `${prompt}\n\nReturn strictly a valid JSON object with fields: companyName, ticker, sector, headquarters, foundedAndLeadership, whatTheyMake, businessModelSummary, revenueSegments ([{segment, description, shareApprox}]), keyMetrics ([{label, value, note}]), majorCompetitors ([{name, ticker, positioning}]), keyStrengths (string[]), keyRisks (string[]).`;

    try {
      const { response, model } = await generateStructuredWithCascade({
        ai,
        prompt,
        jsonFallbackPrompt,
        systemInstruction:
          'You are PredictX AI, a fast equity research analyst. Be accurate and concise. Never fabricate numbers; write "Not disclosed" if unavailable. Return strictly valid JSON matching the schema.',
        responseSchema: COMPANY_PROFILE_SCHEMA,
        preferSearch: shouldUseSearchGroundingForProfile(company),
      });

      const parsed = extractJsonObject(response.text || '{}');
      const sources = extractGroundingSources(response);

      const profile: CompanyBusinessProfile = {
        companyName: String(parsed.companyName || company).trim(),
        ticker: String(parsed.ticker || 'N/A').trim(),
        sector: String(parsed.sector || 'General').trim(),
        headquarters: String(parsed.headquarters || 'Not disclosed').trim(),
        foundedAndLeadership: String(parsed.foundedAndLeadership || 'Not disclosed').trim(),
        whatTheyMake: String(parsed.whatTheyMake || '').trim(),
        businessModelSummary: String(parsed.businessModelSummary || '').trim(),
        revenueSegments: Array.isArray(parsed.revenueSegments)
          ? parsed.revenueSegments.slice(0, 6).map((s: any) => ({
              segment: String(s?.segment || '').trim(),
              description: String(s?.description || '').trim(),
              shareApprox: String(s?.shareApprox || '').trim(),
            }))
          : [],
        keyMetrics: Array.isArray(parsed.keyMetrics)
          ? parsed.keyMetrics.slice(0, 8).map((m: any) => ({
              label: String(m?.label || '').trim(),
              value: String(m?.value || 'N/A').trim(),
              note: String(m?.note || '').trim(),
            }))
          : [],
        majorCompetitors: Array.isArray(parsed.majorCompetitors)
          ? parsed.majorCompetitors.slice(0, 6).map((c: any) => ({
              name: String(c?.name || '').trim(),
              ticker: String(c?.ticker || 'Private').trim(),
              positioning: String(c?.positioning || '').trim(),
            }))
          : [],
        keyStrengths: Array.isArray(parsed.keyStrengths)
          ? parsed.keyStrengths.map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 4)
          : [],
        keyRisks: Array.isArray(parsed.keyRisks)
          ? parsed.keyRisks.map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 4)
          : [],
        sources,
        model,
        generatedAt: new Date().toISOString(),
      };

      profileCache.set(cacheKey, { at: Date.now(), data: profile });
      return { status: 200, payload: { ok: true, profile } };
    } catch (err: any) {
      if (isTransientError(err) || isRateLimitError(err)) {
        const liveResult = await fetchLivePublicCompanyProfile(company, activeStock).catch(() => null);
        if (liveResult?.payload.ok && liveResult.payload.profile) {
          const fallbackProfile: CompanyBusinessProfile = {
            ...liveResult.payload.profile,
            model: 'Live Market Data (Yahoo Finance & Wikipedia — Gemini 503 fallback)',
          };
          return { status: 200, payload: { ok: true, profile: fallbackProfile } };
        }
      }
      const mapped = mapChatbotGeminiError(err);
      return { status: mapped.status, payload: { ok: false, code: mapped.code, error: mapped.message } };
    }
  };

  const promise = runProfileFetch().finally(() => {
    inFlightProfiles.delete(cacheKey);
  });
  inFlightProfiles.set(cacheKey, promise);
  return promise;
}

export async function streamPredictXChatResponse(params: {
  messages: ChatTurnMessage[];
  activeStock?: ActiveStockContext | null;
  language?: string;
  signal?: AbortSignal;
  onDelta: (chunkText: string) => void;
  onDone: (sources: GroundingSource[], model: string) => void;
  onError: (status: number, code: string, message: string) => void;
}): Promise<void> {
  const { messages, activeStock, language, signal, onDelta, onDone, onError } = params;

  const { ai } = getGeminiClient();
  if (!ai) {
    try {
      const liveAnswer = await answerChatWithLivePublicData({ messages, activeStock });
      onDelta(liveAnswer.text);
      onDone(liveAnswer.sources, liveAnswer.model);
    } catch (liveErr: any) {
      onError(502, 'LIVE_RESEARCH_FAILED', liveErr?.message || 'Unable to fetch live public market data right now.');
    }
    return;
  }

  const cleanHistory = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string' && m.text.trim())
    .slice(-12);

  if (cleanHistory.length === 0) {
    onError(400, 'INVALID_INPUT', 'Message cannot be empty.');
    return;
  }

  const quickCacheKey =
    cleanHistory.length === 1
      ? `${language || 'en'}:${activeStock?.symbol || ''}:${cleanHistory[0].text.trim().toLowerCase()}`
      : '';
  if (quickCacheKey) {
    const cachedChat = chatQuickCache.get(quickCacheKey);
    if (cachedChat && Date.now() - cachedChat.at < CHAT_QUICK_CACHE_TTL_MS) {
      onDelta(cachedChat.text);
      onDone(cachedChat.sources, cachedChat.model);
      return;
    }
  }

  const contents: Content[] = cleanHistory.map((m) => ({
    role: m.role,
    parts: [{ text: m.text.trim() }],
  }));

  const activeNote = formatActiveStockNote(activeStock);
  const langInstruction =
    language === 'hi'
      ? 'Reply in natural Hindi/Hinglish if the user writes in Hindi/Hinglish, otherwise crisp English.'
      : 'Reply in the same language the user writes in (English, Hindi, or Hinglish).';

  const systemInstruction = [
    'You are PredictX AI, a fast, sharp equity & technical chart research assistant inside the PredictX stock dashboard.',
    '- Answer directly and concisely using clean Markdown (bold headings, crisp bullets, compact tables for comparisons). Avoid filler or long preambles.',
    '- Cover what any Indian (NSE/BSE/IPO) or global company makes, its business model, key metrics, competitors, and catalysts.',
    '- When the user asks to show or explain the chart (e.g., "chart dikhao", "explain chart", "overview ke sath chart"), ALWAYS structure your answer into two crisp sections using the exact live numbers in Active Dashboard Stock Context: **1) Stock Overview** (company, live price & today change, overall signal, 52W range) and **2) Chart & Technical Explanation** (trend vs SMA20/SMA50/SMA200, Bollinger Bands/Supertrend, RSI & MACD momentum, detected candlestick patterns, and key support/resistance levels to watch).',
    '- When the user asks specifically to summarize visible chart patterns, write a clear, natural-language narrative explaining the visible candlestick/price-action patterns, their combined bullish/bearish/indecisive bias alongside active indicators, and key confirmation or invalidation levels to watch.',
    '- Never fabricate financial numbers; state clearly if a figure is unavailable. Keep answers scannable (~150-300 words unless deep detail is requested).',
    langInstruction,
    activeNote ? `\nActive Dashboard Stock Context:\n${activeNote}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const preferSearch = shouldUseSearchGroundingForChat(cleanHistory);
  const plan = buildResilientChatbotPlan(preferSearch);
  let lastErr: any = null;

  for (let i = 0; i < plan.length; i++) {
    if (signal?.aborted) return;

    const { spec, delayBeforeMs, timeoutMs } = plan[i];
    if (delayBeforeMs > 0) {
      try {
        await sleepWithSignal(delayBeforeMs, signal);
      } catch {
        return;
      }
    }

    const thinkingConfig = buildThinkingConfigForModel(spec.model);
    let emittedAnyDelta = false;
    let fullText = '';

    try {
      const stream = await withTimeout(
        ai.models.generateContentStream({
          model: spec.model,
          contents,
          config: {
            systemInstruction,
            ...(spec.useSearch ? { tools: [{ googleSearch: {} }] } : {}),
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        }),
        timeoutMs,
        `${spec.model} stream`
      );

      const sourceMap = new Map<string, GroundingSource>();

      for await (const chunk of stream) {
        if (signal?.aborted) return;
        const piece = chunk.text;
        if (piece) {
          emittedAnyDelta = true;
          fullText += piece;
          onDelta(piece);
        }
        const chunkSources = extractGroundingSources(chunk);
        for (const s of chunkSources) {
          if (!sourceMap.has(s.uri)) sourceMap.set(s.uri, s);
        }
      }

      const sources = Array.from(sourceMap.values()).slice(0, 8);
      if (quickCacheKey && fullText.trim()) {
        if (chatQuickCache.size > 120) chatQuickCache.clear();
        chatQuickCache.set(quickCacheKey, { at: Date.now(), text: fullText, sources, model: spec.model });
      }
      onDone(sources, spec.model);
      return;
    } catch (err: any) {
      if (signal?.aborted || err?.name === 'AbortError') return;
      lastErr = err;

      if (emittedAnyDelta || isApiKeyError(err)) {
        const mapped = mapChatbotGeminiError(err);
        onError(mapped.status, mapped.code, mapped.message);
        return;
      }

      if (isRateLimitError(err)) {
        markBucketRateLimited(spec);
      } else if (isTransientError(err)) {
        markBucketTemporarilyUnavailable(spec);
      } else if (!isModelNotFoundError(err) && !(spec.useSearch && isToolSchemaComboError(err))) {
        const mapped = mapChatbotGeminiError(err);
        onError(mapped.status, mapped.code, mapped.message);
        return;
      }
    }
  }

  if (lastErr && (isTransientError(lastErr) || isRateLimitError(lastErr))) {
    try {
      const liveAnswer = await answerChatWithLivePublicData({
        messages: cleanHistory,
        activeStock,
        fallbackReason: 'gemini_busy',
      });
      if (liveAnswer.foundLiveRecord) {
        onDelta(liveAnswer.text);
        onDone(liveAnswer.sources, liveAnswer.model);
        return;
      }
    } catch {
    }
  }

  const mapped = mapChatbotGeminiError(lastErr);
  onError(mapped.status, mapped.code, mapped.message);
}

const NEWS_SUMMARY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    overallTone: {
      type: Type.STRING,
      description: 'Overall news tone across the latest headlines: exactly one of Positive, Mixed, Neutral, or Cautious.',
    },
    points: {
      type: Type.ARRAY,
      description: 'Exactly 3 crisp, non-redundant key takeaways summarizing the latest company developments.',
      items: {
        type: Type.OBJECT,
        properties: {
          headline: {
            type: Type.STRING,
            description: 'Short, scannable 5-10 word title for this development.',
          },
          summary: {
            type: Type.STRING,
            description: '1-2 concise sentences explaining what happened and why it matters to investors.',
          },
          impact: {
            type: Type.STRING,
            description: 'Sentiment impact for this point: exactly one of Positive, Neutral, or Negative.',
          },
          sourcePublisher: {
            type: Type.STRING,
            description: 'Publisher name from the headline or grounded news source.',
          },
          sourceUrl: {
            type: Type.STRING,
            description: 'Direct URL of the matching headline if supplied, or empty string.',
          },
        },
        required: ['headline', 'summary', 'impact', 'sourcePublisher', 'sourceUrl'],
      },
    },
  },
  required: ['overallTone', 'points'],
};

function normalizeOverallTone(raw: unknown): ActiveStockNewsSummary['overallTone'] {
  const s = String(raw || '').toLowerCase();
  if (s.includes('pos') || s.includes('bull')) return 'Positive';
  if (s.includes('caut') || s.includes('neg') || s.includes('bear')) return 'Cautious';
  if (s.includes('mix')) return 'Mixed';
  return 'Neutral';
}

function normalizePointImpact(raw: unknown): NewsSummaryPoint['impact'] {
  const s = String(raw || '').toLowerCase();
  if (s.includes('pos') || s.includes('bull')) return 'Positive';
  if (s.includes('neg') || s.includes('bear') || s.includes('caut')) return 'Negative';
  return 'Neutral';
}

export async function summarizeActiveStockNews(params: {
  symbol: string;
  companyName?: string;
  market?: string;
  headlines?: HeadlineInput[];
  language?: string;
  force?: boolean;
}): Promise<{
  status: number;
  payload: { ok: boolean; summary?: ActiveStockNewsSummary; error?: string; code?: string };
}> {
  const symbol = String(params.symbol || '').trim().toUpperCase().slice(0, 32);
  const companyName = String(params.companyName || symbol).trim().slice(0, 120);
  const market = String(params.market || 'NSE').trim().toUpperCase().slice(0, 16);
  const language = params.language === 'hi' ? 'hi' : 'en';

  if (!symbol && !companyName) {
    return {
      status: 400,
      payload: { ok: false, code: 'INVALID_INPUT', error: 'An active stock symbol is required to summarize news.' },
    };
  }

  const cleanHeadlines = (Array.isArray(params.headlines) ? params.headlines : [])
    .filter((h) => h && typeof h.title === 'string' && h.title.trim().length > 4)
    .slice(0, 10)
    .map((h) => ({
      title: h.title.trim(),
      publisher: String(h.publisher || 'News').trim(),
      link: typeof h.link === 'string' && /^https?:\/\//i.test(h.link) ? h.link.trim() : '',
      time: typeof h.time === 'number' && Number.isFinite(h.time) ? h.time : null,
    }));

  const firstTitleKey = cleanHeadlines[0]?.title?.slice(0, 48).toLowerCase() || 'search';
  const cacheKey = `${symbol}_${market}_${language}_${cleanHeadlines.length}_${firstTitleKey}`;

  if (!params.force) {
    const cached = newsSummaryCache.get(cacheKey);
    if (cached && Date.now() - cached.at < NEWS_SUMMARY_CACHE_TTL_MS) {
      return { status: 200, payload: { ok: true, summary: cached.data } };
    }
  }

  const existingInFlight = !params.force ? inFlightNews.get(cacheKey) : undefined;
  if (existingInFlight) {
    return existingInFlight;
  }

  const runNewsSummary = async (): Promise<{
    status: number;
    payload: { ok: boolean; summary?: ActiveStockNewsSummary; error?: string; code?: string };
  }> => {
    const { ai } = getGeminiClient();
    if (!ai) {
      const liveSummary = await buildLivePublicNewsSummary({
        symbol,
        companyName,
        market,
        headlines: cleanHeadlines,
      });
      if (liveSummary.payload.ok && liveSummary.payload.summary) {
        newsSummaryCache.set(cacheKey, { at: Date.now(), data: liveSummary.payload.summary });
      }
      return liveSummary;
    }

    const headlinesBlock =
      cleanHeadlines.length > 0
        ? cleanHeadlines
            .map((h, i) => {
              const dateStr = h.time
                ? new Date(h.time > 1e12 ? h.time : h.time * 1000).toISOString().slice(0, 10)
                : 'Recent';
              return `${i + 1}. [${h.publisher} | ${dateStr}] ${h.title}${h.link ? ` (URL: ${h.link})` : ''}`;
            })
            .join('\n')
        : 'No cached headlines were passed from the client — use Google Search to retrieve the latest real news headlines for this company.';

    const langRule =
      language === 'hi'
        ? 'Write the headline and summary fields in clear, natural Hindi/Hinglish (easy for Indian retail investors to read), while keeping overallTone and impact strictly in English enum values.'
        : 'Write the headline and summary fields in crisp, plain English.';

    const prompt = [
      `Create a strictly 3-point summary of the latest news headlines and recent company developments for **${companyName}** (${symbol} · ${market}).`,
      `\nLatest News Headlines Available:\n${headlinesBlock}`,
      `\nInstructions:`,
      `- Return EXACTLY 3 distinct, non-redundant points highlighting the most material recent developments (earnings, contracts/orders, regulatory updates, product launches, management moves, or stock catalysts).`,
      `- Prioritize the supplied headlines above; if fewer than 3 distinct topics are in the supplied headlines, supplement with verified latest news via Google Search when available.`,
      `- When a point corresponds to one of the supplied headlines, copy its exact publisher into sourcePublisher and its exact URL into sourceUrl.`,
      `- Never invent news events or dates.`,
      `- ${langRule}`,
    ].join('\n');

    const jsonFallbackPrompt = `${prompt}\n\nReturn strictly a valid JSON object with fields: overallTone ("Positive"|"Mixed"|"Neutral"|"Cautious") and points (array of 3 objects with headline, summary, impact, sourcePublisher, sourceUrl).`;

    try {
      const preferSearch = cleanHeadlines.length < 3;
      const { response, model } = await generateStructuredWithCascade({
        ai,
        prompt,
        jsonFallbackPrompt,
        systemInstruction:
          'You are PredictX AI, an equity news analyst. Distill the latest company headlines into exactly 3 concise, investor-relevant takeaways without hallucinating events. Return strictly valid JSON matching the schema.',
        responseSchema: NEWS_SUMMARY_SCHEMA,
        preferSearch,
      });

      const parsed = extractJsonObject(response.text || '{}');
      const sources = extractGroundingSources(response);

      const rawPoints = Array.isArray(parsed.points) ? parsed.points : [];
      const points: NewsSummaryPoint[] = rawPoints
        .slice(0, 3)
        .map((p: any, idx: number) => {
          const fallbackHeadline = cleanHeadlines[idx];
          const urlCandidate = String(p?.sourceUrl || '').trim();
          const validUrl = /^https?:\/\//i.test(urlCandidate)
            ? urlCandidate
            : fallbackHeadline?.link || '';
          return {
            headline: String(p?.headline || fallbackHeadline?.title || `Development ${idx + 1}`).trim(),
            summary: String(p?.summary || '').trim(),
            impact: normalizePointImpact(p?.impact),
            sourcePublisher: String(p?.sourcePublisher || fallbackHeadline?.publisher || 'Market News').trim(),
            sourceUrl: validUrl,
          };
        })
        .filter((p: NewsSummaryPoint) => p.headline && p.summary);

      const summary: ActiveStockNewsSummary = {
        companyName,
        symbol,
        market,
        overallTone: normalizeOverallTone(parsed.overallTone),
        headlineCount: cleanHeadlines.length > 0 ? cleanHeadlines.length : Math.max(points.length, sources.length),
        points,
        headlinesUsed: cleanHeadlines.slice(0, 6),
        sources,
        model,
        generatedAt: new Date().toISOString(),
      };

      newsSummaryCache.set(cacheKey, { at: Date.now(), data: summary });
      return { status: 200, payload: { ok: true, summary } };
    } catch (err: any) {
      if (isTransientError(err) || isRateLimitError(err)) {
        const liveSummary = await buildLivePublicNewsSummary({
          symbol,
          companyName,
          market,
          headlines: cleanHeadlines,
        }).catch(() => null);
        if (liveSummary?.payload.ok && liveSummary.payload.summary) {
          const fallbackSummary: ActiveStockNewsSummary = {
            ...liveSummary.payload.summary,
            model: 'Live News Feed (Gemini 503 fallback)',
          };
          return { status: 200, payload: { ok: true, summary: fallbackSummary } };
        }
      }
      const mapped = mapChatbotGeminiError(err);
      return { status: mapped.status, payload: { ok: false, code: mapped.code, error: mapped.message } };
    }
  };

  const promise = runNewsSummary().finally(() => {
    inFlightNews.delete(cacheKey);
  });
  inFlightNews.set(cacheKey, promise);
  return promise;
}
