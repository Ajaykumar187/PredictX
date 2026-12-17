import React, { useEffect, useRef, useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X, RefreshCw } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstalled, canPromptInstall, isIOS, promptInstall } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    const res = await promptInstall();
    if (res === 'ios-guide' || res === 'unavailable') {
      setShowGuideModal(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={
          canPromptInstall
            ? 'Install PredictX app to your device'
            : isIOS
              ? 'Add PredictX to Home Screen'
              : 'Install PredictX App (PWA)'
        }
        className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 h-8 rounded-lg border border-blue-200 dark:border-blue-800/80 bg-blue-50/80 dark:bg-blue-950/40 hover:bg-blue-100/80 dark:hover:bg-blue-950/70 text-blue-700 dark:text-blue-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden md:inline">
          Install<span className="hidden 2xl:inline"> App</span>
        </span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-sm shadow-2xl p-5 space-y-4 text-slate-900 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-600 dark:text-blue-400">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Add PredictX to Home Screen
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Fast launch &amp; offline shell support
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 list-decimal pl-4">
                <li>
                  Tap the <Share className="w-3.5 h-3.5 inline text-blue-500 mx-0.5" />{' '}
                  <b>Share</b> button in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <b>Add to Home Screen</b>.
                </li>
                <li>
                  Tap <b>Add</b> in the top-right corner to install PredictX.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-xs text-slate-600 dark:text-slate-300 list-decimal pl-4">
                <li>
                  Open your browser menu (three dots or install icon in the address bar).
                </li>
                <li>
                  Select <b>Install PredictX</b> or <b>Add to Home Screen</b>.
                </li>
                <li>
                  If inside an embedded preview frame, open the direct app URL in a browser tab first.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineAndUpdateBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [needRefresh, setNeedRefresh] = useState(false);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    if (import.meta.env.DEV) {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations?.().then((regs) => {
          for (const reg of regs) {
            void reg.unregister();
          }
        }).catch(() => {});
      }
      return;
    }

    const updateSW = registerSW({
      onNeedRefresh() {
        setNeedRefresh(true);
      },
    });
    updateSwRef.current = updateSW;
  }, []);

  if (isOnline && !needRefresh) return null;

  return (
    <div className="space-y-2">
      {!isOnline && (
        <div
          role="status"
          className="w-full px-4 py-2 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center justify-center gap-2"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>
            You are offline — PredictX shell &amp; cached data remain available; live quotes will sync when reconnected.
          </span>
        </div>
      )}

      {needRefresh && (
        <div className="w-full px-4 py-2 bg-blue-50 dark:bg-blue-950/60 border-b border-blue-200 dark:border-blue-800/70 text-blue-800 dark:text-blue-200 text-xs font-semibold flex items-center justify-center gap-3">
          <span>A newer version of PredictX is ready.</span>
          <button
            type="button"
            onClick={() => updateSwRef.current?.(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 text-white font-bold text-[11px] cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Reload</span>
          </button>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Dismiss update banner"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
