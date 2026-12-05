import type { AnalysisResult } from '../types';
import { detectPatterns } from './patterns';
import { getChartViewState } from './chartStateCache';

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

export interface ChatTurnPayload {
  role: 'user' | 'model';
  text: string;
}

export interface ActiveStockSnapshot {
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

export function buildActiveStockSnapshot(
  data?: AnalysisResult | null,
  headlines?: Array<{ title?: string }>
): ActiveStockSnapshot | undefined {
  if (!data) return undefined;
  const df = Array.isArray(data.df) ? data.df : [];
  const last = df.length > 0 ? df[df.length - 1] : undefined;
  const chartView = getChartViewState(data.displaySymbol, data.market);
  const detected = df.length >= 3 ? detectPatterns(df).slice(0, 4) : [];

  return {
    symbol: data.displaySymbol,
    longName: data.info?.longName || data.displaySymbol,
    market: data.market,
    sector: data.info?.sector,
    latestPrice: typeof data.latestPrice === 'number' ? data.latestPrice : undefined,
    changePct: typeof data.changePct === 'number' ? data.changePct : undefined,
    currencySymbol: data.currencySymbol,
    signal: data.signal,
    rsi14: typeof last?.rsi14 === 'number' ? last.rsi14 : null,
    sma20: typeof last?.sma20 === 'number' ? last.sma20 : null,
    sma50: typeof last?.sma50 === 'number' ? last.sma50 : null,
    sma200: typeof last?.sma200 === 'number' ? last.sma200 : null,
    ema20: typeof last?.ema20 === 'number' ? last.ema20 : null,
    bbUpper: typeof last?.bbUpper === 'number' ? last.bbUpper : null,
    bbLower: typeof last?.bbLower === 'number' ? last.bbLower : null,
    supertrend: typeof last?.supertrend === 'number' ? last.supertrend : null,
    macd: typeof last?.macd === 'number' ? last.macd : null,
    macdSignal: typeof last?.macdSignal === 'number' ? last.macdSignal : null,
    macdHist: typeof last?.macdHist === 'number' ? last.macdHist : null,
    pivotP: typeof last?.pivotP === 'number' ? last.pivotP : null,
    fib382: typeof last?.fib382 === 'number' ? last.fib382 : null,
    fib618: typeof last?.fib618 === 'number' ? last.fib618 : null,
    volume: typeof last?.volume === 'number' ? last.volume : null,
    dayOpen: typeof last?.open === 'number' ? last.open : null,
    dayHigh: typeof last?.high === 'number' ? last.high : null,
    dayLow: typeof last?.low === 'number' ? last.low : null,
    week52High: typeof data.info?.fiftyTwoWeekHigh === 'number' ? data.info.fiftyTwoWeekHigh : null,
    week52Low: typeof data.info?.fiftyTwoWeekLow === 'number' ? data.info.fiftyTwoWeekLow : null,
    patterns: detected.map((p) => `${p.name} (${p.type}, ${p.date})`),
    chartTimeframe: chartView.timeframe,
    chartType: chartView.chartType,
    activeOverlays: chartView.overlays,
    activeOscillator: chartView.oscillator,
    headlines: Array.isArray(headlines)
      ? headlines.map((h) => h.title || '').filter(Boolean).slice(0, 3)
      : undefined,
  };
}

export async function fetchCompanyBusinessIntelligence(
  company: string,
  activeStock?: ActiveStockSnapshot,
  force = false
): Promise<{
  ok: boolean;
  profile?: CompanyBusinessProfile;
  error?: string;
  code?: string;
}> {
  const res = await fetch('/api/ai/company-profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company, activeStock, force }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.ok) {
    return {
      ok: false,
      code: json?.code || 'AI_REQUEST_FAILED',
      error: json?.error || `Unable to fetch company business profile (HTTP ${res.status}).`,
    };
  }
  return { ok: true, profile: json.profile as CompanyBusinessProfile };
}

export async function streamPredictXChat(
  params: {
    messages: ChatTurnPayload[];
    activeStock?: ActiveStockSnapshot;
    language?: string;
    signal?: AbortSignal;
  },
  callbacks: {
    onDelta: (chunk: string) => void;
    onDone: (sources: GroundingSource[], model?: string) => void;
    onError: (error: string, code?: string) => void;
  }
): Promise<void> {
  try {
    const res = await fetch('/api/ai/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: params.messages,
        activeStock: params.activeStock,
        language: params.language,
      }),
      signal: params.signal,
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      callbacks.onError(
        errJson?.error || `PredictX AI request failed (HTTP ${res.status}).`,
        errJson?.code
      );
      return;
    }

