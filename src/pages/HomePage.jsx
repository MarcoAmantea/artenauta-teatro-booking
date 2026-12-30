import SceneControls from '../components/SceneControls';
import {hasReductions, minimumPrice} from '../lib/tariffs';
import { publicUrl } from '../lib/brand.mjs';
import { Link, useSearchParams, useLocation } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  MapPin,
  Search,
  Ticket,
} from "lucide-react";
import { watchRows } from "../lib/backend";
import {
  showTime as time,
  titleKey,
  programmeGroups,
  programmeCategory,
  isSpecial,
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
function PosterImage({ src, title, hero = false, special = false }) {
  const [status, setStatus] = useState(src ? 'loading' : 'error');
  const imageRef = useRef(null);
  function showImage(image) {
    if (!image.naturalWidth) return setStatus('error');
    setStatus(image.naturalWidth < image.naturalHeight * 0.85 ? 'portrait' : 'wide');
  }
  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete) showImage(image);
  }, [src]);

  if (status === 'error') {
    // Never attribute another performance's photograph to this show.
    if (hero) return <div className="ar-stage-mark" aria-hidden="true">
      <img src="/scena/logo-360w.webp" alt="" width="360" height="228" />
    </div>;
    return <img className="ar-scene-fallback" src={special ? '/scena/copione.webp' : '/scena/sipario.webp'} alt="" loading="lazy" />;
  }
  const ready = status !== 'loading';
  return <>
    {!ready && <div className="sa-image-loading sa-shimmer" role="status" aria-label={hero ? 'Caricamento immagine dello spettacolo' : 'Caricamento locandina di ' + title}><Ticket size={32} aria-hidden="true" /></div>}
    {hero && ready && <img className="ar-art-fill" src={src} alt="" aria-hidden="true" decoding="async" />}
    <img ref={imageRef} src={src} alt={hero ? '' : 'Locandina di ' + title}
      className={'sa-loading-image' + (ready ? ' is-ready' : '')} data-format={status}
      loading={hero ? 'eager' : 'lazy'} fetchPriority={hero ? 'high' : 'auto'} decoding="async"
      onLoad={event => showImage(event.currentTarget)} onError={() => setStatus('error')} />
  </>;
}
function FeaturedTitle({ productions, index }) {
  // Overlap the titles in one grid cell. The tallest sets the row height at
  // this width, including after a font change. Only the active one is exposed.
  return (
    <div className="ar-title-stack">
      {productions.length ? productions.map((show, i) => {
        const title = show.titolo || 'Spettacolo';
        const size = title.length <= 16 ? 'short' : title.length <= 32 ? 'medium'
          : title.length <= 46 ? 'long' : 'extended';
        return i === index
          ? <h1 key={show.id} id="hero-title" data-size={size}>{title}</h1>
          : <span key={show.id} aria-hidden="true" data-size={size}>{title}</span>;
      }) : <h1 id="hero-title">Le emozioni. In prima fila.</h1>}
    </div>
  );
}

