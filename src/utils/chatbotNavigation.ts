import type { PageId } from '../components/Sidebar';

export type PageCategory =
  | 'Analysis'
  | 'Market & Trading'
  | 'Portfolio & Tracking'
  | 'Tools & Account';

export interface SitePageDef {
  id: PageId;
  label: string;
  shortLabel: string;
  category: PageCategory;
  description: string;
  requiresStock: boolean;
  keywords: Array<RegExp | string>;
}

export const SITE_PAGES: SitePageDef[] = [
  {
    id: 'home',
    label: 'Dashboard & Forecast',
    shortLabel: 'Dashboard',
    category: 'Analysis',
    description: 'Overview, live price, 7-day AI forecast & key summary',
    requiresStock: false,
    keywords: [/\bhome\b/, /\bdashboard\b/, /\boverview\b/, /\bmain page\b/, /\bforecast\b/, /\bहोम\b/, /\bडैशबोर्ड\b/],
  },
  {
    id: 'charts',
    label: 'Charts & Analysis',
    shortLabel: 'Charts',
    category: 'Analysis',
    description: 'Interactive candlestick charts, RSI, MACD, Bollinger Bands & moving averages',
    requiresStock: true,
    keywords: [
      /\bcharts?\b/,
      /\bcandlesticks?\b/,
      /\bcandles?\b/,
      /\bgraphs?\b/,
      /\btechnical(?:s| analysis| chart)?\b/,
      /\bindicators?\b/,
      /\bbollinger\b/,
      /\bmoving averages?\b/,
      /\bsma\b/,
      /\bema\b/,
      /\bचार्ट\b/,
      /\bग्राफ\b/,
    ],
  },
  {
    id: 'news',
    label: 'News & Sentiment',
    shortLabel: 'News & Sentiment',
    category: 'Analysis',
    description: 'Live financial news, sector filters, headline sentiment & article summarizer',
    requiresStock: true,
    keywords: [
      /\bnews\b/,
      /\bsentiment\b/,
      /\bsnetiment\b/,
      /\bsentiments\b/,
      /\bheadlines?\b/,
      /\bmarket mood\b/,
      /\bnews mood\b/,
      /\bkhabar\b/,
      /\bsamachar\b/,
      /\barticle summar\w*\b/,
      /\bन्यूज़\b/,
      /\bन्यूज\b/,
      /\bसमाचार\b/,
      /\bखबर\b/,
      /\bसेंटीमेंट\b/,
    ],
  },
  {
    id: 'quarterly',
    label: 'Quarterly Results',
    shortLabel: 'Quarterly Results',
    category: 'Analysis',
    description: 'Daily & monthly results calendar (Good vs Weak verdict), revenue, profit & EPS growth',
    requiresStock: false,
    keywords: [
      /\bquarter(?:ly|s)?\b/,
      /\bquater(?:ly|s)?\b/,
      /\bquarterly\s*(?:results?|interest|intesrst|earnings?|profit|revenue|numbers?|report|data|performance)\b/,
      /\bq[1-4]\s*(?:results?|earnings?|numbers?)\b/,
      /\bearnings?\s*(?:results?|report|history|growth)\b/,
      /\bprofit\s*(?:and|&)\s*loss\b/,
      /\bp&l\s*statement\b/,
      /\bnet profit\b/,
      /\brevenue growth\b/,
      /\btimahi\b/,
      /\bतिमाही\b/,
      /\bनतीजे\b/,
    ],
  },
  {
    id: 'company',
    label: 'Company Info',
    shortLabel: 'Company Info',
    category: 'Analysis',
    description: 'Fundamentals, valuation ratios (P/E, P/B, ROE), market cap & company profile',
    requiresStock: true,
    keywords: [
      /\bcompany\s*(?:info|profile|details|overview|fundamentals)?\b/,
      /\bfundamentals?\b/,
      /\bfinancials?\b/,
      /\bbalance\s*sheet\b/,
      /\bvaluation\b/,
      /\bmarket\s*cap\b/,
      /\bp\/e\s*ratio\b/,
      /\bpe\s*ratio\b/,
      /\broe\b/,
      /\bpromoter\s*holding\b/,
      /\bकंपनी\b/,
    ],
  },
  {
    id: 'dividends',
    label: 'Dividends & Calendar',
    shortLabel: 'Dividends',
    category: 'Analysis',
    description: 'Dividend yield, payout history, ex-dates, bonus & corporate action calendar',
    requiresStock: true,
    keywords: [
      /\bdividends?\b/,
      /\bdivident\b/,
      /\bdividend\s*(?:yield|history|calendar|date|payout)\b/,
      /\bex[\s-]?date\b/,
      /\bcorporate\s*actions?\b/,
      /\bbonus\s*shares?\b/,
      /\bstock\s*split\b/,
      /\bडिविडेंड\b/,
      /\bलाभांश\b/,
    ],
  },
  {
    id: 'ai',
    label: 'AI Signals & Risk',
    shortLabel: 'AI Signals',
    category: 'Analysis',
    description: 'Composite AI buy/sell signals, risk radar, beta & volatility breakdown',
    requiresStock: true,
    keywords: [
      /\bai\s*signals?\b/,
      /\bsignals?\s*(?:and|&)?\s*risk\b/,
      /\brisk\s*(?:radar|analysis|profile|score|meter)\b/,
      /\bcomposite\s*score\b/,
      /\bvolatility\s*analysis\b/,
      /\bएआई\s*सिग्नल\b/,
    ],
  },
  {
    id: 'options',
    label: 'AI Option Chain',
    shortLabel: 'Option Chain',
    category: 'Market & Trading',
    description: 'Live Option Chain, PCR, Open Interest, Max Pain & Option Greeks',
    requiresStock: false,
    keywords: [
      /\boptions?\s*(?:chain|analyzer|data|trading)?\b/,
      /\bpcr\b/,
      /\bput[\s-]?call\b/,
      /\bmax\s*pain\b/,
      /\bopen\s*interest\b/,
      /\bgreeks?\b/,
      /\bf&o\b/,
      /\bfno\b/,
      /\bcall\s*(?:and|&|or)\s*put\b/,
      /\bऑप्शन\b/,
    ],
  },
  {
    id: 'heatmap',
    label: 'NSE 500 Heatmap',
    shortLabel: 'Heatmap',
    category: 'Market & Trading',
    description: 'Visual NSE 500 & sector treemap showing gainers and losers at a glance',
    requiresStock: false,
    keywords: [
      /\bheat\s*map\b/,
      /\bnse\s*500\b/,
      /\btree\s*map\b/,
      /\bsector\s*map\b/,
      /\bmarket\s*map\b/,
      /\bहीटमैप\b/,
    ],
  },
  {
    id: 'scanners',
    label: 'Market Scanners',
    shortLabel: 'Scanners',
    category: 'Market & Trading',
    description: 'Stock screeners for breakouts, top gainers/losers, oversold & volume surges',
    requiresStock: false,
    keywords: [
      /\bscanners?\b/,
      /\bscreeners?\b/,
      /\bbreakouts?\b/,
      /\btop\s*(?:gainers?|losers?|movers?)\b/,
      /\bstock\s*scan\w*\b/,
      /\bस्कैनर\b/,
    ],
  },
  {
    id: 'smartmoney',
    label: 'Smart Money (FII/DII)',
    shortLabel: 'Smart Money',
    category: 'Market & Trading',
    description: 'FII & DII institutional cash/derivatives flows and smart money tracking',
    requiresStock: false,
    keywords: [
      /\bsmart\s*money\b/,
      /\bfii\b/,
      /\bdii\b/,
      /\bfpi\b/,
      /\binstitutional\s*(?:flow|buying|selling|data)?\b/,
      /\bbulk\s*deals?\b/,
      /\bblock\s*deals?\b/,
      /\bस्मार्ट\s*मनी\b/,
    ],
  },
  {
    id: 'compare',
    label: 'Split-View Compare',
    shortLabel: 'Compare',
    category: 'Analysis',
    description: 'Side-by-side comparison of two stocks across price, returns & ratios',
    requiresStock: false,
    keywords: [
      /\bcompar(?:e|ison)\b/,
      /\bsplit[\s-]?view\b/,
      /\bside\s*by\s*side\b/,
      /\bversus\b/,
      /\bतुलना\b/,
    ],
  },
  {
    id: 'ipo',
    label: 'IPO Predictor',
    shortLabel: 'IPO Predictor',
    category: 'Market & Trading',
    description: 'Live IPO list, QIB/retail subscription & multi-factor IPO advisory model',
    requiresStock: false,
    keywords: [
      /\bipos?\b/,
      /\bgmp\b/,
      /\bgrey\s*market\b/,
      /\bupcoming\s*ipos?\b/,
      /\blisting\s*gain\b/,
      /\bआईपीओ\b/,
    ],
  },
  {
    id: 'global',
    label: 'Global Markets',
    shortLabel: 'Global Markets',
    category: 'Market & Trading',
    description: 'US & global indices (Dow, Nasdaq, S&P 500), commodities, crude, gold & FX',
    requiresStock: false,
    keywords: [
      /\bglobal\s*markets?\b/,
      /\bworld\s*markets?\b/,
      /\bus\s*markets?\b/,
      /\binternational\s*markets?\b/,
      /\bdow\s*jones\b/,
      /\bnasdaq\b/,
      /\bs&p\s*500\b/,
      /\bgift\s*nifty\b/,
      /\bcommodit(?:y|ies)\b/,
      /\bcrude\s*oil\b/,
      /\bग्लोबल\s*मार्केट\b/,
    ],
  },
  {
    id: 'watchlist',
    label: 'Watchlist',
    shortLabel: 'Watchlist',
    category: 'Portfolio & Tracking',
    description: 'Track your saved favorite stocks in one place',
    requiresStock: false,
    keywords: [
      /\bwatch\s*list\b/,
      /\bsaved\s*stocks?\b/,
      /\bfavou?rite\s*stocks?\b/,
      /\bवॉचलिस्ट\b/,
    ],
  },
  {
    id: 'portfolio',
    label: 'Portfolio Tracker',
    shortLabel: 'Portfolio',
    category: 'Portfolio & Tracking',
    description: 'Track your holdings, invested value, unrealized P&L & allocation',
    requiresStock: false,
    keywords: [
      /\bportfolio\b/,
      /\bprotfolio\b/,
      /\bmy\s*holdings?\b/,
      /\bholdings?\b/,
      /\bmy\s*investments?\b/,
      /\bपोर्टफोलियो\b/,
    ],
  },
  {
    id: 'paper',
    label: 'Paper Trading',
    shortLabel: 'Paper Trading',
    category: 'Portfolio & Tracking',
    description: 'Risk-free virtual trading simulator with live prices & order book',
    requiresStock: false,
    keywords: [
      /\bpaper\s*trad\w*\b/,
      /\bvirtual\s*trad\w*\b/,
      /\bdemo\s*trad\w*\b/,
      /\bpractice\s*trad\w*\b/,
      /\bsimulat(?:or|ed)\s*trad\w*\b/,
      /\bपेपर\s*ट्रेडिंग\b/,
    ],
  },
  {
    id: 'alerts',
    label: 'Smart Alerts',
    shortLabel: 'Smart Alerts',
    category: 'Portfolio & Tracking',
    description: 'Set custom target price & breakout notifications for any stock',
    requiresStock: true,
    keywords: [
      /\balerts?\b/,
      /\bprice\s*alerts?\b/,
      /\bnotifications?\b/,
      /\bremind(?:er|ers)?\b/,
      /\bअलर्ट\b/,
    ],
  },
  {
    id: 'journal',
    label: 'Trade Journal',
    shortLabel: 'Trade Journal',
    category: 'Portfolio & Tracking',
    description: 'Log entries, exits, notes & review your trading discipline',
    requiresStock: false,
    keywords: [
      /\btrade\s*journal\b/,
      /\btrading\s*(?:journal|diary|log)\b/,
      /\bjournal\b/,
      /\bजर्नल\b/,
    ],
  },
  {
    id: 'trackrecord',
    label: 'Model Accuracy',
    shortLabel: 'Model Accuracy',
    category: 'Portfolio & Tracking',
    description: 'Verified historical AI forecast accuracy & hit-rate scorecard',
    requiresStock: false,
    keywords: [
      /\baccuracy\b/,
      /\btrack\s*record\b/,
      /\bmodel\s*accuracy\b/,
      /\bprediction\s*accuracy\b/,
      /\bwin\s*rate\b/,
      /\bhit\s*rate\b/,
      /\bसटीकता\b/,
    ],
  },
  {
    id: 'tools',
    label: 'Investment Tools',
    shortLabel: 'Tools & Calc',
    category: 'Tools & Account',
    description: 'SIP, CAGR, compound interest, position sizing, EMI & brokerage calculators',
    requiresStock: false,
    keywords: [
      /\bcalculators?\b/,
      /\binvestment\s*tools?\b/,
      /\btools?\b/,
      /\bsip\s*(?:calc\w*)?\b/,
      /\bemi\s*(?:calc\w*)?\b/,
      /\bposition\s*siz\w*\b/,
      /\bbrokerage\b/,
      /\bcompound\s*interest\b/,
      /\bकैलकुलेटर\b/,
      /\bटूल\b/,
    ],
  },
  {
    id: 'strategy',
    label: 'Strategy Lab',
    shortLabel: 'Strategy Lab',
    category: 'Tools & Account',
    description: 'Backtest trading strategies & evaluate historical equity curves',
    requiresStock: true,
    keywords: [
      /\bstrateg(?:y|ies)\b/,
      /\bstrategy\s*lab\b/,
      /\bback\s*test\w*\b/,
      /\balgo\b/,
      /\bरणनीति\b/,
    ],
  },
  {
    id: 'report',
    label: 'Report Analyzer',
    shortLabel: 'Report Analyzer',
    category: 'Tools & Account',
    description: 'Upload or analyze annual reports, PDFs & financial filings',
    requiresStock: false,
    keywords: [
      /\breport\s*analy\w*\b/,
      /\bannual\s*reports?\b/,
      /\bpdf\s*(?:report|analy\w*)\b/,
      /\bdocument\s*analy\w*\b/,
      /\bfinancial\s*report\b/,
      /\bरिपोर्ट\b/,
    ],
  },
  {
    id: 'advanced',
    label: 'Advanced Assistant',
    shortLabel: 'Advanced',
    category: 'Tools & Account',
    description: 'Deep quantitative metrics, custom parameters & pro analytics',
    requiresStock: true,
    keywords: [
      /\badvanced\s*(?:assistant|analytics|mode|features|page)?\b/,
      /\bpro\s*(?:mode|analytics)\b/,
      /\bएडवांस्ड\b/,
    ],
  },
  {
    id: 'ask',
    label: 'Ask PredictX AI',
    shortLabel: 'Ask AI',
    category: 'Analysis',
    description: 'Full-screen Expert Advice & Voice AI Financial Assistant',
    requiresStock: false,
    keywords: [
      /\bask\s*predictx\b/,
      /\bask\s*ai\b/,
      /\bexpert\s*advice\s*page\b/,
      /\bfull\s*screen\s*(?:chat|ai)\b/,
    ],
  },
  {
    id: 'account',
    label: 'User Account',
    shortLabel: 'Account',
    category: 'Tools & Account',
    description: 'Profile, sign in / sign out, saved preferences & sync settings',
    requiresStock: false,
    keywords: [
      /\baccount\b/,
      /\bprofile\b/,
      /\blog\s*in\b/,
      /\bsign\s*in\b/,
      /\bsign\s*up\b/,
      /\bsettings?\b/,
      /\bअकाउंट\b/,
      /\bप्रोफाइल\b/,
    ],
  },
];

