import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import {
  AppUpdate,
  AppUpdateAvailability,
  FlexibleUpdateInstallStatus,
} from "@capawesome/capacitor-app-update";
import { pendingChangelog, markVersionSeen, type ChangelogEntry } from "../utils/changelog";

const appVersion = __APP_VERSION__;

// „Później” chowa propozycję danej wersji na 2 dni.
const SNOOZE_KEY = "cm_update_snooze";
const SNOOZE_MS = 2 * 24 * 3600 * 1000;

function snoozed(code: string | undefined): boolean {
  try {
    const s = JSON.parse(localStorage.getItem(SNOOZE_KEY) || "null") as { code?: string; until?: number } | null;
    return !!s && s.code === code && (s.until ?? 0) > Date.now();
  } catch { return false; }
}
function snooze(code: string | undefined) {
  try { localStorage.setItem(SNOOZE_KEY, JSON.stringify({ code, until: Date.now() + SNOOZE_MS })); } catch { /* bez pamięci */ }
}

type Offer = { state: "available"; version?: string; code?: string; flexible: boolean }
  | { state: "downloading"; percent: number | null }
  | { state: "ready" };

const btn = "linear-gradient(135deg, #a855f7, #7c3aed)";

/**
 * Aktualizacje z Google Play (In-App Updates) + okienko „Co nowego” po aktualizacji.
 * Sprawdza Play przy starcie i przy powrocie do aplikacji; działa tylko w instalacji ze Sklepu Play.
 */