    if (!res.body) {
      callbacks.onError('Streaming response was empty. Please try again.');
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';

      for (const frame of frames) {
        const dataLines = frame
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim());
        if (dataLines.length === 0) continue;
        const rawJson = dataLines.join('\n');
        try {
          const evt = JSON.parse(rawJson);
          if (evt.type === 'delta' && typeof evt.text === 'string') {
            callbacks.onDelta(evt.text);
          } else if (evt.type === 'done') {
            finished = true;
            callbacks.onDone(Array.isArray(evt.sources) ? evt.sources : [], evt.model);
          } else if (evt.type === 'error') {
            finished = true;
            callbacks.onError(evt.error || 'PredictX AI encountered an error.', evt.code);
          }
        } catch {
        }
      }
    }

    if (!finished) {
      callbacks.onDone([]);
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      callbacks.onDone([]);
      return;
    }
    callbacks.onError(err?.message || 'Unable to reach PredictX AI service.');
  }
}

const BUSINESS_PROFILE_INTENT_RE =
  /\b(business\s*model|bussiness\s*model|business\s*metrics|key\s*metrics|competitors?|rivals?|company\s*(?:profile|overview|brief|summary|details|info|information)|what\s+(?:does|do)\s+.+?\s+(?:make|made|manufacture|sell|produce|do|build)|(?:what\s+is\s+)?(?:the\s+)?(?:business|bussiness)\s+of\s+[a-z0-9]|about\s+(?:their|there|its|the)?\s*(?:business|bussiness)|kya\s+(?:banati|karti|kaam))\b/i;

const GENERIC_NON_COMPANY_WORDS = new Set([
  'the', 'a', 'an', 'this', 'that', 'their', 'there', 'they', 'it', 'its', 'company', 'stock',
  'share', 'ipo', 'business', 'bussiness', 'model', 'metrics', 'key', 'major', 'competitors',
  'competitor', 'rivals', 'rival', 'about', 'for', 'of', 'on', 'in', 'me', 'us', 'please',
  'give', 'tell', 'show', 'explain', 'what', 'does', 'do', 'make', 'made', 'manufacture',
  'produce', 'sell', 'overview', 'profile', 'summary', 'details', 'info', 'information', 'and',
  'with', 'how', 'is', 'are', 'kya', 'banati', 'karti', 'hai', 'ke', 'ki', 'ka', 'bare', 'mein',
]);

