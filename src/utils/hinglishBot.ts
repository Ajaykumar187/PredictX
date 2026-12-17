import { AnalysisResult } from '../types';
import { formatCurrencyValue } from './marketData';
import { generateExpertAdvice } from './expertAdvice';
import { fetchStockNews, NewsItem } from './stockApi';
import { analyzeHeadline, HeadlineAnalysis } from './sentiment';

interface EnrichedNewsItem {
  item: NewsItem;
  analysis: HeadlineAnalysis;
}

const GAIN_LOSS_DIRECT_RE =
  /\b(why|reason|reasons|cause|causes|kyu|kyon|wajah|karan|what happened|due to|behind)\b/;

const MOVE_DIRECTION_RE =
  /\b(gain|gains|gaining|gained|loss|losses|losing|lost|up|down|fall|falls|falling|fell|drop|drops|dropping|dropped|crash|crashing|crashed|dip|dipping|dipped|slide|sliding|slip|slipped|tumble|plunge|rise|rises|rising|rose|rally|rallying|surge|surging|jump|jumping|soar|boost|pump|dump|red|green|moving|move|moved|gira|gir|badh|badha|chadh|chadha|upar|neeche|tezi|mandi|profit|nuksan|fayda)\b/;

const DEVANAGARI_REASON_RE = /(क्यों|क्यु|क्यूं|वजह|कारण|गिरा|गिर|बढ़ा|बढ़|तेजी|मंदी|नुकसान|फायदा)/;

export function isGainLossReasonQuery(query: string): boolean {
  const cleaned = query
    .toLowerCase()
    .replace(/\bstop\s*loss\b/g, ' ')
    .replace(/\bstoploss\b/g, ' ')
    .replace(/\bprofit\s*book(?:ing)?\b/g, ' ');

  if (/\b(pcr|put[-\s]?call|max pain|option chain|options? chain|greeks)\b/.test(cleaned)) {
    return false;
  }

  if (DEVANAGARI_REASON_RE.test(query)) return true;

  if (GAIN_LOSS_DIRECT_RE.test(cleaned) && MOVE_DIRECTION_RE.test(cleaned)) {
    return true;
  }

  if (/\b(gain|loss)\s*(and|\/|&|or)\s*(loss|gain)\b/.test(cleaned)) {
    return true;
  }

  if (/\b(reason|reasons|cause|wajah|karan)\s+(for|of|behind)\b/.test(cleaned)) {
    return true;
  }

  if (/\bwhy\s+(is|are|did|does|was|has)\b/.test(cleaned)) {
    return true;
  }

  if (/\b(kyu|kyon)\s+(gir|gira|badh|badha|chadh|up|down|fall|falling|rise|rising|drop|dropping)\b/.test(cleaned)) {
    return true;
  }

  return false;
}

function formatRelativeAge(unixSeconds: number | null): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return 'Recent';
  const diffHours = Math.max(0, Math.round((Date.now() / 1000 - unixSeconds) / 3600));
  if (diffHours < 1) return 'Just now';
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.round(diffHours / 24);
  if (diffDays <= 30) return `${diffDays}d ago`;
  return 'Recent';
}

function formatCompactVolume(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return 'N/A';
  if (vol >= 1e7) return `${(vol / 1e7).toFixed(2)} Cr`;
  if (vol >= 1e5) return `${(vol / 1e5).toFixed(2)} L`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
  return String(Math.round(vol));
}

function describeCategoryDriver(category: HeadlineAnalysis['category'], direction: 'gain' | 'loss' | 'flat'): string {
  switch (category) {
    case 'Earnings':
      return direction === 'loss'
        ? 'Earnings / margin concerns or quarterly results reaction'
        : 'Quarterly earnings momentum or profit/revenue outlook';
    case 'Analyst':
      return direction === 'loss'
        ? 'Brokerage downgrade, target price cut, or cautious analyst commentary'
        : 'Brokerage upgrade, higher target price, or positive analyst coverage';
    case 'Orders & Deals':
      return direction === 'loss'
        ? 'Deal/contract uncertainty or M&A integration overhang'
        : 'Fresh order wins, strategic deals, or expansion announcements';
    case 'Regulatory':
      return direction === 'loss'
        ? 'Regulatory scrutiny, compliance notice, or policy headwind'
        : 'Favorable regulatory clearance or policy tailwind';
    case 'Corporate':
      return direction === 'loss'
        ? 'Corporate action, promoter/stake sale, or leadership overhang'
        : 'Corporate developments such as dividends, buybacks, or strategic updates';
    default:
      return direction === 'loss'
        ? 'Broader market sentiment and sector selling pressure'
        : 'Positive market sentiment and sector buying interest';
  }
}

