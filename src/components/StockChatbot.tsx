import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Bot,
  User,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Copy,
  Check,
  Maximize2,
  X,
  Compass,
  ArrowUpRight,
  Building2,
  RotateCcw,
  Square,
  Search,
  AlertCircle,
} from 'lucide-react';
import { AnalysisResult, MarketType } from '../types';
import { PageId } from './Sidebar';
import { formatCurrencyValue } from '../utils/marketData';
import { fetchStockNews, type NewsItem } from '../utils/stockApi';
import {
  speakText,
  stopSpeaking,
  createSpeechRecognizer,
  isSpeechRecognitionSupported,
  getRecognitionLang,
} from '../utils/voiceAi';
import {
  analyzeNavigationIntent,
  getInterestOrderedPages,
  recordPageInterest,
  SITE_PAGES,
  type PageCategory,
  type SitePageDef,
} from '../utils/chatbotNavigation';
import { parseVoiceCommand } from '../utils/voiceCommands';
import { resolveStockRef } from '../utils/voiceResolve';
import { usePreferredLanguage } from './LanguageSelector';
import {
  buildActiveStockSnapshot,
  detectBusinessProfileQuery,
  detectRecentDevelopmentsQuery,
  fetchActiveStockNewsSummary,
  fetchCompanyBusinessIntelligence,
  streamPredictXChat,
  type ActiveStockNewsSummary,
  type ChatTurnPayload,
  type CompanyBusinessProfile,
  type GroundingSource,
} from '../utils/chatbotAiService';
import { ChatMarkdown } from './ChatMarkdown';
import { ChatCompanyProfileCard } from './ChatCompanyProfileCard';
import { ChatNewsSummaryCard } from './ChatNewsSummaryCard';
import {
  dispatchChartRedirectExplain,
  type ChartRedirectExplainPayload,
} from '../utils/chartStateCache';

const FLOATING_CHAT_STORAGE_KEY = 'predictx_floating_chat_v1';

function summarizeProfileText(p: CompanyBusinessProfile): string {
  const metrics = p.keyMetrics.map((m) => `${m.label}: ${m.value}`).join(', ');
  const rivals = p.majorCompetitors.map((c) => c.name).join(', ');
  return `Company Profile for ${p.companyName} (${p.ticker}, ${p.sector}). What they make: ${p.whatTheyMake} Business model: ${p.businessModelSummary} Key metrics: ${metrics}. Major competitors: ${rivals}.`;
}

function summarizeNewsSummaryText(s: ActiveStockNewsSummary): string {
  const bullets = s.points
    .slice(0, 3)
    .map((pt, idx) => `${idx + 1}. ${pt.headline} (${pt.impact}): ${pt.summary}`)
    .join('\n');
  return `3-Point News Summary for ${s.companyName} (${s.symbol} · ${s.market}, ${s.overallTone} tone):\n${bullets}`;
}

interface StockChatbotProps {
  data?: AnalysisResult | null;
  activePage?: PageId;
  onNavigate: (page: PageId) => void;
  onSelectStock?: (symbol: string, market: MarketType) => void;
  mode?: 'embedded' | 'floating';
  theme?: 'Light' | 'Dark';
  onClose?: () => void;
  recentHeadlines?: NewsItem[];
  initialCompanyProfile?: string | null;
  onConsumedInitialRequest?: () => void;
  pendingChartExplain?: ChartRedirectExplainPayload | null;
  onConsumedChartExplain?: () => void;
  isLoadingStock?: boolean;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  timestamp: string;
  isError?: boolean;
  retryPrompt?: string;
  retryKind?: 'chat' | 'profile' | 'news';
  retryCompany?: string;
  isStreaming?: boolean;
  sources?: GroundingSource[];
  companyProfile?: CompanyBusinessProfile;
  newsSummary?: ActiveStockNewsSummary;
  redirectPages?: SitePageDef[];
  autoRedirectedTo?: PageId;
  isDirectory?: boolean;
}