export function detectBusinessProfileQuery(
  rawQuery: string,
  activeStockName?: string
): { isProfileQuery: boolean; companyName: string | null } {
  const q = rawQuery.trim();
  if (!BUSINESS_PROFILE_INTENT_RE.test(q)) {
    return { isProfileQuery: false, companyName: null };
  }

  const patterns: RegExp[] = [
    /what\s+(?:does|do)\s+([a-z0-9&.,'\-\s]{2,45}?)\s+(?:make|made|manufacture|produce|sell|build|do)\b/i,
    /(?:business\s*model|bussiness\s*model|business|bussiness|competitors?|business\s*metrics|key\s*metrics|company\s*(?:profile|overview|brief|info|details|summary))\s+(?:of|for|about)\s+([a-z0-9&.,'\-\s]{2,45})/i,
    /(?:tell\s+me\s+about|explain|research|analyze|profile|overview\s+of|info\s+about|information\s+about)\s+([a-z0-9&.,'\-\s]{2,45}?)(?:'s)?\s+(?:business|bussiness|products|competitors|metrics|company)/i,
    /^([a-z0-9&.,'\-\s]{2,40}?)(?:'s)?\s+(?:business\s*model|bussiness\s*model|competitors?|business\s*metrics|company\s*profile|business\s*overview)/i,
  ];

  for (const re of patterns) {
    const m = q.match(re);
    if (m?.[1]) {
      const cleaned = m[1]
        .replace(/\b(company|stock|share|ltd|limited|ipo|the|a|an)\b/gi, ' ')
        .replace(/[?!.,]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const tokens = cleaned.toLowerCase().split(/\s+/).filter((t) => t && !GENERIC_NON_COMPANY_WORDS.has(t));
      if (tokens.length > 0 && cleaned.length >= 2) {
        return { isProfileQuery: true, companyName: cleaned };
      }
    }
  }

  if (activeStockName && /\b(they|their|there|this\s+company|this\s+stock|it|its)\b/i.test(q)) {
    return { isProfileQuery: true, companyName: activeStockName };
  }

  return { isProfileQuery: false, companyName: null };
}

export interface HeadlinePayload {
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

export async function fetchActiveStockNewsSummary(params: {
  symbol: string;
  companyName?: string;
  market?: string;
  headlines?: HeadlinePayload[];
  language?: string;
  force?: boolean;
}): Promise<{
  ok: boolean;
  summary?: ActiveStockNewsSummary;
  error?: string;
  code?: string;
}> {
  const res = await fetch('/api/ai/news-summary', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.ok) {
    return {
      ok: false,
      code: json?.code || 'AI_REQUEST_FAILED',
      error: json?.error || `Unable to summarize recent news headlines (HTTP ${res.status}).`,
    };
  }
  return { ok: true, summary: json.summary as ActiveStockNewsSummary };
}

const RECENT_DEVELOPMENTS_INTENT_RE =
  /\b(recent\s+(?:company\s+)?developments?|latest\s+(?:company\s+)?developments?|company\s+developments?|recent\s+(?:news|updates?|events?|announcements?|catalysts?|happenings?)|latest\s+(?:news|headlines?|updates?|announcements?|buzz)|top\s+(?:news|headlines?)|news\s+summary|headline\s+summary|summarize\s+(?:the\s+)?(?:latest\s+|recent\s+)?(?:news|headlines?)|what(?:'s|\s+is)\s+(?:new|happening|going\s+on|the\s+latest)|what\s+happened\s+recently|any\s+(?:recent|latest|new)\s+(?:news|updates?|developments?)|taza\s+khabar|latest\s+samachar|hal\s+hi\s+mein|kya\s+chal\s+raha|naya\s+update)\b/i;

const GENERIC_TARGET_WORDS = new Set([
  'this', 'the', 'that', 'my', 'our', 'current', 'active', 'company', 'stock', 'share',
  'it', 'its', 'them', 'they', 'today', 'now', 'recently', 'lately', 'week', 'month',
  'quarter', 'market', 'markets', 'here', 'me', 'us',
]);

export function detectRecentDevelopmentsQuery(
  rawQuery: string,
  activeStockSymbol?: string,
  activeStockName?: string
): boolean {
  if (!activeStockSymbol?.trim()) return false;
  const q = rawQuery.trim();
  if (!RECENT_DEVELOPMENTS_INTENT_RE.test(q)) return false;

  if (/\b(vs|versus|compare)\b/i.test(q)) return false;

  const explicitTargetMatch = q.match(
    /\b(?:for|about|of|on|with|at)\s+([a-z0-9&.,'\-\s]{2,42}?)(?:[?!.,]|$|\b(?:stock|share|company|ltd|limited|today|now|recently|lately|this\s+week|this\s+month)\b)/i
  );

  if (explicitTargetMatch?.[1]) {
    const mentioned = explicitTargetMatch[1].trim().toLowerCase();
    const mentionedTokens = mentioned
      .split(/\s+/)
      .map((t) => t.replace(/[^a-z0-9]/g, ''))
      .filter((t) => t.length >= 2 && !GENERIC_TARGET_WORDS.has(t));

    if (mentionedTokens.length > 0) {
      const symNorm = activeStockSymbol.toLowerCase().replace(/[^a-z0-9]/g, '');
      const nameNorm = (activeStockName || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
      const nameTokens = nameNorm
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !['ltd', 'limited', 'inc', 'corp', 'corporation', 'india', 'industries', 'enterprises'].includes(t));

      const matchesActive = mentionedTokens.some(
        (t) =>
          t === symNorm ||
          (symNorm.length >= 3 && (symNorm.includes(t) || t.includes(symNorm))) ||
          nameTokens.some((nt) => nt === t || (nt.length >= 4 && (nt.startsWith(t) || t.startsWith(nt))))
      );

      if (!matchesActive) return false;
    }
  }

  return true;
}