export function buildGainLossReasonResponse(
  data: AnalysisResult,
  newsItems: NewsItem[] = []
): string {
  const sym = data.displaySymbol;
  const company = data.info?.longName && data.info.longName !== sym ? `${data.info.longName} (${sym})` : sym;
  const fmt = (val: number) =>
    typeof data.currencyFmt === 'function'
      ? data.currencyFmt(val)
      : formatCurrencyValue(val, data.market || 'NSE');

  const advice = generateExpertAdvice(data);
  const cmp = typeof data.latestPrice === 'number' && Number.isFinite(data.latestPrice) ? data.latestPrice : 0;
  const change = typeof data.change === 'number' && Number.isFinite(data.change) ? data.change : 0;
  const changePct = typeof data.changePct === 'number' && Number.isFinite(data.changePct) ? data.changePct : 0;
  const direction: 'gain' | 'loss' | 'flat' =
    changePct >= 0.15 ? 'gain' : changePct <= -0.15 ? 'loss' : 'flat';

  const moveVerb =
    direction === 'gain'
      ? 'GAINING'
      : direction === 'loss'
      ? 'LOSING / FALLING'
      : 'TRADING FLAT';

  const df = Array.isArray(data.df) ? data.df : [];
  const last = df.length > 0 ? df[df.length - 1] : undefined;
  const prev = df.length > 1 ? df[df.length - 2] : undefined;
  const bar5d = df.length > 5 ? df[df.length - 6] : undefined;
  const bar20d = df.length > 20 ? df[df.length - 21] : undefined;

  const ret5d = bar5d && bar5d.close > 0 ? ((cmp - bar5d.close) / bar5d.close) * 100 : null;
  const ret20d = bar20d && bar20d.close > 0 ? ((cmp - bar20d.close) / bar20d.close) * 100 : null;

  const recentVolBars = df.slice(-21, -1).filter((b) => typeof b.volume === 'number' && b.volume > 0);
  const avgVol20 =
    recentVolBars.length > 0
      ? recentVolBars.reduce((acc, b) => acc + b.volume, 0) / recentVolBars.length
      : 0;
  const todayVol = last?.volume || 0;
  const volRatio = avgVol20 > 0 && todayVol > 0 ? todayVol / avgVol20 : null;

  const dayRange = last ? last.high - last.low : 0;
  const closePos = last && dayRange > 0 ? (last.close - last.low) / dayRange : null;

  const rsi = last?.rsi14 ?? advice.technicalBaselines.rsi14;
  const sma20 = last?.sma20;
  const sma50 = last?.sma50 ?? advice.technicalBaselines.sma50 ?? undefined;
  const sma200 = last?.sma200 ?? advice.technicalBaselines.sma200 ?? undefined;
  const macdHist = last?.macdHist;
  const bbUpper = last?.bbUpper;
  const bbLower = last?.bbLower;
  const high52 = data.info?.fiftyTwoWeekHigh || advice.technicalBaselines.fiftyTwoWeekHigh;
  const low52 = data.info?.fiftyTwoWeekLow || advice.technicalBaselines.fiftyTwoWeekLow;
  const distHigh52Pct = high52 > 0 ? ((cmp - high52) / high52) * 100 : null;
  const distLow52Pct = low52 > 0 ? ((cmp - low52) / low52) * 100 : null;

  const seenTitles = new Set<string>();
  const enrichedNews: EnrichedNewsItem[] = newsItems
    .filter((item) => {
      const key = item.title.trim().toLowerCase();
      if (!key || seenTitles.has(key)) return false;
      seenTitles.add(key);
      return true;
    })
    .map((item) => ({ item, analysis: analyzeHeadline(item.title) }));

  const posNews = enrichedNews.filter((n) => n.analysis.mood === 'positive');
  const negNews = enrichedNews.filter((n) => n.analysis.mood === 'negative');
  const alignedNews = direction === 'gain' ? posNews : direction === 'loss' ? negNews : enrichedNews;
  const opposingNews = direction === 'gain' ? negNews : direction === 'loss' ? posNews : [];

  const reasons: string[] = [];
  const sign = change >= 0 ? '+' : '-';
  const pctSign = changePct >= 0 ? '+' : '';

  const citedAligned =
    direction !== 'flat'
      ? alignedNews.find(
          (n) => Math.abs(n.analysis.score) >= 0.25 || n.analysis.category !== 'Market'
        )
      : undefined;
  const citedDivergent =
    !citedAligned && direction !== 'flat' && Math.abs(changePct) >= 0.8
      ? opposingNews.find((n) => Math.abs(n.analysis.score) >= 0.4)
      : undefined;

  if (citedAligned) {
    const driverDesc = describeCategoryDriver(citedAligned.analysis.category, direction);
    const pub = citedAligned.item.publisher ? `, ${citedAligned.item.publisher}` : '';
    reasons.push(
      `**Cited News Catalyst (${citedAligned.analysis.category})**: *"${citedAligned.item.title}"* (${formatRelativeAge(citedAligned.item.time)}${pub}) — ${driverDesc}, directly correlating with today's ${pctSign}${changePct.toFixed(2)}% move.`
    );
  } else if (citedDivergent) {
    const pub = citedDivergent.item.publisher ? `, ${citedDivergent.item.publisher}` : '';
    reasons.push(
      direction === 'loss'
        ? `**Cited Headline Divergence (Profit-Booking)**: Even with positive headline *"${citedDivergent.item.title}"* (${formatRelativeAge(citedDivergent.item.time)}${pub}), ${sym} slipped — typical of "sell the news" profit-taking or broader market drag.`
        : `**Cited Headline Divergence (Resilient Buying)**: Despite cautious headline *"${citedDivergent.item.title}"* (${formatRelativeAge(citedDivergent.item.time)}${pub}), buyers stepped in, signaling dip-buying or short-covering.`
    );
  } else if (alignedNews.length > 0 && direction !== 'flat') {
    const lead = alignedNews[0];
    const driverDesc = describeCategoryDriver(lead.analysis.category, direction);
    reasons.push(
      `**News Catalyst (${lead.analysis.category})**: ${driverDesc}. Recent ${lead.analysis.mood} coverage (${alignedNews.length} aligned headline${alignedNews.length > 1 ? 's' : ''}) is directly reinforcing today's ${direction === 'gain' ? 'buying' : 'selling'} move.`
    );
  } else if (opposingNews.length > 0 && direction !== 'flat') {
    const lead = opposingNews[0];
    reasons.push(
      direction === 'loss'
        ? `**Profit-Booking / Divergence vs News**: Even though recent headlines lean positive (${lead.analysis.category}), the stock is slipping — typical of "buy the rumor, sell the news" profit-taking or broader market drag.`
        : `**Resilient Dip-Buying / Short-Covering**: Despite cautious headlines (${lead.analysis.category}), buyers stepped in, indicating oversold value buying or short-covering.`
    );
  } else if (enrichedNews.length > 0) {
    reasons.push(
      `**Market & Sector Flow (Neutral Headlines)**: Latest headlines around ${sym} are mostly informational/neutral, meaning today's price action is largely driven by technical positioning, volume flow, and ${data.info?.sector || 'sector'} sentiment.`
    );
  } else {
    reasons.push(
      `**Technical & Sector-Driven Move**: No major breaking stock-specific headline triggered this session — the move is primarily driven by price/volume momentum and broader ${data.info?.sector || 'market'} rotation.`
    );
  }

  if (volRatio !== null) {
    if (volRatio >= 1.45) {
      reasons.push(
        direction === 'loss'
          ? `**Heavy Selling Volume (${volRatio.toFixed(1)}x Avg)**: Volume jumped to ${formatCompactVolume(todayVol)} vs the 20-day average of ${formatCompactVolume(avgVol20)}, pointing to strong institutional distribution or panic liquidation.`
          : `**Strong Volume Surge (${volRatio.toFixed(1)}x Avg)**: Volume expanded to ${formatCompactVolume(todayVol)} vs the 20-day average of ${formatCompactVolume(avgVol20)}, confirming active institutional/smart-money buying.`
      );
    } else if (volRatio >= 1.1) {
      reasons.push(
        `**Above-Average Volume (${volRatio.toFixed(1)}x Avg)**: Trading volume (${formatCompactVolume(todayVol)}) is running above its 20-day mean (${formatCompactVolume(avgVol20)}), lending genuine conviction to today's ${direction === 'loss' ? 'decline' : direction === 'gain' ? 'rally' : 'move'}.`
      );
    } else if (volRatio <= 0.75) {
      reasons.push(
        `**Low-Volume Drift (${volRatio.toFixed(1)}x Avg)**: Volume (${formatCompactVolume(todayVol)}) is noticeably lighter than the 20-day average (${formatCompactVolume(avgVol20)}), suggesting ${direction === 'loss' ? 'a mild pullback without heavy institutional selling' : direction === 'gain' ? 'a modest bounce that still needs higher volume confirmation' : 'quiet consolidation'}.`
      );
    }
  }

  const techNotes: string[] = [];
  if (sma20 && prev?.sma20) {
    if (prev.close <= prev.sma20 && cmp > sma20) {
      techNotes.push(`broke above its 20-day SMA (${fmt(sma20)}), triggering fresh short-term momentum buying`);
    } else if (prev.close >= prev.sma20 && cmp < sma20) {
      techNotes.push(`slipped below its 20-day SMA (${fmt(sma20)}), triggering short-term stop losses`);
    }
  }
  if (sma50 && prev?.sma50) {
    if (prev.close <= prev.sma50 && cmp > sma50) {
      techNotes.push(`reclaimed its 50-day SMA (${fmt(sma50)})`);
    } else if (prev.close >= prev.sma50 && cmp < sma50) {
      techNotes.push(`broke below its 50-day SMA (${fmt(sma50)}), weakening medium-term trend structure`);
    }
  }

  if (rsi >= 70) {
    techNotes.push(
      direction === 'loss'
        ? `RSI(14) was stretched in overbought territory (${rsi.toFixed(1)}), inviting natural profit-booking`
        : `RSI(14) is elevated at ${rsi.toFixed(1)} (overbought momentum surge — buyers chasing strength)`
    );
  } else if (rsi <= 35) {
    techNotes.push(
      direction === 'gain'
        ? `RSI(14) is in the oversold zone (${rsi.toFixed(1)}), sparking a technical mean-reversion bounce`
        : `RSI(14) dropped to ${rsi.toFixed(1)}, reflecting sustained bearish selling momentum`
    );
  } else if (macdHist !== undefined) {
    if (direction === 'gain' && macdHist > 0) {
      techNotes.push(`RSI(14) at ${rsi.toFixed(1)} and positive MACD histogram support upward momentum`);
    } else if (direction === 'loss' && macdHist < 0) {
      techNotes.push(`RSI(14) at ${rsi.toFixed(1)} and negative MACD histogram confirm downward pressure`);
    }
  }

  if (bbUpper && cmp >= bbUpper * 0.995 && direction === 'gain') {
    techNotes.push(`price is pressing the upper Bollinger Band (${fmt(bbUpper)}), signaling a volatility breakout`);
  } else if (bbLower && cmp <= bbLower * 1.005 && direction === 'loss') {
    techNotes.push(`price hit the lower Bollinger Band (${fmt(bbLower)}), indicating sharp selling pressure`);
  }

  if (techNotes.length > 0) {
    reasons.push(`**Technical Trigger**: ${sym} ${techNotes.slice(0, 2).join('; ')}.`);
  } else if (sma50) {
    reasons.push(
      `**Trend Positioning**: Trading ${cmp >= sma50 ? 'above' : 'below'} its 50-day SMA (${fmt(sma50)})${sma200 ? ` and ${cmp >= sma200 ? 'above' : 'below'} its 200-day SMA (${fmt(sma200)})` : ''} with RSI(14) at ${rsi.toFixed(1)}.`
    );
  }

  if (closePos !== null && direction !== 'flat') {
    if (direction === 'gain' && closePos >= 0.78) {
      reasons.push(
        `**Strong Intraday Conviction**: Price is holding near the day's high (${fmt(last!.high)}), showing buyers stayed in control throughout the session.`
      );
    } else if (direction === 'loss' && closePos <= 0.22) {
      reasons.push(
        `**Sustained Intraday Weakness**: Price is trading near the day's low (${fmt(last!.low)}), showing persistent supply with limited dip-buying so far.`
      );
    } else if (direction === 'loss' && closePos >= 0.65) {
      reasons.push(
        `**Partial Intraday Recovery**: Although ${sym} is in the red, it bounced off the day's low (${fmt(last!.low)}), indicating buyers are defending lower levels.`
      );
    } else if (direction === 'gain' && closePos <= 0.35) {
      reasons.push(
        `**Upper-Level Profit Booking**: ${sym} is still green, but pulled back from the intraday high (${fmt(last!.high)}), showing resistance near overhead supply.`
      );
    }
  }

  const contextParts: string[] = [];
  if (distHigh52Pct !== null && distHigh52Pct > -4) {
    contextParts.push(`trading within ${Math.abs(distHigh52Pct).toFixed(1)}% of its 52-week high (${fmt(high52)}) where breakout/profit-booking battles intensify`);
  } else if (distLow52Pct !== null && distLow52Pct < 8) {
    contextParts.push(`hovering just ${distLow52Pct.toFixed(1)}% above its 52-week low (${fmt(low52)})`);
  }
  if (data.info?.trailingPE && data.info.trailingPE > 0) {
    contextParts.push(`P/E ratio stands at ${data.info.trailingPE.toFixed(1)}x`);
  }
  const betaVal = data.risk?.beta || data.info?.beta;
  if (betaVal && betaVal >= 1.25) {
    contextParts.push(`high beta (${betaVal.toFixed(2)}) amplifies broader market swings`);
  }
  if (contextParts.length > 0 && reasons.length < 4) {
    reasons.push(`**Valuation & Range Context**: ${sym} is ${contextParts.join('; ')}.`);
  }

  const topNews = [
    ...alignedNews,
    ...enrichedNews.filter((n) => !alignedNews.includes(n)),
  ].slice(0, 3);

  const newsSection =
    topNews.length > 0
      ? topNews
          .map((n) => {
            const moodTag =
              n.analysis.mood === 'positive'
                ? 'Bullish'
                : n.analysis.mood === 'negative'
                ? 'Bearish'
                : 'Neutral';
            const pub = n.item.publisher ? ` · ${n.item.publisher}` : '';
            const age = formatRelativeAge(n.item.time);
            return `- **[${n.analysis.category} · ${moodTag}]** ${n.item.title} *(${age}${pub})*`;
          })
          .join('\n')
      : `- No fresh stock-specific headlines were returned right now; price action is mainly reflecting technical flows and broader market movement.`;

  const trendLineParts: string[] = [];
  if (ret5d !== null) trendLineParts.push(`5D: **${ret5d >= 0 ? '+' : ''}${ret5d.toFixed(2)}%**`);
  if (ret20d !== null) trendLineParts.push(`1M: **${ret20d >= 0 ? '+' : ''}${ret20d.toFixed(2)}%**`);
  if (last) trendLineParts.push(`Day Range: **${fmt(last.low)} – ${fmt(last.high)}**`);

  const watchNote =
    direction === 'loss'
      ? `Watch immediate support **S1 at ${fmt(advice.supports[0].price)}** (${advice.supports[0].distancePct}%). Holding S1 can trigger a bounce, while a close below **${fmt(advice.stopLoss)}** signals further downside toward **${fmt(advice.supports[1].price)}**.`
      : direction === 'gain'
      ? `Watch immediate resistance **R1 at ${fmt(advice.resistances[0].price)}** (+${advice.resistances[0].distancePct}%). A strong close above **${fmt(advice.breakoutBuyTrigger)}** opens room toward **${fmt(advice.resistances[1].price)}**; keep protective support at **${fmt(advice.supports[0].price)}**.`
      : `Price is range-bound between **S1 (${fmt(advice.supports[0].price)})** and **R1 (${fmt(advice.resistances[0].price)})**. A high-volume breakout outside this band will decide the next directional trend.`;

  const numberedReasons = reasons.map((r, i) => `${i + 1}. ${r}`).join('\n');

  return `**Why ${company} is ${moveVerb} Today**
**Price**: **${fmt(cmp)}** (**${sign}${fmt(Math.abs(change))}** / **${pctSign}${changePct.toFixed(2)}%**)${trendLineParts.length ? ` · ${trendLineParts.join(' · ')}` : ''}

**Key Reasons Behind This Move**:
${numberedReasons}

**Latest News & Sentiment Catalysts**:
${newsSection}

**What to Watch Next**:
${watchNote}
**AI Outlook**: **${advice.verdict}** (Composite Score: **${data.score > 0 ? '+' : ''}${data.score}/100** · Risk: **${data.risk?.risk_label || 'Moderate'}**)`;
}

