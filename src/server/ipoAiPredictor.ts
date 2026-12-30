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
import { getIpoPostListingAccuracy, type IPOPostListingAccuracyPayload } from './ipoPostListing.js';
import { buildTrainingSamplesFromInputs } from '../utils/ipoAccuracy.js';
import { predictGain, trainReport, type ModelReport } from '../utils/ipoModel.js';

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
  quickPositives?: string[];
  quickNegatives?: string[];
  sources: IPOAIGroundingSource[];
  model: string;
  generatedAt: string;
}

export interface IPOCompanyPoint {
  title: string;
  detail: string;
  category?: string;
}

export interface IPOBullBearArgument {
  thesis: string;
  evidence: string;
  impact: 'High' | 'Medium';
}

export interface IPOIssueMetadata {
  faceValue: string;
  issueType: string;
  freshIssueSummary: string;
  ofsSummary: string;
  listingExchanges: string;
  registrar: string;
  leadManagers: string;
  allotmentDate: string;
  refundDate: string;
  dematCreditDate: string;
}

export interface IPOPeerComparisonRow {
  company: string;
  isSubjectIpo: boolean;
  peRatio: string;
  roePct: string;
  revenueCr: string;
  patMarginPct: string;
  valuationRemark: string;
}

export interface IPOHorizonVerdict {
  bestFor: 'Short Term (Listing Gains)' | 'Long Term (Wealth Creation)' | 'Both Short & Long Term' | 'Monitor / Avoid';
  shortTermRating: 'Strong' | 'Moderate' | 'Weak';
  longTermRating: 'Strong' | 'Moderate' | 'Weak';
  shortTermNote: string;
  longTermNote: string;
}

export type IPOSuitabilityLabel =
  | 'Listing Gains & Long Term'
  | 'Long-Term Focus'
  | 'Listing Gains Only'
  | 'Monitor Closely'
  | 'High Risk / Avoid';

export interface IPOCompanyDetailAnalysis {
  name: string;
  sector: string;
  tagline: string;
  businessOverview: string;
  businessModel: string;
  keyProductsOrServices: string[];
  ipoObjectives: string[];
  financialSnapshot: {
    revenueTrend: string;
    profitability: string;
    debtAndCashFlow: string;
    valuationNote: string;
  };
  issueMetadata?: IPOIssueMetadata;
  peerComparison?: IPOPeerComparisonRow[];
  horizonVerdict?: IPOHorizonVerdict;
  positives: IPOCompanyPoint[];
  negatives: IPOCompanyPoint[];
  bullCase: IPOBullBearArgument[];
  bearCase: IPOBullBearArgument[];
  keyPeers: string[];
  investorTakeaway: string;
  suitability: IPOSuitabilityLabel;
  sources: IPOAIGroundingSource[];
  model: string;
  generatedAt: string;
}

export interface IPOCompanyDetailResult {
  ok: boolean;
  details?: IPOCompanyDetailAnalysis;
  cached?: boolean;
  error?: string;
  code?: string;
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
const DETAIL_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const aiCache = new Map<string, { at: number; data: IPOAIPrediction }>();
const companyDetailCache = new Map<string, { at: number; data: IPOCompanyDetailAnalysis }>();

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
  return `v2:${normKey(ipo.name)}:${ipo.priceHigh ?? 0}:${ipo.subscriptionX ?? ''}:${ipo.qibSubX ?? ''}:${customPart}`;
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
      quickPositives: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '2–3 concise company strengths / positive highlights (under 14 words each).',
      },
      quickNegatives: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '2–3 concise company risks / negative points (under 14 words each).',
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
      'quickPositives',
      'quickNegatives',
    ],
  },
};

const SYSTEM_INSTRUCTION = `You are a senior Indian equity capital markets (ECM) IPO analyst.
Analyze each Indian IPO's company fundamentals — specifically revenue scale and YoY revenue growth, profitability / PAT & EBITDA margins, and debt-to-equity / balance-sheet leverage — alongside its issue size, listing segment (Mainboard vs SME), anchor book, and subscription demand (QIB/NII/Retail) to forecast potential first-day listing gain (%).
Rules:
- Use Google Search to check real DRHP/RHP financial disclosures (revenue, PAT margin, debt-to-equity ratio) for each Indian IPO whenever publicly available.
- Never reference grey market premium (GMP). Base your forecast strictly on fundamentals, balance-sheet ratios, valuation/issue structure, and institutional demand.
- Calibrate strictly against the LIVE RECENT NSE/BSE LISTING REALITY block provided in the prompt so forecasts stay grounded in current market pricing and avoid systematic over-prediction.
- Treat SME IPOs and issues lacking QIB institutional coverage with heightened caution: retail-only oversubscription in SMEs frequently lists flat or at a discount (-5% to -25%).
- For modestly subscribed Mainboard issues (total sub < 5x or QIB < 3x), keep debut expectations realistic (-10% to +8%) rather than assuming an automatic listing pop.
- Size gainLowPct and gainHighPct honestly to reflect real volatility (wider bands for SMEs and unverified DRHPs, tighter bands for large Mainboards).
- If a company's exact DRHP numbers are not yet publicly disclosed, state that transparently in revenueSummary / profitMarginSummary / debtRatioSummary (e.g. "DRHP figures pending") instead of inventing fake precise figures, and lower confidencePct accordingly.
- Keep forecasts disciplined and realistic for Indian IPOs (typically between -25% and +65%).
- Return ONLY a JSON array matching the exact input IPO names.`;