function HeroLoading() {
  return <section className="sa-hero sa-hero-loading" role="status" aria-label="Caricamento dello spettacolo più vicino">
    <div className="sa-hero-art sa-shimmer" aria-hidden="true" />
    <div className="sa-hero-content" aria-hidden="true">
      <p className="ar-kicker">Prossimo spettacolo</p>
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
  const [spotlight, setSpotlight] = useState(null);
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
    if (!loading && params.get("cerca")) searchRef.current?.focus({preventScroll:true});
  }, [params, loading, location.key]);
  const groups = useMemo(
    () => programmeGroups(shows, category, query, now),
    [shows, category, query, now],
  );
  const upcoming = shows.filter((s) => time(s.data) >= now);
  const productions = useMemo(() => {
    const byTitle = new Map();
    for (const show of shows) {
      const key = titleKey(show) || show.id;
      if (time(show.data) >= now && !byTitle.has(key)) byTitle.set(key, show);
    }
    return [...byTitle.values()];
  }, [shows, now]);
  const index = Math.max(0, productions.findIndex(show => show.id === spotlight));
  const featured = productions[index];
  const replicas = featured
    ? upcoming.filter((s) => titleKey(s) === titleKey(featured))
    : [];
  const closed = (s) =>
    Boolean(s.prenotazioniChiuse || (s.modalitaCassa === 'solo-online' && availability[s.id]?.onlineBookingClosed));
  const featuredPoster = featured?.locandinaUrl || replicas.find(s => s.locandinaUrl)?.locandinaUrl;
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
    setScrollTarget({ id: show ? groupAnchor(show) : 'cartellone', category: targetCategory });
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
          <Poster src={featured?.bannerUrl || featuredPoster} title={featured?.titolo}
            special={isSpecial(featured)} hero />
        </div>
        <div className="sa-hero-content" aria-live="polite" aria-atomic="true">
          <p className="ar-kicker">{featured ? (index === 0 ? 'Prossimo spettacolo' : isSpecial(featured) ? 'Evento speciale' : 'In cartellone') : 'Artenauta Teatro'}</p>
          <FeaturedTitle productions={productions} index={index} />

          {featured && (
            <div className="sa-next-performance">
              <div className="sa-meta">
                <span>
                  <CalendarDays size={17} />
                  {date(featured.data)} · {hour(featured.data)}
                </span>
                <span>
                  <MapPin size={17} />
                  Teatro Comunale Diana
                </span>
                <span><Ticket size={17} /> Biglietti {hasReductions(featured) && 'da '}{price(minimumPrice(featured))}</span>
              </div>
              <div className="sa-hero-buttons">
                {!closed(featured) ? (
                  <Link className="sa-button" to={route(featured)}>
                    <Ticket size={19} aria-hidden="true" /> Prenota questa data
                  </Link>
                ) : (
                  <span className="sa-closed-label">
                    Prenotazioni online chiuse per questa data
                  </span>
                )}
                <button type="button" className="sa-show-details-button" onClick={() => openDetails(featured)} aria-haspopup="dialog">Dettagli <ArrowUpRight size={16} /></button>
              </div>
            </div>
          )}
        </div>
        <SceneControls item="Spettacolo" index={index} total={productions.length}
          onChange={next => setSpotlight(productions[next].id)} />
        <button type="button" className="ar-programme-cue" aria-controls="cartellone"
          onClick={() => showDates(
            replicas.length > 1 ? featured : null,
            featured ? programmeCategory(shows, featured, now) : category,
          )}>
          {replicas.length > 1 ? 'Date in cartellone (' + replicas.length + ')' : 'Vai al cartellone'}
          <ChevronDown size={22} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </section>}
      <section
        id="cartellone"
        tabIndex={-1}
        className="sa-programme"
        aria-labelledby="programme-title"
      >
        <div className="sa-section-heading">
          <h2 id="programme-title">Il <em>cartellone</em></h2>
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
        <div className="sa-tabs" role="group" aria-label="Categorie spettacoli">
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
        {!loading && !error && <div className="sa-calendar-heading" aria-live="polite">
          <span>
            {groups.length} {groups.length === 1 ? "spettacolo" : "spettacoli"}{" "}
            {groups.length > 0 && "· scegli la tua replica"}
          </span>
        </div>}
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
                  className="sa-repertoire-card"
                  id={groupAnchor(s)}
                  tabIndex={-1}
                  key={group.key}
                >
                  <div className="sa-card-art">
                    <Poster src={group.poster || s.bannerUrl} title={s.titolo} special={isSpecial(s)} />
                  </div>
                  <div className="sa-card-body">
                    <p className="sa-genre">
                      {s.genere || s.categoria || (isSpecial(s) ? "Evento speciale" : "Teatro")}
                    </p>
                    <h3>{s.titolo || "Spettacolo"}</h3>
                    <p className="sa-location">
                      <MapPin size={13} />
                      Teatro Comunale Diana
                    </p>
                    <button type="button" className="sa-show-details-button" onClick={() => openDetails(s)} aria-label={'Dettagli di ' + s.titolo} aria-haspopup="dialog">Dettagli <ArrowUpRight size={16} /></button>
                  </div>
                  <div className="ar-dates">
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
                            </span>
                            <span className="sa-replica-time">
                              {hour(replica.data)}
                              <small>
                                {past
                                  ? "Concluso"
                                  : unavailable
                                    ? "Online chiuse"
                                    : replica.modalitaCassa === 'solo-cassa' || availability[replica.id]?.onlineBookingClosed ? "Pagamento in cassa" : ""}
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
                Scopri i prossimi spettacoli <ArrowRight size={18} />
              </button>
            )}
          </div>
        )}

      </section>
      {details && <ShowDetails show={details} onClose={() => setDetails(null)} onDates={() => {
        setDetails(null);
        showDates(details, programmeCategory(shows, details, now));
      }} />}
    </div>
  );
}