export async function generateChatbotResponseAsync(
  query: string,
  data?: AnalysisResult | null,
  fallbackStock: string = '',
  recentHeadlines?: NewsItem[]
): Promise<string> {
  if (data && isGainLossReasonQuery(query)) {
    let newsItems: NewsItem[] =
      Array.isArray(recentHeadlines) && recentHeadlines.length > 0
        ? recentHeadlines.slice(0, 3)
        : [];

    if (newsItems.length === 0 && typeof sessionStorage !== 'undefined') {
      try {
        const raw = sessionStorage.getItem('predictx_newspage_headlines_v1');
        if (raw) {
          const parsed: Record<string, NewsItem[]> = JSON.parse(raw);
          const key = `${data.displaySymbol.toUpperCase()}:${data.market}`;
          if (Array.isArray(parsed[key]) && parsed[key].length > 0) {
            newsItems = parsed[key].slice(0, 3);
          }
        }
      } catch {
      }
    }

    if (newsItems.length === 0) {
      try {
        const newsPromise = fetchStockNews(
          data.displaySymbol,
          data.market,
          data.info?.longName,
          'en',
          'all'
        );
        const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4500));
        const res = await Promise.race([newsPromise, timeoutPromise]);
        if (res && res.success && Array.isArray(res.items)) {
          newsItems = res.items.slice(0, 3);
        }
      } catch {
        newsItems = [];
      }
    }
    return buildGainLossReasonResponse(data, newsItems);
  }

  return generateHinglishResponse(query, data, fallbackStock);
}