interface LiveCalibrationContext {
  report: ModelReport;
  promptText: string;
}

async function loadLiveCalibrationContext(chunk: IPOFundamentalInput[]): Promise<LiveCalibrationContext> {
  let payload: IPOPostListingAccuracyPayload | null = null;
  try {
    payload = await Promise.race([
      getIpoPostListingAccuracy(false),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
  } catch {
    payload = null;
  }

  if (!payload || payload.records.length < 3) {
    return { report: trainReport([]), promptText: '' };
  }

  const samples = buildTrainingSamplesFromInputs(payload.records);
  const report = trainReport(samples);

  const avg = (arr: number[]) =>
    arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : null;

  const openGains = payload.rows.map((r) => r.actualListingGainPct);
  const mbGains = payload.rows.filter((r) => r.input.category === 'Mainboard').map((r) => r.actualListingGainPct);
  const smeGains = payload.rows.filter((r) => r.input.category === 'SME').map((r) => r.actualListingGainPct);
  const strongQib = payload.rows.filter((r) => (r.input.qibSubX ?? 0) >= 10).map((r) => r.actualListingGainPct);
  const weakOrNoQib = payload.rows.filter((r) => (r.input.qibSubX ?? 0) < 3).map((r) => r.actualListingGainPct);

  const needSme = chunk.some((c) => c.category === 'SME');
  const needMb = chunk.some((c) => c.category !== 'SME');
  const comps = [
    ...(needMb ? payload.rows.filter((r) => r.input.category === 'Mainboard').slice(0, 4) : []),
    ...(needSme ? payload.rows.filter((r) => r.input.category === 'SME').slice(0, 4) : []),
  ].slice(0, 6);

  const compLines = comps.map(
    (c) =>
      `- ${c.input.name} (${c.input.category}, Sub ${c.input.subscriptionX ?? 'N/A'}x, QIB ${c.input.qibSubX ?? 'None'}x, Size ₹${c.input.issueSizeCr ?? 'N/A'} Cr) -> Debut Open ${c.actualListingGainPct >= 0 ? '+' : ''}${c.actualListingGainPct}%, Current ${c.actualCurrentGainPct >= 0 ? '+' : ''}${c.actualCurrentGainPct}%`
  );

  const promptText = `\n\nLIVE RECENT NSE/BSE LISTING REALITY (n=${payload.rows.length} verified IPOs — use to calibrate forecasts and prevent over-optimism):\n` +
    `- Overall avg debut open: ${avg(openGains)}% | Mainboard avg: ${avg(mbGains)}% (n=${mbGains.length}) | SME avg: ${avg(smeGains)}% (n=${smeGains.length})\n` +
    `- Institutional demand split: QIB >= 10x avg debut ${avg(strongQib)}% | QIB < 3x or missing avg debut ${avg(weakOrNoQib)}%\n` +
    `- Empirical calibration error (LOO-CV MAE): Mainboard ±${report.sigmaMainboard.toFixed(1)} pp band | SME ±${report.sigmaSme.toFixed(1)} pp band\n` +
    (compLines.length > 0 ? `Recent comparable listings:\n${compLines.join('\n')}` : '');

  return { report, promptText };
}

export function calibrateAiPrediction(
  input: IPOFundamentalInput | undefined,
  rawGain: number,
  rawLow: number,
  rawHigh: number,
  rawConfidence: number,
  grade: IPOAIPrediction['fundamentalGrade'],
  report: ModelReport
): { gain: number; low: number; high: number; confidencePct: number } {
  const isSme = input?.category === 'SME';
  const hasSub = (input?.subscriptionX ?? 0) > 0;
  const hasQib = (input?.qibSubX ?? 0) > 0;
  const ref = predictGain(
    {
      subX: input?.subscriptionX ?? undefined,
      qibX: input?.qibSubX ?? undefined,
      niiX: input?.niiSubX ?? undefined,
      retailX: input?.retailSubX ?? undefined,
      issueSizeCr: input?.issueSizeCr ?? undefined,
      financials: grade,
      valuation: 'Fair',
      offerType: 'Mixed',
      sectorMomentum: 'Neutral',
      isSme,
    },
    report
  );

  const diff = rawGain - ref.gain;
  let gain = rawGain;
  if (Math.abs(diff) > 6) {
    const aiWeight = isSme || (hasSub && !hasQib) ? 0.5 : 0.65;
    gain = aiWeight * rawGain + (1 - aiWeight) * ref.gain;
  }
  gain = clamp(gain, -35, 85);

  const segmentFloorHalfWidth = (isSme ? report.sigmaSme : report.sigmaMainboard) * 0.75;
  const fallbackLow = Math.min(rawLow, gain - segmentFloorHalfWidth);
  const fallbackHigh = Math.max(rawHigh, gain + segmentFloorHalfWidth);
  const low = clamp(Number.isFinite(rawLow) ? Math.min(fallbackLow, gain - 4) : gain - segmentFloorHalfWidth, -50, 90);
  const high = clamp(Number.isFinite(rawHigh) ? Math.max(fallbackHigh, gain + 4) : gain + segmentFloorHalfWidth, -25, 130);

  let confidencePct = clamp(rawConfidence, 45, 92);
  if (isSme) confidencePct = Math.min(confidencePct, 74);
  if (hasSub && !hasQib) confidencePct = Math.min(confidencePct, 68);
  if (!hasSub && !hasQib) confidencePct = Math.min(confidencePct, 70);

  return {
    gain: Number(gain.toFixed(1)),
    low: Number(low.toFixed(1)),
    high: Number(high.toFixed(1)),
    confidencePct: Math.round(confidencePct),
  };
}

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
            contents: `${prompt}\n\nReturn strictly a valid JSON array with fields: name, predictedGainPct, gainLowPct, gainHighPct, confidencePct, verdict, fundamentalGrade, revenueSummary, profitMarginSummary, debtRatioSummary, rationale, quickPositives (string[]), quickNegatives (string[]).`,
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
  const calibration = await loadLiveCalibrationContext(chunk);
  const prompt = `${buildIpoPromptBlock(chunk)}${calibration.promptText}`;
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

    const fundamentalGrade = normalizeGrade(String(row.fundamentalGrade || ''));
    const rawGain = clamp(Number(row.predictedGainPct) || 0, -40, 120);
    const rawLow = Number(row.gainLowPct);
    const rawHigh = Number(row.gainHighPct);
    const rawConfidence = Number(row.confidencePct) || 68;
    const calibrated = calibrateAiPrediction(
      matchedInput,
      rawGain,
      rawLow,
      rawHigh,
      rawConfidence,
      fundamentalGrade,
      calibration.report
    );
    const gain = calibrated.gain;
    const gainLowPct = calibrated.low;
    const gainHighPct = calibrated.high;
    const confidencePct = calibrated.confidencePct;
    const priceHigh = matchedInput?.priceHigh ?? null;
    const predictedListingPrice =
      priceHigh && priceHigh > 0 ? Math.round(priceHigh * (1 + gain / 100)) : null;

    items.push({
      name: canonicalName,
      predictedGainPct: gain,
      gainLowPct,
      gainHighPct,
      predictedListingPrice,
      confidencePct,
      verdict: normalizeVerdict(String(row.verdict || '')),
      fundamentalGrade,
      fundamentals: {
        revenueSummary: String(row.revenueSummary || 'DRHP revenue details pending').slice(0, 140),
        profitMarginSummary: String(row.profitMarginSummary || 'Margin disclosures pending').slice(0, 140),
        debtRatioSummary: String(row.debtRatioSummary || 'Debt-to-equity ratio pending').slice(0, 140),
      },
      rationale: String(row.rationale || 'Forecast grounded in company fundamentals and issue structure.').slice(0, 320),
      quickPositives: Array.isArray(row.quickPositives)
        ? row.quickPositives.map((p: any) => String(p || '').trim()).filter(Boolean).slice(0, 3)
        : [],
      quickNegatives: Array.isArray(row.quickNegatives)
        ? row.quickNegatives.map((n: any) => String(n || '').trim()).filter(Boolean).slice(0, 3)
        : [],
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

const COMPANY_DETAIL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING, description: 'Official company name' },
    sector: { type: Type.STRING, description: 'Specific industry / sector of the company' },
    tagline: {
      type: Type.STRING,
      description: 'Short 1-line summary describing what the company does (under 15 words)',
    },
    businessOverview: {
      type: Type.STRING,
      description:
        'Clear 2–3 sentence overview of the company, its market position, operational scale, and core business footprint in India/globally.',
    },
    businessModel: {
      type: Type.STRING,
      description:
        '1–2 concise sentences explaining how the company generates revenue (B2B/B2C, recurring vs project, key customer segments).',
    },
    keyProductsOrServices: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3–5 core products, platforms, or service verticals.',
    },
    ipoObjectives: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        '2–4 specific planned uses of IPO proceeds from the DRHP/RHP (e.g., debt repayment, capex expansion, working capital, or Offer for Sale).',
    },
    revenueTrend: {
      type: Type.STRING,
      description:
        'Concise revenue scale and YoY growth trajectory from DRHP/RHP (e.g., "FY24 ₹820 Cr → FY25 ₹1,040 Cr (+26.8% YoY)"). State transparently if filings are pending.',
    },
    profitability: {
      type: Type.STRING,
      description:
        'Concise EBITDA/PAT margin and ROE/ROCE status from filings (e.g., "PAT ₹118 Cr · 11.3% margin · ROE 19%"). State transparently if undisclosed.',
    },
    debtAndCashFlow: {
      type: Type.STRING,
      description:
        'Debt-to-equity, balance sheet leverage, and operating cash flow health.',
    },
    valuationNote: {
      type: Type.STRING,
      description:
        'P/E multiple or valuation comfort relative to listed Indian industry peers.',
    },
    positives: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Short bold headline for this positive strength (3–7 words)',
          },
          detail: {
            type: Type.STRING,
            description: 'Clear 1–2 sentence explanation backed by business/financial facts',
          },
          category: {
            type: Type.STRING,
            description: 'One of: Growth, Financials, Market Position, Moat, Institutional, Offer Structure',
          },
        },
        required: ['title', 'detail', 'category'],
      },
      description: '4–5 specific, substantive positive strengths of the company and IPO.',
    },
    negatives: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Short bold headline for this negative risk or concern (3–7 words)',
          },
          detail: {
            type: Type.STRING,
            description: 'Clear 1–2 sentence explanation of why this is a risk for IPO investors',
          },
          category: {
            type: Type.STRING,
            description: 'One of: Valuation, Leverage, Concentration, Competition, Governance, Liquidity, Margin Risk',
          },
        },
        required: ['title', 'detail', 'category'],
      },
      description: '4–5 specific, honest negative risks, weaknesses, or red flags from DRHP/industry analysis.',
    },
    bullCase: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          thesis: {
            type: Type.STRING,
            description: 'Crisp bull-case headline highlighting a specific competitive advantage or structural moat (4–9 words)',
          },
          evidence: {
            type: Type.STRING,
            description: '1–2 sentences explaining how this competitive advantage drives pricing power, market share, or durable growth',
          },
          impact: {
            type: Type.STRING,
            description: 'One of: High, Medium',
          },
        },
        required: ['thesis', 'evidence', 'impact'],
      },
      description: '3–4 sharp Bull Case arguments focused on the company’s competitive advantages, economic moats, and industry tailwinds.',
    },
    bearCase: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          thesis: {
            type: Type.STRING,
            description: 'Crisp bear-case headline highlighting a specific industry threat or competitive headwind (4–9 words)',
          },
          evidence: {
            type: Type.STRING,
            description: '1–2 sentences explaining how rival pressure, regulation, cyclicality, or disruption could compress margins or growth',
          },
          impact: {
            type: Type.STRING,
            description: 'One of: High, Medium',
          },
        },
        required: ['thesis', 'evidence', 'impact'],
      },
      description: '3–4 sharp Bear Case arguments focused on industry threats, competitive intensity, disruption, and macro/regulatory headwinds.',
    },
    keyPeers: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2–5 listed Indian or global comparable peer companies.',
    },
    issueMetadata: {
      type: Type.OBJECT,
      properties: {
        faceValue: { type: Type.STRING, description: 'Face value per share (e.g., "₹10 per share" or "TBA")' },
        issueType: { type: Type.STRING, description: 'Book Built Issue IPO or Fixed Price Issue IPO' },
        freshIssueSummary: { type: Type.STRING, description: 'Fresh issue amount/percentage (e.g., "₹420 Cr (70% Fresh)" or "Pending RHP")' },
        ofsSummary: { type: Type.STRING, description: 'Offer for Sale amount/percentage (e.g., "₹180 Cr (30% OFS)" or "Nil (100% Fresh)")' },
        listingExchanges: { type: Type.STRING, description: 'Target exchanges (e.g., "NSE, BSE" or "NSE SME")' },
        registrar: { type: Type.STRING, description: 'IPO Registrar name (e.g., "Link Intime / KFin Tech" or "TBA")' },
        leadManagers: { type: Type.STRING, description: 'Book Running Lead Managers (BRLMs) or "TBA"' },
        allotmentDate: { type: Type.STRING, description: 'Basis of Allotment date (e.g., "18 Oct" or "TBA")' },
        refundDate: { type: Type.STRING, description: 'Initiation of refunds date (e.g., "21 Oct" or "TBA")' },
        dematCreditDate: { type: Type.STRING, description: 'Credit of shares to Demat date (e.g., "21 Oct" or "TBA")' },
      },
      required: [
        'faceValue',
        'issueType',
        'freshIssueSummary',
        'ofsSummary',
        'listingExchanges',
        'registrar',
        'leadManagers',
        'allotmentDate',
        'refundDate',
        'dematCreditDate',
      ],
    },
    peerComparison: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          company: { type: Type.STRING, description: 'Company name (include the IPO company as first row, followed by 3–4 listed Indian peers)' },
          isSubjectIpo: { type: Type.BOOLEAN, description: 'true ONLY for the IPO company being analyzed, false for listed peers' },
          peRatio: { type: Type.STRING, description: 'P/E multiple (e.g., "32.4x" or "N/A")' },
          roePct: { type: Type.STRING, description: 'ROE / RoNW % (e.g., "18.5%" or "N/A")' },
          revenueCr: { type: Type.STRING, description: 'Latest annual revenue in ₹ Cr (e.g., "₹1,240 Cr" or "TBA")' },
          patMarginPct: { type: Type.STRING, description: 'PAT margin % (e.g., "11.2%" or "N/A")' },
          valuationRemark: { type: Type.STRING, description: 'Short 2–4 word comparison note (e.g., "Discounted vs peers", "Sector leader", "Premium multiple")' },
        },
        required: ['company', 'isSubjectIpo', 'peRatio', 'roePct', 'revenueCr', 'patMarginPct', 'valuationRemark'],
      },
      description: 'Structured peer comparison table: row 1 is the IPO company, rows 2–5 are comparable listed Indian peers with P/E, ROE, Revenue, and PAT margin.',
    },
    horizonVerdict: {
      type: Type.OBJECT,
      properties: {
        bestFor: {
          type: Type.STRING,
          description: 'One of: Short Term (Listing Gains), Long Term (Wealth Creation), Both Short & Long Term, Monitor / Avoid',
        },
        shortTermRating: { type: Type.STRING, description: 'One of: Strong, Moderate, Weak' },
        longTermRating: { type: Type.STRING, description: 'One of: Strong, Moderate, Weak' },
        shortTermNote: { type: Type.STRING, description: '1 concise sentence evaluating short-term listing-gain potential based on demand, QIB interest & valuation' },
        longTermNote: { type: Type.STRING, description: '1 concise sentence evaluating multi-year compounding potential based on moat, growth & balance sheet' },
      },
      required: ['bestFor', 'shortTermRating', 'longTermRating', 'shortTermNote', 'longTermNote'],
    },
    investorTakeaway: {
      type: Type.STRING,
      description:
        'Balanced 2-sentence bottom-line takeaway weighing the company positives against its negatives for retail/long-term investors.',
    },
    suitability: {
      type: Type.STRING,
      description:
        'One of: Listing Gains & Long Term, Long-Term Focus, Listing Gains Only, Monitor Closely, High Risk / Avoid',
    },
  },
  required: [
    'name',
    'sector',
    'tagline',
    'businessOverview',
    'businessModel',
    'keyProductsOrServices',
    'ipoObjectives',
    'revenueTrend',
    'profitability',
    'debtAndCashFlow',
    'valuationNote',
    'positives',
    'negatives',
    'bullCase',
    'bearCase',
    'keyPeers',
    'issueMetadata',
    'peerComparison',
    'horizonVerdict',
    'investorTakeaway',
    'suitability',
  ],
};