export const SITE_PAGE_MAP: Record<PageId, SitePageDef> = SITE_PAGES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<PageId, SitePageDef>
);

const INTEREST_STORAGE_KEY = 'predictx_user_page_interests_v1';

interface InterestRecord {
  count: number;
  lastTs: number;
}

function readInterests(): Partial<Record<PageId, InterestRecord>> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(INTEREST_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

export function recordPageInterest(pageId: PageId): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const map = readInterests();
    const prev = map[pageId];
    map[pageId] = {
      count: (prev?.count || 0) + 1,
      lastTs: Date.now(),
    };
    localStorage.setItem(INTEREST_STORAGE_KEY, JSON.stringify(map));
  } catch {
  }
}

export function getInterestOrderedPages(limit?: number): SitePageDef[] {
  const interests = readInterests();
  const defaultPriority: PageId[] = [
    'charts',
    'news',
    'quarterly',
    'options',
    'ai',
    'heatmap',
    'smartmoney',
    'dividends',
    'company',
    'scanners',
    'portfolio',
    'watchlist',
    'compare',
    'ipo',
    'global',
    'paper',
    'strategy',
    'tools',
    'report',
    'alerts',
    'journal',
    'trackrecord',
    'advanced',
    'home',
    'ask',
    'account',
  ];

  const sorted = [...SITE_PAGES].sort((a, b) => {
    const ia = interests[a.id];
    const ib = interests[b.id];
    const scoreA = ia ? ia.count * 10 + (Date.now() - ia.lastTs < 86400000 ? 5 : 1) : 0;
    const scoreB = ib ? ib.count * 10 + (Date.now() - ib.lastTs < 86400000 ? 5 : 1) : 0;
    if (scoreA !== scoreB) return scoreB - scoreA;
    return defaultPriority.indexOf(a.id) - defaultPriority.indexOf(b.id);
  });

  return typeof limit === 'number' ? sorted.slice(0, limit) : sorted;
}

