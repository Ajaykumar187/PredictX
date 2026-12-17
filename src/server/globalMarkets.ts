import type { Router } from 'express';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

export type GlobalRegion =
  | 'India'
  | 'Americas'
  | 'Europe'
  | 'Asia-Pacific'
  | 'Commodities'
  | 'Forex & Rates';

export interface ConstituentDef {
  symbol: string; 
  displaySymbol: string;
  name: string;
  sector: string;
  selectSymbol?: string;
  selectMarket?: 'NSE' | 'BSE' | 'US' | 'INDEX';
}

export interface GlobalMarketDef {
  id: string;
  name: string;
  shortName: string;
  yahooSymbol: string;
  region: GlobalRegion;
  country: string;
  exchange: string;
  currency: string;
  currencySymbol: string;
  timezone: string;
  tradingHoursLocal: string;
  openMinute: number;
  closeMinute: number;
  is24h?: boolean;
  methodology: string;
  description: string;
  selectSymbol?: string;
  selectMarket?: 'NSE' | 'BSE' | 'US' | 'INDEX';
  newsQuery: string;
  defaultCompareId: string;
  constituentsTitle: string;
  constituents: ConstituentDef[];
}

export const GLOBAL_MARKETS_CATALOG: GlobalMarketDef[] = [
  {
    id: 'nifty50',
    name: 'NIFTY 50',
    shortName: 'NIFTY 50',
    yahooSymbol: '^NSEI',
    region: 'India',
    country: 'India',
    exchange: 'NSE',
    currency: 'INR',
    currencySymbol: '₹',
    timezone: 'Asia/Kolkata',
    tradingHoursLocal: '09:15–15:30 IST',
    openMinute: 9 * 60 + 15,
    closeMinute: 15 * 60 + 30,
    methodology: 'Free-Float Market Cap (50 Stocks)',
    description:
      'Flagship benchmark of the National Stock Exchange of India representing the weighted average of 50 of the largest Indian listed companies across 13 sectors.',
    selectSymbol: 'NIFTY 50',
    selectMarket: 'INDEX',
    newsQuery: 'NIFTY 50 NSE India stock market',
    defaultCompareId: 'sp500',
    constituentsTitle: 'Top Index Heavyweights',
    constituents: [
      { symbol: 'RELIANCE.NS', displaySymbol: 'RELIANCE', name: 'Reliance Industries', sector: 'Energy & Telecom', selectSymbol: 'RELIANCE', selectMarket: 'NSE' },
      { symbol: 'HDFCBANK.NS', displaySymbol: 'HDFCBANK', name: 'HDFC Bank', sector: 'Banking', selectSymbol: 'HDFCBANK', selectMarket: 'NSE' },
      { symbol: 'ICICIBANK.NS', displaySymbol: 'ICICIBANK', name: 'ICICI Bank', sector: 'Banking', selectSymbol: 'ICICIBANK', selectMarket: 'NSE' },
      { symbol: 'TCS.NS', displaySymbol: 'TCS', name: 'Tata Consultancy Services', sector: 'IT Services', selectSymbol: 'TCS', selectMarket: 'NSE' },
      { symbol: 'INFY.NS', displaySymbol: 'INFY', name: 'Infosys', sector: 'IT Services', selectSymbol: 'INFY', selectMarket: 'NSE' },
      { symbol: 'BHARTIARTL.NS', displaySymbol: 'BHARTIARTL', name: 'Bharti Airtel', sector: 'Telecom', selectSymbol: 'BHARTIARTL', selectMarket: 'NSE' },
      { symbol: 'SBIN.NS', displaySymbol: 'SBIN', name: 'State Bank of India', sector: 'PSU Bank', selectSymbol: 'SBIN', selectMarket: 'NSE' },
      { symbol: 'LT.NS', displaySymbol: 'LT', name: 'Larsen & Toubro', sector: 'Infrastructure', selectSymbol: 'LT', selectMarket: 'NSE' },
    ],
  },
  {
    id: 'banknifty',
    name: 'BANK NIFTY',
    shortName: 'BANK NIFTY',
    yahooSymbol: '^NSEBANK',
    region: 'India',
    country: 'India',
    exchange: 'NSE',
    currency: 'INR',
    currencySymbol: '₹',
    timezone: 'Asia/Kolkata',
    tradingHoursLocal: '09:15–15:30 IST',
    openMinute: 9 * 60 + 15,
    closeMinute: 15 * 60 + 30,
    methodology: 'Free-Float Market Cap (12 Banks)',
    description:
      'Tracks the most liquid and large capitalized Indian private and public-sector banking stocks traded on the NSE.',
    selectSymbol: 'BANK NIFTY',
    selectMarket: 'INDEX',
    newsQuery: 'Bank Nifty Indian banks RBI',
    defaultCompareId: 'nifty50',
    constituentsTitle: 'Banking Index Constituents',
    constituents: [
      { symbol: 'HDFCBANK.NS', displaySymbol: 'HDFCBANK', name: 'HDFC Bank', sector: 'Private Bank', selectSymbol: 'HDFCBANK', selectMarket: 'NSE' },
      { symbol: 'ICICIBANK.NS', displaySymbol: 'ICICIBANK', name: 'ICICI Bank', sector: 'Private Bank', selectSymbol: 'ICICIBANK', selectMarket: 'NSE' },
      { symbol: 'SBIN.NS', displaySymbol: 'SBIN', name: 'State Bank of India', sector: 'PSU Bank', selectSymbol: 'SBIN', selectMarket: 'NSE' },
      { symbol: 'KOTAKBANK.NS', displaySymbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank', sector: 'Private Bank', selectSymbol: 'KOTAKBANK', selectMarket: 'NSE' },
      { symbol: 'AXISBANK.NS', displaySymbol: 'AXISBANK', name: 'Axis Bank', sector: 'Private Bank', selectSymbol: 'AXISBANK', selectMarket: 'NSE' },
      { symbol: 'BANKBARODA.NS', displaySymbol: 'BANKBARODA', name: 'Bank of Baroda', sector: 'PSU Bank', selectSymbol: 'BANKBARODA', selectMarket: 'NSE' },
      { symbol: 'CANBK.NS', displaySymbol: 'CANBK', name: 'Canara Bank', sector: 'PSU Bank', selectSymbol: 'CANBK', selectMarket: 'NSE' },
      { symbol: 'PNB.NS', displaySymbol: 'PNB', name: 'Punjab National Bank', sector: 'PSU Bank', selectSymbol: 'PNB', selectMarket: 'NSE' },
    ],
  },
  {
    id: 'sensex',
    name: 'BSE SENSEX',
    shortName: 'SENSEX',
    yahooSymbol: '^BSESN',
    region: 'India',
    country: 'India',
    exchange: 'BSE',
    currency: 'INR',
    currencySymbol: '₹',
    timezone: 'Asia/Kolkata',
    tradingHoursLocal: '09:15–15:30 IST',
    openMinute: 9 * 60 + 15,
    closeMinute: 15 * 60 + 30,
    methodology: 'Free-Float Market Cap (30 Stocks)',
    description:
      'India’s oldest stock market index comprising 30 well-established and financially sound companies listed on the Bombay Stock Exchange.',
    selectSymbol: 'SENSEX',
    selectMarket: 'INDEX',
    newsQuery: 'BSE Sensex India stocks',
    defaultCompareId: 'nifty50',
    constituentsTitle: 'Sensex 30 Leaders',
    constituents: [
      { symbol: 'RELIANCE.NS', displaySymbol: 'RELIANCE', name: 'Reliance Industries', sector: 'Energy', selectSymbol: 'RELIANCE', selectMarket: 'NSE' },
      { symbol: 'HDFCBANK.NS', displaySymbol: 'HDFCBANK', name: 'HDFC Bank', sector: 'Banking', selectSymbol: 'HDFCBANK', selectMarket: 'NSE' },
      { symbol: 'ICICIBANK.NS', displaySymbol: 'ICICIBANK', name: 'ICICI Bank', sector: 'Banking', selectSymbol: 'ICICIBANK', selectMarket: 'NSE' },
      { symbol: 'TCS.NS', displaySymbol: 'TCS', name: 'Tata Consultancy Services', sector: 'IT', selectSymbol: 'TCS', selectMarket: 'NSE' },
      { symbol: 'INFY.NS', displaySymbol: 'INFY', name: 'Infosys', sector: 'IT', selectSymbol: 'INFY', selectMarket: 'NSE' },
      { symbol: 'ITC.NS', displaySymbol: 'ITC', name: 'ITC Ltd', sector: 'FMCG', selectSymbol: 'ITC', selectMarket: 'NSE' },
      { symbol: 'SUNPHARMA.NS', displaySymbol: 'SUNPHARMA', name: 'Sun Pharma', sector: 'Pharma', selectSymbol: 'SUNPHARMA', selectMarket: 'NSE' },
      { symbol: 'M&M.NS', displaySymbol: 'M&M', name: 'Mahindra & Mahindra', sector: 'Auto', selectSymbol: 'M&M', selectMarket: 'NSE' },
    ],
  },
  {
    id: 'niftyit',
    name: 'NIFTY IT',
    shortName: 'NIFTY IT',
    yahooSymbol: '^CNXIT',
    region: 'India',
    country: 'India',
    exchange: 'NSE',
    currency: 'INR',
    currencySymbol: '₹',
    timezone: 'Asia/Kolkata',
    tradingHoursLocal: '09:15–15:30 IST',
    openMinute: 9 * 60 + 15,
    closeMinute: 15 * 60 + 30,
    methodology: 'Free-Float Market Cap (10 IT Stocks)',
    description:
      'Captures the performance of Indian information technology exporters and digital engineering leaders highly sensitive to US tech spend and USD/INR.',
    selectSymbol: 'NIFTY IT',
    selectMarket: 'INDEX',
    newsQuery: 'Nifty IT TCS Infosys Wipro',
    defaultCompareId: 'ndx',
    constituentsTitle: 'IT Sector Constituents',
    constituents: [
      { symbol: 'TCS.NS', displaySymbol: 'TCS', name: 'Tata Consultancy Services', sector: 'IT Services', selectSymbol: 'TCS', selectMarket: 'NSE' },
      { symbol: 'INFY.NS', displaySymbol: 'INFY', name: 'Infosys', sector: 'IT Services', selectSymbol: 'INFY', selectMarket: 'NSE' },
      { symbol: 'HCLTECH.NS', displaySymbol: 'HCLTECH', name: 'HCL Technologies', sector: 'IT Services', selectSymbol: 'HCLTECH', selectMarket: 'NSE' },
      { symbol: 'WIPRO.NS', displaySymbol: 'WIPRO', name: 'Wipro', sector: 'IT Services', selectSymbol: 'WIPRO', selectMarket: 'NSE' },
      { symbol: 'TECHM.NS', displaySymbol: 'TECHM', name: 'Tech Mahindra', sector: 'IT Services', selectSymbol: 'TECHM', selectMarket: 'NSE' },
      { symbol: 'LTIM.NS', displaySymbol: 'LTIM', name: 'LTIMindtree', sector: 'IT Services', selectSymbol: 'LTIM', selectMarket: 'NSE' },
    ],
  },
  {
    id: 'indiavix',
    name: 'India VIX',
    shortName: 'INDIA VIX',
    yahooSymbol: '^INDIAVIX',
    region: 'India',
    country: 'India',
    exchange: 'NSE',
    currency: 'PTS',
    currencySymbol: '',
    timezone: 'Asia/Kolkata',
    tradingHoursLocal: '09:15–15:30 IST',
    openMinute: 9 * 60 + 15,
    closeMinute: 15 * 60 + 30,
    methodology: '30-Day Implied Volatility (NIFTY Options)',
    description:
      'Measures the market’s expectation of annualized near-term volatility over the next 30 calendar days implied by NIFTY 50 option order books.',
    selectSymbol: 'INDIA VIX',
    selectMarket: 'INDEX',
    newsQuery: 'India VIX Nifty volatility',
    defaultCompareId: 'vix',
    constituentsTitle: 'Correlated Benchmarks & Volatility Peers',
    constituents: [
      { symbol: '^NSEI', displaySymbol: 'NIFTY 50', name: 'NIFTY 50 Spot', sector: 'Underlying Index', selectSymbol: 'NIFTY 50', selectMarket: 'INDEX' },
      { symbol: '^NSEBANK', displaySymbol: 'BANK NIFTY', name: 'BANK NIFTY Spot', sector: 'Banking Index', selectSymbol: 'BANK NIFTY', selectMarket: 'INDEX' },
      { symbol: '^VIX', displaySymbol: 'CBOE VIX', name: 'US CBOE Volatility Index', sector: 'US Volatility', selectSymbol: '^VIX', selectMarket: 'US' },
      { symbol: 'INR=X', displaySymbol: 'USD/INR', name: 'US Dollar / Indian Rupee', sector: 'FX Proxy' },
    ],
  },

  {
    id: 'sp500',
    name: 'S&P 500',
    shortName: 'S&P 500',
    yahooSymbol: '^GSPC',
    region: 'Americas',
    country: 'United States',
    exchange: 'NYSE / NASDAQ',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'America/New_York',
    tradingHoursLocal: '09:30–16:00 ET',
    openMinute: 9 * 60 + 30,
    closeMinute: 16 * 60,
    methodology: 'Float-Adjusted Market Cap (500 Stocks)',
    description:
      'Primary gauge of US large-cap equities covering roughly 80% of available US market capitalization across all 11 GICS sectors.',
    selectSymbol: '^GSPC',
    selectMarket: 'US',
    newsQuery: 'S&P 500 Wall Street US stock market',
    defaultCompareId: 'nifty50',
    constituentsTitle: 'Largest S&P 500 Constituents',
    constituents: [
      { symbol: 'AAPL', displaySymbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology', selectSymbol: 'AAPL', selectMarket: 'US' },
      { symbol: 'MSFT', displaySymbol: 'MSFT', name: 'Microsoft Corp.', sector: 'Technology', selectSymbol: 'MSFT', selectMarket: 'US' },
      { symbol: 'NVDA', displaySymbol: 'NVDA', name: 'NVIDIA Corp.', sector: 'Semiconductors', selectSymbol: 'NVDA', selectMarket: 'US' },
      { symbol: 'AMZN', displaySymbol: 'AMZN', name: 'Amazon.com', sector: 'Consumer', selectSymbol: 'AMZN', selectMarket: 'US' },
      { symbol: 'GOOGL', displaySymbol: 'GOOGL', name: 'Alphabet Inc.', sector: 'Communication', selectSymbol: 'GOOGL', selectMarket: 'US' },
      { symbol: 'META', displaySymbol: 'META', name: 'Meta Platforms', sector: 'Communication', selectSymbol: 'META', selectMarket: 'US' },
      { symbol: 'JPM', displaySymbol: 'JPM', name: 'JPMorgan Chase', sector: 'Financials', selectSymbol: 'JPM', selectMarket: 'US' },
      { symbol: 'XOM', displaySymbol: 'XOM', name: 'Exxon Mobil', sector: 'Energy', selectSymbol: 'XOM', selectMarket: 'US' },
    ],
  },
  {
    id: 'ndx',
    name: 'NASDAQ 100',
    shortName: 'NASDAQ 100',
    yahooSymbol: '^NDX',
    region: 'Americas',
    country: 'United States',
    exchange: 'NASDAQ',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'America/New_York',
    tradingHoursLocal: '09:30–16:00 ET',
    openMinute: 9 * 60 + 30,
    closeMinute: 16 * 60,
    methodology: 'Modified Market Cap (100 Non-Financials)',
    description:
      'Tracks the 100 largest non-financial innovation, software, AI hardware, and consumer growth companies listed on the Nasdaq Stock Market.',
    selectSymbol: '^NDX',
    selectMarket: 'US',
    newsQuery: 'Nasdaq 100 tech stocks Nvidia Apple',
    defaultCompareId: 'sp500',
    constituentsTitle: 'Top Tech & Growth Heavyweights',
    constituents: [
      { symbol: 'NVDA', displaySymbol: 'NVDA', name: 'NVIDIA Corp.', sector: 'Semiconductors', selectSymbol: 'NVDA', selectMarket: 'US' },
      { symbol: 'AAPL', displaySymbol: 'AAPL', name: 'Apple Inc.', sector: 'Hardware', selectSymbol: 'AAPL', selectMarket: 'US' },
      { symbol: 'MSFT', displaySymbol: 'MSFT', name: 'Microsoft Corp.', sector: 'Cloud & AI', selectSymbol: 'MSFT', selectMarket: 'US' },
      { symbol: 'AVGO', displaySymbol: 'AVGO', name: 'Broadcom Inc.', sector: 'Semiconductors', selectSymbol: 'AVGO', selectMarket: 'US' },
      { symbol: 'AMZN', displaySymbol: 'AMZN', name: 'Amazon.com', sector: 'Cloud & Retail', selectSymbol: 'AMZN', selectMarket: 'US' },
      { symbol: 'META', displaySymbol: 'META', name: 'Meta Platforms', sector: 'Digital Media', selectSymbol: 'META', selectMarket: 'US' },
      { symbol: 'TSLA', displaySymbol: 'TSLA', name: 'Tesla Inc.', sector: 'EV & Robotics', selectSymbol: 'TSLA', selectMarket: 'US' },
      { symbol: 'NFLX', displaySymbol: 'NFLX', name: 'Netflix Inc.', sector: 'Streaming', selectSymbol: 'NFLX', selectMarket: 'US' },
    ],
  },
  {
    id: 'dji',
    name: 'Dow Jones Industrial',
    shortName: 'DOW JONES',
    yahooSymbol: '^DJI',
    region: 'Americas',
    country: 'United States',
    exchange: 'NYSE / NASDAQ',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'America/New_York',
    tradingHoursLocal: '09:30–16:00 ET',
    openMinute: 9 * 60 + 30,
    closeMinute: 16 * 60,
    methodology: 'Price-Weighted (30 Blue-Chip Stocks)',
    description:
      'Price-weighted benchmark of 30 iconic US blue-chip industrial, financial, healthcare, and consumer corporations.',
    selectSymbol: '^DJI',
    selectMarket: 'US',
    newsQuery: 'Dow Jones Industrial Average stocks',
    defaultCompareId: 'sp500',
    constituentsTitle: 'Dow 30 Key Components',
    constituents: [
      { symbol: 'GS', displaySymbol: 'GS', name: 'Goldman Sachs', sector: 'Investment Bank', selectSymbol: 'GS', selectMarket: 'US' },
      { symbol: 'MSFT', displaySymbol: 'MSFT', name: 'Microsoft Corp.', sector: 'Technology', selectSymbol: 'MSFT', selectMarket: 'US' },
      { symbol: 'HD', displaySymbol: 'HD', name: 'Home Depot', sector: 'Retail', selectSymbol: 'HD', selectMarket: 'US' },
      { symbol: 'CAT', displaySymbol: 'CAT', name: 'Caterpillar Inc.', sector: 'Industrials', selectSymbol: 'CAT', selectMarket: 'US' },
      { symbol: 'UNH', displaySymbol: 'UNH', name: 'UnitedHealth Group', sector: 'Healthcare', selectSymbol: 'UNH', selectMarket: 'US' },
      { symbol: 'V', displaySymbol: 'V', name: 'Visa Inc.', sector: 'Payments', selectSymbol: 'V', selectMarket: 'US' },
    ],
  },
  {
    id: 'rut',
    name: 'Russell 2000',
    shortName: 'RUSSELL 2000',
    yahooSymbol: '^RUT',
    region: 'Americas',
    country: 'United States',
    exchange: 'FTSE Russell',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'America/New_York',
    tradingHoursLocal: '09:30–16:00 ET',
    openMinute: 9 * 60 + 30,
    closeMinute: 16 * 60,
    methodology: 'Market Cap Weighted (2,000 Small-Caps)',
    description:
      'Widely followed barometer of US domestic small-cap companies, sensitive to Federal Reserve interest rates and US economic breadth.',
    selectSymbol: '^RUT',
    selectMarket: 'US',
    newsQuery: 'Russell 2000 small cap stocks Fed rates',
    defaultCompareId: 'sp500',
    constituentsTitle: 'Small-Cap ETFs & Macro Benchmarks',
    constituents: [
      { symbol: 'IWM', displaySymbol: 'IWM', name: 'iShares Russell 2000 ETF', sector: 'Small-Cap ETF', selectSymbol: 'IWM', selectMarket: 'US' },
      { symbol: 'KRE', displaySymbol: 'KRE', name: 'SPDR Regional Banking ETF', sector: 'Regional Banks', selectSymbol: 'KRE', selectMarket: 'US' },
      { symbol: '^GSPC', displaySymbol: 'S&P 500', name: 'S&P 500 Large-Cap', sector: 'Large-Cap Benchmark', selectSymbol: '^GSPC', selectMarket: 'US' },
      { symbol: '^TNX', displaySymbol: 'US 10Y', name: 'US 10-Year Treasury Yield', sector: 'Rates Sensitivity' },
    ],
  },
  {
    id: 'vix',
    name: 'CBOE VIX',
    shortName: 'US VIX',
    yahooSymbol: '^VIX',
    region: 'Americas',
    country: 'United States',
    exchange: 'CBOE',
    currency: 'PTS',
    currencySymbol: '',
    timezone: 'America/New_York',
    tradingHoursLocal: '03:00–16:15 ET',
    openMinute: 3 * 60,
    closeMinute: 16 * 60 + 15,
    methodology: '30-Day Implied Volatility (S&P 500 Options)',
    description:
      'Global “fear gauge” calculating expected 30-day annualized volatility of the S&P 500 from real-time mid-quote SPX call and put prices.',
    selectSymbol: '^VIX',
    selectMarket: 'US',
    newsQuery: 'CBOE VIX volatility index S&P 500',
    defaultCompareId: 'indiavix',
    constituentsTitle: 'Volatility & Risk-Off Proxies',
    constituents: [
      { symbol: '^GSPC', displaySymbol: 'S&P 500', name: 'S&P 500 Index', sector: 'Underlying Index', selectSymbol: '^GSPC', selectMarket: 'US' },
      { symbol: '^INDIAVIX', displaySymbol: 'INDIA VIX', name: 'India Volatility Index', sector: 'India Volatility', selectSymbol: 'INDIA VIX', selectMarket: 'INDEX' },
      { symbol: 'TLT', displaySymbol: 'TLT', name: 'iShares 20+ Yr Treasury ETF', sector: 'Safe Haven Bonds', selectSymbol: 'TLT', selectMarket: 'US' },
      { symbol: 'GLD', displaySymbol: 'GLD', name: 'SPDR Gold Shares ETF', sector: 'Safe Haven Gold', selectSymbol: 'GLD', selectMarket: 'US' },
    ],
  },

  {
    id: 'ftse',
    name: 'FTSE 100',
    shortName: 'FTSE 100',
    yahooSymbol: '^FTSE',
    region: 'Europe',
    country: 'United Kingdom',
    exchange: 'LSE',
    currency: 'GBP',
    currencySymbol: '£',
    timezone: 'Europe/London',
    tradingHoursLocal: '08:00–16:30 GMT/BST',
    openMinute: 8 * 60,
    closeMinute: 16 * 60 + 30,
    methodology: 'Market Cap Weighted (100 UK Blue-Chips)',
    description:
      'Tracks the 100 highest market-capitalization companies listed on the London Stock Exchange, heavily weighted toward global energy, mining, pharma, and banking.',
    selectSymbol: '^FTSE',
    selectMarket: 'US',
    newsQuery: 'FTSE 100 London Stock Exchange UK market',
    defaultCompareId: 'dax',
    constituentsTitle: 'FTSE 100 Heavyweights',
    constituents: [
      { symbol: 'AZN.L', displaySymbol: 'AZN.L', name: 'AstraZeneca', sector: 'Pharma' },
      { symbol: 'SHEL.L', displaySymbol: 'SHEL.L', name: 'Shell plc', sector: 'Energy' },
      { symbol: 'HSBA.L', displaySymbol: 'HSBA.L', name: 'HSBC Holdings', sector: 'Banking' },
      { symbol: 'ULVR.L', displaySymbol: 'ULVR.L', name: 'Unilever', sector: 'Consumer Staples' },
      { symbol: 'BP.L', displaySymbol: 'BP.L', name: 'BP plc', sector: 'Energy' },
      { symbol: 'RIO.L', displaySymbol: 'RIO.L', name: 'Rio Tinto', sector: 'Mining' },
    ],
  },
  {
    id: 'dax',
    name: 'DAX 40',
    shortName: 'DAX 40',
    yahooSymbol: '^GDAXI',
    region: 'Europe',
    country: 'Germany',
    exchange: 'XETRA',
    currency: 'EUR',
    currencySymbol: '€',
    timezone: 'Europe/Berlin',
    tradingHoursLocal: '09:00–17:30 CET',
    openMinute: 9 * 60,
    closeMinute: 17 * 60 + 30,
    methodology: 'Free-Float Market Cap Total Return (40 Stocks)',
    description:
      'Germany’s blue-chip equity benchmark comprising 40 major industrial, automotive, enterprise software, and insurance multinationals on Frankfurt XETRA.',
    selectSymbol: '^GDAXI',
    selectMarket: 'US',
    newsQuery: 'DAX 40 Frankfurt Germany stock market',
    defaultCompareId: 'ftse',
    constituentsTitle: 'DAX 40 Flagship Constituents',
    constituents: [
      { symbol: 'SAP.DE', displaySymbol: 'SAP', name: 'SAP SE', sector: 'Enterprise Software' },
      { symbol: 'SIE.DE', displaySymbol: 'SIE', name: 'Siemens AG', sector: 'Industrials' },
      { symbol: 'ALV.DE', displaySymbol: 'ALV', name: 'Allianz SE', sector: 'Insurance' },
      { symbol: 'DTE.DE', displaySymbol: 'DTE', name: 'Deutsche Telekom', sector: 'Telecom' },
      { symbol: 'AIR.DE', displaySymbol: 'AIR', name: 'Airbus SE', sector: 'Aerospace' },
      { symbol: 'MBG.DE', displaySymbol: 'MBG', name: 'Mercedes-Benz Group', sector: 'Automotive' },
    ],
  },
  {
    id: 'cac40',
    name: 'CAC 40',
    shortName: 'CAC 40',
    yahooSymbol: '^FCHI',
    region: 'Europe',
    country: 'France',
    exchange: 'Euronext Paris',
    currency: 'EUR',
    currencySymbol: '€',
    timezone: 'Europe/Paris',
    tradingHoursLocal: '09:00–17:30 CET',
    openMinute: 9 * 60,
    closeMinute: 17 * 60 + 30,
    methodology: 'Free-Float Market Cap (40 Stocks)',
    description:
      'Benchmark French stock market index on Euronext Paris led by global luxury houses, aerospace, energy, and healthcare giants.',
    selectSymbol: '^FCHI',
    selectMarket: 'US',
    newsQuery: 'CAC 40 Paris Euronext European stocks',
    defaultCompareId: 'dax',
    constituentsTitle: 'CAC 40 Key Leaders',
    constituents: [
      { symbol: 'MC.PA', displaySymbol: 'LVMH', name: 'LVMH Moët Hennessy', sector: 'Luxury' },
      { symbol: 'OR.PA', displaySymbol: 'OR.PA', name: "L'Oréal S.A.", sector: 'Beauty & Consumer' },
      { symbol: 'TTE.PA', displaySymbol: 'TTE.PA', name: 'TotalEnergies SE', sector: 'Energy' },
      { symbol: 'SAN.PA', displaySymbol: 'SAN.PA', name: 'Sanofi', sector: 'Healthcare' },
      { symbol: 'AIR.PA', displaySymbol: 'AIR.PA', name: 'Airbus SE', sector: 'Aerospace' },
      { symbol: 'SU.PA', displaySymbol: 'SU.PA', name: 'Schneider Electric', sector: 'Electricals' },
    ],
  },
  {
    id: 'stoxx50',
    name: 'EURO STOXX 50',
    shortName: 'STOXX 50',
    yahooSymbol: '^STOXX50E',
    region: 'Europe',
    country: 'Eurozone',
    exchange: 'STOXX / Eurex',
    currency: 'EUR',
    currencySymbol: '€',
    timezone: 'Europe/Berlin',
    tradingHoursLocal: '09:00–17:30 CET',
    openMinute: 9 * 60,
    closeMinute: 17 * 60 + 30,
    methodology: 'Free-Float Market Cap (50 Eurozone Leaders)',
    description:
      'Supersector blue-chip representation of the Eurozone covering leading multinationals across Germany, France, Netherlands, Spain, and Italy.',
    selectSymbol: '^STOXX50E',
    selectMarket: 'US',
    newsQuery: 'Euro Stoxx 50 ECB European equities',
    defaultCompareId: 'sp500',
    constituentsTitle: 'Pan-European Leaders',
    constituents: [
      { symbol: 'ASML.AS', displaySymbol: 'ASML', name: 'ASML Holding', sector: 'Semiconductors' },
      { symbol: 'SAP.DE', displaySymbol: 'SAP', name: 'SAP SE', sector: 'Software' },
      { symbol: 'MC.PA', displaySymbol: 'LVMH', name: 'LVMH', sector: 'Luxury' },
      { symbol: 'SIE.DE', displaySymbol: 'SIE', name: 'Siemens AG', sector: 'Industrials' },
      { symbol: 'TTE.PA', displaySymbol: 'TTE', name: 'TotalEnergies', sector: 'Energy' },
      { symbol: 'ALV.DE', displaySymbol: 'ALV', name: 'Allianz SE', sector: 'Financials' },
    ],
  },

  {
    id: 'nikkei',
    name: 'Nikkei 225',
    shortName: 'NIKKEI 225',
    yahooSymbol: '^N225',
    region: 'Asia-Pacific',
    country: 'Japan',
    exchange: 'TSE Tokyo',
    currency: 'JPY',
    currencySymbol: '¥',
    timezone: 'Asia/Tokyo',
    tradingHoursLocal: '09:00–15:30 JST',
    openMinute: 9 * 60,
    closeMinute: 15 * 60 + 30,
    methodology: 'Price-Weighted (225 TSE Prime Stocks)',
    description:
      'Premier equity benchmark for the Tokyo Stock Exchange tracking 225 Japanese export, robotics, semiconductor equipment, and financial leaders.',
    selectSymbol: '^N225',
    selectMarket: 'US',
    newsQuery: 'Nikkei 225 Japan Tokyo Stock Exchange BoJ',
    defaultCompareId: 'nifty50',
    constituentsTitle: 'Nikkei 225 Major Components',
    constituents: [
      { symbol: '7203.T', displaySymbol: '7203.T', name: 'Toyota Motor Corp.', sector: 'Automotive' },
      { symbol: '6758.T', displaySymbol: '6758.T', name: 'Sony Group Corp.', sector: 'Electronics & Media' },
      { symbol: '9984.T', displaySymbol: '9984.T', name: 'SoftBank Group', sector: 'Tech & Telecom' },
      { symbol: '8035.T', displaySymbol: '8035.T', name: 'Tokyo Electron', sector: 'Semiconductors' },
      { symbol: '6861.T', displaySymbol: '6861.T', name: 'Keyence Corp.', sector: 'Automation' },
      { symbol: '8306.T', displaySymbol: '8306.T', name: 'Mitsubishi UFJ Financial', sector: 'Banking' },
    ],
  },
  {
    id: 'hsi',
    name: 'Hang Seng',
    shortName: 'HANG SENG',
    yahooSymbol: '^HSI',
    region: 'Asia-Pacific',
    country: 'Hong Kong',
    exchange: 'HKEX',
    currency: 'HKD',
    currencySymbol: 'HK$',
    timezone: 'Asia/Hong_Kong',
    tradingHoursLocal: '09:30–16:00 HKT',
    openMinute: 9 * 60 + 30,
    closeMinute: 16 * 60,
    methodology: 'Free-Float Market Cap (82 Stocks, 8% Cap)',
    description:
      'Main indicator of market performance in Hong Kong, capturing major Greater China internet platforms, financials, and property developers.',
    selectSymbol: '^HSI',
    selectMarket: 'US',
    newsQuery: 'Hang Seng Index Hong Kong China stocks',
    defaultCompareId: 'nifty50',
    constituentsTitle: 'Hang Seng Heavyweights',
    constituents: [
      { symbol: '0700.HK', displaySymbol: '0700.HK', name: 'Tencent Holdings', sector: 'Internet & Gaming' },
      { symbol: '9988.HK', displaySymbol: '9988.HK', name: 'Alibaba Group', sector: 'E-Commerce & Cloud' },
      { symbol: '0005.HK', displaySymbol: '0005.HK', name: 'HSBC Holdings', sector: 'Banking' },
      { symbol: '1299.HK', displaySymbol: '1299.HK', name: 'AIA Group', sector: 'Insurance' },
      { symbol: '3690.HK', displaySymbol: '3690.HK', name: 'Meituan', sector: 'Consumer Tech' },
      { symbol: '0941.HK', displaySymbol: '0941.HK', name: 'China Mobile', sector: 'Telecom' },
    ],
  },
  {
    id: 'kospi',
    name: 'KOSPI',
    shortName: 'KOSPI',
    yahooSymbol: '^KS11',
    region: 'Asia-Pacific',
    country: 'South Korea',
    exchange: 'KRX Seoul',
    currency: 'KRW',
    currencySymbol: '₩',
    timezone: 'Asia/Seoul',
    tradingHoursLocal: '09:00–15:30 KST',
    openMinute: 9 * 60,
    closeMinute: 15 * 60 + 30,
    methodology: 'Market Cap Weighted (All KRX Main Board)',
    description:
      'Composite benchmark of South Korea’s Stock Market Division, anchored by global memory semiconductor, EV battery, and automotive exporters.',
    selectSymbol: '^KS11',
    selectMarket: 'US',
    newsQuery: 'KOSPI South Korea Samsung SK Hynix',
    defaultCompareId: 'nikkei',
    constituentsTitle: 'Korea Exchange Leaders',
    constituents: [
      { symbol: '005930.KS', displaySymbol: '005930.KS', name: 'Samsung Electronics', sector: 'Semiconductors' },
      { symbol: '000660.KS', displaySymbol: '000660.KS', name: 'SK Hynix', sector: 'Memory Chips' },
      { symbol: '005380.KS', displaySymbol: '005380.KS', name: 'Hyundai Motor', sector: 'Automotive' },
      { symbol: '035420.KS', displaySymbol: '035420.KS', name: 'NAVER Corp.', sector: 'Internet' },
      { symbol: '000270.KS', displaySymbol: '000270.KS', name: 'Kia Corp.', sector: 'Automotive' },
    ],
  },
  {
    id: 'asx200',
    name: 'S&P/ASX 200',
    shortName: 'ASX 200',
    yahooSymbol: '^AXJO',
    region: 'Asia-Pacific',
    country: 'Australia',
    exchange: 'ASX Sydney',
    currency: 'AUD',
    currencySymbol: 'A$',
    timezone: 'Australia/Sydney',
    tradingHoursLocal: '10:00–16:00 AEST',
    openMinute: 10 * 60,
    closeMinute: 16 * 60,
    methodology: 'Float-Adjusted Market Cap (200 Stocks)',
    description:
      'Institutional benchmark for Australian equities dominated by global iron ore / lithium miners, major domestic banks, and biotech.',
    selectSymbol: '^AXJO',
    selectMarket: 'US',
    newsQuery: 'ASX 200 Australia RBA mining stocks',
    defaultCompareId: 'nifty50',
    constituentsTitle: 'ASX 200 Heavyweights',
    constituents: [
      { symbol: 'BHP.AX', displaySymbol: 'BHP.AX', name: 'BHP Group', sector: 'Mining' },
      { symbol: 'CBA.AX', displaySymbol: 'CBA.AX', name: 'Commonwealth Bank', sector: 'Banking' },
      { symbol: 'CSL.AX', displaySymbol: 'CSL.AX', name: 'CSL Limited', sector: 'Biotech' },
      { symbol: 'NAB.AX', displaySymbol: 'NAB.AX', name: 'National Australia Bank', sector: 'Banking' },
      { symbol: 'WES.AX', displaySymbol: 'WES.AX', name: 'Wesfarmers', sector: 'Conglomerate' },
    ],
  },
  {
    id: 'shanghai',
    name: 'Shanghai Composite',
    shortName: 'SSE COMP',
    yahooSymbol: '000001.SS',
    region: 'Asia-Pacific',
    country: 'China',
    exchange: 'SSE Shanghai',
    currency: 'CNY',
    currencySymbol: '¥',
    timezone: 'Asia/Shanghai',
    tradingHoursLocal: '09:30–15:00 CST',
    openMinute: 9 * 60 + 30,
    closeMinute: 15 * 60,
    methodology: 'Market Cap Weighted (SSE A & B Shares)',
    description:
      'Broad onshore mainland China benchmark covering all A-shares and B-shares traded on the Shanghai Stock Exchange.',
    newsQuery: 'Shanghai Composite China stock market PBOC',
    defaultCompareId: 'hsi',
    constituentsTitle: 'China Macro & Equity Proxies',
    constituents: [
      { symbol: '600519.SS', displaySymbol: '600519.SS', name: 'Kweichow Moutai', sector: 'Consumer Staples' },
      { symbol: '601398.SS', displaySymbol: '601398.SS', name: 'ICBC', sector: 'Banking' },
      { symbol: '601857.SS', displaySymbol: '601857.SS', name: 'PetroChina', sector: 'Energy' },
      { symbol: 'FXI', displaySymbol: 'FXI', name: 'iShares China Large-Cap ETF', sector: 'US-Listed ETF', selectSymbol: 'FXI', selectMarket: 'US' },
      { symbol: 'MCHI', displaySymbol: 'MCHI', name: 'iShares MSCI China ETF', sector: 'US-Listed ETF', selectSymbol: 'MCHI', selectMarket: 'US' },
    ],
  },

  {
    id: 'gold',
    name: 'Gold Futures',
    shortName: 'GOLD',
    yahooSymbol: 'GC=F',
    region: 'Commodities',
    country: 'Global (COMEX)',
    exchange: 'COMEX / CME',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'America/New_York',
    tradingHoursLocal: '23h Globex (Sun–Fri)',
    openMinute: 0,
    closeMinute: 24 * 60,
    is24h: true,
    methodology: 'COMEX Front-Month Futures (USD / Troy Oz)',
    description:
      'Primary global bullion benchmark reacting to real US Treasury yields, US Dollar strength, central bank reserves, and geopolitical risk.',
    selectSymbol: 'GOLD',
    selectMarket: 'US',
    newsQuery: 'Gold price COMEX bullion Federal Reserve',
    defaultCompareId: 'dxy',
    constituentsTitle: 'Gold ETFs, Miners & Indian Proxies',
    constituents: [
      { symbol: 'GLD', displaySymbol: 'GLD', name: 'SPDR Gold Shares ETF', sector: 'Gold ETF', selectSymbol: 'GLD', selectMarket: 'US' },
      { symbol: 'NEM', displaySymbol: 'NEM', name: 'Newmont Corp.', sector: 'Gold Miner', selectSymbol: 'NEM', selectMarket: 'US' },
      { symbol: 'GOLDBEES.NS', displaySymbol: 'GOLDBEES', name: 'Nippon India Gold BeES', sector: 'NSE Gold ETF', selectSymbol: 'GOLDBEES', selectMarket: 'NSE' },
      { symbol: 'TITAN.NS', displaySymbol: 'TITAN', name: 'Titan Company', sector: 'Jewellery (NSE)', selectSymbol: 'TITAN', selectMarket: 'NSE' },
      { symbol: 'MUTHOOTFIN.NS', displaySymbol: 'MUTHOOTFIN', name: 'Muthoot Finance', sector: 'Gold NBFC (NSE)', selectSymbol: 'MUTHOOTFIN', selectMarket: 'NSE' },
    ],
  },
  {
    id: 'silver',
    name: 'Silver Futures',
    shortName: 'SILVER',
    yahooSymbol: 'SI=F',
    region: 'Commodities',
    country: 'Global (COMEX)',
    exchange: 'COMEX / CME',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'America/New_York',
    tradingHoursLocal: '23h Globex (Sun–Fri)',
    openMinute: 0,
    closeMinute: 24 * 60,
    is24h: true,
    methodology: 'COMEX Front-Month Futures (USD / Troy Oz)',
    description:
      'Dual precious and industrial metal with heavy demand from solar photovoltaics, EV electronics, and monetary hedging.',
    selectSymbol: 'SILVER',
    selectMarket: 'US',
    newsQuery: 'Silver futures price COMEX precious metals',
    defaultCompareId: 'gold',
    constituentsTitle: 'Silver ETFs & Related Instruments',
    constituents: [
      { symbol: 'SLV', displaySymbol: 'SLV', name: 'iShares Silver Trust ETF', sector: 'Silver ETF', selectSymbol: 'SLV', selectMarket: 'US' },
      { symbol: 'PAAS', displaySymbol: 'PAAS', name: 'Pan American Silver', sector: 'Silver Miner', selectSymbol: 'PAAS', selectMarket: 'US' },
      { symbol: 'SILVERBEES.NS', displaySymbol: 'SILVERBEES', name: 'Nippon India Silver ETF', sector: 'NSE Silver ETF', selectSymbol: 'SILVERBEES', selectMarket: 'NSE' },
      { symbol: 'HINDZINC.NS', displaySymbol: 'HINDZINC', name: 'Hindustan Zinc', sector: 'India Silver Producer', selectSymbol: 'HINDZINC', selectMarket: 'NSE' },
    ],
  },
  {
    id: 'brent',
    name: 'Brent Crude Oil',
    shortName: 'BRENT CRUDE',
    yahooSymbol: 'BZ=F',
    region: 'Commodities',
    country: 'Global (ICE)',
    exchange: 'ICE Futures Europe',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'Europe/London',
    tradingHoursLocal: '22h Electronic (Sun–Fri)',
    openMinute: 0,
    closeMinute: 24 * 60,
    is24h: true,
    methodology: 'ICE Front-Month Futures (USD / Barrel)',
    description:
      'Global seaborne oil pricing benchmark for two-thirds of the world’s crude supplies—directly impacting India’s import bill, inflation, and OMC margins.',
    selectSymbol: 'BRENT',
    selectMarket: 'US',
    newsQuery: 'Brent crude oil price OPEC energy',
    defaultCompareId: 'wti',
    constituentsTitle: 'Oil Majors & Indian Energy Plays',
    constituents: [
      { symbol: 'ONGC.NS', displaySymbol: 'ONGC', name: 'Oil & Natural Gas Corp.', sector: 'Upstream (NSE)', selectSymbol: 'ONGC', selectMarket: 'NSE' },
      { symbol: 'RELIANCE.NS', displaySymbol: 'RELIANCE', name: 'Reliance Industries', sector: 'Refining (NSE)', selectSymbol: 'RELIANCE', selectMarket: 'NSE' },
      { symbol: 'BPCL.NS', displaySymbol: 'BPCL', name: 'Bharat Petroleum', sector: 'OMC (NSE)', selectSymbol: 'BPCL', selectMarket: 'NSE' },
      { symbol: 'XOM', displaySymbol: 'XOM', name: 'Exxon Mobil', sector: 'US Energy Major', selectSymbol: 'XOM', selectMarket: 'US' },
      { symbol: 'CVX', displaySymbol: 'CVX', name: 'Chevron Corp.', sector: 'US Energy Major', selectSymbol: 'CVX', selectMarket: 'US' },
    ],
  },
  {
    id: 'wti',
    name: 'WTI Crude Oil',
    shortName: 'WTI CRUDE',
    yahooSymbol: 'CL=F',
    region: 'Commodities',
    country: 'United States (NYMEX)',
    exchange: 'NYMEX / CME',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'America/New_York',
    tradingHoursLocal: '23h Globex (Sun–Fri)',
    openMinute: 0,
    closeMinute: 24 * 60,
    is24h: true,
    methodology: 'NYMEX Light Sweet Crude (USD / Barrel)',
    description:
      'North American crude benchmark settled at Cushing, Oklahoma; closely tracks US shale output, EIA inventory draws, and refinery demand.',
    selectSymbol: 'CRUDEOIL',
    selectMarket: 'US',
    newsQuery: 'WTI crude oil futures NYMEX EIA inventory',
    defaultCompareId: 'brent',
    constituentsTitle: 'Energy ETFs & US Oil Majors',
    constituents: [
      { symbol: 'USO', displaySymbol: 'USO', name: 'United States Oil Fund', sector: 'Crude ETF', selectSymbol: 'USO', selectMarket: 'US' },
      { symbol: 'XLE', displaySymbol: 'XLE', name: 'Energy Select Sector SPDR', sector: 'US Energy ETF', selectSymbol: 'XLE', selectMarket: 'US' },
      { symbol: 'XOM', displaySymbol: 'XOM', name: 'Exxon Mobil', sector: 'Integrated Oil', selectSymbol: 'XOM', selectMarket: 'US' },
      { symbol: 'COP', displaySymbol: 'COP', name: 'ConocoPhillips', sector: 'Exploration', selectSymbol: 'COP', selectMarket: 'US' },
    ],
  },
  {
    id: 'natgas',
    name: 'Natural Gas',
    shortName: 'NAT GAS',
    yahooSymbol: 'NG=F',
    region: 'Commodities',
    country: 'United States (NYMEX)',
    exchange: 'NYMEX / CME',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'America/New_York',
    tradingHoursLocal: '23h Globex (Sun–Fri)',
    openMinute: 0,
    closeMinute: 24 * 60,
    is24h: true,
    methodology: 'Henry Hub Futures (USD / MMBtu)',
    description:
      'Henry Hub natural gas futures driven by seasonal heating/cooling degree days, US LNG exports, and power generation demand.',
    selectSymbol: 'NATURALGAS',
    selectMarket: 'US',
    newsQuery: 'Henry Hub natural gas futures LNG',
    defaultCompareId: 'brent',
    constituentsTitle: 'Gas Distributors & Utilities',
    constituents: [
      { symbol: 'GAIL.NS', displaySymbol: 'GAIL', name: 'GAIL (India) Ltd', sector: 'Gas Transmission (NSE)', selectSymbol: 'GAIL', selectMarket: 'NSE' },
      { symbol: 'IGL.NS', displaySymbol: 'IGL', name: 'Indraprastha Gas', sector: 'City Gas (NSE)', selectSymbol: 'IGL', selectMarket: 'NSE' },
      { symbol: 'PETRONET.NS', displaySymbol: 'PETRONET', name: 'Petronet LNG', sector: 'LNG Import (NSE)', selectSymbol: 'PETRONET', selectMarket: 'NSE' },
      { symbol: 'EQT', displaySymbol: 'EQT', name: 'EQT Corporation', sector: 'US Gas Producer', selectSymbol: 'EQT', selectMarket: 'US' },
    ],
  },
  {
    id: 'copper',
    name: 'Copper Futures',
    shortName: 'COPPER',
    yahooSymbol: 'HG=F',
    region: 'Commodities',
    country: 'Global (COMEX)',
    exchange: 'COMEX / CME',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'America/New_York',
    tradingHoursLocal: '23h Globex (Sun–Fri)',
    openMinute: 0,
    closeMinute: 24 * 60,
    is24h: true,
    methodology: 'High-Grade Copper Futures (USD / lb)',
    description:
      'Known as “Dr. Copper” for its sensitivity to global manufacturing cycles, grid electrification, AI data centers, and China industrial stimulus.',
    selectSymbol: 'COPPER',
    selectMarket: 'US',
    newsQuery: 'Copper futures price industrial metals mining',
    defaultCompareId: 'shanghai',
    constituentsTitle: 'Copper Miners & Metal Leaders',
    constituents: [
      { symbol: 'FCX', displaySymbol: 'FCX', name: 'Freeport-McMoRan', sector: 'Global Copper Miner', selectSymbol: 'FCX', selectMarket: 'US' },
      { symbol: 'SCCO', displaySymbol: 'SCCO', name: 'Southern Copper', sector: 'Copper Miner', selectSymbol: 'SCCO', selectMarket: 'US' },
      { symbol: 'HINDALCO.NS', displaySymbol: 'HINDALCO', name: 'Hindalco Industries', sector: 'Base Metals (NSE)', selectSymbol: 'HINDALCO', selectMarket: 'NSE' },
      { symbol: 'VEDL.NS', displaySymbol: 'VEDL', name: 'Vedanta Ltd', sector: 'Diversified Metals (NSE)', selectSymbol: 'VEDL', selectMarket: 'NSE' },
      { symbol: 'HINDCOPPER.NS', displaySymbol: 'HINDCOPPER', name: 'Hindustan Copper', sector: 'Copper (NSE)', selectSymbol: 'HINDCOPPER', selectMarket: 'NSE' },
    ],
  },

  {
    id: 'dxy',
    name: 'US Dollar Index (DXY)',
    shortName: 'DXY',
    yahooSymbol: 'DX-Y.NYB',
    region: 'Forex & Rates',
    country: 'United States',
    exchange: 'ICE US',
    currency: 'IDX',
    currencySymbol: '',
    timezone: 'America/New_York',
    tradingHoursLocal: '24h FX (Sun–Fri)',
    openMinute: 0,
    closeMinute: 24 * 60,
    is24h: true,
    methodology: 'Geometric Weighted Basket (EUR, JPY, GBP, CAD, SEK, CHF)',
    description:
      'Measures the US Dollar against six major global currencies; a rising DXY typically tightens emerging-market liquidity and pressures commodities.',
    newsQuery: 'US Dollar Index DXY Federal Reserve forex',
    defaultCompareId: 'gold',
    constituentsTitle: 'Correlated FX & Rate Instruments',
    constituents: [
      { symbol: 'EURUSD=X', displaySymbol: 'EUR/USD', name: 'Euro / US Dollar', sector: '57.6% DXY Weight' },
      { symbol: 'USDJPY=X', displaySymbol: 'USD/JPY', name: 'US Dollar / Japanese Yen', sector: '13.6% DXY Weight' },
      { symbol: 'GBPUSD=X', displaySymbol: 'GBP/USD', name: 'British Pound / US Dollar', sector: '11.9% DXY Weight' },
      { symbol: 'INR=X', displaySymbol: 'USD/INR', name: 'US Dollar / Indian Rupee', sector: 'EM FX Pair' },
      { symbol: '^TNX', displaySymbol: 'US 10Y', name: 'US 10-Year Treasury Yield', sector: 'Rate Driver' },
    ],
  },
  {
    id: 'usdinr',
    name: 'USD / INR',
    shortName: 'USD/INR',
    yahooSymbol: 'INR=X',
    region: 'Forex & Rates',
    country: 'India / US',
    exchange: 'Interbank FX',
    currency: 'INR',
    currencySymbol: '₹',
    timezone: 'Asia/Kolkata',
    tradingHoursLocal: '24h Interbank · 09:00–17:00 IST Spot',
    openMinute: 0,
    closeMinute: 24 * 60,
    is24h: true,
    methodology: 'Interbank Spot Exchange Rate (INR per 1 USD)',
    description:
      'Spot exchange rate between the US Dollar and Indian Rupee—critical for FII equity flows, Indian IT/pharma exporter margins, and imported energy costs.',
    newsQuery: 'USD INR rupee dollar RBI forex',
    defaultCompareId: 'dxy',
    constituentsTitle: 'Rupee-Sensitive Sectors & Exporters',
    constituents: [
      { symbol: 'TCS.NS', displaySymbol: 'TCS', name: 'Tata Consultancy Services', sector: 'USD Exporter (IT)', selectSymbol: 'TCS', selectMarket: 'NSE' },
      { symbol: 'INFY.NS', displaySymbol: 'INFY', name: 'Infosys', sector: 'USD Exporter (IT)', selectSymbol: 'INFY', selectMarket: 'NSE' },
      { symbol: 'SUNPHARMA.NS', displaySymbol: 'SUNPHARMA', name: 'Sun Pharma', sector: 'USD Exporter (Pharma)', selectSymbol: 'SUNPHARMA', selectMarket: 'NSE' },
      { symbol: '^NSEI', displaySymbol: 'NIFTY 50', name: 'NIFTY 50 Index', sector: 'FII Flow Sensitivity', selectSymbol: 'NIFTY 50', selectMarket: 'INDEX' },
      { symbol: 'DX-Y.NYB', displaySymbol: 'DXY', name: 'US Dollar Index', sector: 'Dollar Benchmark' },
    ],
  },
  {
    id: 'eurusd',
    name: 'EUR / USD',
    shortName: 'EUR/USD',
    yahooSymbol: 'EURUSD=X',
    region: 'Forex & Rates',
    country: 'Eurozone / US',
    exchange: 'Interbank FX',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'Europe/London',
    tradingHoursLocal: '24h Interbank FX (Sun–Fri)',
    openMinute: 0,
    closeMinute: 24 * 60,
    is24h: true,
    methodology: 'Interbank Spot Exchange Rate (USD per 1 EUR)',
    description:
      'World’s most actively traded currency pair reflecting ECB vs Federal Reserve rate differentials and transatlantic capital flows.',
    newsQuery: 'EUR USD forex ECB Federal Reserve',
    defaultCompareId: 'dxy',
    constituentsTitle: 'Major FX & European Proxies',
    constituents: [
      { symbol: 'DX-Y.NYB', displaySymbol: 'DXY', name: 'US Dollar Index', sector: 'Inverse Benchmark' },
      { symbol: 'GBPUSD=X', displaySymbol: 'GBP/USD', name: 'British Pound / US Dollar', sector: 'Major FX' },
      { symbol: '^STOXX50E', displaySymbol: 'STOXX 50', name: 'EURO STOXX 50', sector: 'Eurozone Equities' },
      { symbol: '^GDAXI', displaySymbol: 'DAX 40', name: 'Germany DAX 40', sector: 'German Equities' },
    ],
  },
  {
    id: 'us10y',
    name: 'US 10Y Treasury Yield',
    shortName: 'US 10Y YIELD',
    yahooSymbol: '^TNX',
    region: 'Forex & Rates',
    country: 'United States',
    exchange: 'US Treasury / CBOE',
    currency: '%',
    currencySymbol: '',
    timezone: 'America/New_York',
    tradingHoursLocal: '08:20–15:00 ET (Cash) · 23h Futures',
    openMinute: 8 * 60 + 20,
    closeMinute: 15 * 60,
    methodology: 'Benchmark 10-Year US Sovereign Yield (%)',
    description:
      'Global risk-free discount rate governing equity valuations, mortgage rates, sovereign spreads, and emerging-market foreign fund flows.',
    newsQuery: 'US 10 year Treasury yield bond market Fed',
    defaultCompareId: 'ndx',
    constituentsTitle: 'Rate-Sensitive ETFs & Benchmarks',
    constituents: [
      { symbol: 'TLT', displaySymbol: 'TLT', name: 'iShares 20+ Yr Treasury ETF', sector: 'Long Duration Bonds', selectSymbol: 'TLT', selectMarket: 'US' },
      { symbol: 'IEF', displaySymbol: 'IEF', name: 'iShares 7-10 Yr Treasury ETF', sector: '10Y Bond Proxy', selectSymbol: 'IEF', selectMarket: 'US' },
      { symbol: '^NDX', displaySymbol: 'NASDAQ 100', name: 'NASDAQ 100 Index', sector: 'Long-Duration Growth', selectSymbol: '^NDX', selectMarket: 'US' },
      { symbol: 'GC=F', displaySymbol: 'GOLD', name: 'COMEX Gold Futures', sector: 'Real-Yield Sensitive' },
    ],
  },
];

const MARKET_BY_ID = new Map<string, GlobalMarketDef>(
  GLOBAL_MARKETS_CATALOG.map((m) => [m.id, m])
);

const RANGE_MAP: Record<string, { yahooRange: string; yahooInterval: string }> = {
  '1D': { yahooRange: '1d', yahooInterval: '5m' },
  '5D': { yahooRange: '5d', yahooInterval: '30m' },
  '1M': { yahooRange: '1mo', yahooInterval: '1d' },
  '3M': { yahooRange: '3mo', yahooInterval: '1d' },
  '6M': { yahooRange: '6mo', yahooInterval: '1d' },
  '1Y': { yahooRange: '1y', yahooInterval: '1d' },
  '5Y': { yahooRange: '5y', yahooInterval: '1wk' },
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const safeNum = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function getSessionStatus(def: GlobalMarketDef): {
  status: 'Open' | 'Closed' | '24h Active';
  localTime: string;
} {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: def.timezone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const weekday = parts.find((p) => p.type === 'weekday')?.value || '';
    const hourStr = parts.find((p) => p.type === 'hour')?.value || '00';
    const minStr = parts.find((p) => p.type === 'minute')?.value || '00';
    const hour = Number(hourStr) % 24;
    const min = Number(minStr);
    const localTime = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    const isWeekend = weekday === 'Sat' || weekday === 'Sun';

    if (def.is24h) {
      if (weekday === 'Sat') return { status: 'Closed', localTime };
      if (weekday === 'Sun' && hour < 18) return { status: 'Closed', localTime };
      if (weekday === 'Fri' && hour >= 17) return { status: 'Closed', localTime };
      return { status: '24h Active', localTime };
    }

    if (isWeekend) return { status: 'Closed', localTime };
    const totalMins = hour * 60 + min;
    const isOpen = totalMins >= def.openMinute && totalMins < def.closeMinute;
    return { status: isOpen ? 'Open' : 'Closed', localTime };
  } catch {
    return { status: 'Closed', localTime: '--:--' };
  }
}

interface RawChartBar {
  time: number; 
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface YahooChartResult {
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  high52: number;
  low52: number;
  marketState: string;
  regularMarketTime: number;
  bars: RawChartBar[];
}

async function fetchYahooChart(
  symbol: string,
  range: string,
  interval: string,
  timeoutMs = 7000
): Promise<YahooChartResult | null> {
  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
      const res = await fetch(url, {
        cache: 'no-store',
        headers: { 'User-Agent': UA, Accept: '*/*', 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const result = json?.chart?.result?.[0];
      if (!result) continue;

      const meta = result.meta || {};
      const timestamps: number[] = Array.isArray(result.timestamp) ? result.timestamp : [];
      const q = result.indicators?.quote?.[0] || {};
      const bars: RawChartBar[] = [];

      for (let i = 0; i < timestamps.length; i++) {
        const c = q.close?.[i];
        if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) continue;
        const o = typeof q.open?.[i] === 'number' && Number.isFinite(q.open[i]) && q.open[i] > 0 ? q.open[i] : c;
        const h = typeof q.high?.[i] === 'number' && Number.isFinite(q.high[i]) && q.high[i] > 0 ? q.high[i] : Math.max(o, c);
        const l = typeof q.low?.[i] === 'number' && Number.isFinite(q.low[i]) && q.low[i] > 0 ? q.low[i] : Math.min(o, c);
        const v = typeof q.volume?.[i] === 'number' && Number.isFinite(q.volume[i]) ? Math.round(q.volume[i]) : 0;
        const ts = timestamps[i];
        bars.push({
          time: ts,
          date: new Date(ts * 1000).toISOString(),
          open: r4(o),
          high: r4(h),
          low: r4(l),
          close: r4(c),
          volume: v,
        });
      }

      const lastClose = bars.length > 0 ? bars[bars.length - 1].close : 0;
      const price = safeNum(meta.regularMarketPrice) || lastClose;
      if (!(price > 0)) continue;

      const tz = typeof meta.exchangeTimezoneName === 'string' && meta.exchangeTimezoneName ? meta.exchangeTimezoneName : 'UTC';
      const toExchangeDate = (epochSec: number): string => {
        try {
          return new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date(epochSec * 1000));
        } catch {
          return new Date(epochSec * 1000).toISOString().slice(0, 10);
        }
      };

      const regPrev = safeNum(meta.regularMarketPreviousClose);
      const metaPrev = safeNum(meta.previousClose);
      let prevDayBarClose = 0;
      if (bars.length >= 2) {
        const refTs = safeNum(meta.regularMarketTime) || bars[bars.length - 1].time;
        const latestDay = toExchangeDate(refTs);
        for (let i = bars.length - 1; i >= 0; i--) {
          if (toExchangeDate(bars[i].time) < latestDay) {
            prevDayBarClose = bars[i].close;
            break;
          }
        }
      }

      const hasMetaChange =
        meta.regularMarketChange !== undefined &&
        meta.regularMarketChange !== null &&
        Number.isFinite(Number(meta.regularMarketChange));
      const hasMetaPct =
        meta.regularMarketChangePercent !== undefined &&
        meta.regularMarketChangePercent !== null &&
        Number.isFinite(Number(meta.regularMarketChangePercent)) &&
        Number(meta.regularMarketChangePercent) > -99;

      let prevClose =
        regPrev > 0
          ? regPrev
          : prevDayBarClose > 0
            ? prevDayBarClose
            : metaPrev > 0
              ? metaPrev
              : 0;
      let change: number;
      let changePct: number;

      if (prevClose > 0) {
        change = price - prevClose;
        changePct = (change / prevClose) * 100;
      } else if (hasMetaChange) {
        change = Number(meta.regularMarketChange);
        prevClose = price - change;
        changePct = prevClose > 0 ? (change / prevClose) * 100 : (hasMetaPct ? Number(meta.regularMarketChangePercent) : 0);
      } else if (hasMetaPct) {
        changePct = Number(meta.regularMarketChangePercent);
        prevClose = price / (1 + changePct / 100);
        change = price - prevClose;
      } else {
        prevClose = safeNum(meta.chartPreviousClose);
        change = prevClose > 0 ? price - prevClose : 0;
        changePct = prevClose > 0 ? (change / prevClose) * 100 : 0;
      }

      const lastBar = bars[bars.length - 1];
      const open = safeNum(meta.regularMarketOpen) || lastBar?.open || price;
      const high = safeNum(meta.regularMarketDayHigh) || lastBar?.high || price;
      const low = safeNum(meta.regularMarketDayLow) || lastBar?.low || price;

      return {
        price: r4(price),
        prevClose: r4(prevClose),
        change: r4(change),
        changePct: r2(changePct),
        open: r4(open),
        high: r4(high),
        low: r4(low),
        volume: safeNum(meta.regularMarketVolume) || lastBar?.volume || 0,
        high52: r4(safeNum(meta.fiftyTwoWeekHigh)),
        low52: r4(safeNum(meta.fiftyTwoWeekLow)),
        marketState: String(meta.marketState || ''),
        regularMarketTime: safeNum(meta.regularMarketTime),
        bars,
      };
    } catch {
    }
  }
  return null;
}

function computeSMA(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = r4(sum / period);
  }
  return out;
}

function computeRSI14(closes: number[]): number | null {
  const period = 14;
  if (closes.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return r2(100 - 100 / (1 + rs));
}

function computeRealizedVol20(closes: number[]): number | null {
  if (closes.length < 21) return null;
  const recent = closes.slice(-21);
  const rets: number[] = [];
  for (let i = 1; i < recent.length; i++) {
    if (recent[i - 1] > 0 && recent[i] > 0) {
      rets.push(Math.log(recent[i] / recent[i - 1]));
    }
  }
  if (rets.length < 10) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
  return r2(Math.sqrt(variance) * Math.sqrt(252) * 100);
}

function computeHorizonReturn(bars: RawChartBar[], latestPrice: number, daysBack: number): number | null {
  if (!bars.length || !(latestPrice > 0)) return null;
  const targetSec = bars[bars.length - 1].time - daysBack * 86400;
  let candidate: RawChartBar | null = null;
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i].time <= targetSec) {
      candidate = bars[i];
      break;
    }
  }
  if (!candidate) {
    const spanDays = (bars[bars.length - 1].time - bars[0].time) / 86400;
    if (spanDays >= daysBack * 0.8) candidate = bars[0];
  }
  if (!candidate || !(candidate.close > 0)) return null;
  return r2(((latestPrice - candidate.close) / candidate.close) * 100);
}