const COMPANY_DETAIL_SYSTEM_INSTRUCTION = `You are a senior Indian equity research and IPO DRHP/RHP analyst for the PredictX IPO Research Desk.
Given an Indian IPO company name and its live issue parameters, use Google Search to research the company's real business profile, DRHP/RHP issue details (face value, Fresh vs OFS split, registrar, lead managers, allotment/refund/demat dates), financials, IPO use of funds, structured peer comparison table (IPO company + 3–4 listed Indian peers with P/E, ROE/RoNW, Revenue ₹ Cr, PAT margin), Short-Term vs Long-Term horizon verdict, competitive strengths (Positives), key risks/red flags (Negatives), and distinct Bull vs Bear investment arguments (company competitive advantages/moats versus external industry threats/headwinds).
Rules:
- Be objective, thorough, and balanced: give investors both the genuine strengths (Positives) and the real risks/weaknesses (Negatives), plus a sharp Bull Case (competitive advantages, moats, structural tailwinds) vs Bear Case (industry threats, rival intensity, regulatory/cyclical disruption).
- In peerComparison, include the IPO company as row 1 (isSubjectIpo: true) followed by 3–4 genuinely comparable listed NSE/BSE peers (isSubjectIpo: false) with realistic latest P/E, ROE, Revenue, and PAT margin. Use "TBA" or "N/A" transparently whenever a DRHP metric is undisclosed rather than fabricating fake numbers.
- In horizonVerdict, clearly distinguish whether the IPO is better suited for Short Term (Listing Gains), Long Term (Wealth Creation), Both Short & Long Term, or Monitor / Avoid.
- Never reference grey market premium (GMP).
- Write in clear, crisp, investor-friendly English with concise points.`;

