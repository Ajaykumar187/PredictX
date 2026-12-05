import { GoogleGenAI, Type } from '@google/genai';
import {
  PRIMARY_GEMINI_MODEL,
  buildModelCascade,
  buildThinkingConfigForModel,
  extractRetryDelayMs,
  getSharedGeminiClient,
  isApiKeyError,
  isModelNotFoundError,
  isRateLimitError,
  isToolSchemaComboError,
  isTransientError,
  mapGeminiApiError,
  markBucketRateLimited,
  sleepWithSignal,
} from './geminiClient.js';

export interface IPOFundamentalInput {
  name: string;
  sector?: string;
  category: 'Mainboard' | 'SME';
  status?: string;
  priceLow?: number | null;
  priceHigh?: number | null;
  issueSizeCr?: number | null;
  lotSize?: number | null;
  hasAnchorBook?: boolean;
  subscriptionX?: number | null;
  qibSubX?: number | null;
  niiSubX?: number | null;
  retailSubX?: number | null;
  revenueCr?: number | null;
  revenueGrowthPct?: number | null;
  profitMarginPct?: number | null;
  debtToEquity?: number | null;
}

export interface IPOAIGroundingSource {
  title: string;
  uri: string;
}

export interface IPOAIPrediction {
  name: string;
  predictedGainPct: number;
  gainLowPct: number;
  gainHighPct: number;
  predictedListingPrice: number | null;
  confidencePct: number;
  verdict: 'Strong Apply' | 'Apply' | 'Neutral' | 'Avoid';
  fundamentalGrade: 'Strong' | 'Stable' | 'Weak';
  fundamentals: {
    revenueSummary: string;
    profitMarginSummary: string;
    debtRatioSummary: string;
  };
  rationale: string;
  sources: IPOAIGroundingSource[];
  model: string;
  generatedAt: string;
}

export interface IPOAIBatchResult {
  ok: boolean;
  predictions: Record<string, IPOAIPrediction>;
  sources: IPOAIGroundingSource[];
  model: string;
  generatedAt: string;
  cachedCount?: number;
  error?: string;
  code?: string;
}

const AI_MODEL = PRIMARY_GEMINI_MODEL;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const aiCache = new Map<string, { at: number; data: IPOAIPrediction }>();

function normKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function makeCacheKey(ipo: IPOFundamentalInput): string {
  const customPart = [
    ipo.revenueCr ?? '',
    ipo.revenueGrowthPct ?? '',
    ipo.profitMarginPct ?? '',
    ipo.debtToEquity ?? '',
  ].join('|');
  return `${normKey(ipo.name)}:${ipo.priceHigh ?? 0}:${ipo.subscriptionX ?? ''}:${ipo.qibSubX ?? ''}:${customPart}`;
}

function getClient(): { ai: GoogleGenAI | null; error?: string; code?: string } {
  const { ai, error, code } = getSharedGeminiClient();
  return { ai, error, code };
}

function mapGeminiError(err: any): { status: number; code: string; message: string } {
  return mapGeminiApiError(err, AI_MODEL);
}

function extractGroundingSources(response: any): IPOAIGroundingSource[] {
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: IPOAIGroundingSource[] = [];
  for (const chunk of chunks) {
    const uri = typeof chunk?.web?.uri === 'string' ? chunk.web.uri.trim() : '';
    const title = typeof chunk?.web?.title === 'string' ? chunk.web.title.trim() : '';
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({ title: title || uri, uri });
    if (sources.length >= 6) break;
  }
  return sources;
}

function parseJsonLoose(rawText: string): any {
  const trimmed = (rawText || '').trim();
  if (!trimmed) throw new Error('Empty response from AI model');
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const arrStart = candidate.indexOf('[');
    const arrEnd = candidate.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart) {
      return JSON.parse(candidate.slice(arrStart, arrEnd + 1));
    }
    const objStart = candidate.indexOf('{');
    const objEnd = candidate.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      return JSON.parse(candidate.slice(objStart, objEnd + 1));
    }
    throw new Error('Could not parse structured JSON from AI response');
  }
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function normalizeVerdict(raw: string): IPOAIPrediction['verdict'] {
  const s = (raw || '').toLowerCase();
  if (s.includes('strong')) return 'Strong Apply';
  if (s.includes('apply')) return 'Apply';
  if (s.includes('avoid')) return 'Avoid';
  return 'Neutral';
}