function computeYtdReturn(bars: RawChartBar[], latestPrice: number): number | null {
  if (!bars.length || !(latestPrice > 0)) return null;
  const latestYear = new Date(bars[bars.length - 1].time * 1000).getUTCFullYear();
  // Find last close of previous calendar year, or first bar of current year
  let baseBar: RawChartBar | null = null;
  for (let i = 0; i < bars.length; i++) {
    const y = new Date(bars[i].time * 1000).getUTCFullYear();
    if (y < latestYear) baseBar = bars[i];
    else {
      if (!baseBar) baseBar = bars[i];
      break;
    }
  }
  if (!baseBar || !(baseBar.close > 0)) return null;
  return r2(((latestPrice - baseBar.close) / baseBar.close) * 100);
}

interface NewsItem {
  title: string;
  publisher: string;
  link: string;
  publishedAt: string;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

async function fetchYahooNewsQuery(q: string): Promise<NewsItem[]> {
  try {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=0&newsCount=6`;
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: '*/*' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const json = await res.json();
    const rawNews: any[] = Array.isArray(json?.news) ? json.news : [];
    const items: NewsItem[] = [];
    for (const n of rawNews) {
      const title = typeof n?.title === 'string' ? n.title.trim() : '';
      const link = typeof n?.link === 'string' ? n.link.trim() : '';
      if (!title || !/^https:\/\//i.test(link)) continue;
      const ts = typeof n?.providerPublishTime === 'number' ? n.providerPublishTime : 0;
      items.push({
        title,
        publisher: typeof n?.publisher === 'string' && n.publisher.trim() ? n.publisher.trim() : 'Market Wire',
        link,
        publishedAt: ts > 0 ? new Date(ts * 1000).toISOString() : new Date().toISOString(),
      });
      if (items.length >= 6) break;
    }
    return items;
  } catch {
    return [];
  }
}

async function fetchGoogleRssNews(q: string): Promise<NewsItem[]> {
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const items: NewsItem[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && items.length < 6) {
      const block = match[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
      const pubDateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/);

      let title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
      const link = linkMatch ? decodeXmlEntities(linkMatch[1]) : '';
      const publisher = sourceMatch ? decodeXmlEntities(sourceMatch[1]) : 'Google News';
      if (publisher && title.endsWith(` - ${publisher}`)) {
        title = title.slice(0, -(` - ${publisher}`.length)).trim();
      }
      if (!title || !/^https:\/\//i.test(link)) continue;
      const parsedDate = pubDateMatch ? new Date(pubDateMatch[1].trim()) : new Date();
      const publishedAt = Number.isFinite(parsedDate.getTime())
        ? parsedDate.toISOString()
        : new Date().toISOString();

      items.push({ title, publisher, link, publishedAt });
    }
    return items;
  } catch {
    return [];
  }
}

async function fetchMarketNews(def: GlobalMarketDef): Promise<NewsItem[]> {
  const rssItems = await fetchGoogleRssNews(`${def.name} market`);
  if (rssItems.length >= 3) return rssItems;
  const yahooSym = await fetchYahooNewsQuery(def.yahooSymbol);
  if (yahooSym.length > 0) return yahooSym;
  const yahooName = await fetchYahooNewsQuery(def.shortName);
  return yahooName.length > 0 ? yahooName : rssItems;
}

async function runPool<T, R>(items: T[], concurrency: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (idx < items.length) {
        const current = idx++;
        results[current] = await worker(items[current]);
      }
    })
  );
  return results;
}

export interface GlobalMarketsDeps {
  getCached: (key: string, ttlMs?: number) => any;
  setCache: (key: string, data: any) => void;
}

function setNoStoreHeaders(res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

export function registerGlobalMarkets(router: Router, { getCached, setCache }: GlobalMarketsDeps) {
  let overviewInFlight: Promise<any> | null = null;

  router.get('/global/markets', async (req, res) => {
    setNoStoreHeaders(res);
    const force = req.query.force === '1' || req.query.force === 'true';
    const cacheKey = 'global_markets_overview_v2';
    if (!force) {
      const cached = getCached(cacheKey, 10 * 1000);
      if (cached) return res.json(cached);
    }

    try {
      interface GlobalMarketOverviewRow {
        id: string;
        name: string;
        shortName: string;
        yahooSymbol: string;
        region: GlobalRegion;
        country: string;
        exchange: string;
        currency: string;
        currencySymbol: string;
        timezone: string;
        tradingHoursLocal: string;
        methodology: string;
        selectSymbol: string | null;
        selectMarket: 'NSE' | 'BSE' | 'US' | 'INDEX' | null;
        sessionStatus: 'Open' | 'Closed' | '24h Active';
        localTime: string;
        price: number;
        change: number;
        changePct: number;
        open: number;
        high: number;
        low: number;
        prevClose: number;
        volume: number;
        high52: number;
        low52: number;
        dayRangePct: number | null;
        sparkline: number[];
        available: boolean;
      }

      const buildOverview = async () => {
        const previousSnapshot = getCached(cacheKey, 15 * 60 * 1000) as {
          markets?: GlobalMarketOverviewRow[];
        } | null;
        const prevById = new Map<string, GlobalMarketOverviewRow>(
          Array.isArray(previousSnapshot?.markets)
            ? previousSnapshot.markets.map((m) => [m.id, m])
            : []
        );

        const getExchangeIsoDate = (epochSec: number, tz: string): string => {
          if (!(epochSec > 0)) return '';
          try {
            return new Intl.DateTimeFormat('en-CA', {
              timeZone: tz,
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }).format(new Date(epochSec * 1000));
          } catch {
            return '';
          }
        };

        const markets: GlobalMarketOverviewRow[] = await runPool(GLOBAL_MARKETS_CATALOG, 8, async (def): Promise<GlobalMarketOverviewRow> => {
          const dailyCacheKey = `global_daily_base_v1_${def.id}`;
          const cachedDaily = getCached(dailyCacheKey, 5 * 60 * 1000) as {
            prevClose: number;
            open: number;
            high: number;
            low: number;
            high52: number;
            low52: number;
            sessionDate: string;
          } | null;

          const [chart, freshDaily] = await Promise.all([
            fetchYahooChart(def.yahooSymbol, '5d', '1h', 6500),
            cachedDaily ? Promise.resolve(null) : fetchYahooChart(def.yahooSymbol, '5d', '1d', 6500),
          ]);

          let dailyBase = cachedDaily;
          const liveSessionDate = chart?.regularMarketTime
            ? getExchangeIsoDate(chart.regularMarketTime, def.timezone)
            : '';

          if (!freshDaily && dailyBase && liveSessionDate && dailyBase.sessionDate && liveSessionDate > dailyBase.sessionDate) {
            const rolledDaily = await fetchYahooChart(def.yahooSymbol, '5d', '1d', 6500);
            if (rolledDaily && rolledDaily.prevClose > 0) {
              dailyBase = {
                prevClose: rolledDaily.prevClose,
                open: rolledDaily.open,
                high: rolledDaily.high,
                low: rolledDaily.low,
                high52: rolledDaily.high52,
                low52: rolledDaily.low52,
                sessionDate: getExchangeIsoDate(rolledDaily.regularMarketTime, def.timezone) || liveSessionDate,
              };
              setCache(dailyCacheKey, dailyBase);
            }
          } else if (freshDaily && freshDaily.prevClose > 0) {
            dailyBase = {
              prevClose: freshDaily.prevClose,
              open: freshDaily.open,
              high: freshDaily.high,
              low: freshDaily.low,
              high52: freshDaily.high52,
              low52: freshDaily.low52,
              sessionDate: getExchangeIsoDate(freshDaily.regularMarketTime, def.timezone) || liveSessionDate,
            };
            setCache(dailyCacheKey, dailyBase);
          }

          const session = getSessionStatus(def);
          const prev = prevById.get(def.id);

          if (!chart && !freshDaily && prev && prev.available && Number(prev.price) > 0) {
            return {
              ...prev,
              sessionStatus: session.status,
              localTime: session.localTime,
            };
          }

          let sparkline: number[] = [];
          if (chart?.bars?.length) {
            const closes = chart.bars.map((b) => b.close);
            if (closes.length <= 24) {
              sparkline = closes;
            } else {
              const step = (closes.length - 1) / 23;
              for (let i = 0; i < 24; i++) {
                sparkline.push(closes[Math.round(i * step)]);
              }
            }
          }

          const price = chart?.price || freshDaily?.price || 0;
          const officialPrevClose =
            dailyBase && dailyBase.prevClose > 0
              ? dailyBase.prevClose
              : chart?.prevClose || freshDaily?.prevClose || 0;
          const computedChange =
            price > 0 && officialPrevClose > 0
              ? r4(price - officialPrevClose)
              : (chart?.change ?? freshDaily?.change ?? 0);
          const computedChangePct =
            price > 0 && officialPrevClose > 0
              ? r2(((price - officialPrevClose) / officialPrevClose) * 100)
              : (chart?.changePct ?? freshDaily?.changePct ?? 0);

          const high = chart?.high || dailyBase?.high || 0;
          const low = chart?.low || dailyBase?.low || 0;
          const dayRangePct =
            price > 0 && high > low
              ? Math.max(0, Math.min(100, r2(((price - low) / (high - low)) * 100)))
              : null;

          return {
            id: def.id,
            name: def.name,
            shortName: def.shortName,
            yahooSymbol: def.yahooSymbol,
            region: def.region,
            country: def.country,
            exchange: def.exchange,
            currency: def.currency,
            currencySymbol: def.currencySymbol,
            timezone: def.timezone,
            tradingHoursLocal: def.tradingHoursLocal,
            methodology: def.methodology,
            selectSymbol: def.selectSymbol || null,
            selectMarket: def.selectMarket || null,
            sessionStatus: session.status,
            localTime: session.localTime,
            price,
            change: computedChange,
            changePct: computedChangePct,
            open: chart?.open || dailyBase?.open || 0,
            high,
            low,
            prevClose: officialPrevClose,
            volume: chart?.volume || freshDaily?.volume || 0,
            high52: chart?.high52 || dailyBase?.high52 || 0,
            low52: chart?.low52 || dailyBase?.low52 || 0,
            dayRangePct,
            sparkline,
            available: price > 0,
          };
        });

        const regionsOrder: GlobalRegion[] = [
          'India',
          'Americas',
          'Europe',
          'Asia-Pacific',
          'Commodities',
          'Forex & Rates',
        ];

        const regionalSummary = regionsOrder.map((region) => {
          const list = markets.filter((m) => m.region === region && m.available);
          const adv = list.filter((m) => m.changePct > 0).length;
          const dec = list.filter((m) => m.changePct < 0).length;
          const avgChangePct =
            list.length > 0 ? r2(list.reduce((s, m) => s + m.changePct, 0) / list.length) : 0;
          const sorted = [...list].sort((a, b) => b.changePct - a.changePct);
          return {
            region,
            count: markets.filter((m) => m.region === region).length,
            loaded: list.length,
            advances: adv,
            declines: dec,
            avgChangePct,
            topGainer: sorted[0]
              ? { id: sorted[0].id, name: sorted[0].shortName, changePct: sorted[0].changePct }
              : null,
            topLoser:
              sorted.length > 0
                ? {
                    id: sorted[sorted.length - 1].id,
                    name: sorted[sorted.length - 1].shortName,
                    changePct: sorted[sorted.length - 1].changePct,
                  }
                : null,
          };
        });

        const payload = {
          success: true,
          fetchedAt: new Date().toISOString(),
          markets,
          regionalSummary,
        };
        if (markets.some((m) => m.available)) {
          setCache(cacheKey, payload);
        }
        return payload;
      };

      let payload: any;
      if (!force && overviewInFlight) {
        payload = await overviewInFlight;
      } else {
        const reqPromise = buildOverview();
        if (!force) overviewInFlight = reqPromise;
        try {
          payload = await reqPromise;
        } finally {
          if (overviewInFlight === reqPromise) overviewInFlight = null;
        }
      }

      return res.json(payload);
    } catch (err: any) {
      console.error('[GlobalMarkets] overview failed:', err?.message || err);
      return res.status(502).json({
        success: false,
        error: 'Unable to load live global market quotes right now.',
        markets: [],
        regionalSummary: [],
      });
    }
  });

  router.get('/global/market-detail/:marketId', async (req, res) => {
    setNoStoreHeaders(res);
    const rawId = String(req.params.marketId || '').trim().toLowerCase();
    const def = MARKET_BY_ID.get(rawId);
    if (!def) {
      return res.status(404).json({ success: false, error: `Unknown global market "${rawId}".` });
    }

    const rawRange = String(req.query.range || '1M').trim().toUpperCase();
    const rangeKey = RANGE_MAP[rawRange] ? rawRange : '1M';
    const rangeCfg = RANGE_MAP[rangeKey];

    const rawCompare = typeof req.query.compare === 'string' ? req.query.compare.trim().toLowerCase() : '';
    const compareDef = rawCompare && rawCompare !== def.id ? MARKET_BY_ID.get(rawCompare) || null : null;
    const force = req.query.force === '1' || req.query.force === 'true';
    const refreshNews = req.query.refreshNews === '1';

    const cacheKey = `global_detail_v2_${def.id}_${rangeKey}_${compareDef?.id || 'none'}`;
    if (!force) {
      const hit = getCached(cacheKey, 10 * 1000);
      if (hit) return res.json(hit);
    }

    try {
      const constituentsCacheKey = `global_const_${def.id}`;
      const newsCacheKey = `global_news_${def.id}`;
      const yearlyCacheKey = `global_1y_${def.id}`;

      const cachedConstituents = !force ? getCached(constituentsCacheKey, 15 * 1000) : null;
      const cachedNews = !refreshNews ? getCached(newsCacheKey, 5 * 60 * 1000) : null;
      const cachedYearly = getCached(yearlyCacheKey, 2 * 60 * 1000);

      const [activeChart, yearlyChart, compareChart, constituents, news] = await Promise.all([
        fetchYahooChart(def.yahooSymbol, rangeCfg.yahooRange, rangeCfg.yahooInterval, 8000),
        rangeKey === '1Y'
          ? Promise.resolve(null)
          : cachedYearly
            ? Promise.resolve(cachedYearly as YahooChartResult)
            : fetchYahooChart(def.yahooSymbol, '1y', '1d', 8000),
        compareDef
          ? fetchYahooChart(compareDef.yahooSymbol, rangeCfg.yahooRange, rangeCfg.yahooInterval, 7000)
          : Promise.resolve(null),
        cachedConstituents
          ? Promise.resolve(cachedConstituents)
          : runPool(def.constituents, 6, async (c) => {
              const q = await fetchYahooChart(c.symbol, '5d', '1d', 6000);
              return {
                symbol: c.symbol,
                displaySymbol: c.displaySymbol,
                name: c.name,
                sector: c.sector,
                selectSymbol: c.selectSymbol || null,
                selectMarket: c.selectMarket || null,
                price: q?.price ?? 0,
                change: q?.change ?? 0,
                changePct: q?.changePct ?? 0,
                high: q?.high ?? 0,
                low: q?.low ?? 0,
                volume: q?.volume ?? 0,
                available: (q?.price ?? 0) > 0,
              };
            }),
        cachedNews ? Promise.resolve(cachedNews) : fetchMarketNews(def),
      ]);

      const resolvedYearly: YahooChartResult | null = rangeKey === '1Y' ? activeChart : yearlyChart;
      if (resolvedYearly && !cachedYearly) setCache(yearlyCacheKey, resolvedYearly);
      if (!cachedConstituents && constituents.some((c: any) => c.available)) {
        setCache(constituentsCacheKey, constituents);
      }
      if (!cachedNews && news.length > 0) setCache(newsCacheKey, news);

      const primary = activeChart || resolvedYearly;
      if (!primary) {
        return res.status(502).json({
          success: false,
          error: `Live feed for ${def.name} is temporarily unavailable.`,
        });
      }

      const dailyQuoteSrc =
        rangeKey === '1D' || rangeKey === '5D'
          ? (activeChart || resolvedYearly)!
          : (resolvedYearly || activeChart)!;
      const quotePrice = primary.price > 0 ? primary.price : dailyQuoteSrc.price;
      const quotePrevClose =
        resolvedYearly && resolvedYearly.prevClose > 0
          ? resolvedYearly.prevClose
          : dailyQuoteSrc.prevClose > 0
            ? dailyQuoteSrc.prevClose
            : primary.prevClose;
      const quoteChange = quotePrevClose > 0 ? r4(quotePrice - quotePrevClose) : dailyQuoteSrc.change;
      const quoteChangePct = quotePrevClose > 0 ? r2(((quotePrice - quotePrevClose) / quotePrevClose) * 100) : dailyQuoteSrc.changePct;

      const bars = activeChart?.bars || [];
      const closes = bars.map((b) => b.close);
      const sma20Arr = rangeKey === '1D' ? closes.map(() => null) : computeSMA(closes, 20);
      const sma50Arr = rangeKey === '1D' ? closes.map(() => null) : computeSMA(closes, 50);

      const baseClose =
        rangeKey === '1D' && quotePrevClose > 0
          ? quotePrevClose
          : bars.length > 0
            ? bars[0].close
            : quotePrice;

      const compBars = compareChart?.bars || [];
      const compBaseClose =
        rangeKey === '1D' && compareChart && compareChart.prevClose > 0
          ? compareChart.prevClose
          : compBars.length > 0
            ? compBars[0].close
            : 0;

      let compCursor = 0;
      const series = bars.map((b, i) => {
        let comparePct: number | null = null;
        let compareClose: number | null = null;
        if (compBars.length > 0 && compBaseClose > 0) {
          while (
            compCursor + 1 < compBars.length &&
            Math.abs(compBars[compCursor + 1].time - b.time) <= Math.abs(compBars[compCursor].time - b.time)
          ) {
            compCursor++;
          }
          const cb = compBars[compCursor];
          const maxDriftSec = rangeKey === '1D' || rangeKey === '5D' ? 6 * 3600 : 4 * 86400;
          if (Math.abs(cb.time - b.time) <= maxDriftSec) {
            compareClose = cb.close;
            comparePct = r2(((cb.close - compBaseClose) / compBaseClose) * 100);
          }
        }
        return {
          time: b.time,
          date: b.date,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
          pctFromStart: baseClose > 0 ? r2(((b.close - baseClose) / baseClose) * 100) : 0,
          sma20: sma20Arr[i],
          sma50: sma50Arr[i],
          compareClose,
          comparePct,
        };
      });

      const periodHigh = bars.length ? Math.max(...bars.map((b) => b.high)) : primary.high;
      const periodLow = bars.length ? Math.min(...bars.map((b) => b.low)) : primary.low;
      const periodReturnPct =
        series.length > 0 ? series[series.length - 1].pctFromStart : primary.changePct;

      const dailyBars = resolvedYearly?.bars || [];
      const dailyCloses = dailyBars.map((b) => b.close);
      const latestPrice = primary.price;

      const performance = {
        '1D': quoteChangePct,
        '1W': computeHorizonReturn(dailyBars, latestPrice, 7),
        '1M': computeHorizonReturn(dailyBars, latestPrice, 30),
        '3M': computeHorizonReturn(dailyBars, latestPrice, 90),
        '6M': computeHorizonReturn(dailyBars, latestPrice, 180),
        YTD: computeYtdReturn(dailyBars, latestPrice),
        '1Y': computeHorizonReturn(dailyBars, latestPrice, 365),
      };

      const sma20Daily = dailyCloses.length >= 20 ? computeSMA(dailyCloses, 20).at(-1) ?? null : null;
      const sma50Daily = dailyCloses.length >= 50 ? computeSMA(dailyCloses, 50).at(-1) ?? null : null;
      const sma200Daily = dailyCloses.length >= 200 ? computeSMA(dailyCloses, 200).at(-1) ?? null : null;
      const rsi14 = computeRSI14(dailyCloses);
      const volatility20d = computeRealizedVol20(dailyCloses);

      const pivotBar =
        dailyBars.length >= 2
          ? dailyBars[dailyBars.length - 2]
          : dailyBars[dailyBars.length - 1] || {
              high: primary.high,
              low: primary.low,
              close: primary.prevClose || primary.price,
            };
      const pivot = r4((pivotBar.high + pivotBar.low + pivotBar.close) / 3);
      const pivR1 = r4(2 * pivot - pivotBar.low);
      const pivS1 = r4(2 * pivot - pivotBar.high);
      const pivR2 = r4(pivot + (pivotBar.high - pivotBar.low));
      const pivS2 = r4(pivot - (pivotBar.high - pivotBar.low));

      let bullishSignals = 0;
      let totalSignals = 0;
      if (sma20Daily !== null) {
        totalSignals++;
        if (latestPrice > sma20Daily) bullishSignals++;
      }
      if (sma50Daily !== null) {
        totalSignals++;
        if (latestPrice > sma50Daily) bullishSignals++;
      }
      if (sma200Daily !== null) {
        totalSignals++;
        if (latestPrice > sma200Daily) bullishSignals++;
      }
      if (rsi14 !== null) {
        totalSignals++;
        if (rsi14 >= 52) bullishSignals++;
      }

      const trendPosture: 'Bullish' | 'Neutral' | 'Bearish' =
        totalSignals === 0
          ? 'Neutral'
          : bullishSignals >= Math.ceil(totalSignals * 0.75)
            ? 'Bullish'
            : bullishSignals <= Math.floor(totalSignals * 0.25)
              ? 'Bearish'
              : 'Neutral';

      const high52 =
        primary.high52 > 0
          ? primary.high52
          : dailyBars.length
            ? Math.max(...dailyBars.map((b) => b.high))
            : primary.high;
      const low52 =
        primary.low52 > 0
          ? primary.low52
          : dailyBars.length
            ? Math.min(...dailyBars.map((b) => b.low))
            : primary.low;

      const distFrom52HighPct = high52 > 0 ? r2(((latestPrice - high52) / high52) * 100) : null;
      const distFrom52LowPct = low52 > 0 ? r2(((latestPrice - low52) / low52) * 100) : null;

      const session = getSessionStatus(def);

      const payload = {
        success: true,
        fetchedAt: new Date().toISOString(),
        range: rangeKey,
        market: {
          id: def.id,
          name: def.name,
          shortName: def.shortName,
          yahooSymbol: def.yahooSymbol,
          region: def.region,
          country: def.country,
          exchange: def.exchange,
          currency: def.currency,
          currencySymbol: def.currencySymbol,
          timezone: def.timezone,
          tradingHoursLocal: def.tradingHoursLocal,
          methodology: def.methodology,
          description: def.description,
          selectSymbol: def.selectSymbol || null,
          selectMarket: def.selectMarket || null,
          defaultCompareId: def.defaultCompareId,
          constituentsTitle: def.constituentsTitle,
          sessionStatus: session.status,
          localTime: session.localTime,
        },
        quote: {
          price: quotePrice,
          change: quoteChange,
          changePct: quoteChangePct,
          open: dailyQuoteSrc.open || primary.open,
          high: dailyQuoteSrc.high || primary.high,
          low: dailyQuoteSrc.low || primary.low,
          prevClose: quotePrevClose,
          volume: dailyQuoteSrc.volume || primary.volume,
          high52: r4(high52),
          low52: r4(low52),
          distFrom52HighPct,
          distFrom52LowPct,
        },
        chart: {
          baseClose: r4(baseClose),
          periodHigh: r4(periodHigh),
          periodLow: r4(periodLow),
          periodReturnPct,
          compareMarket: compareDef
            ? {
                id: compareDef.id,
                name: compareDef.name,
                shortName: compareDef.shortName,
                periodReturnPct:
                  series.length > 0
                    ? [...series].reverse().find((p) => p.comparePct !== null)?.comparePct ?? null
                    : null,
              }
            : null,
          series,
        },
        performance,
        technicals: {
          trendPosture,
          bullishSignals,
          totalSignals,
          rsi14,
          volatility20d,
          sma20: sma20Daily,
          sma50: sma50Daily,
          sma200: sma200Daily,
          pivots: { s2: pivS2, s1: pivS1, pivot, r1: pivR1, r2: pivR2 },
        },
        constituents,
        news,
      };

      setCache(cacheKey, payload);
      return res.json(payload);
    } catch (err: any) {
      console.error(`[GlobalMarkets] detail failed for ${def.id}:`, err?.message || err);
      return res.status(502).json({
        success: false,
        error: err?.message || `Failed to load detailed data for ${def.name}`,
      });
    }
  });

  const NSE_SECTOR_CATALOG: Array<{
    id: string;
    sector: string;
    indexName: string;
    nseCsvName: string;
    yahooSymbol: string;
    leaderSymbol: string;
    globalMarketId: string | null;
  }> = [
    { id: 'bank', sector: 'Banking', indexName: 'NIFTY BANK', nseCsvName: 'nifty bank', yahooSymbol: '^NSEBANK', leaderSymbol: 'HDFCBANK', globalMarketId: 'banknifty' },
    { id: 'it', sector: 'IT', indexName: 'NIFTY IT', nseCsvName: 'nifty it', yahooSymbol: '^CNXIT', leaderSymbol: 'TCS', globalMarketId: 'niftyit' },
    { id: 'fmcg', sector: 'FMCG', indexName: 'NIFTY FMCG', nseCsvName: 'nifty fmcg', yahooSymbol: '^CNXFMCG', leaderSymbol: 'ITC', globalMarketId: null },
    { id: 'auto', sector: 'Auto', indexName: 'NIFTY AUTO', nseCsvName: 'nifty auto', yahooSymbol: '^CNXAUTO', leaderSymbol: 'M&M', globalMarketId: null },
    { id: 'pharma', sector: 'Pharma', indexName: 'NIFTY PHARMA', nseCsvName: 'nifty pharma', yahooSymbol: '^CNXPHARMA', leaderSymbol: 'SUNPHARMA', globalMarketId: null },
    { id: 'metal', sector: 'Metal', indexName: 'NIFTY METAL', nseCsvName: 'nifty metal', yahooSymbol: '^CNXMETAL', leaderSymbol: 'TATASTEEL', globalMarketId: null },
    { id: 'energy', sector: 'Energy', indexName: 'NIFTY ENERGY', nseCsvName: 'nifty energy', yahooSymbol: '^CNXENERGY', leaderSymbol: 'RELIANCE', globalMarketId: null },
    { id: 'realty', sector: 'Realty', indexName: 'NIFTY REALTY', nseCsvName: 'nifty realty', yahooSymbol: '^CNXREALTY', leaderSymbol: 'DLF', globalMarketId: null },
    { id: 'finservice', sector: 'Fin Services', indexName: 'NIFTY FIN SERVICE', nseCsvName: 'nifty financial services', yahooSymbol: 'NIFTY_FIN_SERVICE.NS', leaderSymbol: 'BAJFINANCE', globalMarketId: null },
    { id: 'psubank', sector: 'PSU Bank', indexName: 'NIFTY PSU BANK', nseCsvName: 'nifty psu bank', yahooSymbol: '^CNXPSUBANK', leaderSymbol: 'SBIN', globalMarketId: null },
    { id: 'media', sector: 'Media', indexName: 'NIFTY MEDIA', nseCsvName: 'nifty media', yahooSymbol: '^CNXMEDIA', leaderSymbol: 'ZEEL', globalMarketId: null },
    { id: 'infra', sector: 'Infra', indexName: 'NIFTY INFRA', nseCsvName: 'nifty infrastructure', yahooSymbol: '^CNXINFRA', leaderSymbol: 'LT', globalMarketId: null },
    { id: 'consdurables', sector: 'Durables', indexName: 'NIFTY CONSR DURBL', nseCsvName: 'nifty consumer durables', yahooSymbol: 'NIFTY_CONSR_DURBL.NS', leaderSymbol: 'TITAN', globalMarketId: null },
    { id: 'oilgas', sector: 'Oil & Gas', indexName: 'NIFTY OIL & GAS', nseCsvName: 'nifty oil & gas', yahooSymbol: 'NIFTY_OIL_AND_GAS.NS', leaderSymbol: 'RELIANCE', globalMarketId: null },
  ];

  interface NseArchiveIndexRow {
    isoDate: string;
    dateLabel: string;
    open: number;
    high: number;
    low: number;
    close: number;
    change: number;
    changePct: number;
    prevClose: number;
    pe: number | null;
    pb: number | null;
    divYield: number | null;
  }

  interface NseArchiveSnapshot {
    latestIsoDate: string;
    latestDateLabel: string;
    days: Array<{ isoDate: string; dateLabel: string; rows: Map<string, NseArchiveIndexRow> }>;
  }

  function toIstIsoDate(epochSec: number): string {
    if (!(epochSec > 0)) return '';
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date(epochSec * 1000));
      const y = parts.find((p) => p.type === 'year')?.value;
      const m = parts.find((p) => p.type === 'month')?.value;
      const d = parts.find((p) => p.type === 'day')?.value;
      return y && m && d ? `${y}-${m}-${d}` : '';
    } catch {
      return '';
    }
  }

  async function fetchNseArchiveSnapshot(force = false): Promise<NseArchiveSnapshot | null> {
    const archiveCacheKey = 'nse_ind_close_archive_v1';
    if (!force) {
      const hit = getCached(archiveCacheKey, 15 * 60 * 1000) as NseArchiveSnapshot | null;
      if (hit) return hit;
    }

    const nowIstMs = Date.now() + 5.5 * 3600 * 1000;
    const candidates: Array<{ dd: string; mm: string; yyyy: string; iso: string }> = [];
    for (let i = 0; i < 42 && candidates.length < 28; i++) {
      const d = new Date(nowIstMs - i * 86_400_000);
      const dow = d.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const yyyy = String(d.getUTCFullYear());
      candidates.push({ dd, mm, yyyy, iso: `${yyyy}-${mm}-${dd}` });
    }

    const wantedNames = new Set(NSE_SECTOR_CATALOG.map((c) => c.nseCsvName));

    const fetched = await runPool(candidates, 8, async (cand) => {
      const url = `https://nsearchives.nseindia.com/content/indices/ind_close_all_${cand.dd}${cand.mm}${cand.yyyy}.csv`;
      try {
        const res = await fetch(url, {
          signal: AbortSignal.timeout(4500),
          headers: { 'User-Agent': UA, Accept: 'text/csv,text/plain,*/*' },
        });
        if (!res.ok) return null;
        const text = await res.text();
        if (!text || text.length < 200 || text.trim().startsWith('<')) return null;

        const rows = new Map<string, NseArchiveIndexRow>();
        let dateLabel = `${cand.dd}-${cand.mm}-${cand.yyyy}`;
        const lines = text.split(/\r?\n/);
        for (let i = 1; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!line) continue;
          const cols = line.split(',');
          const rawName = (cols[0] || '').trim().toLowerCase();
          if (!wantedNames.has(rawName)) continue;

          const close = Number(cols[5]);
          if (!Number.isFinite(close) || close <= 0) continue;
          const open = Number(cols[2]);
          const high = Number(cols[3]);
          const low = Number(cols[4]);
          const change = Number(cols[6]);
          const changePct = Number(cols[7]);
          const peNum = Number(cols[10]);
          const pbNum = Number(cols[11]);
          const divNum = Number(cols[12]);
          const csvDate = (cols[1] || '').trim();
          if (csvDate) dateLabel = csvDate;

          const validChg = Number.isFinite(change) ? r2(change) : 0;
          const prevClose = r2(close - validChg);
          const validPct = Number.isFinite(changePct)
            ? r2(changePct)
            : prevClose > 0
              ? r2((validChg / prevClose) * 100)
              : 0;

          rows.set(rawName, {
            isoDate: cand.iso,
            dateLabel,
            open: Number.isFinite(open) && open > 0 ? r2(open) : r2(close),
            high: Number.isFinite(high) && high > 0 ? r2(high) : r2(close),
            low: Number.isFinite(low) && low > 0 ? r2(low) : r2(close),
            close: r2(close),
            change: validChg,
            changePct: validPct,
            prevClose,
            pe: Number.isFinite(peNum) && peNum > 0 ? r2(peNum) : null,
            pb: Number.isFinite(pbNum) && pbNum > 0 ? r2(pbNum) : null,
            divYield: Number.isFinite(divNum) && divNum >= 0 ? r2(divNum) : null,
          });
        }
        if (rows.size < 6) return null;
        return { isoDate: cand.iso, dateLabel, rows };
      } catch {
        return null;
      }
    });

    const days = fetched
      .filter((d): d is NonNullable<typeof d> => d !== null)
      .sort((a, b) => b.isoDate.localeCompare(a.isoDate));

    if (days.length === 0) return null;

    const snapshot: NseArchiveSnapshot = {
      latestIsoDate: days[0].isoDate,
      latestDateLabel: days[0].dateLabel,
      days,
    };
    setCache(archiveCacheKey, snapshot);
    return snapshot;
  }

  router.get('/global/nse-sectors', async (req, res) => {
    setNoStoreHeaders(res);
    const force = req.query.force === '1' || req.query.force === 'true';
    const cacheKey = 'global_nse_sectors_v2';
    if (!force) {
      const hit = getCached(cacheKey, 10 * 1000);
      if (hit) return res.json(hit);
    }

    try {
      const [archive, yahooCharts] = await Promise.all([
        fetchNseArchiveSnapshot(false),
        runPool(NSE_SECTOR_CATALOG, 8, async (item) => {
          const chart = await fetchYahooChart(item.yahooSymbol, '1mo', '1d', 7000);
          return { id: item.id, chart };
        }),
      ]);

      const chartById = new Map(yahooCharts.map((x) => [x.id, x.chart]));
      const archiveDays = archive?.days || [];
      const latestArchiveDay = archiveDays[0] || null;
      const isLiveIntradaySession = yahooCharts.some((x) => {
        const yDate = x.chart?.regularMarketTime ? toIstIsoDate(x.chart.regularMarketTime) : '';
        return Boolean(yDate && latestArchiveDay && yDate > latestArchiveDay.isoDate);
      });

      let latestSessionDate = latestArchiveDay?.dateLabel || '';

      const sectors = NSE_SECTOR_CATALOG.map((item) => {
        const chart = chartById.get(item.id) || null;
        const nseLatest = latestArchiveDay?.rows.get(item.nseCsvName) || null;
        const yahooIsoDate = chart?.regularMarketTime ? toIstIsoDate(chart.regularMarketTime) : '';
        const useLiveYahooIntraday = Boolean(
          chart && chart.price > 0 && (!nseLatest || (yahooIsoDate && yahooIsoDate > nseLatest.isoDate))
        );

        const ref5Idx = useLiveYahooIntraday
          ? Math.min(4, archiveDays.length - 1)
          : Math.min(5, archiveDays.length - 1);
        const ref1mIdx = archiveDays.length > 0 ? Math.min(21, archiveDays.length - 1) : -1;

        const nse5dRow = ref5Idx >= 0 ? archiveDays[ref5Idx]?.rows.get(item.nseCsvName) : null;
        const nse1mRow = ref1mIdx >= 0 ? archiveDays[ref1mIdx]?.rows.get(item.nseCsvName) : null;

        let price = 0;
        let open = 0;
        let high = 0;
        let low = 0;
        let prevClose = 0;
        let change = 0;
        let changePct = 0;

        if (useLiveYahooIntraday && chart) {
          price = r2(chart.price);
          open = r2(chart.open || price);
          high = r2(chart.high || price);
          low = r2(chart.low || price);
          // Official NSE prior close is strictly cleaner than Yahoo's back-calculated prevClose
          prevClose = nseLatest ? nseLatest.close : r2(chart.prevClose);
          if (prevClose > 0) {
            change = r2(price - prevClose);
            changePct = r2((change / prevClose) * 100);
          } else {
            change = r2(chart.change);
            changePct = r2(chart.changePct);
          }
          if (yahooIsoDate) latestSessionDate = yahooIsoDate;
        } else if (nseLatest) {
          price = nseLatest.close;
          open = nseLatest.open;
          high = nseLatest.high;
          low = nseLatest.low;
          prevClose = nseLatest.prevClose;
          change = nseLatest.change;
          changePct = nseLatest.changePct;
        } else if (chart && chart.price > 0) {
          price = r2(chart.price);
          open = r2(chart.open || price);
          high = r2(chart.high || price);
          low = r2(chart.low || price);
          prevClose = r2(chart.prevClose);
          change = r2(chart.change);
          changePct = r2(chart.changePct);
        }

        const bars = chart?.bars || [];
        const calcYahooPeriodPct = (lookbackBars: number): number | null => {
          if (!(price > 0) || bars.length < 2) return null;
          const idx = Math.max(0, bars.length - 1 - lookbackBars);
          const ref = bars[idx]?.close ?? 0;
          if (!(ref > 0)) return null;
          return r2(((price - ref) / ref) * 100);
        };

        const changePct5D =
          price > 0 && nse5dRow && nse5dRow.close > 0
            ? r2(((price - nse5dRow.close) / nse5dRow.close) * 100)
            : calcYahooPeriodPct(5);

        const changePct1M =
          price > 0 && nse1mRow && nse1mRow.close > 0
            ? r2(((price - nse1mRow.close) / nse1mRow.close) * 100)
            : bars.length >= 2 && bars[0].close > 0 && price > 0
              ? r2(((price - bars[0].close) / bars[0].close) * 100)
              : null;

        return {
          id: item.id,
          sector: item.sector,
          indexName: item.indexName,
          yahooSymbol: item.yahooSymbol,
          leaderSymbol: item.leaderSymbol,
          globalMarketId: item.globalMarketId,
          price,
          change,
          changePct,
          changePct5D,
          changePct1M,
          open,
          high,
          low,
          prevClose,
          pe: nseLatest?.pe ?? null,
          pb: nseLatest?.pb ?? null,
          divYield: nseLatest?.divYield ?? null,
          available: price > 0,
        };
      });

      const payload = {
        success: true,
        fetchedAt: new Date().toISOString(),
        asOfDate: latestSessionDate,
        source: isLiveIntradaySession
          ? 'Live Intraday + Official NSE Archive'
          : 'Official NSE Daily Index Archive',
        sectors,
      };
      if (sectors.some((s) => s.available)) {
        setCache(cacheKey, payload);
      }
      return res.json(payload);
    } catch (err: any) {
      console.error('[GlobalMarkets] nse-sectors failed:', err?.message || err);
      return res.status(502).json({
        success: false,
        fetchedAt: new Date().toISOString(),
        sectors: [],
        error: 'Unable to fetch live NSE sectoral performance right now.',
      });
    }
  });
}