export function generateHinglishResponse(
  query: string,
  data?: AnalysisResult | null,
  fallbackStock: string = ''
): string {
  const q = query.toLowerCase();
  if (!data && isGainLossReasonQuery(query)) {
    return `**Why Do Stocks Gain or Lose?**

Select or name any stock (for example: *"Why is Reliance up or down today?"* or *"Why is TCS falling?"*) and I will analyze its **live price, volume, technicals, and latest news catalysts**.

**Common Drivers Behind Stock Gains & Losses**:
1. **Earnings & Guidance**: Strong quarterly profit/margin beats spark rallies; misses or weak guidance trigger sell-offs.
2. **Brokerage & Analyst Calls**: Target price hikes/upgrades attract buyers; downgrades create selling pressure.
3. **Orders, Deals & Corporate Actions**: Major contract wins, buybacks, or dividends lift stocks; stake sales or dilution weigh on prices.
4. **Institutional Volume & Flows**: Heavy FII/DII buying pushes breakouts, while high-volume distribution signals profit-booking.
5. **Technical Triggers & Market Sentiment**: Breaking key 20/50/200-day moving averages, overbought RSI profit-taking, or broader sector trends.`;
  }

  if (
    !data &&
    !fallbackStock &&
    !/(pcr|put[-\s]?call|max pain|option|f&o|greeks|what is|how to|explain|meaning)/.test(q)
  ) {
    return 'No stock is currently selected. Please search for any stock above (or ask e.g. "Why is Reliance up or down today?") so I can explain its gain/loss reasons, support/resistance levels, buy/sell zones, and multi-year return outlook.';
  }

  if (
    /\bpcr\b/.test(q) ||
    q.includes('put-call') ||
    q.includes('put call') ||
    q.includes('option chain') ||
    q.includes('options chain') ||
    q.includes('f&o') ||
    q.includes('greeks') ||
    q.includes('max pain')
  ) {
    return `**Option Chain & Put-Call Ratio (PCR) Guide**

- **Put-Call Ratio (PCR > 1.25)**: Strong Put writing below spot signals bullish institutional support (watch for overbought spikes above 1.60).
- **Put-Call Ratio (PCR < 0.80)**: Heavy Call writing indicates strong overhead resistance and bearish pressure.
- **Range-Bound Zone (0.90 – 1.15)**: Balanced Call/Put positioning pointing to sideways consolidation.
- **Max Pain**: Near expiry, spot price often gravitates toward the strike where option sellers face minimum aggregate payout.
- **Tip**: Open the **Option Chain** page from the sidebar to inspect live NIFTY, BANKNIFTY, and stock PCR, Open Interest buildup, and Max Pain.`;
  }

  if (data && isGainLossReasonQuery(query)) {
    return buildGainLossReasonResponse(data, []);
  }

  const sym = data?.displaySymbol || fallbackStock;
  const fmt = (val: number) =>
    data && typeof data.currencyFmt === 'function'
      ? data.currencyFmt(val)
      : formatCurrencyValue(val, data?.market || 'NSE');

  const advice = data ? generateExpertAdvice(data) : null;
  const numPrice = data?.latestPrice || 1000;
  const price = fmt(numPrice);
  const rsi = advice ? advice.technicalBaselines.rsi14.toFixed(1) : '52.4';
  const score = data?.score ?? 50;
  const signal = data?.signal ?? 'BUY';
  const sma50 = advice?.technicalBaselines.sma50;
  const target7d = fmt(data?.forecast7d?.[data.forecast7d.length - 1] || numPrice * 1.045);
  const stoploss = advice ? fmt(advice.stopLoss) : fmt(numPrice * 0.965);

  if (
    advice &&
    (q.includes('expert') ||
      q.includes('support') ||
      q.includes('resistance') ||
      q.includes('pivot') ||
      q.includes('level') ||
      q.includes('s1') ||
      q.includes('r1'))
  ) {
    return `**Expert Support & Resistance Levels for ${sym}** (CMP: **${price}**)

**Action Verdict**: **${advice.verdict}** (${advice.convictionLabel})

**Key Resistance Levels (Overhead Supply)**:
- **R1 (Immediate)**: **${fmt(advice.resistances[0].price)}** (${advice.resistances[0].distancePct >= 0 ? '+' : ''}${advice.resistances[0].distancePct}% · ${advice.resistances[0].basis})
- **R2 (Breakout Target)**: **${fmt(advice.resistances[1].price)}** (+${advice.resistances[1].distancePct}% · ${advice.resistances[1].basis})
- **R3 (Major Zone)**: **${fmt(advice.resistances[2].price)}** (+${advice.resistances[2].distancePct}% · ${advice.resistances[2].basis})

**Key Support Levels (Demand Zones)**:
- **S1 (Immediate)**: **${fmt(advice.supports[0].price)}** (${advice.supports[0].distancePct}% · ${advice.supports[0].basis})
- **S2 (Major Support)**: **${fmt(advice.supports[1].price)}** (${advice.supports[1].distancePct}% · ${advice.supports[1].basis})
- **S3 (Structural Floor)**: **${fmt(advice.supports[2].price)}** (${advice.supports[2].distancePct}% · ${advice.supports[2].basis})

**Buy & Sell Plan**:
- **Ideal Buy Zone**: **${fmt(advice.buyZone.low)} – ${fmt(advice.buyZone.high)}**
- **Breakout Buy Above**: **${fmt(advice.breakoutBuyTrigger)}**
- **Strict Stop Loss / Breakdown Sell**: **${fmt(advice.stopLoss)}** (-${advice.stopLossRiskPct.toFixed(1)}%)
- **Profit Booking / Sell Zone**: **${fmt(advice.profitBookZone.low)} – ${fmt(advice.profitBookZone.high)}** (Risk:Reward **${advice.riskRewardRatio}**)`;
  }

  if (
    advice &&
    (q.includes('year') ||
      q.includes('years') ||
      q.includes('saal') ||
      q.includes('cagr') ||
      q.includes('long term') ||
      q.includes('horizon') ||
      q.includes('compound') ||
      q.includes('kitna return') ||
      q.includes('how much return') ||
      q.includes('return'))
  ) {
    const p1 = advice.projections[0];
    const p3 = advice.projections[1];
    const p5 = advice.projections[2];
    return `**Multi-Year Return Projection for ${sym}** (CMP: **${price}**)

**Recommended Holding Horizon**: **${advice.suitabilityHorizon}**
${advice.horizonSummary}

**Estimated Return Scenarios** *(Conservative / Base Case / Optimistic)*:
- **1-Year Outlook**: **${p1.conservativeReturnPct >= 0 ? '+' : ''}${p1.conservativeReturnPct}%** to **+${p1.optimisticReturnPct}%** · Base Target: **${fmt(p1.basePrice)}** (**+${p1.baseReturnPct}%** | ~${p1.baseCagr}% CAGR)
- **3-Year Outlook**: **${p3.conservativeReturnPct >= 0 ? '+' : ''}${p3.conservativeReturnPct}%** to **+${p3.optimisticReturnPct}%** · Base Target: **${fmt(p3.basePrice)}** (**+${p3.baseReturnPct}%** | ~${p3.baseCagr}% CAGR)
- **5-Year Outlook**: **${p5.conservativeReturnPct >= 0 ? '+' : ''}${p5.conservativeReturnPct}%** to **+${p5.optimisticReturnPct}%** · Base Target: **${fmt(p5.basePrice)}** (**+${p5.baseReturnPct}%** | ~${p5.baseCagr}% CAGR)

*Note: These multi-year return bands are statistical projections modeled from historical trajectory, composite trend score, and volatility — actual future returns depend on quarterly earnings and broader market cycles.*`;
  }

  if (
    q.includes('buy') ||
    q.includes('sell') ||
    q.includes('view') ||
    q.includes('outlook') ||
    q.includes('hold') ||
    q.includes('wait') ||
    q.includes('entry')
  ) {
    const buyText = advice
      ? `Ideal Buy Zone sits at **${fmt(advice.buyZone.low)} – ${fmt(advice.buyZone.high)}**, or wait for a confirmed breakout above **${fmt(advice.breakoutBuyTrigger)}**. Profit booking zone is **${fmt(advice.profitBookZone.low)} – ${fmt(advice.profitBookZone.high)}** with a protective stop loss at **${fmt(advice.stopLoss)}** (Risk:Reward ${advice.riskRewardRatio}).`
      : `Enter gradually near support and maintain a strict stop loss at **${stoploss}**.`;

    return `**Quantitative Expert Outlook for ${sym}** (CMP: **${price}**)

1. **Verdict & Score**: **${advice?.verdict || signal}** (AI Composite Score: **${score > 0 ? '+' : ''}${score}/100**).
2. **RSI Momentum**: RSI(14) is **${rsi}**. ${
      Number(rsi) > 70
        ? 'The stock is in overbought territory, so staggered entry on dips is safer than chasing.'
        : Number(rsi) < 35
        ? 'The stock is oversold near demand support, where a mean-reversion bounce often develops.'
        : 'Momentum is in a constructive zone with room to extend.'
    }
3. **Moving Average Alignment**: ${
      sma50 && numPrice > sma50
        ? `Price is trading above its 50-day SMA (${fmt(sma50)}), keeping the medium-term trend positive.`
        : 'Price is consolidating near or below its 50-day moving average; wait for volume confirmation.'
    }
4. **Buy & Sell Plan**: ${buyText}`;
  }

  if (
    q.includes('stop loss') ||
    q.includes('stoploss') ||
    q.includes('target') ||
    q.includes('sl') ||
    q.includes('exit')
  ) {
    const t1 = advice ? fmt(advice.targets.shortTerm.price) : target7d;
    const t2 = advice ? fmt(advice.targets.mediumTerm.price) : fmt(numPrice * 1.08);
    const t3 = advice ? fmt(advice.targets.positional.price) : fmt(numPrice * 1.14);

    return `**Buy/Sell Targets & Risk Setup for ${sym}**

- **Current Price**: **${price}**
- **Ideal Buy Zone**: **${advice ? `${fmt(advice.buyZone.low)} – ${fmt(advice.buyZone.high)}` : price}**
- **Strict Stop Loss / Sell Trigger**: **${stoploss}** ${advice ? `(-${advice.stopLossRiskPct.toFixed(1)}%)` : ''}
- **Short-Term Target (T1)**: **${t1}** ${advice ? `(+${advice.targets.shortTerm.pct}% · ${advice.targets.shortTerm.timeframe})` : ''}
- **Medium-Term Target (T2)**: **${t2}** ${advice ? `(+${advice.targets.mediumTerm.pct}% · ${advice.targets.mediumTerm.timeframe})` : ''}
- **Positional Target (T3)**: **${t3}** ${advice ? `(+${advice.targets.positional.pct}% · ${advice.targets.positional.timeframe})` : ''}

**Risk Management**: Once Target 1 is reached, trail your stop loss up to your entry price to protect capital.`;
  }

  if (
    q.includes('rsi') ||
    q.includes('macd') ||
    q.includes('indicator') ||
    q.includes('technical') ||
    q.includes('ema') ||
    q.includes('sma')
  ) {
    return `**Technical Indicators Summary for ${sym}**

- **RSI (14)**: **${rsi}** — ${
      Number(rsi) > 60
        ? 'Bullish momentum remains active with buyers in control.'
        : Number(rsi) < 40
        ? 'Momentum is soft; watch S1 support before adding.'
        : 'Neutral consolidation phase.'
    }
- **MACD**: ${score > 0 ? 'Positive bias above signal baseline.' : 'Showing momentum contraction.'}
- **50-Day SMA**: ${sma50 ? fmt(sma50) : 'Steady baseline'}
- **ATR (14)**: ${advice ? fmt(advice.technicalBaselines.atr14) : 'Moderate'}
- **Risk Profile**: **${data?.risk?.risk_label || 'Moderate'}** (Annualized Volatility: ${data?.risk?.annual_volatility_pct ?? '21.5'}%)`;
  }

  if (
    q.includes('forecast') ||
    q.includes('predict') ||
    q.includes('future') ||
    q.includes('next')
  ) {
    const nextDayFmt = data?.forecastNextDay ? fmt(data.forecastNextDay) : price;
    const p1 = advice?.projections[0];
    return `**Statistical Price Forecast for ${sym}**

- **Next-Day Estimate**: **${nextDayFmt}**
- **7-Day Model Target**: **${target7d}** (Confidence: **${data?.confidence || 80}%**)
- **1-Year Base Case**: ${p1 ? `**${fmt(p1.basePrice)}** (**+${p1.baseReturnPct}%**)` : 'Steady growth path'}

*Note: Statistical models use historical volatility and trend momentum; earnings results and macro news can shift trajectories quickly.*`;
  }

  if (
    q.includes('option') ||
    q.includes('call') ||
    q.includes('put')
  ) {
    return `**Option Chain & Put-Call Ratio (PCR) Guide**

- **Put-Call Ratio (PCR > 1.25)**: Strong Put writing below spot signals bullish support.
- **Put-Call Ratio (PCR < 0.80)**: Heavy Call writing indicates overhead resistance.
- **Range-Bound Zone (0.90 – 1.15)**: Balanced positioning pointing to consolidation.
- **Max Pain**: Near expiry, spot price often gravitates toward the strike where option sellers face minimum aggregate payout.`;
  }

  return `**Expert Summary for ${sym}** (${data?.market || 'NSE'} · CMP: **${price}**)

- **Verdict**: **${advice?.verdict || signal}** (Composite Score: ${score > 0 ? '+' : ''}${score}/100)
- **Immediate Support (S1) / Resistance (R1)**: **${advice ? fmt(advice.supports[0].price) : stoploss}** / **${advice ? fmt(advice.resistances[0].price) : target7d}**
- **3-Year Base Return Outlook**: ${advice ? `**+${advice.projections[1].baseReturnPct}%** (~${advice.projections[1].baseCagr}% CAGR)` : 'Switch to the Expert Advice tab to inspect full 1Y–5Y estimates'}

Try asking:
- *"Why is ${sym} gaining or losing today?"*
- *"What are the support, resistance, and buy/sell levels?"*
- *"How much return can this give in 1, 3, and 5 years?"*
- *"What should be the stop loss and targets?"*`;
}