function normalizeSuitability(raw: string): IPOSuitabilityLabel {
  const s = (raw || '').toLowerCase();
  if (s.includes('both') || (s.includes('listing') && s.includes('long'))) {
    return 'Listing Gains & Long Term';
  }
  if (s.includes('long')) return 'Long-Term Focus';
  if (s.includes('listing')) return 'Listing Gains Only';
  if (s.includes('avoid') || s.includes('high risk')) return 'High Risk / Avoid';
  return 'Monitor Closely';
}

function sanitizePoints(raw: any, fallbackCategory: string): IPOCompanyPoint[] {
  if (!Array.isArray(raw)) return [];
  const points: IPOCompanyPoint[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (clean) {
        points.push({
          title: clean.slice(0, 80),
          detail: clean.slice(0, 260),
          category: fallbackCategory,
        });
      }
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const title = String(item.title || '').trim();
    const detail = String(item.detail || '').trim();
    if (!title && !detail) continue;
    points.push({
      title: (title || detail.slice(0, 60)).slice(0, 90),
      detail: (detail || title).slice(0, 280),
      category: String(item.category || fallbackCategory).trim().slice(0, 32),
    });
    if (points.length >= 6) break;
  }
  return points;
}

function sanitizeStringList(raw: any, maxItems: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => String(x || '').trim())
    .filter((s) => s.length > 0)
    .slice(0, maxItems)
    .map((s) => s.slice(0, 140));
}

