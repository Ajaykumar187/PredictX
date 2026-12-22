import { getSavedLanguage, type LanguageCode } from './languages';

const DEVANAGARI_RE = /[\u0900-\u097F]/g;
const LATIN_RE = /[A-Za-z]/g;

const speechHindiCache = new Map<string, string>();

export function cleanTextForSpeech(raw: string, lang: LanguageCode = 'en'): string {
  let text = raw
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/#{1,6}\s+/g, '')
    .replace(/`{1,3}(.*?)`{1,3}/g, '$1')
    .replace(/\[([^\]]+)\]/g, '$1, ')
    .replace(/[🚀🎯🛑📊📈📉🛡️🔮📅⚠️💡🌟🧘✨•]/g, ' ')
    .replace(/[“”"]/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ');

  if (lang === 'hi') {
    text = text
      .replace(/₹\s*([0-9][0-9,.]*)/g, '$1 रुपये')
      .replace(/₹/g, 'रुपये ')
      .replace(/\$\s*([0-9][0-9,.]*)/g, '$1 डॉलर')
      .replace(/\$/g, 'डॉलर ')
      .replace(/([+-]?[0-9][0-9,.]*)\s*%/g, '$1 प्रतिशत')
      .replace(/%/g, ' प्रतिशत ')
      .replace(/\+([0-9])/g, 'प्लस $1')
      .replace(/([(\s])-([0-9])/g, '$1माइनस $2')
      .replace(/\bCMP\b/g, 'वर्तमान भाव')
      .replace(/\bRSI\s*\(14\)/gi, 'आर एस आई 14')
      .replace(/\bRSI\b/g, 'आर एस आई')
      .replace(/\bMACD\b/g, 'एम ए सी डी')
      .replace(/\bSMA\s?20\b/gi, '20 दिन का मूविंग एवरेज')
      .replace(/\bSMA\s?50\b/gi, '50 दिन का मूविंग एवरेज')
      .replace(/\bSMA\s?200\b/gi, '200 दिन का मूविंग एवरेज')
      .replace(/\bEMA\s?20\b/gi, '20 दिन का ई एम ए')
      .replace(/\b52W\b/gi, '52 सप्ताह')
      .replace(/\bS1\b/g, 'सपोर्ट 1')
      .replace(/\bS2\b/g, 'सपोर्ट 2')
      .replace(/\bS3\b/g, 'सपोर्ट 3')
      .replace(/\bR1\b/g, 'रेजिस्टेंस 1')
      .replace(/\bR2\b/g, 'रेजिस्टेंस 2')
      .replace(/\bR3\b/g, 'रेजिस्टेंस 3')
      .replace(/\bCAGR\b/g, 'वार्षिक वृद्धि दर')
      .replace(/\s*[·|—–]\s*/g, ', ')
      .replace(/\n+/g, '। ');
  } else {
    text = text
      .replace(/₹\s*([0-9][0-9,.]*)/g, '$1 rupees')
      .replace(/₹/g, 'rupees ')
      .replace(/\$\s*([0-9][0-9,.]*)/g, '$1 dollars')
      .replace(/\$/g, 'dollars ')
      .replace(/([+-]?[0-9][0-9,.]*)\s*%/g, '$1 percent')
      .replace(/%/g, ' percent ')
      .replace(/\+([0-9])/g, 'plus $1')
      .replace(/([(\s])-([0-9])/g, '$1minus $2')
      .replace(/\bCMP\b/g, 'current market price')
      .replace(/\bRSI\s*\(14\)/gi, 'RSI 14')
      .replace(/\bSMA\s?20\b/gi, '20-day moving average')
      .replace(/\bSMA\s?50\b/gi, '50-day moving average')
      .replace(/\bSMA\s?200\b/gi, '200-day moving average')
      .replace(/\bEMA\s?20\b/gi, '20-day EMA')
      .replace(/\b52W\b/gi, '52-week')
      .replace(/\bP\/E\b/g, 'P E ratio')
      .replace(/\bS1\b/g, 'Support 1')
      .replace(/\bS2\b/g, 'Support 2')
      .replace(/\bS3\b/g, 'Support 3')
      .replace(/\bR1\b/g, 'Resistance 1')
      .replace(/\bR2\b/g, 'Resistance 2')
      .replace(/\bR3\b/g, 'Resistance 3')
      .replace(/\bCAGR\b/g, 'annualized return')
      .replace(/\s*[·|—–]\s*/g, ', ')
      .replace(/\n+/g, '. ');
  }

  return text
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s*\.\s*\.+/g, '. ')
    .replace(/\s*।\s*।+/g, '। ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window
  );
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
}

let activeSessionId = 0;
let currentUtterance: SpeechSynthesisUtterance | null = null;
let pauseTimer: ReturnType<typeof setTimeout> | null = null;

export function stopSpeaking(): void {
  activeSessionId += 1;
  if (pauseTimer) {
    clearTimeout(pauseTimer);
    pauseTimer = null;
  }
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
      currentUtterance = null;
    } catch (e) {
      console.warn('[VoiceAI] Speech synthesis cancel error:', e);
    }
  }
}

