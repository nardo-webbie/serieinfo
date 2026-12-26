import { useEffect, useRef, useState } from "react";
import { cloudGet, cloudPut, usePinGuard, isFullyWatched, watchedSeasonCount } from "./App.jsx";
import "./Tv.css";

// Tv-weergave: kijken en afvinken met de pijltjes en OK van de afstandsbediening.
// Elke wijziging wordt op een verse kopie uit de cloud toegepast, zodat de tv
// nooit oude gegevens terugschrijft.

const CACHE_KEY = "serieinfo-tv-cache";
const readCache = () => {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || null; } catch { return null; }
};
const writeCache = (d) => {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch { /* vol of geblokkeerd */ }
};

const byTitle = (a, b) => (a.title || "").localeCompare(b.title || "", "nl");
const started = (i) => !isFullyWatched(i) && (watchedSeasonCount(i) > 0 || !!i.lastWatchedAt);

function groups(items, isSeries) {
  const done = items.filter(i => isSeries ? isFullyWatched(i) : i.watched).sort(byTitle);
  const open = items.filter(i => !done.includes(i));
  const next = isSeries
    ? open.filter(started).sort((a, b) => (b.lastWatchedAt || "").localeCompare(a.lastWatchedAt || ""))
    : [];
  return [
    ["Verder kijken", next],
    ["Nog te zien", open.filter(i => !next.includes(i)).sort(byTitle)],
    ["Gezien", done],
  ].filter(([, list]) => list.length);
}

// Verplaats de focus naar het dichtstbijzijnde element in de richting van de pijl
function moveFocus(key) {
  const scope = document.querySelector(".pin-overlay") || document.querySelector(".tv-detail")
    || document.querySelector(".tv");
  if (!scope) return;
  const all = [...scope.querySelectorAll("button:not(:disabled), input")];
  const cur = document.activeElement;
  if (!all.includes(cur)) { all[0]?.focus(); return; }
  const a = cur.getBoundingClientRect();
  const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[key];
  let best = null, bestScore = Infinity;
  for (const el of all) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const dx = (b.left + b.width / 2) - (a.left + a.width / 2);
    const dy = (b.top + b.height / 2) - (a.top + a.height / 2);
    const along = dx * dir[0] + dy * dir[1];
    const across = Math.abs(dx * dir[1]) + Math.abs(dy * dir[0]);
    if (along <= 2) continue;
    // links/rechts alleen binnen dezelfde hoogte
    if (dir[0] && (b.bottom <= a.top || b.top >= a.bottom)) continue;
    const score = along + across * 3;
    if (score < bestScore) { best = el; bestScore = score; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: "nearest" }); }
}

function openService(item) {
  if (window.AndroidTV) window.AndroidTV.openService(item.streaming_service || "");
  else if (item.streaming_url) window.open(item.streaming_url, "_blank", "noopener");
}