function sanitizeBullBearArguments(raw: any): IPOBullBearArgument[] {
  if (!Array.isArray(raw)) return [];
  const items: IPOBullBearArgument[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (clean) {
        items.push({
          thesis: clean.slice(0, 90),
          evidence: clean.slice(0, 280),
          impact: 'Medium',
        });
      }
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const thesis = String(item.thesis || item.title || '').trim();
    const evidence = String(item.evidence || item.detail || '').trim();
    if (!thesis && !evidence) continue;
    const impactRaw = String(item.impact || '').toLowerCase();
    items.push({
      thesis: (thesis || evidence.slice(0, 70)).slice(0, 100),
      evidence: (evidence || thesis).slice(0, 300),
      impact: impactRaw.includes('high') ? 'High' : 'Medium',
    });
    if (items.length >= 5) break;
  }
  return items;
}

function sanitizePeerComparison(raw: any, subjectName: string): IPOPeerComparisonRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: IPOPeerComparisonRow[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const company = String(item.company || '').trim();
    if (!company) continue;
    rows.push({
      company: company.slice(0, 72),
      isSubjectIpo: Boolean(item.isSubjectIpo) || (i === 0 && normKey(company) === normKey(subjectName)),
      peRatio: String(item.peRatio || 'N/A').trim().slice(0, 24),
      roePct: String(item.roePct || 'N/A').trim().slice(0, 24),
      revenueCr: String(item.revenueCr || 'TBA').trim().slice(0, 32),
      patMarginPct: String(item.patMarginPct || 'N/A').trim().slice(0, 24),
      valuationRemark: String(item.valuationRemark || 'Comparable peer').trim().slice(0, 64),
    });
    if (rows.length >= 6) break;
  }
  return rows;
}