function waitForVoices(timeoutMs = 450): Promise<SpeechSynthesisVoice[]> {
  if (!isSpeechSynthesisSupported()) return Promise.resolve([]);
  const existing = window.speechSynthesis.getVoices();
  if (existing && existing.length > 0) return Promise.resolve(existing);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener?.('voiceschanged', onVoicesChanged);
      resolve(window.speechSynthesis.getVoices() || []);
    };
    const onVoicesChanged = () => finish();
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoicesChanged);
    setTimeout(finish, timeoutMs);
  });
}

function scoreVoice(voice: SpeechSynthesisVoice, targetLang: LanguageCode): number {
  const name = voice.name.toLowerCase();
  const lang = (voice.lang || '').toLowerCase();
  let score = 0;

  if (targetLang === 'hi') {
    if (lang === 'hi-in') score += 120;
    else if (lang.startsWith('hi')) score += 100;
    else if (lang === 'en-in') score += 20;
    else return -100;

    if (name.includes('google हिन्दी') || name.includes('google hindi')) score += 55;
    if (name.includes('swara') || name.includes('madhur')) score += 52;
    if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 35;
    if (name.includes('lekha') || name.includes('heera') || name.includes('kalpana')) score += 28;
    if (name.includes('google')) score += 22;
    if (name.includes('microsoft')) score += 16;
  } else {
    if (lang === 'en-in') score += 95;
    else if (lang === 'en-gb') score += 85;
    else if (lang === 'en-us') score += 82;
    else if (lang.startsWith('en')) score += 65;
    else return -100;

    if (name.includes('neerja') || name.includes('prabhat')) score += 55;
    if (name.includes('aria') || name.includes('jenny') || name.includes('guy') || name.includes('sonia')) score += 45;
    if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 38;
    if (name.includes('google')) score += 32;
    if (name.includes('samantha') || name.includes('rishi') || name.includes('veena') || name.includes('karen') || name.includes('daniel')) score += 30;
    if (name.includes('india')) score += 15;
  }

  if (name.includes('espeak') || name.includes('compact') || name.includes('festival')) {
    score -= 60;
  }
  if (!voice.localService && !name.includes('espeak')) {
    score += 8;
  }

  return score;
}

function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  targetLang: LanguageCode
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -50;

  for (const voice of voices) {
    const s = scoreVoice(voice, targetLang);
    if (s > bestScore) {
      bestScore = s;
      best = voice;
    }
  }
  return best;
}

function splitSpeechChunks(text: string, maxLen = 190): string[] {
  const sentences = text
    .split(/(?<=[.?!।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxLen) {
      chunks.push(sentence);
      continue;
    }
    const parts = sentence.split(/(?<=,)\s+/);
    let current = '';
    for (const part of parts) {
      if ((current + ' ' + part).trim().length <= maxLen) {
        current = (current + ' ' + part).trim();
      } else {
        if (current) chunks.push(current);
        if (part.length <= maxLen) {
          current = part;
        } else {
          const words = part.split(/\s+/);
          let buf = '';
          for (const w of words) {
            if ((buf + ' ' + w).trim().length <= maxLen) {
              buf = (buf + ' ' + w).trim();
            } else {
              if (buf) chunks.push(buf);
              buf = w;
            }
          }
          current = buf;
        }
      }
    }
    if (current) chunks.push(current);
  }

  return chunks.slice(0, 12);
}

function isPredominantlyHindi(text: string): boolean {
  const hiMatches = text.match(DEVANAGARI_RE)?.length || 0;
  const enMatches = text.match(LATIN_RE)?.length || 0;
  return hiMatches >= 10 && hiMatches >= enMatches * 0.4;
}

async function translateTextForHindiSpeech(cleanEnglish: string): Promise<string> {
  if (!cleanEnglish || isPredominantlyHindi(cleanEnglish)) {
    return cleanEnglish;
  }

  const cached = speechHindiCache.get(cleanEnglish);
  if (cached) return cached;

  const chunks = splitSpeechChunks(cleanEnglish, 240).slice(0, 8);
  const strings: Record<string, string> = {};
  chunks.forEach((c, i) => {
    strings[`c_${i}`] = c;
  });

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    const res = await fetch('/api/translate/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetLanguage: 'hi', strings }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.ok && data?.translations) {
        const joined = chunks
          .map((orig, i) => {
            const tr = String(data.translations[`c_${i}`] || '').trim();
            return tr || orig;
          })
          .join('। ');
        if (joined.trim()) {
          if (speechHindiCache.size > 60) {
            const firstKey = speechHindiCache.keys().next().value;
            if (firstKey) speechHindiCache.delete(firstKey);
          }
          speechHindiCache.set(cleanEnglish, joined);
          return joined;
        }
      }
    }
  } catch {
  }

  return cleanEnglish;
}

export function getRecognitionLang(lang?: LanguageCode): 'en-IN' | 'hi-IN' {
  const active = lang || getSavedLanguage();
  return active === 'hi' ? 'hi-IN' : 'en-IN';
}