export const StockChatbot: React.FC<StockChatbotProps> = ({
  data,
  activePage,
  onNavigate,
  onSelectStock,
  mode = 'embedded',
  theme: _theme = 'Dark',
  onClose,
  recentHeadlines,
  initialCompanyProfile,
  onConsumedInitialRequest,
  pendingChartExplain,
  onConsumedChartExplain,
  isLoadingStock = false,
}) => {
  const stockSymbol = data?.displaySymbol || '';
  const stockCompanyName = data?.info?.longName || stockSymbol;
  const stockMarket = data?.market || 'NSE';
  const priceDisplay =
    data && typeof data.currencyFmt === 'function'
      ? data.currencyFmt(data.latestPrice)
      : data ? formatCurrencyValue(data.latestPrice, stockMarket) : '';

  const buildInitialWelcome = (): ChatMessage => ({
    id: 'bot-init',
    sender: 'bot',
    text: `Hello! I am **PredictX AI**, your conversational company research assistant.\n${stockSymbol ? `Active stock: **${stockCompanyName}** (${stockSymbol} · ${stockMarket})${priceDisplay ? ` @ ${priceDisplay}` : ''}.` : 'Ask about any listed company, IPO, or global stock.'}\nAsk what any company makes, its business model, key metrics, and major competitors — or say **"chart dikhao"** to view and explain the live chart & overview.`,
    timestamp: 'Just now',
  });

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (mode === 'floating') {
      try {
        const raw = sessionStorage.getItem(FLOATING_CHAT_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed.map((m: ChatMessage) => ({ ...m, isStreaming: false }));
          }
        }
      } catch {
      }
    }
    return [buildInitialWelcome()];
  });

  const [language, setLanguage] = usePreferredLanguage();
  const [inputVal, setInputVal] = useState('');
  const [companySearchVal, setCompanySearchVal] = useState('');
  const [showProfileLookup, setShowProfileLookup] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [autoVoice, setAutoVoice] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showPagesDrawer, setShowPagesDrawer] = useState(false);
  const [drawerCategory, setDrawerCategory] = useState<'All' | PageCategory>('All');
  const [interestVersion, setInterestVersion] = useState(0);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  const recognizerRef = useRef<{ start: () => void; stop: () => void } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const consumedChartTsRef = useRef<number>(0);

  useEffect(() => {
    messagesRef.current = messages;
    if (mode === 'floating') {
      try {
        const toStore = messages
          .filter((m) => !m.isStreaming)
          .slice(-30);
        sessionStorage.setItem(FLOATING_CHAT_STORAGE_KEY, JSON.stringify(toStore));
      } catch {
      }
    }
  }, [messages, mode]);

  const handleRedirectToPage = (pageId: PageId) => {
    recordPageInterest(pageId);
    setInterestVersion((v) => v + 1);
    setShowPagesDrawer(false);
    onNavigate(pageId);
  };

  const scrollToBottom = () => {
    const box = messagesEndRef.current?.parentElement;
    if (box) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  };

  const firstScroll = useRef(true);
  useEffect(() => {
    if (firstScroll.current) {
      firstScroll.current = false;
      return;
    }
    scrollToBottom();
  }, [messages, isTyping, isListening]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopSpeaking();
      if (recognizerRef.current) {
        recognizerRef.current.stop();
      }
    };
  }, []);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleToggleSpeak = (msgId: string, text: string) => {
    if (speakingMsgId === msgId) {
      stopSpeaking();
      setIsSpeaking(false);
      setSpeakingMsgId(null);
    } else {
      setIsSpeaking(true);
      setSpeakingMsgId(msgId);
      const started = speakText(
        text,
        () => {
          setIsSpeaking(true);
          setSpeakingMsgId(msgId);
        },
        () => {
          setIsSpeaking(false);
          setSpeakingMsgId(null);
        },
        () => {
          setIsSpeaking(false);
          setSpeakingMsgId(null);
        },
        language
      );
      if (!started) {
        setIsSpeaking(false);
        setSpeakingMsgId(null);
      }
    }
  };

  const toggleVoiceLanguage = () => {
    stopSpeaking();
    setIsSpeaking(false);
    setSpeakingMsgId(null);
    setLanguage(language === 'hi' ? 'en' : 'hi');
  };

  const startListening = () => {
    if (!isSpeechRecognitionSupported()) {
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          sender: 'bot',
          text: 'Speech recognition is not supported in this browser. Please use Chrome or Edge, or type your question below.',
          timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      return;
    }

    if (isListening && recognizerRef.current) {
      recognizerRef.current.stop();
      setIsListening(false);
      return;
    }

    stopSpeaking();
    setIsListening(true);

    recognizerRef.current = createSpeechRecognizer(
      (transcript, isFinal) => {
        setInputVal(transcript);
        if (isFinal && transcript.trim().length > 1) {
          setIsListening(false);
          handleSend(transcript);
        }
      },
      () => {
        setIsListening(false);
      },
      () => {
        setIsListening(false);
      },
      getRecognitionLang(language)
    );

    if (recognizerRef.current) {
      recognizerRef.current.start();
    }
  };

  const buildHistory = (currentMessages: ChatMessage[], latestUserText: string): ChatTurnPayload[] => {
    const out: ChatTurnPayload[] = [];
    for (const m of currentMessages) {
      if (m.id === 'bot-init' || m.isError || m.isDirectory || m.autoRedirectedTo) continue;
      if (m.sender === 'user' && m.text.trim()) {
        out.push({ role: 'user', text: m.text.trim() });
      } else if (m.sender === 'bot') {
        const content = m.companyProfile
          ? summarizeProfileText(m.companyProfile)
          : m.newsSummary
          ? summarizeNewsSummaryText(m.newsSummary)
          : m.text.trim();
        if (content) out.push({ role: 'model', text: content });
      }
    }
    out.push({ role: 'user', text: latestUserText.trim() });
    return out.slice(-16);
  };

  const handleStopStream = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsTyping(false);
    setMessages((prev) => prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)));
  };

  const handleNewChat = () => {
    handleStopStream();
    stopSpeaking();
    setIsSpeaking(false);
    setSpeakingMsgId(null);
    setMessages([buildInitialWelcome()]);
    if (mode === 'floating') {
      try {
        sessionStorage.removeItem(FLOATING_CHAT_STORAGE_KEY);
      } catch {
      }
    }
  };

  const handleFetchCompanyProfile = async (rawCompany: string, customPrompt?: string) => {
    const target = rawCompany.trim();
    if (!target || isTyping) return;

    if (isListening && recognizerRef.current) {
      recognizerRef.current.stop();
      setIsListening(false);
    }

    const ts = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const userText =
      customPrompt ||
      `Fetch key business metrics, business model summary, what they make, and major competitors for ${target}`;

    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, sender: 'user', text: userText, timestamp: ts },
    ]);
    setCompanySearchVal('');
    setInputVal('');
    setShowProfileLookup(false);
    setIsTyping(true);

    try {
      const snapshot = buildActiveStockSnapshot(data, recentHeadlines);
      const res = await fetchCompanyBusinessIntelligence(target, snapshot);
      const botId = `bot-${Date.now()}`;

      if (!res.ok || !res.profile) {
        setMessages((prev) => [
          ...prev,
          {
            id: botId,
            sender: 'bot',
            text: res.error || `Could not fetch business profile for ${target}.`,
            timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
            isError: true,
            retryKind: 'profile',
            retryCompany: target,
            retryPrompt: userText,
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: botId,
          sender: 'bot',
          text: `Business intelligence profile for **${res.profile!.companyName}** (${res.profile!.ticker}):`,
          timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          companyProfile: res.profile,
        },
      ]);

      if (autoVoice) {
        handleToggleSpeak(
          botId,
          `${res.profile.companyName}. ${res.profile.whatTheyMake} ${res.profile.businessModelSummary}`
        );
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          sender: 'bot',
          text: err?.message || 'Unable to fetch company business profile right now.',
          timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          isError: true,
          retryKind: 'profile',
          retryCompany: target,
          retryPrompt: userText,
        },
      ]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleFetchActiveStockNewsSummary = async (customPrompt?: string, force = false) => {
    if (!stockSymbol || isTyping) return;

    if (isListening && recognizerRef.current) {
      recognizerRef.current.stop();
      setIsListening(false);
    }

    const ts = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const userText =
      customPrompt || `Summarize the latest news headlines and recent developments for ${stockCompanyName}`;

    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, sender: 'user', text: userText, timestamp: ts },
    ]);
    setInputVal('');
    setIsTyping(true);

    try {
      let headlinesToSummarize: NewsItem[] = Array.isArray(recentHeadlines) ? recentHeadlines : [];
      if (force || headlinesToSummarize.length < 3) {
        const liveNews = await fetchStockNews(stockSymbol, stockMarket, stockCompanyName, language);
        if (liveNews.success && Array.isArray(liveNews.items) && liveNews.items.length > 0) {
          headlinesToSummarize = liveNews.items;
        }
      }

      const res = await fetchActiveStockNewsSummary({
        symbol: stockSymbol,
        companyName: stockCompanyName,
        market: stockMarket,
        headlines: headlinesToSummarize.slice(0, 10).map((h) => ({
          title: h.title,
          publisher: h.publisher,
          link: h.link,
          time: h.time,
        })),
        language,
        force,
      });

      const botId = `bot-${Date.now()}`;

      if (!res.ok || !res.summary) {
        setMessages((prev) => [
          ...prev,
          {
            id: botId,
            sender: 'bot',
            text: res.error || `Could not summarize recent news headlines for ${stockCompanyName}.`,
            timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
            isError: true,
            retryKind: 'news',
            retryPrompt: userText,
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: botId,
          sender: 'bot',
          text: `Here is a 3-point summary of the latest news headlines for **${res.summary!.companyName}** (${res.summary!.symbol}):`,
          timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          newsSummary: res.summary,
        },
      ]);

      if (autoVoice) {
        handleToggleSpeak(botId, summarizeNewsSummaryText(res.summary));
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          sender: 'bot',
          text: err?.message || 'Unable to fetch recent news summary right now.',
          timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          isError: true,
          retryKind: 'news',
          retryPrompt: userText,
        },
      ]);
    } finally {
      setIsTyping(false);
    }
  };

  const streamDirectChatResponse = async (
    displayUserText: string,
    aiPromptText: string,
    suggestedPages: SitePageDef[] = []
  ) => {
    const ts = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const historyPayload = buildHistory(messagesRef.current, aiPromptText);
    const botId = `bot-${Date.now() + 1}`;

    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, sender: 'user', text: displayUserText, timestamp: ts },
      { id: botId, sender: 'bot', text: '', timestamp: ts, isStreaming: true },
    ]);
    setInputVal('');
    setIsTyping(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let accumulated = '';
    let rafId: number | null = null;
    const flushAccumulated = () => {
      rafId = null;
      const snapshotText = accumulated;
      setMessages((prev) =>
        prev.map((m) => (m.id === botId ? { ...m, text: snapshotText } : m))
      );
    };

    await streamPredictXChat(
      {
        messages: historyPayload,
        activeStock: buildActiveStockSnapshot(data, recentHeadlines),
        language,
        signal: controller.signal,
      },
      {
        onDelta: (chunk) => {
          accumulated += chunk;
          if (rafId === null) {
            rafId = window.requestAnimationFrame(flushAccumulated);
          }
        },
        onDone: (sources) => {
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
            rafId = null;
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? {
                    ...m,
                    text: accumulated || 'No response generated. Please try again.',
                    isStreaming: false,
                    sources: sources.length > 0 ? sources : undefined,
                    redirectPages: suggestedPages.length > 0 ? suggestedPages : undefined,
                  }
                : m
            )
          );
          setIsTyping(false);
          abortRef.current = null;
          if (autoVoice && accumulated) handleToggleSpeak(botId, accumulated);
        },
        onError: (errMsg) => {
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
            rafId = null;
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? {
                    ...m,
                    text: accumulated ? `${accumulated}\n\n${errMsg}` : errMsg,
                    isStreaming: false,
                    isError: !accumulated,
                    retryKind: !accumulated ? 'chat' : undefined,
                    retryPrompt: !accumulated ? displayUserText : undefined,
                  }
                : m
            )
          );
          setIsTyping(false);
          abortRef.current = null;
        },
      }
    );
  };

  useEffect(() => {
    if (initialCompanyProfile && initialCompanyProfile.trim()) {
      const target = initialCompanyProfile.trim();
      onConsumedInitialRequest?.();
      void handleFetchCompanyProfile(
        target,
        `What does ${target} make? Show business model summary, key business metrics, and major competitors.`
      );
    }
  }, [initialCompanyProfile]);

  useEffect(() => {
    if (!pendingChartExplain || pendingChartExplain.ts === consumedChartTsRef.current) return;
    if (isTyping) return;

    const requestedSym = pendingChartExplain.targetSymbol?.trim().toUpperCase();
    const currentSym = data?.displaySymbol?.trim().toUpperCase();
    if (requestedSym && currentSym !== requestedSym && isLoadingStock) {
      return;
    }

    consumedChartTsRef.current = pendingChartExplain.ts;
    onConsumedChartExplain?.();

    const targetLabel = data
      ? `${data.info?.longName || data.displaySymbol} (${data.displaySymbol})`
      : pendingChartExplain.targetSymbol || 'the active stock';
    const userLabel =
      pendingChartExplain.userQuery ||
      (pendingChartExplain.mode === 'patterns'
        ? `Summarize the visible chart patterns for ${targetLabel}`
        : `Show & explain ${targetLabel} overview and chart`);
    const aiPrompt = pendingChartExplain.promptOverride
      ? pendingChartExplain.promptOverride
      : pendingChartExplain.mode === 'patterns'
      ? `${userLabel}\n\nProvide a clear, natural language summary of the visible candlestick and chart patterns for ${targetLabel}, explaining what each detected pattern signals, the combined bullish/bearish/indecisive bias with active indicators, and key levels to watch.`
      : `${userLabel}\n\nPlease explain BOTH: (1) Quick Stock Overview for ${targetLabel} (live price, today's move, signal, 52W range) and (2) Chart & Technical Explanation using the live chart indicators (moving averages, Bollinger Bands/Supertrend, RSI, MACD, candlestick patterns, and key support/resistance levels). Reply in the same language as the user's request.`;

    void streamDirectChatResponse(userLabel, aiPrompt);
  }, [pendingChartExplain, data?.displaySymbol, isLoadingStock, isTyping]);

  const handleSend = async (textToSend?: string) => {
    const text = (textToSend || inputVal).trim();
    if (!text || isTyping) return;

    if (isListening && recognizerRef.current) {
      recognizerRef.current.stop();
      setIsListening(false);
    }

    const navIntent = analyzeNavigationIntent(text, activePage);

    if (navIntent.isDirectoryRequest) {
      const ordered = getInterestOrderedPages();
      const newBotId = `bot-${Date.now()}`;
      const ts = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      const replyText =
        language === 'hi'
          ? `**वेबसाइट के सभी ${ordered.length} पेज**\nकिसी भी पेज पर सीधे जाने के लिए नीचे क्लिक करें:`
          : `**All ${ordered.length} Website Pages**\nClick any page below to redirect immediately:`;
      setMessages((prev) => [
        ...prev,
        { id: `user-${Date.now()}`, sender: 'user', text, timestamp: ts },
        { id: newBotId, sender: 'bot', text: replyText, timestamp: ts, redirectPages: ordered, isDirectory: true },
      ]);
      setInputVal('');
      if (autoVoice) handleToggleSpeak(newBotId, replyText);
      return;
    }

    if (navIntent.shouldAutoRedirect && navIntent.primaryRedirect) {
      const ts = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      let targetSymbol: string | undefined;
      let targetMarket: MarketType | undefined;
      let loadedStockLabel = '';
      if (onSelectStock) {
        const voiceCmd = parseVoiceCommand(text);
        if (voiceCmd.alias || voiceCmd.stockPhrase) {
          const ref = await resolveStockRef(voiceCmd).catch(() => null);
          if (ref) {
            targetSymbol = ref.symbol;
            targetMarket = ref.market;
            loadedStockLabel = `${ref.name || ref.symbol} (${ref.market})`;
          }
        }
      }

      const primary = navIntent.primaryRedirect;
      const orderedMatches = navIntent.matchedPages;
      orderedMatches.forEach((p) => recordPageInterest(p.id));
      setInterestVersion((v) => v + 1);

      const isChartTarget = primary.id === 'charts' || navIntent.shouldExplainChart;
      if (isChartTarget) {
        setInputVal('');
        dispatchChartRedirectExplain({
          userQuery: text,
          targetSymbol: targetSymbol || stockSymbol || undefined,
          targetMarket: targetMarket || (stockSymbol ? stockMarket : undefined),
          language,
        });
        return;
      }

      if (targetSymbol && targetMarket && onSelectStock) {
        const sameAsCurrent = !!data && data.displaySymbol.toUpperCase() === targetSymbol.toUpperCase();
        if (!sameAsCurrent) onSelectStock(targetSymbol, targetMarket);
      }

      const stockPrefix = loadedStockLabel ? `Loading **${loadedStockLabel}** and redirecting` : 'Redirecting';
      const replyText = `${stockPrefix} you to **${primary.label}** — *${primary.description}*.`;
      const newBotId = `bot-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        { id: `user-${Date.now()}`, sender: 'user', text, timestamp: ts },
        {
          id: newBotId,
          sender: 'bot',
          text: replyText,
          timestamp: ts,
          redirectPages: orderedMatches,
          autoRedirectedTo: primary.id,
        },
      ]);
      setInputVal('');
      if (autoVoice) handleToggleSpeak(newBotId, `Opening ${primary.label}`);
      setTimeout(() => onNavigate(primary.id), 420);
      return;
    }

    if (detectRecentDevelopmentsQuery(text, stockSymbol, stockCompanyName)) {
      await handleFetchActiveStockNewsSummary(text);
      return;
    }

    const profileIntent = detectBusinessProfileQuery(text, stockCompanyName || stockSymbol);
    if (profileIntent.isProfileQuery && profileIntent.companyName) {
      await handleFetchCompanyProfile(profileIntent.companyName, text);
      return;
    }

    const ts = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const historyPayload = buildHistory(messagesRef.current, text);
    const botId = `bot-${Date.now() + 1}`;

    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, sender: 'user', text, timestamp: ts },
      { id: botId, sender: 'bot', text: '', timestamp: ts, isStreaming: true },
    ]);
    setInputVal('');
    setIsTyping(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let accumulated = '';
    let rafId: number | null = null;
    const flushAccumulated = () => {
      rafId = null;
      const snapshotText = accumulated;
      setMessages((prev) =>
        prev.map((m) => (m.id === botId ? { ...m, text: snapshotText } : m))
      );
    };

    await streamPredictXChat(
      {
        messages: historyPayload,
        activeStock: buildActiveStockSnapshot(data, recentHeadlines),
        language,
        signal: controller.signal,
      },
      {
        onDelta: (chunk) => {
          accumulated += chunk;
          if (rafId === null) {
            rafId = window.requestAnimationFrame(flushAccumulated);
          }
        },
        onDone: (sources) => {
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
            rafId = null;
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? {
                    ...m,
                    text: accumulated || 'No response generated. Please try again.',
                    isStreaming: false,
                    sources: sources.length > 0 ? sources : undefined,
                    redirectPages: navIntent.suggestedPages.length > 0 ? navIntent.suggestedPages : undefined,
                  }
                : m
            )
          );
          setIsTyping(false);
          abortRef.current = null;
          if (autoVoice && accumulated) handleToggleSpeak(botId, accumulated);
        },
        onError: (errMsg) => {
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
            rafId = null;
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? {
                    ...m,
                    text: accumulated ? `${accumulated}\n\n${errMsg}` : errMsg,
                    isStreaming: false,
                    isError: !accumulated,
                    retryKind: !accumulated ? 'chat' : undefined,
                    retryPrompt: !accumulated ? text : undefined,
                  }
                : m
            )
          );
          setIsTyping(false);
          abortRef.current = null;
        },
      }
    );
  };

  const handleRetryMessage = (msg: ChatMessage) => {
    if (isTyping) return;
    setMessages((prev) => prev.filter((m) => m.id !== msg.id));
    if (msg.retryKind === 'profile' && msg.retryCompany) {
      void handleFetchCompanyProfile(msg.retryCompany, msg.retryPrompt);
    } else if (msg.retryKind === 'news') {
      void handleFetchActiveStockNewsSummary(msg.retryPrompt, true);
    } else if (msg.retryPrompt) {
      void handleSend(msg.retryPrompt);
    }
  };

  const orderedInterestPages = React.useMemo(
    () => getInterestOrderedPages(),
    [interestVersion, activePage]
  );

  const drawerPages = React.useMemo(
    () =>
      drawerCategory === 'All'
        ? orderedInterestPages
        : orderedInterestPages.filter((p) => p.category === drawerCategory),
    [orderedInterestPages, drawerCategory]
  );

  const QUICK_QUESTIONS = [
    ...(stockSymbol
      ? [`Recent company developments for ${stockSymbol}`]
      : []),
    stockSymbol
      ? `What does ${stockCompanyName} make & who are its competitors?`
      : 'What does Tata Motors make & who are its competitors?',
    'Reliance Industries business model & metrics',
    'Open Charts',
  ];

  return (
    <div
      className={`flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden transition-all ${
        mode === 'floating'
          ? 'w-[94vw] sm:w-[440px] h-[600px] max-h-[86vh]'
          : 'w-full h-[540px] max-h-[620px]'
      }`}
    >
      <div className="bg-slate-900 dark:bg-slate-950 border-b border-slate-800 p-3 sm:p-3.5 text-white flex items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-cyan-600/20 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-xs sm:text-sm tracking-tight text-white truncate">
              PredictX AI
            </h3>
            <p className="text-[10px] text-slate-300 truncate">
              {stockSymbol ? `${stockSymbol} (${stockMarket})` : 'Company Research Assistant'} {priceDisplay ? `· ${priceDisplay}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 text-xs" data-no-translate="true">
          <button
            type="button"
            onClick={() => {
              setShowProfileLookup((s) => !s);
              setShowPagesDrawer(false);
            }}
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
              showProfileLookup
                ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                : 'bg-white/10 hover:bg-white/20 text-cyan-200 border-white/15'
            }`}
            title="Fetch key business metrics, business model & competitors for any company"
          >
            <Building2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Profile</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowPagesDrawer((s) => !s);
              setShowProfileLookup(false);
            }}
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
              showPagesDrawer
                ? 'bg-emerald-400 text-slate-950 border-emerald-300'
                : 'bg-white/10 hover:bg-white/20 text-slate-200 border-white/15'
            }`}
            title="Browse & redirect to all website pages"
          >
            <Compass className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleNewChat}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 transition-colors cursor-pointer"
            title="New chat"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleVoiceLanguage}
            className="px-2 py-1.5 rounded-lg border text-[11px] font-bold bg-white/10 hover:bg-white/20 text-cyan-200 border-white/15 transition-all cursor-pointer whitespace-nowrap"
            title={
              language === 'hi'
                ? 'Voice language: Hindi (click to switch to English)'
                : 'Voice language: English (click to switch to Hindi)'
            }
          >
            {language === 'hi' ? 'हिन्दी' : 'EN'}
          </button>

          <button
            onClick={() => setAutoVoice(!autoVoice)}
            className={`p-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
              autoVoice
                ? 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-sm'
                : 'bg-white/10 hover:bg-white/20 text-blue-200 border-white/15'
            }`}
            title={autoVoice ? 'Auto Voice Speak: ON (AI speaks answers automatically)' : 'Auto Voice Speak: OFF'}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{autoVoice ? 'Voice ON' : 'Voice'}</span>
          </button>

          <button
            onClick={() => handleRedirectToPage('ask')}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
            title="Open Full Screen Ask PredictX page"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          {mode === 'floating' && onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
              title="Close chatbot"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {showProfileLookup && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleFetchCompanyProfile(companySearchVal);
          }}
          className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 p-2.5 flex items-center gap-1.5 flex-shrink-0"
        >
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={companySearchVal}
              onChange={(e) => setCompanySearchVal(e.target.value)}
              placeholder="Enter company (e.g. Tata Motors, Nvidia, Zomato)..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
            />
          </div>
          <button
            type="submit"
            disabled={!companySearchVal.trim() || isTyping}
            className="h-8 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
          >
            Fetch
          </button>
        </form>
      )}

      {showPagesDrawer && (
        <div className="bg-slate-50 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-700 p-3 space-y-2 max-h-[250px] overflow-y-auto custom-scrollbar flex-shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1">
              <Compass className="w-3.5 h-3.5 text-cyan-500" />
              All {SITE_PAGES.length} Pages · Ordered by Your Interests
            </span>
            <button
              type="button"
              onClick={() => setShowPagesDrawer(false)}
              className="text-[10px] font-bold text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            {(['All', 'Analysis', 'Market & Trading', 'Portfolio & Tracking', 'Tools & Account'] as const).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setDrawerCategory(cat)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                    drawerCategory === cat
                      ? 'bg-cyan-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-cyan-50 dark:hover:bg-slate-700'
                  }`}
                >
                  {cat === 'All' ? 'Your Order' : cat}
                </button>
              )
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {drawerPages.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleRedirectToPage(p.id)}
                className={`text-left px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
                  activePage === p.id
                    ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-700 dark:text-cyan-300'
                    : 'bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700/80 hover:border-cyan-400 text-slate-800 dark:text-slate-100'
                }`}
                title={p.description}
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-bold truncate">{p.shortLabel}</div>
                  <div className="text-[9px] text-slate-400 truncate">{p.category}</div>
                </div>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-cyan-500" />
              </button>
            ))}
          </div>
        </div>
      )}

      {isListening && (
        <div className="bg-gradient-to-r from-cyan-600 to-blue-600 text-white px-3.5 py-2 text-xs flex items-center justify-between gap-2 animate-pulse flex-shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-400 animate-ping"></span>
            <span className="font-bold">
              {language === 'hi' ? 'सुन रहा हूँ (हिन्दी)... बोलिए!' : 'Listening (English)... speak now!'}
            </span>
          </div>
          <button
            onClick={() => {
              if (recognizerRef.current) recognizerRef.current.stop();
              setIsListening(false);
            }}
            className="text-[10px] bg-black/25 px-2 py-0.5 rounded font-bold hover:bg-black/40"
          >
            Stop
          </button>
        </div>
      )}

      {isSpeaking && (
        <div className="bg-indigo-600 text-white px-3.5 py-1.5 text-xs flex items-center justify-between gap-2 flex-shrink-0">
          <div className="flex items-center gap-2">
            <Volume2 className="w-3.5 h-3.5 animate-bounce" />
            <span className="text-[11px] font-semibold">
              {language === 'hi' ? 'Voice AI हिन्दी में बोल रहा है...' : 'Voice AI speaking in English...'}
            </span>
          </div>
          <button
            onClick={() => {
              stopSpeaking();
              setIsSpeaking(false);
              setSpeakingMsgId(null);
            }}
            className="text-[10px] bg-black/25 px-2 py-0.5 rounded font-bold hover:bg-black/40"
          >
            Mute
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5 custom-scrollbar text-xs">
        {messages.map((msg) => {
          const isBot = msg.sender === 'bot';
          const isThisSpeaking = speakingMsgId === msg.id;

          return (
            <div
              key={msg.id}
              className={`flex items-start gap-2.5 ${isBot ? 'justify-start' : 'justify-end'}`}
            >
              {isBot && (
                <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 text-white flex items-center justify-center flex-shrink-0 shadow-sm mt-0.5">
                  <Bot className="w-4 h-4" />
                </div>
              )}

              <div
                className={`${msg.companyProfile || msg.newsSummary ? 'w-full max-w-[92%]' : 'max-w-[86%]'} rounded-2xl p-3 ${
                  isBot
                    ? msg.isError
                      ? 'bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-500/30'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/80'
                    : 'bg-blue-600 text-white'
                }`}
              >
                {msg.isError && (
                  <div className="flex items-center gap-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 mb-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>PredictX AI Notice</span>
                  </div>
                )}

                {msg.text ? (
                  <ChatMarkdown text={msg.text} isUser={!isBot} sources={msg.sources} compact />
                ) : msg.isStreaming ? (
                  <span className="text-[11px] text-slate-400 italic">Searching &amp; writing response...</span>
                ) : null}

                {isBot && msg.isError && msg.retryPrompt && (
                  <div className="mt-2">
                    <button
                      type="button"
                      disabled={isTyping}
                      onClick={() => handleRetryMessage(msg)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-200 hover:bg-rose-100/70 dark:hover:bg-rose-900/40 transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  </div>
                )}

                {isBot && msg.companyProfile && (
                  <ChatCompanyProfileCard
                    profile={msg.companyProfile}
                    compact
                    onInspectCompany={(name) => handleFetchCompanyProfile(name)}
                    onFollowUpPrompt={(prompt) => handleSend(prompt)}
                  />
                )}

                {isBot && msg.newsSummary && (
                  <ChatNewsSummaryCard
                    summary={msg.newsSummary}
                    compact
                    onRefresh={() =>
                      handleFetchActiveStockNewsSummary(
                        `Refresh latest 3-point news summary for ${msg.newsSummary!.companyName}`,
                        true
                      )
                    }
                    onOpenNewsPage={() => handleRedirectToPage('news')}
                    onFollowUpPrompt={(prompt) => handleSend(prompt)}
                  />
                )}

                {isBot && msg.redirectPages && msg.redirectPages.length > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-1.5">
                    <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">
                      <span className="flex items-center gap-1">
                        <Compass className="w-3 h-3" />
                        <span>
                          {msg.isDirectory
                            ? `All ${msg.redirectPages.length} Pages`
                            : 'Related Pages'}
                        </span>
                      </span>
                    </div>
                    <div
                      className={
                        msg.isDirectory
                          ? 'grid grid-cols-2 gap-1.5 max-h-[200px] overflow-y-auto custom-scrollbar pr-0.5'
                          : 'flex flex-wrap gap-1.5'
                      }
                    >
                      {msg.redirectPages.map((pg) => (
                        <button
                          key={pg.id}
                          type="button"
                          onClick={() => handleRedirectToPage(pg.id)}
                          className="inline-flex items-center justify-between gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold border bg-white dark:bg-slate-900/80 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-600 hover:border-cyan-500 hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer"
                          title={pg.description}
                        >
                          <span className="truncate">{pg.shortLabel}</span>
                          <ArrowUpRight className="w-3 h-3 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div
                  className={`flex items-center justify-between gap-2 mt-2 pt-1 border-t ${
                    isBot
                      ? 'border-slate-200/60 dark:border-slate-700/60 text-slate-400'
                      : 'border-white/20 text-blue-100'
                  } text-[10px]`}
                >
                  <span>{msg.timestamp}</span>

                  {!msg.isStreaming && (
                    <div className="flex items-center gap-1.5">
                      {isBot && (
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleSpeak(
                              msg.id,
                              msg.companyProfile
                                ? `${msg.companyProfile.companyName}. ${msg.companyProfile.whatTheyMake} ${msg.companyProfile.businessModelSummary}`
                                : msg.newsSummary
                                ? summarizeNewsSummaryText(msg.newsSummary)
                                : msg.text
                            )
                          }
                          className={`p-1 rounded-md transition-colors cursor-pointer ${
                            isThisSpeaking
                              ? 'bg-cyan-500 text-slate-950 font-bold'
                              : 'hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400'
                          }`}
                          title={isThisSpeaking ? 'Stop speaking' : 'Listen via Voice'}
                        >
                          {isThisSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(
                            msg.id,
                            msg.companyProfile
                              ? summarizeProfileText(msg.companyProfile)
                              : msg.newsSummary
                              ? summarizeNewsSummaryText(msg.newsSummary)
                              : msg.text
                          )
                        }
                        className="p-1 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        title="Copy response"
                      >
                        {copiedId === msg.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {!isBot && (
                <div className="w-7 h-7 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center flex-shrink-0 mt-0.5 font-bold text-xs">
                  <User className="w-4 h-4" />
                </div>
              )}
            </div>
          );
        })}

        {isTyping && !messages.some((m) => m.isStreaming) && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <div className="w-6 h-6 rounded-lg bg-cyan-500/20 text-cyan-500 flex items-center justify-center">
              <Bot className="w-3.5 h-3.5" />
            </div>
            <span className="font-medium text-[11px]">
              Researching live company data...
            </span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="px-3.5 py-1.5 bg-slate-50 dark:bg-slate-800/40 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto custom-scrollbar flex-shrink-0 text-xs">
        <span className="text-[10px] font-semibold text-slate-400 flex-shrink-0">Try:</span>
        {QUICK_QUESTIONS.map((q, idx) => (
          <button
            key={idx}
            type="button"
            disabled={isTyping}
            onClick={() => handleSend(q)}
            className="flex-shrink-0 px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 hover:bg-cyan-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-[10px] text-slate-700 dark:text-slate-300 font-medium transition-colors cursor-pointer disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 flex-shrink-0"
      >
        <button
          type="button"
          onClick={startListening}
          className={`p-2.5 rounded-xl transition-colors cursor-pointer flex-shrink-0 ${
            isListening
              ? 'bg-rose-600 text-white'
              : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-cyan-600 dark:text-cyan-400 border border-slate-200 dark:border-slate-700'
          }`}
          title={isListening ? 'Stop listening' : 'Speak your question'}
        >
          {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <input
          type="text"
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          placeholder="Ask about any company's business, products, metrics or rivals..."
          className="flex-1 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-500"
        />

        {isTyping ? (
          <button
            type="button"
            onClick={handleStopStream}
            className="p-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer flex-shrink-0"
            title="Stop response"
          >
            <Square className="w-4 h-4 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!inputVal.trim()}
            className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold transition-colors disabled:opacity-40 cursor-pointer flex-shrink-0"
            title="Send question"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </form>
    </div>
  );
};

export default StockChatbot;