const EXPLICIT_NAV_RE =
  /\b(open|show|go to|goto|take me|redirect|navigate|switch|visit|jump to|launch|view|check out|see|explore|i want|i am interested|interested in|looking for|bring up|pull up|kholo|khol|dikhao|dikha|jao|jaao|chalo|le chalo|dekho|bhejo)\b/i;

const DIRECTORY_RE =
  /\b(all pages|show pages|list pages|what pages|all sections|all features|site map|sitemap|website pages|where can i go|explore pages|menu|all tabs|saare page|sabhi page|सभी पेज|सारे पेज)\b/i;

const ANALYTICAL_QUESTION_RE =
  /\b(why|reason|reasons|cause|wajah|karan|kyu|kyon|how much|kitna|what is|what does|what do|who is|who are|tell me|explain|describe|business|bussiness|model|product|products|make|made|manufacture|services|competitor|competitors|rival|rivals|metrics|revenue|profit|margin|ebitda|roe|roce|debt|market cap|ceo|founder|segment|subsidiaries|compare|vs|versus|moat|strengths|risks|kya banati|kya karti|kaam kya|recent|development|developments|latest|update|updates|announcement|announcements|what'?s new|whats new|happening|summarize|summary|taza|hal hi|kya chal raha|target|stop ?loss|stoploss|should i buy|should i sell|buy or sell|what happened|falling|gaining|losing|rising|gira|badha|predict|next day|1 year|3 year|5 year)\b/i;

const CHART_EXPLAIN_INTENT_RE =
  /\b(chart|charts|candlestick|candlesticks|candle|candles|graph|graphs|technical\s*chart|चार्ट|ग्राफ)\b/i;

const CHART_ACTION_RE =
  /\b(show|open|view|see|explain|samjhao|samjha|batao|bata|overview|dikhao|dikha|kholo|khol|dekho|analyze|analyse|analysis|padho|read|redirect|go to|take me)\b/i;

export interface NavigationIntentResult {
  matchedPages: SitePageDef[];
  primaryRedirect: SitePageDef | null;
  shouldAutoRedirect: boolean;
  shouldExplainChart: boolean;
  isDirectoryRequest: boolean;
  suggestedPages: SitePageDef[];
}

function normalizeForRouting(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/खोलो|खोलिए|खोल/g, ' open ')
    .replace(/दिखाओ|दिखाइए|दिखा\s?दो|दिखा/g, ' show ')
    .replace(/ले\s?चलो|चलो|जाओ|जाएं/g, ' go to ')
    .replace(/चार्ट्स?/g, ' charts ')
    .replace(/न्यूज़|न्यूज|समाचार/g, ' news ')
    .replace(/सेंटीमेंट/g, ' sentiment ')
    .replace(/तिमाही\s*(नतीजे|रिजल्ट|ब्याज)?/g, ' quarterly results ')
    .replace(/ऑप्शन\s*चेन|ऑप्शन/g, ' option chain ')
    .replace(/पोर्टफोलियो/g, ' portfolio ')
    .replace(/वॉचलिस्ट/g, ' watchlist ')
    .replace(/डिविडेंड|लाभांश/g, ' dividends ')
    .replace(/हीटमैप/g, ' heatmap ')
    .replace(/स्कैनर/g, ' scanners ')
    .replace(/कैलकुलेटर/g, ' tools ')
    .replace(/आईपीओ/g, ' ipo ')
    .replace(/कंपनी/g, ' company info ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function analyzeNavigationIntent(
  rawQuery: string,
  activePage?: PageId
): NavigationIntentResult {
  const normalized = normalizeForRouting(rawQuery);
  const isDirectoryRequest = DIRECTORY_RE.test(rawQuery) || DIRECTORY_RE.test(normalized);

  if (isDirectoryRequest) {
    const ordered = getInterestOrderedPages();
    return {
      matchedPages: ordered,
      primaryRedirect: null,
      shouldAutoRedirect: false,
      shouldExplainChart: false,
      isDirectoryRequest: true,
      suggestedPages: ordered,
    };
  }

  const hits: Array<{ page: SitePageDef; firstIndex: number; matchCount: number }> = [];

  for (const page of SITE_PAGES) {
    let earliest = Number.POSITIVE_INFINITY;
    let count = 0;

    for (const kw of page.keywords) {
      if (typeof kw === 'string') {
        const idx = normalized.indexOf(kw.toLowerCase());
        if (idx !== -1) {
          count += 1;
          if (idx < earliest) earliest = idx;
        }
      } else {
        const m = kw.exec(normalized) || kw.exec(rawQuery.toLowerCase());
        if (m && typeof m.index === 'number') {
          count += 1;
          if (m.index < earliest) earliest = m.index;
        }
      }
    }

    if (count > 0) {
      hits.push({ page, firstIndex: earliest, matchCount: count });
    }
  }

  hits.sort((a, b) => {
    if (a.firstIndex !== b.firstIndex) return a.firstIndex - b.firstIndex;
    return b.matchCount - a.matchCount;
  });

  let matchedPages = hits.map((h) => h.page);
  if (matchedPages.length > 1 && matchedPages.some((p) => p.id === 'home') && !/\b(home|dashboard|main page)\b/i.test(normalized)) {
    matchedPages = matchedPages.filter((p) => p.id !== 'home');
  }

  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  const hasExplicitNav = EXPLICIT_NAV_RE.test(normalized) || EXPLICIT_NAV_RE.test(rawQuery);
  const isAnalyticalQuestion = ANALYTICAL_QUESTION_RE.test(normalized) || ANALYTICAL_QUESTION_RE.test(rawQuery);
  const hasChartKeyword = CHART_EXPLAIN_INTENT_RE.test(normalized) || CHART_EXPLAIN_INTENT_RE.test(rawQuery);
  const hasChartAction = CHART_ACTION_RE.test(normalized) || CHART_ACTION_RE.test(rawQuery);
  const isChartExplainRedirect =
    hasChartKeyword &&
    (hasChartAction || hasExplicitNav || wordCount <= 6) &&
    !/\b(compare|vs|versus|option\s*chain|heatmap)\b/i.test(normalized);

  let shouldAutoRedirect = false;
  if (isChartExplainRedirect) {
    shouldAutoRedirect = true;
  } else if (matchedPages.length > 0) {
    if (hasExplicitNav && !isAnalyticalQuestion) {
      shouldAutoRedirect = true;
    } else if (hasExplicitNav && /\b(open|go to|goto|redirect|take me|navigate|switch to|jump to|kholo|jao|le chalo)\b/i.test(normalized)) {
      shouldAutoRedirect = true;
    } else if (!isAnalyticalQuestion && wordCount <= 6) {
      shouldAutoRedirect = true;
    } else if (!isAnalyticalQuestion && matchedPages.length >= 2) {
      shouldAutoRedirect = true;
    }
  }

  let primaryRedirect: SitePageDef | null = null;
  if (isChartExplainRedirect) {
    primaryRedirect = SITE_PAGE_MAP.charts;
    if (!matchedPages.some((p) => p.id === 'charts')) {
      matchedPages = [SITE_PAGE_MAP.charts, ...matchedPages];
    }
  } else if (shouldAutoRedirect && matchedPages.length > 0) {
    primaryRedirect =
      matchedPages.find((p) => p.id !== activePage) || matchedPages[0];
  }

  const shouldExplainChart = Boolean(isChartExplainRedirect || primaryRedirect?.id === 'charts');

  const suggestedIds: PageId[] = [];
  for (const p of matchedPages) {
    if (!suggestedIds.includes(p.id)) suggestedIds.push(p.id);
  }

  if (suggestedIds.length < 3) {
    if (/\b(why|reason|gain|loss|falling|rising|news|headline|catalyst)\b/i.test(normalized)) {
      for (const id of ['news', 'charts', 'quarterly', 'ai'] as PageId[]) {
        if (!suggestedIds.includes(id)) suggestedIds.push(id);
      }
    } else if (/\b(rsi|macd|sma|ema|technical|support|resistance|level|breakout|target|stop)\b/i.test(normalized)) {
      for (const id of ['charts', 'ai', 'strategy', 'alerts'] as PageId[]) {
        if (!suggestedIds.includes(id)) suggestedIds.push(id);
      }
    } else if (/\b(return|year|cagr|long term|fundamental|pe|valuation|profit|revenue)\b/i.test(normalized)) {
      for (const id of ['quarterly', 'company', 'dividends', 'tools'] as PageId[]) {
        if (!suggestedIds.includes(id)) suggestedIds.push(id);
      }
    } else if (/\b(pcr|option|call|put|max pain|oi|f&o|fii|dii)\b/i.test(normalized)) {
      for (const id of ['options', 'smartmoney', 'scanners', 'heatmap'] as PageId[]) {
        if (!suggestedIds.includes(id)) suggestedIds.push(id);
      }
    }
  }

  const suggestedPages = suggestedIds
    .filter((id) => id !== activePage)
    .slice(0, 4)
    .map((id) => SITE_PAGE_MAP[id])
    .filter(Boolean);

  return {
    matchedPages,
    primaryRedirect,
    shouldAutoRedirect,
    shouldExplainChart,
    isDirectoryRequest: false,
    suggestedPages,
  };
}