export function speakText(
  text: string,
  onStart?: () => void,
  onEnd?: () => void,
  onError?: (err: any) => void,
  lang?: LanguageCode
): boolean {
  if (!isSpeechSynthesisSupported()) {
    return false;
  }

  const targetLang: LanguageCode = lang || getSavedLanguage();

  try {
    stopSpeaking();
    const sessionId = activeSessionId;

    const initialClean = cleanTextForSpeech(text, targetLang);
    if (!initialClean) return false;

    void (async () => {
      try {
        const [voices, finalSpeechText] = await Promise.all([
          waitForVoices(450),
          targetLang === 'hi'
            ? translateTextForHindiSpeech(cleanTextForSpeech(text, 'en')).then((hiText) =>
                cleanTextForSpeech(hiText, 'hi')
              )
            : Promise.resolve(initialClean),
        ]);

        if (sessionId !== activeSessionId) return;

        const chunks = splitSpeechChunks(finalSpeechText || initialClean, 190);
        if (chunks.length === 0) {
          onEnd?.();
          return;
        }

        const chosenVoice = pickBestVoice(voices, targetLang);
        const fallbackLang = targetLang === 'hi' ? 'hi-IN' : 'en-IN';
        let started = false;

        const speakChunkAt = (index: number) => {
          if (sessionId !== activeSessionId) return;
          if (index >= chunks.length) {
            currentUtterance = null;
            onEnd?.();
            return;
          }

          const utterance = new SpeechSynthesisUtterance(chunks[index]);
          currentUtterance = utterance;

          if (chosenVoice) {
            utterance.voice = chosenVoice;
            utterance.lang = chosenVoice.lang || fallbackLang;
          } else {
            utterance.lang = fallbackLang;
          }

          utterance.rate = targetLang === 'hi' ? 0.96 : 0.98;
          utterance.pitch = 1.0;
          utterance.volume = 1.0;

          utterance.onstart = () => {
            if (sessionId !== activeSessionId) return;
            if (!started) {
              started = true;
              onStart?.();
            }
          };

          utterance.onend = () => {
            if (sessionId !== activeSessionId) return;
            currentUtterance = null;
            if (index + 1 < chunks.length) {
              pauseTimer = setTimeout(() => {
                pauseTimer = null;
                speakChunkAt(index + 1);
              }, 90);
            } else {
              onEnd?.();
            }
          };

          utterance.onerror = (e: SpeechSynthesisErrorEvent) => {
            if (sessionId !== activeSessionId) return;
            currentUtterance = null;
            if (e?.error === 'canceled' || e?.error === 'interrupted') {
              onEnd?.();
              return;
            }
            onError?.(e);
          };

          window.speechSynthesis.speak(utterance);
        };

        speakChunkAt(0);
      } catch (err) {
        if (sessionId === activeSessionId) {
          onError?.(err);
        }
      }
    })();

    return true;
  } catch (e) {
    console.warn('[VoiceAI] speakText failed:', e);
    onError?.(e);
    return false;
  }
}

export function createSpeechRecognizer(
  onTranscript: (transcript: string, isFinal: boolean) => void,
  onError: (err: any) => void,
  onEnd: () => void,
  lang?: string
): { start: () => void; stop: () => void } | null {
  if (!isSpeechRecognitionSupported()) return null;

  try {
    const SpeechRecognitionClass =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognizer = new SpeechRecognitionClass();

    recognizer.continuous = false;
    recognizer.interimResults = true;
    recognizer.maxAlternatives = 1;
    recognizer.lang = lang || getRecognitionLang();

    recognizer.onresult = (event: any) => {
      let finalTranscript = '';
      let interimTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        } else {
          interimTranscript += event.results[i][0].transcript;
        }
      }

      const activeText = finalTranscript || interimTranscript;
      if (activeText) {
        onTranscript(activeText, !!finalTranscript);
      }
    };

    recognizer.onerror = (event: any) => {
      console.warn('[VoiceAI] Speech recognition error:', event.error);
      onError(event.error);
    };

    recognizer.onend = () => {
      onEnd();
    };

    return {
      start: () => {
        try {
          recognizer.start();
        } catch (e) {
          console.warn('[VoiceAI] Recognizer start failed (may already be running):', e);
        }
      },
      stop: () => {
        try {
          recognizer.stop();
        } catch {
        }
      },
    };
  } catch (e) {
    console.warn('[VoiceAI] Failed to create speech recognizer:', e);
    return null;
  }
}

export function describeSpeechError(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. Please click the mic icon in your browser address bar, select "Allow", and try again.';
    case 'no-speech':
      return 'No speech was detected. Please tap the mic and speak clearly.';
    case 'audio-capture':
      return 'No microphone was found. Please make sure a microphone is connected.';
    case 'network':
      return 'Could not reach the speech service. Please check your internet connection.';
    case 'language-not-supported':
      return 'This language is not supported in your browser. Please switch the voice language and try again.';
    case 'aborted':
      return '';
    default:
      return 'Voice recognition encountered an error. Please try again or type your question below.';
  }
}
