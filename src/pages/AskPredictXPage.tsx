import React, { useState, useRef, useEffect } from 'react';
import {
  MessageSquare,
  Send,
  Bot,
  User,
  Target,
  Copy,
  Check,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Compass,
  ArrowUpRight,
  Building2,
  RotateCcw,
  Square,
  Search,
  AlertCircle,
} from 'lucide-react';
import { AnalysisResult, MarketType } from '../types';
import { formatCurrencyValue } from '../utils/marketData';
import {
  speakText,
  stopSpeaking,
  createSpeechRecognizer,
  describeSpeechError,
  isSpeechRecognitionSupported,
  getRecognitionLang,
} from '../utils/voiceAi';
import {
  analyzeNavigationIntent,
  getInterestOrderedPages,
  recordPageInterest,
  type SitePageDef,
} from '../utils/chatbotNavigation';
import { fetchStockNews, type NewsItem } from '../utils/stockApi';
import type { PageId } from '../components/Sidebar';
import { ExpertAdvicePanel } from '../components/ExpertAdvicePanel';
import { usePreferredLanguage } from '../components/LanguageSelector';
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
import { ChatMarkdown } from '../components/ChatMarkdown';
import { ChatCompanyProfileCard } from '../components/ChatCompanyProfileCard';
import { ChatNewsSummaryCard } from '../components/ChatNewsSummaryCard';
import { parseVoiceCommand } from '../utils/voiceCommands';
import { resolveStockRef } from '../utils/voiceResolve';
import { dispatchChartRedirectExplain } from '../utils/chartStateCache';

const ASK_CHAT_STORAGE_KEY = 'predictx_ask_chat_history_v1';

