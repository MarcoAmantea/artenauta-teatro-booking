import { programmeCategory } from '../lib/programme.mjs';
import {hasReductions, minimumPrice} from '../lib/tariffs';
import { isSpecial } from '../lib/programme.mjs';
import { publicUrl } from '../lib/brand.mjs';
import { Link, useSearchParams, useLocation } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  MapPin,
  Search,
  Ticket,
} from "lucide-react";
import { watchRows } from "../lib/backend";
import {
  showTime as time,
  titleKey,
  programmeGroups,
} from "../lib/programme.mjs";
import Seo from "../components/Seo";
import ShowDetails from "../components/ShowDetails";
const date = (v) =>
  new Date(time(v)).toLocaleDateString("it-IT", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Rome",
  });
const hour = (v) =>
  new Date(time(v)).toLocaleTimeString("it-IT", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Rome",
  });
const price = (v) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(
    (v ?? 1200) / 100,
  );
const route = (s) => `/prenota?show=${encodeURIComponent(s.id)}`;
const groupAnchor = (s) =>
  `spettacolo-${encodeURIComponent(titleKey(s) || s.id)}`;
function whatsapp(s) {
  let p = String(
    s.whatsappNumber ||
      s.telefonoWhatsapp ||
      s.whatsapp ||
      s.phone ||
      s.telefono ||
      "",
  ).replace(/\D/g, "");
  if (!p) return "";
  if (!p.startsWith("39")) p = `39${p}`;
  return `https://wa.me/${p}?text=${encodeURIComponent(`Ciao, vorrei prenotare per ${s.titolo} il ${date(s.data)} alle ${hour(s.data)} con pagamento al botteghino.`)}`;
}
function Poster(props) {
  return <PosterImage key={props.src || 'missing'} {...props} />;
}
function PosterImage({ src, title, hero = false }) {
  const [status, setStatus] = useState(src ? 'loading' : 'error');
  const imageRef = useRef(null);
  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete) setStatus(image.naturalWidth ? 'ready' : 'error');
  }, []);
  if (status === 'error' && hero) return <div className="sa-hero-brand-background" aria-hidden="true"><img src="/logo-compagnia.png" alt="" /><span>ARTENAUTA TEATRO</span></div>;
  if (status === 'error') return (
    <div className="sa-poster-fallback">
      <Ticket size={56} /><span>IL TEATRO<br />TI ASPETTA.</span>
    </div>
  );
  return <>
    {status === 'loading' && <div className="sa-image-loading sa-shimmer" role="status" aria-label={hero ? 'Caricamento immagine dello spettacolo' : 'Caricamento locandina di ' + title}><Ticket size={32} aria-hidden="true" /></div>}
    <img ref={imageRef} src={src} alt={hero ? '' : 'Locandina di ' + title}
      className={'sa-loading-image ' + (status === 'ready' ? 'is-ready' : '')}
      loading={hero ? 'eager' : 'lazy'} fetchPriority={hero ? 'high' : 'auto'} decoding="async"
      onLoad={() => setStatus('ready')} onError={() => setStatus('error')} />
  </>;
}
function HeroLoading() {
  return <section className="sa-hero sa-hero-loading" role="status" aria-label="Caricamento dello spettacolo più vicino">
    <div className="sa-hero-art sa-shimmer" aria-hidden="true" />
    <div className="sa-hero-content" aria-hidden="true">
      <p className="sa-eyebrow">SI ALZA IL SIPARIO</p>
      <div className="sa-skeleton-title sa-shimmer" />
      <div className="sa-skeleton-line sa-shimmer" />
      <div className="sa-skeleton-button sa-shimmer" />
    </div>
  </section>;
}
export default function HomePage() {
  const [shows, setShows] = useState([]),
    [availability, setAvailability] = useState({}),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(false),
    [query, setQuery] = useState("");
  const [details, setDetails] = useState(null);
  const [now, setNow] = useState(Date.now);
  const [scrollTarget, setScrollTarget] = useState(null);
  const [params, setParams] = useSearchParams();
  const searchRef = useRef(null);
  const location = useLocation();
  useEffect(() => {
    if (location.hash !== "#cartellone" || loading || params.get("repliche")) return;
    setQuery("");
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById("cartellone");
      target?.scrollIntoView({block:"start",behavior:"instant"});
      if (!params.get("cerca")) target?.focus({preventScroll:true});
    });
    return () => cancelAnimationFrame(frame);
  }, [location.key, loading]);
  const category = ["programma", "prossimamente", "speciali"].includes(
    params.get("categoria"),
  )
    ? params.get("categoria")
    : "programma";
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let stopShows, stopAvailability, selection;
    function observeShows(ids) {
      const key = ids ? ids.join('/') : '*';
      if (selection === key) return;
      selection = key;
      stopShows?.();
      stopShows = watchRows('spettacoli', rows => {
        const active = rows.filter(s => s.attivo !== false && Number.isFinite(time(s.data)))
          .sort((a,b) => time(a.data) - time(b.data));
        setShows(active);
        setLoading(false);
        setError(false);
        if (!ids) {
          // Original availability stream during initial rollout or calendar overflow.
          stopAvailability?.();
          stopAvailability = watchRows('showAvailability', states => {
            setAvailability(Object.fromEntries(states.map(row => [row.id, row])));
          }, () => {}, {ids:active.filter(s => time(s.data) >= Date.now()).map(s => s.id)});
        }
      }, () => { setLoading(false); setError(true); }, {ids});
    }
    const fallback = () => observeShows();
    const stopCalendar = watchRows('sitePublic', rows => {
      let dates;
      try { dates = JSON.parse(rows[0]?.payload || 'null'); } catch { return fallback(); }
      if (!Array.isArray(dates)) return fallback();
      stopAvailability?.();
      stopAvailability = undefined;
      // Retain earlier replicas of current productions for shared posters and cast.
      const now = Date.now();
      const titles = new Set(dates.filter(s => time(s.data) >= now).map(titleKey));
      const related = dates.filter(s => titles.has(titleKey(s)));
      setAvailability(Object.fromEntries(related.map(s => [s.id,{onlineBookingClosed:s.limitReached}])));
      observeShows(related.map(s => s.id).sort());
    }, fallback, {id:'calendar'});
    return () => { stopCalendar(); stopShows?.(); stopAvailability?.(); };
  }, []);
  useEffect(() => {
    if (params.get("cerca")) searchRef.current?.focus();
  }, [params]);
  const groups = useMemo(
    () => programmeGroups(shows, category, query, now),
    [shows, category, query, now],
  );
  const upcoming = shows.filter((s) => time(s.data) >= now);
  const featured = upcoming[0];
  const replicas = featured
    ? upcoming.filter((s) => titleKey(s) === titleKey(featured))
    : [];
  const closed = (s) =>
    Boolean(s.prenotazioniChiuse || (s.modalitaCassa === 'solo-online' && availability[s.id]?.onlineBookingClosed));
  const heroCategory = isSpecial(featured) ? "speciali" : "programma";
  useEffect(() => {
    if (!scrollTarget || category !== scrollTarget.category || query) return;
    const target = document.getElementById(scrollTarget.id);
    if (!target) return;
    target.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "start",
    });
    target.focus({ preventScroll: true });
    setScrollTarget(null);
  }, [category, query, groups, scrollTarget]);
  useEffect(() => {
    const id = params.get('repliche');
    if (!id) return;
    const show = shows.find(item => item.id === id);
    if (show) {
      const targetCategory = programmeCategory(shows, show, now);
      if (category !== targetCategory) {
        const next = new URLSearchParams(params);
        next.set('categoria', targetCategory);
        setParams(next, {replace:true, preventScrollReset:true});
      } else setScrollTarget({id: groupAnchor(show), category});
    }
  }, [params, shows, category, now]);
  function openDetails(show) {
    const related = shows.filter(item => titleKey(item) === titleKey(show));
    const value = field => show[field] || related.find(item => item[field])?.[field] || '';
    setDetails({...show, descrizione:value('descrizione'), regista:value('regista'), attori:value('attori'), locandinaUrl:value('locandinaUrl')});
  }
  function showDates(show, targetCategory) {
    setScrollTarget({ id: groupAnchor(show), category: targetCategory });
    setQuery("");
    setParams({ categoria: targetCategory }, { preventScrollReset: true });
  }
  return (
    <div className="sa-home">
      <Seo
        title="Spettacoli e biglietti | Artenauta Teatro"
        description="Vivi il teatro. Scopri il cartellone e scegli il tuo posto."
        url={publicUrl("/home")}
      />
      {loading ? <HeroLoading /> : <section className="sa-hero" aria-labelledby="hero-title">
        <div className="sa-hero-art">
          <Poster
            src={
              featured?.bannerUrl || featured?.locandinaUrl ||
              replicas.find((s) => s.locandinaUrl)?.locandinaUrl
            }
            title={featured?.titolo}
            hero
          />
        </div>
        <div className="sa-hero-content">
          <p className="sa-eyebrow">
            <span />
            ARTENAUTA TEATRO · NOCERA INFERIORE
          </p>
          <h1 id="hero-title" data-title-size={(featured?.titolo?.length || 0) > 85 ? "extra-long" : (featured?.titolo?.length || 0) > 45 ? "long" : "regular"}>
            {featured?.titolo || "Le emozioni. In prima fila."}
          </h1>
          
          {featured && (
            <div className="sa-next-performance">
              <p>LA DATA PIÙ VICINA</p>
              <div className="sa-meta">
                <span>
                  <CalendarDays size={17} />
                  {date(featured.data)} · {hour(featured.data)}
                </span>
                <span>
                  <MapPin size={17} />
                  Teatro Comunale Diana
                </span>
              </div>
              <div className="sa-hero-buttons">
                {!closed(featured) ? (
                  <Link className="sa-button" to={route(featured)}>
                    PRENOTA QUESTA DATA <ArrowUpRight size={20} />
                  </Link>
                ) : (
                  <span className="sa-closed-label">
                    Prenotazioni online chiuse per questa data
                  </span>
                )}
                <button type="button" className="sa-show-details-button" onClick={() => openDetails(featured)} aria-haspopup="dialog">Dettagli <ArrowUpRight size={16} /></button>
                <span>Biglietti {hasReductions(featured) && 'da '}{price(minimumPrice(featured))}</span>
              </div>
              {replicas.length > 1 ? (
                <button
                  className="sa-other-dates"
                  onClick={() => showDates(featured, heroCategory)}
                >
                  Altre {replicas.length - 1}{" "}
                  {replicas.length === 2
                    ? "replica in cartellone"
                    : "repliche in cartellone"}{" "}
                  · Scopri tutte le date <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  className="sa-other-dates"
                  onClick={() => showDates(featured, heroCategory)}
                >
                  Vai al cartellone <ArrowRight size={16} />
                </button>
              )}
            </div>
          )}
          {!featured && (
            <a className="sa-button" href="#cartellone">
              SCOPRI IL CARTELLONE <ArrowRight size={20} />
            </a>
          )}
        </div>
      </section>}
      <section
        id="cartellone"
        tabIndex={-1}
        className="sa-programme"
        aria-labelledby="programme-title"
      >
        <div className="sa-section-heading">
          <div>
            <p className="sa-eyebrow">SCEGLI LA TUA PROSSIMA EMOZIONE</p>
            
          </div>
          <label className="sa-search">
            <Search size={18} />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cerca spettacolo o genere"
              aria-label="Cerca spettacolo o genere"
              type="search"
            />
          </label>
        </div>
        <div className="sa-tabs" aria-label="Categorie spettacoli">
          {[
            ["programma", "In programmazione"],
            ["prossimamente", "Prossimamente"],
            ["speciali", "Eventi speciali"],
          ].map(([key, label]) => (
            <button
              key={key}
              aria-pressed={category === key}
              onClick={() =>
                setParams({ categoria: key }, { preventScrollReset: true })
              }
            >
              {label}
            </button>
          ))}
        </div>
        <div className="sa-calendar-heading" aria-live="polite">
          <p>
            {category === "programma"
              ? "Gli spettacoli in programmazione"
              : category === "prossimamente"
                ? "I prossimi appuntamenti"
                : "Appuntamenti speciali"}
          </p>
          <span>
            {groups.length} {groups.length === 1 ? "spettacolo" : "spettacoli"}{" "}
            · scegli la tua replica
          </span>
        </div>
        {loading ? (
          <p className="sa-empty sa-programme-loading" role="status">
            Stiamo alzando il sipario. Caricamento spettacoli…
          </p>
        ) : error ? (
          <div className="sa-empty" role="alert">
            <h3>Il cartellone non è disponibile.</h3>
            <p>Controlla la connessione e riprova.</p>
            <button
              className="sa-button"
              onClick={() => window.location.reload()}
            >
              Riprova
            </button>
          </div>
        ) : groups.length ? (
          <div className="sa-grouped-grid">
            {groups.map((group) => {
              const s = group.show;
              const otherDates = shows.filter(
                (other) =>
                  titleKey(other) === titleKey(s) &&
                  time(other.data) >= now &&
                  !group.dates.some((d) => d.id === other.id),
              );
              const otherCategory = programmeCategory(shows, s, now);
              return (
                <article
                  className="sa-card sa-repertoire-card"
                  id={groupAnchor(s)}
                  tabIndex={-1}
                  key={group.key}
                >
                  <div className="sa-card-art">
                    <Poster src={group.poster} title={s.titolo} />
                    <span className="sa-badge">
                      {group.dates.length}{" "}
                      {group.dates.length === 1 ? "DATA" : "DATE"} IN CARTELLONE
                    </span>
                  </div>
                  <div className="sa-card-body">
                    <p className="sa-genre">
                      {s.genere || s.categoria || "Vivi il teatro"}
                    </p>
                    <h3>{s.titolo || "Spettacolo"}</h3>
                    <p className="sa-location">
                      <MapPin size={13} />
                      Teatro Comunale Diana
                    </p>
                    <button type="button" className="sa-show-details-button" onClick={() => openDetails(s)} aria-label={'Dettagli di ' + s.titolo} aria-haspopup="dialog">Dettagli <ArrowUpRight size={16} /></button>
                    <div className="sa-replicas-heading">
                      <CalendarDays size={15} /> SCEGLI DATA E ORARIO
                    </div>
                    <div className="sa-replicas">
                      {group.dates.map((replica) => {
                        const past = time(replica.data) < now;
                        const unavailable = closed(replica);
                        const wa = replica.modalitaCassa === 'solo-online' ? null : whatsapp(replica);
                        const content = (
                          <>
                            <span className="sa-replica-day">
                              {date(replica.data)}
                              <small>
                                Teatro Comunale Diana
                              </small>
                            </span>
                            <span className="sa-replica-time">
                              {hour(replica.data)}
                              <small>
                                {past
                                  ? "Concluso"
                                  : unavailable
                                    ? "Online chiuse"
                                    : availability[replica.id]?.onlineBookingClosed ? "Pagamento in cassa" : ""}
                              </small>
                            </span>
                            {!past && !unavailable && <span className="sa-replica-price"><small>Biglietto{hasReductions(replica) && ' da'}</small><strong>{price(minimumPrice(replica))}</strong></span>}
                            {!past && !unavailable && (
                              <ArrowUpRight size={18} />
                            )}
                          </>
                        );
                        return (
                          <div className="sa-replica-wrap" key={replica.id}>
                            {!past && !unavailable ? (
                              <Link
                                className="sa-replica"
                                to={route(replica)}
                                aria-label={`Prenota ${s.titolo}, ${date(replica.data)}, ore ${hour(replica.data)}`}
                              >
                                {content}
                              </Link>
                            ) : (
                              <div
                                className={`sa-replica is-unavailable ${past ? "is-past" : ""}`}
                              >
                                {content}
                              </div>
                            )}
                            {!past && unavailable && wa && (
                              <a
                                className="sa-whatsapp-replica"
                                href={wa}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Prenota questa data su WhatsApp ↗
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {otherDates.length > 0 && (
                      <button
                        className="sa-other-dates"
                        onClick={() => showDates(s, otherCategory)}
                      >
                        Altre date{" "}
                        {otherCategory === "prossimamente"
                          ? "in cartellone"
                          : "in programmazione"}{" "}
                        <ArrowRight size={16} />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="sa-empty">
            <Ticket size={32} />
            <h3>
              {query
                ? "Nessuno spettacolo trovato."
                : category === "programma"
                  ? "Nessuno spettacolo in programma."
                  : "Il prossimo applauso sta arrivando."}
            </h3>
            <p>
              {query
                ? "Prova un altro titolo o cambia categoria."
                : "Scopri le altre date del cartellone."}
            </p>
            {category === "programma" && !query && (
              <button
                className="sa-button"
                onClick={() =>
                  setParams(
                    { categoria: "prossimamente" },
                    { preventScrollReset: true },
                  )
                }
              >
                SCOPRI I PROSSIMI SPETTACOLI <ArrowRight size={18} />
              </button>
            )}
          </div>
        )}
        
      </section>
      {details && <ShowDetails show={details} onClose={() => setDetails(null)} onDates={() => {
        setDetails(null);
        showDates(details, isSpecial(details) ? 'speciali' : programmeGroups(shows,'programma','',now).some(group=>group.key===titleKey(details)) ? 'programma' : 'prossimamente');
      }} />}
    </div>
  );
}