function normalizeGrade(raw: string): IPOAIPrediction['fundamentalGrade'] {
  const s = (raw || '').toLowerCase();
  if (s.includes('strong')) return 'Strong';
  if (s.includes('weak')) return 'Weak';
  return 'Stable';
}

const BATCH_RESPONSE_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING, description: 'Exact IPO company name from input' },
      predictedGainPct: {
        type: Type.NUMBER,
        description: 'Forecasted first-day listing gain/loss percentage (e.g., 16.5 or -3.0)',
      },
      gainLowPct: {
        type: Type.NUMBER,
        description: 'Conservative lower bound of first-day listing move percentage',
      },
      gainHighPct: {
        type: Type.NUMBER,
        description: 'Optimistic upper bound of first-day listing move percentage',
      },
      confidencePct: {
        type: Type.NUMBER,
        description: 'Model confidence percentage from 50 to 95',
      },
      verdict: {
        type: Type.STRING,
        description: 'One of: Strong Apply, Apply, Neutral, Avoid',
      },
      fundamentalGrade: {
        type: Type.STRING,
        description: 'One of: Strong, Stable, Weak',
      },
      revenueSummary: {
        type: Type.STRING,
        description:
          'Concise revenue scale & growth summary from DRHP/RHP or filings (e.g., "FY25 ₹410 Cr (+22% YoY)" or "Revenue filings pending; mid-cap scale")',
      },
      profitMarginSummary: {
        type: Type.STRING,
        description:
          'Concise PAT/EBITDA margin summary (e.g., "PAT margin ~11.2% · Profitable" or "Margins undisclosed; sector avg ~8–10%")',
      },
      debtRatioSummary: {
        type: Type.STRING,
        description:
          'Concise debt-to-equity / leverage summary (e.g., "D/E 0.35x · Low debt" or "Leverage details pending DRHP")',
      },
      rationale: {
        type: Type.STRING,
        description:
          '1–2 concise sentences explaining how revenue, profit margins, debt ratios, and subscription/issue profile drive the Day-1 listing forecast.',
      },
    },
    required: [
      'name',
      'predictedGainPct',
      'gainLowPct',
      'gainHighPct',
      'confidencePct',
      'verdict',
      'fundamentalGrade',
      'revenueSummary',
      'profitMarginSummary',
      'debtRatioSummary',
      'rationale',
    ],
  },
};

const SYSTEM_INSTRUCTION = `You are a senior Indian equity capital markets (ECM) IPO analyst.
Analyze each Indian IPO's company fundamentals — specifically revenue scale and YoY revenue growth, profitability / PAT & EBITDA margins, and debt-to-equity / balance-sheet leverage — alongside its issue size, listing segment (Mainboard vs SME), anchor book, and subscription demand (QIB/NII/Retail) to forecast potential first-day listing gain (%).
Rules:
- Use Google Search to check real DRHP/RHP financial disclosures (revenue, PAT margin, debt-to-equity ratio) for each Indian IPO whenever publicly available.
- Never reference grey market premium (GMP). Base your forecast strictly on fundamentals, balance-sheet ratios, valuation/issue structure, and institutional demand.
- If a company's exact DRHP numbers are not yet publicly disclosed, state that transparently in revenueSummary / profitMarginSummary / debtRatioSummary (e.g. "DRHP figures pending") instead of inventing fake precise figures, and lower confidencePct accordingly.
- Keep forecasts disciplined and realistic for Indian IPOs (typically between -20% and +85%).
- Return ONLY a JSON array matching the exact input IPO names.`;