interface AskPredictXPageProps {
  data?: AnalysisResult | null;
  theme?: 'Light' | 'Dark';
  onSelectStock?: (symbol: string, market: MarketType) => void;
  onNavigate?: (page: PageId) => void;
  recentHeadlines?: NewsItem[];
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  timestamp: string;
  badge?: string;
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

function summarizeProfileForHistory(p: CompanyBusinessProfile): string {
  const metrics = p.keyMetrics.map((m) => `${m.label}: ${m.value}`).join(', ');
  const rivals = p.majorCompetitors.map((c) => c.name).join(', ');
  return `Company Profile for ${p.companyName} (${p.ticker}, ${p.sector}). What they make: ${p.whatTheyMake} Business model: ${p.businessModelSummary} Key metrics: ${metrics}. Major competitors: ${rivals}.`;
}

function summarizeNewsForHistory(s: ActiveStockNewsSummary): string {
  const bullets = s.points
    .slice(0, 3)
    .map((pt, idx) => `${idx + 1}. ${pt.headline} (${pt.impact}): ${pt.summary}`)
    .join('\n');
  return `3-Point News Summary for ${s.companyName} (${s.symbol} · ${s.market}, ${s.overallTone} tone):\n${bullets}`;
}

export const AskPredictXPage: React.FC<AskPredictXPageProps> = ({
  data,
  theme: _theme = 'Dark',
  onSelectStock,
  onNavigate,
  recentHeadlines,
}) => {
  if (data && typeof data.currencyFmt !== 'function') {
    (data as any).currencyFmt = (v: number) => formatCurrencyValue(v, data.market);
  }

  const [activeMode, setActiveMode] = useState<'expert' | 'chat'>('chat');

  const defaultStock = data?.displaySymbol || '';
  const defaultCompanyName = data?.info?.longName || defaultStock;
  const defaultMarket = data?.market || 'NSE';
  const formattedPrice = data
    ? typeof data.currencyFmt === 'function'
      ? data.currencyFmt(data.latestPrice)
      : formatCurrencyValue(data.latestPrice, defaultMarket)
    : '';

  const buildWelcomeMessage = (): ChatMessage => ({
    id: 'msg-welcome',
    sender: 'bot',
    text: defaultStock
      ? `Hello! I am **PredictX AI**, your conversational company & market research assistant.\nCurrently active stock: **${defaultCompanyName}** (${defaultStock} · ${defaultMarket})${formattedPrice ? ` @ ${formattedPrice}` : ''}.\n\nAsk me anything about **any company in the world** — what products they make, their business model, key financial metrics, major competitors, IPO fundamentals, or follow-up questions in English or Hindi. You can also use the **Company Business Profile** lookup bar above for an instant structured breakdown.`
      : `Hello! I am **PredictX AI**, your conversational company & market research assistant.\n\nAsk me anything about **any company** (Indian NSE/BSE stocks, upcoming IPOs, or global companies) — what they make, how their business model works, key financial metrics, major competitors, strengths, and risks. Use the **Company Business Profile** bar above or type any question below.`,
    timestamp: 'Just now',
  });

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const raw = sessionStorage.getItem(ASK_CHAT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((m: ChatMessage) => ({ ...m, isStreaming: false }));
        }
      }
    } catch {
    }
    return [buildWelcomeMessage()];
  });
  const [inputVal, setInputVal] = useState('');
  const [companyLookup, setCompanyLookup] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [typingHint, setTypingHint] = useState('PredictX AI is researching...');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [language, setLanguage] = usePreferredLanguage();
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [autoVoice, setAutoVoice] = useState(false);
  const [interim, setInterim] = useState('');
  const voiceLang: 'en-IN' | 'hi-IN' = getRecognitionLang(language);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  const recognizerRef = useRef<{ start: () => void; stop: () => void } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    messagesRef.current = messages;
    try {
      const toStore = messages
        .filter((m) => !m.isStreaming)
        .slice(-30);
      sessionStorage.setItem(ASK_CHAT_STORAGE_KEY, JSON.stringify(toStore));
    } catch {
    }
  }, [messages]);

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
      recognizerRef.current?.stop();
    };
  }, []);

  const stamp = () => new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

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
      speakText(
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
    }
  };

  const handleStopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsTyping(false);
    setMessages((prev) => prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)));
  };

  const handleNewChat = () => {
    handleStopGeneration();
    stopSpeaking();
    setIsSpeaking(false);
    setSpeakingMsgId(null);
    const fresh = [buildWelcomeMessage()];
    setMessages(fresh);
    try {
      sessionStorage.removeItem(ASK_CHAT_STORAGE_KEY);
    } catch {
    }
  };

  const handleNavigatePage = (pageId: PageId) => {
    recordPageInterest(pageId);
    onNavigate?.(pageId);
  };

  const toggleLang = () => {
    stopSpeaking();
    setIsSpeaking(false);
    setSpeakingMsgId(null);
    const nextCode = language === 'hi' ? 'en' : 'hi';
    setLanguage(nextCode);
    try {
      localStorage.setItem('predictx_voice_lang', nextCode === 'hi' ? 'hi-IN' : 'en-IN');
    } catch {
    }
  };

  const stopListening = () => {
    recognizerRef.current?.stop();
    setIsListening(false);
    setInterim('');
  };

  const buildConversationHistory = (currentMessages: ChatMessage[], latestUserText: string): ChatTurnPayload[] => {
    const history: ChatTurnPayload[] = [];
    for (const m of currentMessages) {
      if (m.id === 'msg-welcome' || m.isError || m.isDirectory || m.autoRedirectedTo) continue;
      if (m.sender === 'user' && m.text.trim()) {
        history.push({ role: 'user', text: m.text.trim() });
      } else if (m.sender === 'bot') {
        const content = m.companyProfile
          ? summarizeProfileForHistory(m.companyProfile)
          : m.newsSummary
          ? summarizeNewsForHistory(m.newsSummary)
          : m.text.trim();
        if (content) history.push({ role: 'model', text: content });
      }
    }
    history.push({ role: 'user', text: latestUserText.trim() });
    return history.slice(-16);
  };

  const handleFetchCompanyBusinessProfile = async (
    rawCompanyName: string,
    customUserPrompt?: string,
    fromVoice = false
  ) => {
    const targetCompany = rawCompanyName.trim();
    if (!targetCompany || isTyping) return;

    if (isListening) stopListening();
    setActiveMode('chat');

    const userText =
      customUserPrompt ||
      `Fetch key business metrics, business model summary, what they make, and major competitors for ${targetCompany}`;
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: userText,
      timestamp: stamp(),
      badge: fromVoice ? 'voice' : undefined,
    };

    setMessages((prev) => [...prev, userMsg]);
    setCompanyLookup('');
    setInputVal('');
    setIsTyping(true);
    setTypingHint(`Researching ${targetCompany} — business model, key metrics & competitors...`);

    try {
      const snapshot = buildActiveStockSnapshot(data, recentHeadlines);
      const res = await fetchCompanyBusinessIntelligence(targetCompany, snapshot);
      const botId = `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      if (!res.ok || !res.profile) {
        setMessages((prev) => [
          ...prev,
          {
            id: botId,
            sender: 'bot',
            text: res.error || `Could not fetch business intelligence for ${targetCompany}.`,
            timestamp: stamp(),
            isError: true,
            retryKind: 'profile',
            retryCompany: targetCompany,
            retryPrompt: userText,
          },
        ]);
        return;
      }

      const introText = `Here is the live business intelligence profile for **${res.profile.companyName}** (${res.profile.ticker}):`;
      setMessages((prev) => [
        ...prev,
        {
          id: botId,
          sender: 'bot',
          text: introText,
          timestamp: stamp(),
          companyProfile: res.profile,
        },
      ]);

      if (autoVoice || fromVoice) {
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
          text: err?.message || 'Unable to complete company business research right now.',
          timestamp: stamp(),
          isError: true,
          retryKind: 'profile',
          retryCompany: targetCompany,
          retryPrompt: userText,
        },
      ]);
    } finally {
      setIsTyping(false);
      setTypingHint('PredictX AI is researching...');
    }
  };

  const handleFetchActiveStockNewsSummary = async (
    customUserPrompt?: string,
    fromVoice = false,
    force = false
  ) => {
    if (!defaultStock || isTyping) return;
    if (isListening) stopListening();
    setActiveMode('chat');

    const userText =
      customUserPrompt || `Summarize the latest news headlines and recent developments for ${defaultCompanyName}`;

    setMessages((prev) => [
      ...prev,
      {
        id: `user-${Date.now()}`,
        sender: 'user',
        text: userText,
        timestamp: stamp(),
        badge: fromVoice ? 'voice' : undefined,
      },
    ]);
    setInputVal('');
    setIsTyping(true);
    setTypingHint(`Summarizing latest news headlines for ${defaultCompanyName}...`);

    try {
      let headlinesToSummarize: NewsItem[] = Array.isArray(recentHeadlines) ? recentHeadlines : [];
      if (force || headlinesToSummarize.length < 3) {
        const liveNews = await fetchStockNews(defaultStock, defaultMarket, defaultCompanyName, language);
        if (liveNews.success && Array.isArray(liveNews.items) && liveNews.items.length > 0) {
          headlinesToSummarize = liveNews.items;
        }
      }

      const res = await fetchActiveStockNewsSummary({
        symbol: defaultStock,
        companyName: defaultCompanyName,
        market: defaultMarket,
        headlines: headlinesToSummarize.slice(0, 10).map((h) => ({
          title: h.title,
          publisher: h.publisher,
          link: h.link,
          time: h.time,
        })),
        language,
        force,
      });

      const botId = `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      if (!res.ok || !res.summary) {
        setMessages((prev) => [
          ...prev,
          {
            id: botId,
            sender: 'bot',
            text: res.error || `Could not summarize recent news headlines for ${defaultCompanyName}.`,
            timestamp: stamp(),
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
          timestamp: stamp(),
          newsSummary: res.summary,
        },
      ]);

      if (autoVoice || fromVoice) {
        handleToggleSpeak(botId, summarizeNewsForHistory(res.summary));
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          sender: 'bot',
          text: err?.message || 'Unable to summarize recent news headlines right now.',
          timestamp: stamp(),
          isError: true,
          retryKind: 'news',
          retryPrompt: userText,
        },
      ]);
    } finally {
      setIsTyping(false);
      setTypingHint('PredictX AI is researching...');
    }
  };

  const handleSend = async (textToSend?: string, fromVoice = false) => {
    const text = (textToSend ?? inputVal).trim();
    if (!text || isTyping) return;

    if (isListening) stopListening();

    const speak = autoVoice || fromVoice;
    const navIntent = analyzeNavigationIntent(text, 'ask');

    if (navIntent.isDirectoryRequest) {
      const ordered = getInterestOrderedPages();
      setMessages((prev) => [
        ...prev,
        { id: `user-${Date.now()}`, sender: 'user', text, timestamp: stamp(), badge: fromVoice ? 'voice' : undefined },
        {
          id: `bot-${Date.now()}`,
          sender: 'bot',
          text: `**All ${ordered.length} Website Pages (Ordered by Your Interests)**\nClick any page below to jump directly:`,
          timestamp: stamp(),
          redirectPages: ordered,
          isDirectory: true,
        },
      ]);
      setInputVal('');
      return;
    }

    if (onNavigate && navIntent.shouldAutoRedirect && navIntent.primaryRedirect) {
      const primary = navIntent.primaryRedirect;
      const orderedMatches = navIntent.matchedPages;
      orderedMatches.forEach((p) => recordPageInterest(p.id));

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

      const botId = `bot-${Date.now()}`;
      const isChartTarget = primary.id === 'charts' || navIntent.shouldExplainChart;
      const reply = isChartTarget
        ? `${loadedStockLabel ? `Loading **${loadedStockLabel}** and opening` : 'Opening'} **Charts & Analysis** with live **Overview + Chart Explanation** in PredictX AI…`
        : `${loadedStockLabel ? `Loading **${loadedStockLabel}** and redirecting` : 'Redirecting'} you to **${primary.label}** — *${primary.description}*…`;

      setMessages((prev) => [
        ...prev,
        { id: `user-${Date.now()}`, sender: 'user', text, timestamp: stamp(), badge: fromVoice ? 'voice' : undefined },
        {
          id: botId,
          sender: 'bot',
          text: reply,
          timestamp: stamp(),
          redirectPages: orderedMatches,
          autoRedirectedTo: primary.id,
        },
      ]);
      setInputVal('');
      if (speak) handleToggleSpeak(botId, `Opening ${primary.label}`);

      if (isChartTarget) {
        setTimeout(() => {
          dispatchChartRedirectExplain({
            userQuery: text,
            targetSymbol: targetSymbol || defaultStock || undefined,
            targetMarket: targetMarket || (defaultStock ? defaultMarket : undefined),
            language,
          });
        }, 280);
      } else {
        if (targetSymbol && targetMarket && onSelectStock) {
          const sameAsCurrent = !!data && data.displaySymbol.toUpperCase() === targetSymbol.toUpperCase();
          if (!sameAsCurrent) onSelectStock(targetSymbol, targetMarket);
        }
        setTimeout(() => onNavigate(primary.id), 350);
      }
      return;
    }

    if (detectRecentDevelopmentsQuery(text, defaultStock, defaultCompanyName)) {
      await handleFetchActiveStockNewsSummary(text, fromVoice);
      return;
    }

    const profileIntent = detectBusinessProfileQuery(text, defaultCompanyName || defaultStock);
    if (profileIntent.isProfileQuery && profileIntent.companyName) {
      await handleFetchCompanyBusinessProfile(profileIntent.companyName, text, fromVoice);
      return;
    }

    const historyPayload = buildConversationHistory(messagesRef.current, text);
    const userMsgId = `user-${Date.now()}`;
    const botMsgId = `bot-${Date.now() + 1}`;

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, sender: 'user', text, timestamp: stamp(), badge: fromVoice ? 'voice' : undefined },
      {
        id: botMsgId,
        sender: 'bot',
        text: '',
        timestamp: stamp(),
        isStreaming: true,
      },
    ]);
    setInputVal('');
    setIsTyping(true);
    setTypingHint('Searching live company data & generating response...');

    const controller = new AbortController();
    abortRef.current = controller;
    let accumulatedText = '';
    let rafId: number | null = null;
    const flushAccumulated = () => {
      rafId = null;
      const snapshotText = accumulatedText;
      setMessages((prev) =>
        prev.map((m) => (m.id === botMsgId ? { ...m, text: snapshotText } : m))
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
          accumulatedText += chunk;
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
              m.id === botMsgId
                ? {
                    ...m,
                    text: accumulatedText || 'No response was generated. Please try rephrasing your question.',
                    isStreaming: false,
                    sources: sources.length > 0 ? sources : undefined,
                    redirectPages: navIntent.suggestedPages.length > 0 ? navIntent.suggestedPages : undefined,
                  }
                : m
            )
          );
          setIsTyping(false);
          abortRef.current = null;
          if (speak && accumulatedText) {
            handleToggleSpeak(botMsgId, accumulatedText);
          }
        },
        onError: (errMsg) => {
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
            rafId = null;
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botMsgId
                ? {
                    ...m,
                    text: accumulatedText
                      ? `${accumulatedText}\n\n${errMsg}`
                      : errMsg,
                    isStreaming: false,
                    isError: !accumulatedText,
                    retryKind: !accumulatedText ? 'chat' : undefined,
                    retryPrompt: !accumulatedText ? text : undefined,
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
      void handleFetchCompanyBusinessProfile(msg.retryCompany, msg.retryPrompt);
    } else if (msg.retryKind === 'news') {
      void handleFetchActiveStockNewsSummary(msg.retryPrompt, false, true);
    } else if (msg.retryPrompt) {
      void handleSend(msg.retryPrompt);
    }
  };

  const startListening = () => {
    if (!isSpeechRecognitionSupported()) {
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          sender: 'bot',
          text: 'Voice recognition is not supported in this browser. Please use Chrome or Edge, or type your question below.',
          timestamp: stamp(),
        },
      ]);
      return;
    }
    if (isListening) {
      stopListening();
      return;
    }

    stopSpeaking();
    setIsSpeaking(false);
    setSpeakingMsgId(null);
    setInputVal('');
    setInterim('');
    setIsListening(true);

    let handled = false;
    recognizerRef.current = createSpeechRecognizer(
      (transcript, isFinal) => {
        setInterim(transcript);
        setInputVal(transcript);
        if (isFinal && transcript.trim().length > 1 && !handled) {
          handled = true;
          setIsListening(false);
          setInterim('');
          handleSend(transcript, true);
        }
      },
      (code) => {
        setIsListening(false);
        setInterim('');
        const msg = describeSpeechError(String(code));
        if (msg) {
          setMessages((prev) => [
            ...prev,
            { id: `bot-${Date.now()}`, sender: 'bot', text: msg, timestamp: stamp() },
          ]);
        }
      },
      () => {
        setIsListening(false);
        setInterim('');
      },
      voiceLang
    );

    if (recognizerRef.current) {
      recognizerRef.current.start();
    } else {
      setIsListening(false);
    }
  };

  const QUICK_PROMPTS = [
    {
      label: defaultStock ? `${defaultStock} Business & Competitors` : 'Tata Motors Business & Competitors',
      action: () => handleFetchCompanyBusinessProfile(defaultCompanyName || 'Tata Motors'),
    },
    {
      label: 'What does Nvidia make?',
      action: () => handleFetchCompanyBusinessProfile('Nvidia', 'What does Nvidia make? Show business model, metrics and major competitors.'),
    },
    {
      label: 'Reliance Industries Business Model',
      action: () => handleFetchCompanyBusinessProfile('Reliance Industries', 'Explain Reliance Industries business model, key metrics, and major competitors.'),
    },
    {
      label: 'Compare TCS vs Infosys',
      action: () => handleSend('Compare TCS vs Infosys on business mix, operating margins, growth, and competitive positioning.'),
    },
    {
      label: 'Zomato / Eternal Business & Rivals',
      action: () => handleFetchCompanyBusinessProfile('Zomato (Eternal)', 'What does Zomato (Eternal) make and who are its major competitors?'),
    },
  ];

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-slate-900 dark:bg-cyan-600 text-white shrink-0">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
              PredictX AI — Company Research &amp; Chat Assistant
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span>Business Models &amp; Products</span>
              <span aria-hidden="true">·</span>
              <span>Key Financial Metrics</span>
              <span aria-hidden="true">·</span>
              <span>Major Competitors</span>
              <span aria-hidden="true">·</span>
              <span>Live Web Search</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setActiveMode('chat')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeMode === 'chat'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-cyan-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>AI Research Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('expert')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeMode === 'expert'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-cyan-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              <span>Technical Levels</span>
            </button>
          </div>

          {activeMode === 'chat' && (
            <>
              <button
                type="button"
                onClick={toggleLang}
                data-no-translate="true"
                className="whitespace-nowrap shrink-0 px-3 py-1.5 rounded-lg border text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 cursor-pointer"
                title="Switch voice & response language (English / Hindi)"
              >
                {language === 'hi' ? 'हिन्दी' : 'English'}
              </button>
              <button
                type="button"
                onClick={() => setAutoVoice(!autoVoice)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  autoVoice
                    ? 'bg-cyan-600 text-white border-cyan-500'
                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{autoVoice ? 'Voice ON' : 'Voice'}</span>
              </button>
              <button
                type="button"
                onClick={handleNewChat}
                className="px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 cursor-pointer whitespace-nowrap shrink-0"
                title="Start a fresh conversation"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>New Chat</span>
              </button>
            </>
          )}
        </div>
      </div>

      {activeMode === 'expert' ? (
        <ExpertAdvicePanel
          data={data}
          onSelectStock={onSelectStock}
          onAskAiPrompt={(prompt) => {
            setActiveMode('chat');
            handleSend(prompt);
          }}
        />
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleFetchCompanyBusinessProfile(companyLookup);
            }}
            className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={companyLookup}
                onChange={(e) => setCompanyLookup(e.target.value)}
                placeholder="Quick Company Lookup: Enter any company or IPO (e.g. Tata Motors, Infosys, Nvidia, BLS Polymers)..."
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
            </div>
            <button
              type="submit"
              disabled={!companyLookup.trim() || isTyping}
              className="h-9 px-4 rounded-xl bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Fetch Business Profile</span>
            </button>
          </form>

          {isListening && (
            <div className="bg-cyan-600 text-white px-4 py-2.5 rounded-xl text-xs flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-semibold">Listening...</span>
                <span className="text-cyan-100 truncate">
                  {interim ? `"${interim}"` : "(e.g. 'What does Tata Power make and who are their competitors?')"}
                </span>
              </div>
              <button
                type="button"
                onClick={stopListening}
                className="px-3 py-1 rounded-lg bg-black/25 hover:bg-black/40 text-white font-semibold text-xs cursor-pointer shrink-0"
              >
                Cancel
              </button>
            </div>
          )}

          {isSpeaking && (
            <div className="bg-indigo-600 text-white px-4 py-2 rounded-xl text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4" />
                <span className="font-semibold">
                  {language === 'hi' ? 'Voice AI हिन्दी में बोल रहा है...' : 'Voice AI speaking...'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  setIsSpeaking(false);
                  setSpeakingMsgId(null);
                }}
                className="px-2.5 py-0.5 rounded-lg bg-black/25 hover:bg-black/40 text-xs font-semibold cursor-pointer"
              >
                Stop
              </button>
            </div>
          )}

          <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-0.5">
            {QUICK_PROMPTS.map((item, idx) => (
              <button
                key={idx}
                type="button"
                disabled={isTyping}
                onClick={item.action}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col h-[580px]">
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 custom-scrollbar">
              {messages.map((msg) => {
                const isUser = msg.sender === 'user';
                const isThisSpeaking = speakingMsgId === msg.id;

                return (
                  <div
                    key={msg.id}
                    className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && (
                      <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                        <Bot className="w-4 h-4" />
                      </div>
                    )}

                    <div
                      className={`${
                        msg.companyProfile || msg.newsSummary ? 'w-full max-w-[92%] sm:max-w-[86%]' : 'max-w-[88%] sm:max-w-[78%]'
                      } rounded-2xl px-4 py-3 text-xs leading-relaxed space-y-2 group ${
                        isUser
                          ? 'bg-blue-600 text-white font-medium rounded-br-sm'
                          : msg.isError
                          ? 'bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-500/30 rounded-bl-sm'
                          : 'bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/70 rounded-bl-sm'
                      }`}
                    >
                      {msg.isError && (
                        <div className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300 text-xs">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>PredictX AI Notice</span>
                        </div>
                      )}

                      {msg.text ? (
                        <ChatMarkdown text={msg.text} isUser={isUser} sources={msg.sources} />
                      ) : msg.isStreaming ? (
                        <span className="text-slate-400 italic">{typingHint}</span>
                      ) : null}

                      {!isUser && msg.isError && msg.retryPrompt && (
                        <div className="pt-1">
                          <button
                            type="button"
                            disabled={isTyping}
                            onClick={() => handleRetryMessage(msg)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-200 hover:bg-rose-100/70 dark:hover:bg-rose-900/40 transition-colors cursor-pointer disabled:opacity-40"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Retry</span>
                          </button>
                        </div>
                      )}

                      {!isUser && msg.companyProfile && (
                        <ChatCompanyProfileCard
                          profile={msg.companyProfile}
                          onInspectCompany={(name) => handleFetchCompanyBusinessProfile(name)}
                          onFollowUpPrompt={(prompt) => handleSend(prompt)}
                        />
                      )}

                      {!isUser && msg.newsSummary && (
                        <ChatNewsSummaryCard
                          summary={msg.newsSummary}
                          onRefresh={() =>
                            handleFetchActiveStockNewsSummary(
                              `Refresh latest 3-point news summary for ${msg.newsSummary!.companyName}`,
                              false,
                              true
                            )
                          }
                          onOpenNewsPage={onNavigate ? () => handleNavigatePage('news') : undefined}
                          onFollowUpPrompt={(prompt) => handleSend(prompt)}
                        />
                      )}

                      {!isUser && msg.redirectPages && msg.redirectPages.length > 0 && onNavigate && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-1.5">
                          <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            <Compass className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                            <span>
                              {msg.isDirectory
                                ? `All ${msg.redirectPages.length} Pages`
                                : 'Related PredictX Pages'}
                            </span>
                          </div>
                          <div
                            className={
                              msg.isDirectory
                                ? 'grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-[220px] overflow-y-auto custom-scrollbar pr-0.5'
                                : 'flex flex-wrap gap-1.5'
                            }
                          >
                            {msg.redirectPages.map((pg) => (
                              <button
                                key={pg.id}
                                type="button"
                                onClick={() => handleNavigatePage(pg.id)}
                                className="inline-flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-cyan-500 hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer"
                                title={pg.description}
                              >
                                <span className="truncate">{pg.shortLabel}</span>
                                <ArrowUpRight className="w-3 h-3 shrink-0" />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-1 text-[10px] opacity-65">
                        <span>{msg.timestamp}</span>
                        {!isUser && !msg.isStreaming && (
                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleSpeak(
                                  msg.id,
                                  msg.companyProfile
                                    ? `${msg.companyProfile.companyName}. ${msg.companyProfile.whatTheyMake} ${msg.companyProfile.businessModelSummary}`
                                    : msg.newsSummary
                                    ? summarizeNewsForHistory(msg.newsSummary)
                                    : msg.text
                                )
                              }
                              className="hover:text-cyan-500 transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              {isThisSpeaking ? (
                                <VolumeX className="w-3.5 h-3.5 text-rose-500" />
                              ) : (
                                <Volume2 className="w-3.5 h-3.5" />
                              )}
                              <span>{isThisSpeaking ? 'Stop' : 'Listen'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                handleCopy(
                                  msg.id,
                                  msg.companyProfile
                                    ? summarizeProfileForHistory(msg.companyProfile)
                                    : msg.newsSummary
                                    ? summarizeNewsForHistory(msg.newsSummary)
                                    : msg.text
                                )
                              }
                              className="hover:text-cyan-500 transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              {copiedId === msg.id ? (
                                <Check className="w-3 h-3 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {isUser && (
                      <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                        <User className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                );
              })}

              {isTyping && !messages.some((m) => m.isStreaming) && (
                <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-xs pl-2">
                  <Bot className="w-4 h-4 text-cyan-500" />
                  <span>{typingHint}</span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/80 rounded-b-2xl">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend();
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={startListening}
                  className={`p-2.5 rounded-xl transition-colors cursor-pointer shrink-0 ${
                    isListening
                      ? 'bg-rose-600 text-white'
                      : 'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-cyan-600 dark:text-cyan-400 border border-slate-200 dark:border-slate-700'
                  }`}
                  title={isListening ? 'Stop listening' : 'Speak your question'}
                >
                  {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>

                <input
                  type="text"
                  value={inputVal}
                  onChange={(e) => setInputVal(e.target.value)}
                  placeholder="Ask anything about any company: 'What does Tata Elxsi make?', 'Explain Reliance business model & competitors', or follow-up questions..."
                  className="flex-1 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-4 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                />

                {isTyping ? (
                  <button
                    type="button"
                    onClick={handleStopGeneration}
                    className="px-3.5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                    title="Stop generating"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!inputVal.trim()}
                    className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold transition-colors disabled:opacity-40 cursor-pointer shrink-0"
                    title="Send question"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                )}
              </form>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default AskPredictXPage;