function normalizeHorizonBestFor(raw: string): IPOHorizonVerdict['bestFor'] {
  const s = (raw || '').toLowerCase();
  if (s.includes('both') || (s.includes('short') && s.includes('long'))) return 'Both Short & Long Term';
  if (s.includes('long')) return 'Long Term (Wealth Creation)';
  if (s.includes('short') || s.includes('listing')) return 'Short Term (Listing Gains)';
  return 'Monitor / Avoid';
}

function normalizeStrengthRating(raw: string): 'Strong' | 'Moderate' | 'Weak' {
  const s = (raw || '').toLowerCase();
  if (s.includes('strong') || s.includes('high')) return 'Strong';
  if (s.includes('weak') || s.includes('low') || s.includes('poor')) return 'Weak';
  return 'Moderate';
}

function sanitizeIssueMetadata(raw: any, category: string): IPOIssueMetadata {
  const obj = raw && typeof raw === 'object' ? raw : {};
  return {
    faceValue: String(obj.faceValue || '₹10 per share').trim().slice(0, 48),
    issueType: String(obj.issueType || 'Book Built Issue IPO').trim().slice(0, 56),
    freshIssueSummary: String(obj.freshIssueSummary || 'Pending final RHP split').trim().slice(0, 80),
    ofsSummary: String(obj.ofsSummary || 'Pending final RHP split').trim().slice(0, 80),
    listingExchanges: String(
      obj.listingExchanges || (category === 'SME' ? 'NSE SME / BSE SME' : 'NSE, BSE')
    )
      .trim()
      .slice(0, 48),
    registrar: String(obj.registrar || 'TBA').trim().slice(0, 80),
    leadManagers: String(obj.leadManagers || 'TBA').trim().slice(0, 120),
    allotmentDate: String(obj.allotmentDate || 'TBA').trim().slice(0, 40),
    refundDate: String(obj.refundDate || 'TBA').trim().slice(0, 40),
    dematCreditDate: String(obj.dematCreditDate || 'TBA').trim().slice(0, 40),
  };
}