async function callGeminiWithRetry(
  ai: GoogleGenAI,
  prompt: string,
  useSearch: boolean
): Promise<any> {
  const cascade = buildModelCascade(useSearch);
  let lastErr: any;

  for (let i = 0; i < cascade.length; i++) {
    const spec = cascade[i];
    const thinkingConfig = buildThinkingConfigForModel(spec.model);
    try {
      const config: Record<string, any> = {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: BATCH_RESPONSE_SCHEMA,
        ...(thinkingConfig ? { thinkingConfig } : {}),
        ...(spec.useSearch ? { tools: [{ googleSearch: {} }] } : {}),
      };
      return await ai.models.generateContent({
        model: spec.model,
        contents: prompt,
        config,
      });
    } catch (err: any) {
      lastErr = err;
      if (isApiKeyError(err)) {
        throw err;
      }
      if (spec.useSearch && isToolSchemaComboError(err)) {
        try {
          return await ai.models.generateContent({
            model: spec.model,
            contents: `${prompt}\n\nReturn strictly a valid JSON array with fields: name, predictedGainPct, gainLowPct, gainHighPct, confidencePct, verdict, fundamentalGrade, revenueSummary, profitMarginSummary, debtRatioSummary, rationale.`,
            config: {
              systemInstruction: SYSTEM_INSTRUCTION,
              ...(thinkingConfig ? { thinkingConfig } : {}),
              tools: [{ googleSearch: {} }],
            },
          });
        } catch (fallbackErr: any) {
          lastErr = fallbackErr;
          if (isApiKeyError(fallbackErr)) throw fallbackErr;
          if (isRateLimitError(fallbackErr)) markBucketRateLimited(spec);
        }
      } else if (isRateLimitError(err)) {
        markBucketRateLimited(spec);
      } else if (!isTransientError(err) && !isModelNotFoundError(err)) {
        throw err;
      }

      if (i < cascade.length - 1) {
        const delayMs = isRateLimitError(lastErr)
          ? extractRetryDelayMs(lastErr, Math.min(900 * (i + 1), 2500))
          : 700 * (i + 1);
        await sleepWithSignal(delayMs);
      }
    }
  }
  throw lastErr;
}

function buildIpoPromptBlock(ipos: IPOFundamentalInput[]): string {
  const payload = ipos.map((i) => ({
    name: i.name,
    sector: i.sector || 'Unknown',
    category: i.category,
    status: i.status || 'Unknown',
    priceBandRs: i.priceHigh ? (i.priceLow && i.priceLow !== i.priceHigh ? `${i.priceLow}-${i.priceHigh}` : `${i.priceHigh}`) : 'TBA',
    issueSizeCr: i.issueSizeCr ?? 'TBA',
    hasAnchorBook: Boolean(i.hasAnchorBook),
    totalSubX: i.subscriptionX ?? null,
    qibSubX: i.qibSubX ?? null,
    niiSubX: i.niiSubX ?? null,
    retailSubX: i.retailSubX ?? null,
    ...(i.revenueCr != null ? { userRevenueCr: i.revenueCr } : {}),
    ...(i.revenueGrowthPct != null ? { userRevenueGrowthPct: i.revenueGrowthPct } : {}),
    ...(i.profitMarginPct != null ? { userProfitMarginPct: i.profitMarginPct } : {}),
    ...(i.debtToEquity != null ? { userDebtToEquity: i.debtToEquity } : {}),
  }));

  return `Analyze the company fundamentals (revenue & growth, profit margins, debt-to-equity ratios) and issue profile for the following Indian IPOs and forecast each IPO's potential first-day listing gain (%):\n\n${JSON.stringify(
    payload,
    null,
    2
  )}`;
}

async function analyzeChunk(
  ai: GoogleGenAI,
  chunk: IPOFundamentalInput[]
): Promise<{ items: IPOAIPrediction[]; sources: IPOAIGroundingSource[] }> {
  const prompt = buildIpoPromptBlock(chunk);
  const response = await callGeminiWithRetry(ai, prompt, true);
  const parsed = parseJsonLoose(response.text || '');
  const rawArr: any[] = Array.isArray(parsed) ? parsed : [parsed];
  const sources = extractGroundingSources(response);
  const generatedAt = new Date().toISOString();

  const inputByNorm = new Map<string, IPOFundamentalInput>();
  for (const ipo of chunk) {
    inputByNorm.set(normKey(ipo.name), ipo);
  }

  const items: IPOAIPrediction[] = [];
  for (let idx = 0; idx < rawArr.length; idx++) {
    const row = rawArr[idx];
    if (!row || typeof row !== 'object') continue;
    const rawName = String(row.name || chunk[idx]?.name || '').trim();
    const matchedInput = inputByNorm.get(normKey(rawName)) || chunk[idx];
    const canonicalName = matchedInput?.name || rawName;
    if (!canonicalName) continue;

    const gain = clamp(Number(row.predictedGainPct) || 0, -40, 120);
    const lowRaw = Number(row.gainLowPct);
    const highRaw = Number(row.gainHighPct);
    const gainLowPct = Number.isFinite(lowRaw) ? clamp(Math.min(lowRaw, gain - 2), -50, 100) : Math.round(gain - 8);
    const gainHighPct = Number.isFinite(highRaw) ? clamp(Math.max(highRaw, gain + 2), -30, 150) : Math.round(gain + 8);
    const confidencePct = Math.round(clamp(Number(row.confidencePct) || 68, 45, 95));
    const priceHigh = matchedInput?.priceHigh ?? null;
    const predictedListingPrice =
      priceHigh && priceHigh > 0 ? Math.round(priceHigh * (1 + gain / 100)) : null;

    items.push({
      name: canonicalName,
      predictedGainPct: Number(gain.toFixed(1)),
      gainLowPct: Number(gainLowPct.toFixed(1)),
      gainHighPct: Number(gainHighPct.toFixed(1)),
      predictedListingPrice,
      confidencePct,
      verdict: normalizeVerdict(String(row.verdict || '')),
      fundamentalGrade: normalizeGrade(String(row.fundamentalGrade || '')),
      fundamentals: {
        revenueSummary: String(row.revenueSummary || 'DRHP revenue details pending').slice(0, 140),
        profitMarginSummary: String(row.profitMarginSummary || 'Margin disclosures pending').slice(0, 140),
        debtRatioSummary: String(row.debtRatioSummary || 'Debt-to-equity ratio pending').slice(0, 140),
      },
      rationale: String(row.rationale || 'Forecast grounded in company fundamentals and issue structure.').slice(0, 320),
      sources,
      model: AI_MODEL,
      generatedAt,
    });
  }

  return { items, sources };
}