export default function TvApp() {
  const [data, setData] = useState(readCache);
  const [tab, setTab] = useState("series");
  const [focusId, setFocusId] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lastRow = useRef(null);
  const { guard, PinGate } = usePinGuard();

  async function load() {
    try {
      const d = await cloudGet();
      const next = { library: d.library || [], films: d.films || [], version: d.version || 0 };
      setData(next); writeCache(next); setError("");
    } catch {
      setError("Cloud niet bereikbaar. Controleer de internetverbinding van de tv.");
    }
  }

  useEffect(() => {
    load();
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key.startsWith("Arrow")) { e.preventDefault(); moveFocus(e.key); }
      if (e.key === "Escape" || e.key === "Backspace") {
        if (e.target.tagName !== "INPUT" && window.tvBack()) e.preventDefault();
      }
    };
    // Ook aangeroepen door de terugknop in de Android-app
    window.tvBack = () => {
      const pin = document.querySelector(".pin-overlay");
      if (pin) { pin.click(); return true; }
      if (document.querySelector(".tv-detail")) { setOpenId(null); return true; }
      return false;
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); delete window.tvBack; };
  }, []);

  const isSeries = tab === "series";
  const items = data ? (isSeries ? data.library : data.films) : [];
  const sections = groups(items, isSeries);
  const first = sections[0]?.[1][0];
  const shown = items.find(i => i.id === (openId ?? focusId)) || first;
  const open = items.find(i => i.id === openId);
  const loaded = !!data;

  // Focus op de eerste rij bij openen, en terug op de rij na sluiten
  useEffect(() => {
    if (openId !== null) document.querySelector(".tv-detail button")?.focus();
    else (document.querySelector('[data-id="' + lastRow.current + '"]')
      || document.querySelector(".tv-row"))?.focus();
  }, [openId, loaded]);

  async function change(id, update) {
    const key = isSeries ? "library" : "films";
    setBusy(true); setError("");
    try {
      const d = await cloudGet();
      const list = (d[key] || []).map(i => i.id === id ? update(i) : i);
      if (!list.length) throw new Error("leeg");
      await cloudPut({ [key]: list, version: d.version || 0 });
      const next = { library: d.library || [], films: d.films || [], version: d.version || 0, [key]: list };
      setData(next); writeCache(next);
    } catch {
      setError("Niet opgeslagen. Probeer het nog een keer.");
    } finally {
      setBusy(false);
    }
  }

  const now = () => new Date().toISOString();
  const toggleSeason = (n) => guard(() => change(open.id, i => {
    const cur = i.watched_seasons || [];
    const has = cur.includes(n);
    return { ...i, watched_seasons: has ? cur.filter(s => s !== n) : [...cur, n].sort((a, b) => a - b),
      lastWatchedAt: has ? i.lastWatchedAt : now() };
  }));
  const toggleAll = () => {
    const target = isSeries ? !isFullyWatched(open) : !open.watched;
    guard(() => change(open.id, i => {
      if (!isSeries) return { ...i, watched: target };
      if (i.season_count > 1) return { ...i, lastWatchedAt: now(),
        watched_seasons: target ? Array.from({ length: i.season_count }, (_, x) => x + 1) : [] };
      return { ...i, watched: target, lastWatchedAt: now() };
    }));
  };

  const progress = (i) => {
    if (isSeries && i.season_count > 1) return watchedSeasonCount(i) + " / " + i.season_count;
    return (isSeries ? isFullyWatched(i) : i.watched) ? "Gezien" : "";
  };

  return (
    <div className="tv">
      <aside className="tv-info">
        <div className="tv-logo">SerieInfo</div>
        {shown && <>
          {shown.poster_url && <img className="tv-poster" src={shown.poster_url} alt="" />}
          <h1>{shown.title}</h1>
          <p className="tv-meta">
            {[shown.year, shown.season_count > 1 && shown.season_count + " seizoenen",
              shown.streaming_service].filter(Boolean).join(", ")}
          </p>
          <p className="tv-desc">{shown.description}</p>
        </>}
      </aside>

      <main className="tv-main">
        <div className="tv-tabs">
          {[["series", "Series"], ["films", "Films"]].map(([k, label]) => (
            <button key={k} className={tab === k ? "on" : ""}
              onClick={() => { setTab(k); setFocusId(null); }}>{label}</button>
          ))}
          <button onClick={load}>Vernieuwen</button>
        </div>
        {error && <p className="tv-error" role="alert">{error}</p>}
        <div className="tv-list">
          {!data && !error && <p>Bibliotheek ophalen...</p>}
          {sections.map(([title, list]) => (
            <section key={title}>
              <h2>{title}</h2>
              {list.map(i => (
                <button key={i.id} data-id={i.id} className="tv-row"
                  onFocus={() => setFocusId(i.id)}
                  onClick={() => { lastRow.current = i.id; setOpenId(i.id); }}>
                  <span className="tv-title">{i.title}</span>
                  <span className="tv-svc">{i.streaming_service}</span>
                  <span className="tv-count">{progress(i)}</span>
                </button>
              ))}
            </section>
          ))}
        </div>

        {open && (
          <div className="tv-detail">
            {open.streaming_service && (
              <button className="tv-action primary" onClick={() => openService(open)}>
                Bekijk op {open.streaming_service}
              </button>
            )}
            {isSeries && open.season_count > 1 && <>
              <h2>Seizoenen</h2>
              <div className="tv-seasons">
                {Array.from({ length: open.season_count }, (_, x) => x + 1).map(n => {
                  const seen = (open.watched_seasons || []).includes(n);
                  return <button key={n} className={seen ? "seen" : ""} aria-pressed={seen}
                    aria-disabled={busy} onClick={() => !busy && toggleSeason(n)}>{n}</button>;
                })}
              </div>
            </>}
            <button className="tv-action" aria-disabled={busy} onClick={() => !busy && toggleAll()}>
              {(isSeries ? isFullyWatched(open) : open.watched) ? "Markeer als niet gezien" : "Markeer als gezien"}
            </button>
            <button className="tv-action" onClick={() => setOpenId(null)}>Terug</button>
            {error && <p className="tv-error">{error}</p>}
          </div>
        )}
      </main>
      <PinGate />
    </div>
  );
}