function sanitizeHorizonVerdict(raw: any, suitability: IPOSuitabilityLabel): IPOHorizonVerdict {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const fallbackBestFor: IPOHorizonVerdict['bestFor'] =
    suitability === 'Listing Gains & Long Term'
      ? 'Both Short & Long Term'
      : suitability === 'Long-Term Focus'
        ? 'Long Term (Wealth Creation)'
        : suitability === 'Listing Gains Only'
          ? 'Short Term (Listing Gains)'
          : 'Monitor / Avoid';
  return {
    bestFor: obj.bestFor ? normalizeHorizonBestFor(String(obj.bestFor)) : fallbackBestFor,
    shortTermRating: normalizeStrengthRating(String(obj.shortTermRating || 'Moderate')),
    longTermRating: normalizeStrengthRating(String(obj.longTermRating || 'Moderate')),
    shortTermNote: String(
      obj.shortTermNote || 'Track final-day QIB subscription and listing demand before committing short-term capital.'
    )
      .trim()
      .slice(0, 220),
    longTermNote: String(
      obj.longTermNote || 'Evaluate multi-year revenue compounding, margin stability, and peer valuation comfort.'
    )
      .trim()
      .slice(0, 220),
  };
}

async function callGeminiForCompanyDetails(ai: GoogleGenAI, prompt: string): Promise<any> {
  const cascade = buildModelCascade(true);
  let lastErr: any;

  for (let i = 0; i < cascade.length; i++) {
    const spec = cascade[i];
    const thinkingConfig = buildThinkingConfigForModel(spec.model);
    try {
      const config: Record<string, any> = {
        systemInstruction: COMPANY_DETAIL_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: COMPANY_DETAIL_SCHEMA,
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
      if (isApiKeyError(err)) throw err;

      if (spec.useSearch && isToolSchemaComboError(err)) {
        try {
          return await ai.models.generateContent({
            model: spec.model,
            contents: `${prompt}\n\nReturn strictly a single valid JSON object with fields: name, sector, tagline, businessOverview, businessModel, keyProductsOrServices (string[]), ipoObjectives (string[]), revenueTrend, profitability, debtAndCashFlow, valuationNote, issueMetadata ({faceValue, issueType, freshIssueSummary, ofsSummary, listingExchanges, registrar, leadManagers, allotmentDate, refundDate, dematCreditDate}), peerComparison ([{company, isSubjectIpo, peRatio, roePct, revenueCr, patMarginPct, valuationRemark}]), horizonVerdict ({bestFor, shortTermRating, longTermRating, shortTermNote, longTermNote}), positives ([{title, detail, category}]), negatives ([{title, detail, category}]), bullCase ([{thesis, evidence, impact}]), bearCase ([{thesis, evidence, impact}]), keyPeers (string[]), investorTakeaway, suitability.`,
            config: {
              systemInstruction: COMPANY_DETAIL_SYSTEM_INSTRUCTION,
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

export async function analyzeIpoCompanyDetails(
  ipo: IPOFundamentalInput,
  force = false
): Promise<{ status: number; payload: IPOCompanyDetailResult }> {
  const { ai, error, code } = getClient();

  if (!ai) {
    return {
      status: 503,
      payload: {
        ok: false,
        error,
        code,
      },
    };
  }

  const cleanName = typeof ipo?.name === 'string' ? ipo.name.trim().slice(0, 160) : '';
  if (cleanName.length < 2) {
    return {
      status: 400,
      payload: {
        ok: false,
        error: 'Provide a valid IPO company name to analyze.',
        code: 'INVALID_INPUT',
      },
    };
  }

  const cacheKey = `v3:${normKey(cleanName)}:${ipo.category || 'Mainboard'}`;
  const hit = !force ? companyDetailCache.get(cacheKey) : undefined;
  if (hit && Date.now() - hit.at < DETAIL_CACHE_TTL_MS) {
    return {
      status: 200,
      payload: {
        ok: true,
        details: hit.data,
        cached: true,
      },
    };
  }

  const contextObj = {
    name: cleanName,
    sector: ipo.sector || 'Unknown',
    category: ipo.category || 'Mainboard',
    status: ipo.status || 'Unknown',
    priceBandRs: ipo.priceHigh
      ? ipo.priceLow && ipo.priceLow !== ipo.priceHigh
        ? `${ipo.priceLow}-${ipo.priceHigh}`
        : `${ipo.priceHigh}`
      : 'TBA',
    issueSizeCr: ipo.issueSizeCr ?? 'TBA',
    lotSize: ipo.lotSize ?? 'TBA',
    hasAnchorBook: Boolean(ipo.hasAnchorBook),
    totalSubX: ipo.subscriptionX ?? null,
    qibSubX: ipo.qibSubX ?? null,
    niiSubX: ipo.niiSubX ?? null,
    retailSubX: ipo.retailSubX ?? null,
    ...(ipo.revenueCr != null ? { userRevenueCr: ipo.revenueCr } : {}),
    ...(ipo.revenueGrowthPct != null ? { userRevenueGrowthPct: ipo.revenueGrowthPct } : {}),
    ...(ipo.profitMarginPct != null ? { userProfitMarginPct: ipo.profitMarginPct } : {}),
    ...(ipo.debtToEquity != null ? { userDebtToEquity: ipo.debtToEquity } : {}),
  };

  const prompt = `Prepare a comprehensive PredictX Indian IPO Company Dossier covering:
1. Detailed company business overview, business model, core products/services, and IPO objectives (use of proceeds).
2. Complete IPO Issue Details & Schedule (face value, book built vs fixed price, Fresh Issue vs OFS split, listing exchanges, registrar, lead managers, allotment / refund / demat credit dates).
3. Financial snapshot (revenue trend, profitability/margins, debt & cash flows, valuation vs peers).
4. Structured Peer Comparison Table (row 1: this IPO company, rows 2–5: comparable listed NSE/BSE peers with P/E ratio, ROE %, Revenue ₹ Cr, PAT margin %, and valuation remark).
5. Short-Term (Listing Gains) vs Long-Term (Wealth Creation) Horizon Verdict with separate ratings & rationales.
6. Key Company Positives (4–5 concrete strengths) and Key Company Negatives (4–5 honest risks / red flags).
7. Bull Case vs Bear Case Arguments (bullCase: 3–4 competitive advantages & moats; bearCase: 3–4 industry threats & competitive headwinds).
8. Balanced investor takeaway.

IPO Context:
${JSON.stringify(contextObj, null, 2)}`;

  try {
    const response = await callGeminiForCompanyDetails(ai, prompt);
    const parsed = parseJsonLoose(response.text || '');
    const obj = Array.isArray(parsed) ? parsed[0] : parsed;
    if (!obj || typeof obj !== 'object') {
      throw new Error('Malformed company detail response from AI model');
    }

    const sources = extractGroundingSources(response);
    const suitability = normalizeSuitability(String(obj.suitability || ''));
    const details: IPOCompanyDetailAnalysis = {
      name: cleanName,
      sector: String(obj.sector || ipo.sector || 'Diversified Services').trim().slice(0, 80),
      tagline: String(obj.tagline || `${cleanName} — ${ipo.category || 'Mainboard'} IPO`).trim().slice(0, 140),
      businessOverview: String(obj.businessOverview || '').trim().slice(0, 700),
      businessModel: String(obj.businessModel || '').trim().slice(0, 400),
      keyProductsOrServices: sanitizeStringList(obj.keyProductsOrServices, 6),
      ipoObjectives: sanitizeStringList(obj.ipoObjectives, 5),
      financialSnapshot: {
        revenueTrend: String(obj.revenueTrend || 'DRHP revenue details pending').trim().slice(0, 180),
        profitability: String(obj.profitability || 'Profitability disclosures pending').trim().slice(0, 180),
        debtAndCashFlow: String(obj.debtAndCashFlow || 'Balance sheet leverage pending DRHP').trim().slice(0, 180),
        valuationNote: String(obj.valuationNote || 'Peer valuation comparison pending').trim().slice(0, 180),
      },
      issueMetadata: sanitizeIssueMetadata(obj.issueMetadata, ipo.category || 'Mainboard'),
      peerComparison: sanitizePeerComparison(obj.peerComparison, cleanName),
      horizonVerdict: sanitizeHorizonVerdict(obj.horizonVerdict, suitability),
      positives: sanitizePoints(obj.positives, 'Strength'),
      negatives: sanitizePoints(obj.negatives, 'Risk'),
      bullCase: sanitizeBullBearArguments(obj.bullCase),
      bearCase: sanitizeBullBearArguments(obj.bearCase),
      keyPeers: sanitizeStringList(obj.keyPeers, 6),
      investorTakeaway: String(obj.investorTakeaway || '').trim().slice(0, 420),
      suitability,
      sources,
      model: AI_MODEL,
      generatedAt: new Date().toISOString(),
    };

    companyDetailCache.set(cacheKey, { at: Date.now(), data: details });

    return {
      status: 200,
      payload: {
        ok: true,
        details,
        cached: false,
      },
    };
  } catch (err: any) {
    const mapped = mapGeminiError(err);
    return {
      status: mapped.status,
      payload: {
        ok: false,
        error: mapped.message,
        code: mapped.code,
      },
    };
  }
}