export async function predictIposBatchWithAI(
  ipos: IPOFundamentalInput[],
  force = false
): Promise<{ status: number; payload: IPOAIBatchResult }> {
  const { ai, error, code } = getClient();
  const nowIso = new Date().toISOString();

  if (!ai) {
    return {
      status: 503,
      payload: {
        ok: false,
        predictions: {},
        sources: [],
        model: AI_MODEL,
        generatedAt: nowIso,
        error,
        code,
      },
    };
  }

  const sanitized = ipos
    .filter((i) => i && typeof i.name === 'string' && i.name.trim().length > 1)
    .slice(0, 30);

  if (sanitized.length === 0) {
    return {
      status: 400,
      payload: {
        ok: false,
        predictions: {},
        sources: [],
        model: AI_MODEL,
        generatedAt: nowIso,
        error: 'Provide at least one IPO to analyze.',
        code: 'INVALID_INPUT',
      },
    };
  }

  const predictions: Record<string, IPOAIPrediction> = {};
  const allSources: IPOAIGroundingSource[] = [];
  const seenSourceUris = new Set<string>();
  const uncached: IPOFundamentalInput[] = [];
  let cachedCount = 0;

  for (const ipo of sanitized) {
    const k = makeCacheKey(ipo);
    const hit = !force ? aiCache.get(k) : undefined;
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      predictions[ipo.name] = hit.data;
      cachedCount++;
      for (const s of hit.data.sources || []) {
        if (!seenSourceUris.has(s.uri)) {
          seenSourceUris.add(s.uri);
          allSources.push(s);
        }
      }
    } else {
      uncached.push(ipo);
    }
  }

  if (uncached.length > 0) {
    const CHUNK_SIZE = 8;
    const chunks: IPOFundamentalInput[][] = [];
    for (let i = 0; i < uncached.length; i += CHUNK_SIZE) {
      chunks.push(uncached.slice(i, i + CHUNK_SIZE));
    }

    try {
      for (let i = 0; i < chunks.length; i += 2) {
        const batchSlice = chunks.slice(i, i + 2);
        const results = await Promise.all(batchSlice.map((ch) => analyzeChunk(ai, ch)));
        for (const res of results) {
          for (const s of res.sources) {
            if (!seenSourceUris.has(s.uri)) {
              seenSourceUris.add(s.uri);
              allSources.push(s);
            }
          }
          for (const pred of res.items) {
            const matched = uncached.find((u) => normKey(u.name) === normKey(pred.name));
            const storeName = matched?.name || pred.name;
            predictions[storeName] = { ...pred, name: storeName };
            if (matched) {
              aiCache.set(makeCacheKey(matched), { at: Date.now(), data: predictions[storeName] });
            }
          }
        }
      }
    } catch (err: any) {
      const mapped = mapGeminiError(err);
      return {
        status: mapped.status,
        payload: {
          ok: false,
          predictions,
          sources: allSources,
          model: AI_MODEL,
          generatedAt: nowIso,
          cachedCount,
          error: mapped.message,
          code: mapped.code,
        },
      };
    }
  }

  return {
    status: 200,
    payload: {
      ok: true,
      predictions,
      sources: allSources.slice(0, 10),
      model: AI_MODEL,
      generatedAt: nowIso,
      cachedCount,
    },
  };
}