export default function UpdatePrompt() {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [news, setNews] = useState<ChangelogEntry[]>([]);

  // Co nowego — raz po zmianie wersji.
  useEffect(() => { setNews(pendingChangelog(appVersion)); }, []);

  useEffect(() => {
    if (Capacitor.getPlatform() !== "android") return;
    let alive = true;

    const check = async () => {
      try {
        const info = await AppUpdate.getAppUpdateInfo();
        if (!alive) return;
        if (info.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED) {
          setOffer({ state: "ready" });
          return;
        }
        if (info.updateAvailability === AppUpdateAvailability.UPDATE_AVAILABLE && !snoozed(info.availableVersionCode)) {
          setOffer((cur) => cur ?? {
            state: "available",
            version: info.availableVersionName,
            code: info.availableVersionCode,
            flexible: info.flexibleUpdateAllowed !== false,
          });
        }
      } catch { /* aplikacja spoza Sklepu Play albo brak sieci — po cichu */ }
    };

    const progress = AppUpdate.addListener("onFlexibleUpdateStateChange", (s) => {
      if (s.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED) setOffer({ state: "ready" });
      else if (s.installStatus === FlexibleUpdateInstallStatus.DOWNLOADING) {
        const pct = s.totalBytesToDownload ? Math.round(((s.bytesDownloaded ?? 0) / s.totalBytesToDownload) * 100) : null;
        setOffer({ state: "downloading", percent: pct });
      } else if (s.installStatus === FlexibleUpdateInstallStatus.FAILED || s.installStatus === FlexibleUpdateInstallStatus.CANCELED) {
        setOffer(null);
      }
    });
    const resume = CapApp.addListener("resume", () => void check());
    const timer = setTimeout(() => void check(), 2500); // po starcie, żeby nie spowalniać otwarcia

    return () => {
      alive = false;
      clearTimeout(timer);
      void progress.then((h) => h.remove());
      void resume.then((h) => h.remove());
    };
  }, []);

  const startUpdate = async () => {
    if (offer?.state !== "available") return;
    try {
      if (offer.flexible) {
        setOffer({ state: "downloading", percent: null });
        await AppUpdate.startFlexibleUpdate();
      } else {
        setOffer(null);
        await AppUpdate.performImmediateUpdate();
      }
    } catch {
      setOffer(null);
      try { await AppUpdate.openAppStore(); } catch { /* brak Sklepu Play */ }
    }
  };

  const closeNews = () => {
    markVersionSeen(appVersion);
    setNews([]);
  };

  // Systemowy „wstecz” zamyka okienko (słuchacz tylko na czas jego otwarcia)
  const newsOpen = news.length > 0;
  useEffect(() => {
    if (!newsOpen || !Capacitor.isNativePlatform()) return;
    const h = CapApp.addListener("backButton", () => closeNews());
    return () => { void h.then((x) => x.remove()); };
  }, [newsOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {offer && (
        <div className="fixed left-3 right-3 bottom-[calc(1rem+var(--sa-bottom))] z-[56] max-w-lg mx-auto">
          <div className="flex items-center gap-3 rounded-2xl px-4 py-3 shadow-2xl text-white border border-white/15"
            style={{ background: "rgba(26,26,46,0.96)" }}>
            <div className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-lg" style={{ background: btn }}>
              {offer.state === "ready" ? "🔄" : "⬇️"}
            </div>
            <div className="flex-1 min-w-0 text-sm">
              {offer.state === "available" && (
                <>
                  <div className="font-semibold">Dostępna nowa wersja{offer.version ? ` ${offer.version}` : ""}</div>
                  <div className="text-white/60 text-xs">Zaktualizuj, żeby mieć nowe ciekawostki i poprawki</div>
                </>
              )}
              {offer.state === "downloading" && (
                <>
                  <div className="font-semibold">Pobieranie aktualizacji{offer.percent !== null ? ` — ${offer.percent}%` : "…"}</div>
                  <div className="text-white/60 text-xs">Możesz dalej korzystać z aplikacji</div>
                </>
              )}
              {offer.state === "ready" && (
                <>
                  <div className="font-semibold">Aktualizacja pobrana</div>
                  <div className="text-white/60 text-xs">Uruchom ponownie, żeby ją zainstalować</div>
                </>
              )}
            </div>
            {offer.state === "available" && (
              <>
                <button onClick={() => void startUpdate()} className="shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold" style={{ background: btn }}>
                  Aktualizuj
                </button>
                <button
                  onClick={() => { snooze(offer.code); setOffer(null); }}
                  className="shrink-0 w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-xs"
                  aria-label="Później"
                >
                  ✕
                </button>
              </>
            )}
            {offer.state === "ready" && (
              <button onClick={() => void AppUpdate.completeFlexibleUpdate()} className="shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold" style={{ background: btn }}>
                Uruchom ponownie
              </button>
            )}
          </div>
        </div>
      )}

      {newsOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4 pb-[calc(1rem+var(--sa-bottom))] bg-black/60 backdrop-blur-sm"
          onClick={closeNews}
          role="dialog"
          aria-modal="true"
          aria-labelledby="cm-news-title"
        >
          <div
            className="w-full max-w-md rounded-3xl p-6 shadow-2xl max-h-[80dvh] overflow-y-auto text-white border border-white/15"
            style={{ background: "linear-gradient(160deg, #1a1a2e 0%, #16213e 45%, #2a1b4a 100%)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-2xl" style={{ background: btn }}>✨</div>
              <div>
                <h2 id="cm-news-title" className="text-lg font-bold">Co nowego w CiekawostkoManii</h2>
                <p className="text-xs text-white/50">Wersja {appVersion}</p>
              </div>
            </div>
            {news.map((e) => (
              <div key={e.version} className="mb-4 last:mb-2">
                {news.length > 1 && (
                  <div className="text-xs font-semibold uppercase tracking-wide text-purple-300 mb-1.5">Wersja {e.version}</div>
                )}
                <ul className="space-y-1.5">
                  {e.items.map((it) => (
                    <li key={it} className="flex gap-2 text-sm text-white/85">
                      <span className="text-purple-300 mt-0.5">•</span>
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <button onClick={closeNews} className="mt-3 w-full rounded-2xl font-semibold py-3" style={{ background: btn }}>
              Super, dzięki!
            </button>
          </div>
        </div>
      )}
    </>
  );
}
