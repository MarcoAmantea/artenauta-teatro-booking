import SubscriberPanel from "../components/SubscriberPanel";
import SiteSettingsPanel from '../components/SiteSettingsPanel';
import BoxOfficeAccess from '../components/BoxOfficeAccess';
import AuditoriumTicketCollection from '../components/AuditoriumTicketCollection';
import SpectatorDatabase from '../components/SpectatorDatabase';
import {paidAmountsBySeat, summarizePayments} from '../lib/showReceipts.mjs';
import {useCancellationLedger} from '../lib/useCancellationLedger';
import {compareSeatEntries, showTime} from '../lib/spectatorDocuments';
import {needsPaymentCheck} from '../lib/adminCalendar';
import './archive.css';
import {useAdminCalendar} from '../lib/useUpcomingShows';
import SimpleEventTimeline from '../components/SimpleEventTimeline';
import AdminSaveModal from '../components/AdminSaveModal';
import {isAuditorium} from '../lib/venues.mjs';
import '../admin-simple.css';
import ShowReminderPanel from '../components/ShowReminderPanel';
import ManualSmsPanel from '../components/ManualSmsPanel';
import CashAttendancePanel from '../components/CashAttendancePanel';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { watchRows, saveShow, addBooking, deleteBooking, removeSeat, setSeatPayment, invoke } from "../lib/backend";
import SeatTariffPicker from "../components/SeatTariffPicker";
import {hasReductions, reducedSeatPrice, reductionTopUp, selectedTariffs} from "../lib/tariffs";
import ReductionCheck from '../components/ReductionCheck';
import {
  BadgeEuro,
  CalendarDays,
  CreditCard,
  Download,
  FileText,
  Lock,
  LockOpen,
  LogOut,
  MessageSquare,
  Phone,
  ReceiptText,
  Search,
  Trash2,
  UserPlus2,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import AdminLoginGate from "../components/AdminLoginGate";
import { useAdminAuth } from "../context/AdminAuthContext";
import SeatMap, { auditoriumBookingSeatStatus } from "../components/AdminSeatMap";
import { AdminShell, DashboardOverview, RevenueBreakdown, TicketBreakdown } from "../components/AdminDashboard";
import "../admin-premium.css";
import "../admin-cinema.css";
import { flattenSeats, getSeatMapForShow, getSeatMapKey, hasOfficialSeatMap, getSeatPlan, isAccessibleSeat } from "../lib/seatMaps";
const SNAPSHOT_STORAGE_KEY = "artenauta_admin_snapshot_v2";

const PAYMENT_OPTIONS = [
  { value: "manual_paid", label: "Pagato al botteghino" },
  { value: "manual_unpaid", label: "Non pagato" },
  { value: "paid", label: "Pagato online" },
];
const BOOKED_BY_OPTIONS = [
  "Simona Tortora",
  "Giuseppe Citarella",
  "Marco Amantea",
  "Antonello Ronga",
];
const OTHER_BOOKER = "other";
const EMPTY_BOOKING_FORM = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  seats: "",
  paymentStatus: "manual_unpaid",
  accredito: false,
  prenotatoDa: "",
  nomeAltroPrenotante: "",
};
const TABS = [
  {
    key: "map",
    label: "Aggiungi / Rimuovi Spettatore",
    mobileLabel: "Aggiungi / Rimuovi",
  },
  {
    key: "bookings",
    label: "Elenco Prenotazioni",
    mobileLabel: "Prenotazioni",
  },
  {
    key: "payments",
    label: "Riepilogo Pagamenti",
    mobileLabel: "Pagamenti",
  },
  {
    key: "sms",
    label: "Invia SMS a spettatori",
    mobileLabel: "SMS",
    className: "lg:col-span-3 lg:justify-self-center lg:w-full lg:max-w-[260px]",
  },
];

function slugify(value) {
  return String(value || "file")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");
}

function readLocalSnapshots() {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(SNAPSHOT_STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveLocalSnapshots(data) {
  if (typeof window === "undefined") return;
  localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(data));
}

function formatDateTime(value) {
  const ms=showTime({data:value});
  return Number.isFinite(ms) ? new Date(ms).toLocaleString('it-IT',{timeZone:'Europe/Rome'}) : 'Data non disponibile';
}

function formatShowSchedule(value) {
  if (!value) return "Data non disponibile";

  const date = value?.seconds
    ? new Date(value.seconds * 1000)
    : value?.toDate
    ? value.toDate()
    : new Date(value);

  if (Number.isNaN(date.getTime())) return "Data non disponibile";

  const dayLabel = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome", year: "numeric", weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);

  const timeLabel = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(date)
    .replace(":", ".");

  return `${dayLabel.charAt(0).toUpperCase()}${dayLabel.slice(1)} alle ${timeLabel}`;
}

function formatShowOptionLabel(show) {
  if (!show) return "";
  const title = show.titolo || "Spettacolo";
  return `${title} — ${formatShowSchedule(show.data)}`;
}

function getRowLabelFromIndex(index) {
  return ` ${index + 1}`;
}

function getSeatNumberOnly(seatId) {
  if (isAccessibleSeat(seatId)) return "PMR " + seatId.slice(-1);
  const match = String(seatId || "").match(/(\d+)/);
  return match ? match[1] : String(seatId || "-");
}

function normalizePhone(phone) {
  if (!phone) return "";
  return String(phone).replace(/\D/g, "").replace(/^39(?=\d{8,}$)/, "");
}

function formatShowTimeOnly(value) {
  if (!value) return "orario non disponibile";

  if (value?.seconds) {
    return new Date(value.seconds * 1000).toLocaleTimeString("it-IT", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  if (value?.toDate) {
    return value.toDate().toLocaleTimeString("it-IT", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "orario non disponibile";
  return date.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
}


function parseOnlineBookingLimit(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.floor(parsed));
}

function drawPdfStar(pdf, x, y, radius) {
  const points = Array.from({length:10}, (_, i) => {
    const angle = i * Math.PI / 5 - Math.PI / 2;
    const length = i % 2 ? radius * 0.44 : radius;
    return [length * Math.cos(angle), length * Math.sin(angle)];
  });
  const segments = points.slice(1).map(([dx,dy], i) => [dx - points[i][0], dy - points[i][1]]);
  pdf.setFillColor(255,255,255);
  pdf.lines(segments, x + points[0][0], y + points[0][1], [1,1], 'F', true);
}

function drawLegend(pdf, x, y, color, label, withStar = false) {
  pdf.setFillColor(...color);
  pdf.roundedRect(x, y, 8, 8, 2, 2, "F");
  if (withStar) drawPdfStar(pdf, x + 4, y + 4, 2.8);
  pdf.setTextColor(0, 0, 0);
  pdf.setFontSize(10);
  pdf.text(label, x + 12, y + 5.8);
}

function matchesShow(booking, show) {
  if (!booking || !show) return false;
  if (booking.showId) return booking.showId === show.id;
  return (
    booking.showId === show.id ||
    booking.showTitle === show.titolo ||
    booking.spettacolo === show.titolo
  );
}

function normalizeBooking(raw) {
  const seats = Array.isArray(raw.seats)
    ? raw.seats.map(String)
    : raw.posto
    ? [String(raw.posto)]
    : [];

  const status =
    raw.status ||
    (raw.pagato === true ? "manual_paid" : "manual_unpaid");

  return {
    ...raw,
    seats,
    displayFirstName: raw.firstName || raw.nome || "",
    displayLastName: raw.lastName || raw.cognome || "",
    displayPhone: raw.phone || raw.telefono || "",
    displayEmail: raw.email || "",
    displayBookedBy: raw.prenotatoDa || raw.source || "",
    displayStatus: status,
    displayPaid: status === "paid" || status === "manual_paid" || raw.pagato === true,
    displayAccredito: !!raw.accredito,
    displayAmountEuro:
      typeof raw.amountTotal === "number"
        ? raw.amountTotal / 100
        : typeof raw.importo === "number"
        ? raw.importo
        : 0,
  };
}

function isOnlinePaidBooking(booking) {
  if (!booking) return false;
  return booking.displayStatus === "paid" && booking.displayPaid;
}

function spectatorCategory(booking) {
  if (booking.subscriberId) return "subscriber";
  if (booking.displayAccredito) return "accredito";
  if (booking.displayStatus === "paid") return "online";
  if (booking.displayStatus === "manual_paid") return "boxoffice";
  return "unpaid";
}

function getPaymentLabel(booking) {
  if (!booking) return "Non disponibile";
  if (booking.subscriberId) return "Abbonamento";
  if (booking.displayAccredito) return "Accredito";
  if (booking.displayStatus === "paid") return "Pagato online";
  if (booking.displayStatus === "manual_paid") return "Pagato al botteghino";
  if (booking.displayStatus === "manual_unpaid") return "Non pagato";
  return booking.displayPaid ? "Pagato" : "Non pagato";
}

function BookingDialog({label, onDismiss, children}) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    const previouslyFocused = document.activeElement;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      previouslyFocused?.focus?.({preventScroll:true});
    };
  }, []);

  return <dialog ref={ref} className="sa-booking-dialog" aria-label={label}
    onCancel={event => {event.preventDefault();onDismiss();}}
    onClick={event => {if (event.target === event.currentTarget) onDismiss();}}>
    {children}
  </dialog>;
}

function SeatStatusEditor({ booking, onSaved }) {
  const currentStatus = booking.displayAccredito ? "credit" : booking.displayStatus;
  const [status, setStatus] = useState(currentStatus);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const options = [...PAYMENT_OPTIONS, { value: "credit", label: "Accredito" }];

  async function save() {
    if (saving || status === currentStatus) return;
    setSaving(true);
    setError("");
    try {
      await setSeatPayment(booking.id, booking.selectedSeat, status);
      onSaved(options.find(option => option.value === status).label);
    } catch (error) {
      setError(error.message || "Salvataggio non riuscito. Riprova.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl border border-neutral-200 p-3">
      <label htmlFor="seat-payment-status" className="block text-sm font-bold">
        Modifica stato del posto
      </label>
      <select
        id="seat-payment-status"
        className="mt-2 w-full border border-neutral-300 px-3 text-neutral-950"
        value={status}
        disabled={saving}
        onChange={event => { setStatus(event.target.value); setError(""); }}
      >
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <button
        type="button"
        className="sa-primary mt-2 w-full disabled:opacity-50"
        disabled={saving || status === currentStatus}
        onClick={save}
      >
        {saving ? "Salvataggio…" : "Salva stato del posto"}
      </button>
      {error && <p className="mt-2 text-sm" role="alert">{error}</p>}
    </div>
  );
}

function getPaymentTone(booking) {
  if (!booking) return "border-neutral-200 bg-neutral-50 text-neutral-700";
  if (booking.displayStatus === "paid") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (booking.displayStatus === "manual_paid") {
    return "border-sky-200 bg-sky-50 text-sky-700";
  }
  return "border-red-200 bg-red-50 text-red-700";
}

function getPaymentBadgeClasses(status) {
  if (status === "paid") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (status === "manual_paid") {
    return "border-sky-200 bg-sky-50 text-sky-700";
  }
  return "border-red-200 bg-red-50 text-red-700";
}

function getAccreditoBadgeClasses() {
  return "border-violet-200 bg-violet-50 text-violet-700";
}

function getBookingTimestamp(value) {
  if (!value) return 0;
  if (value?.seconds) return value.seconds * 1000;
  if (value?.toDate) return value.toDate().getTime();
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function MetricCard({ icon: Icon, label, value, sub }) {
  return (
    <div className="rounded-[24px] border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-neutral-500">
            {label}
          </div>
          <div className="mt-2 text-2xl font-black text-neutral-950">{value}</div>
          {sub ? <div className="mt-1 text-xs text-neutral-500">{sub}</div> : null}
        </div>
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-red-200 bg-red-50 text-red-600">
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}

function MiniStat({ label, value, compact = false }) {
  return (
    <div
      className={`rounded-2xl border border-neutral-200 bg-neutral-50 ${
        compact ? "px-2.5 py-2" : "px-3 py-2"
      }`}
    >
      <div
        className={`font-extrabold uppercase text-neutral-400 ${
          compact ? "text-[9px] leading-tight tracking-[0.12em]" : "text-[10px] tracking-[0.18em]"
        }`}
      >
        {label}
      </div>
      <div className={`mt-1 font-black text-neutral-950 ${compact ? "text-[13px] leading-tight" : "text-sm"}`}>
        {value}
      </div>
    </div>
  );
}

function ChipButton({ active, children, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-2 text-xs font-extrabold transition ${
        active
          ? "bg-red-600 text-white"
          : "border border-neutral-200 bg-white text-neutral-950"
      }`}
    >
      {children}
    </button>
  );
}

function TabButton({ active, label, mobileLabel, onClick, className = "" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-w-0 rounded-full px-3 py-2 text-center text-[11px] font-extrabold leading-none shadow-[0_6px_18px_rgba(15,23,42,0.06)] transition sm:px-4 sm:py-3 sm:text-[11px] ${
        active
          ? "border border-red-200 bg-white text-red-700 shadow-[0_10px_22px_rgba(220,38,38,0.12)] sm:border-red-600 sm:bg-red-600 sm:text-white"
          : "border border-neutral-200 bg-white text-neutral-950 hover:border-red-200 hover:bg-red-50"
      } ${className}`}
    >
      <span className="block sm:hidden truncate">{mobileLabel || label}</span>
      <span className="hidden sm:block lg:hidden break-words">{mobileLabel || label}</span>
      <span className="hidden lg:block whitespace-nowrap">{label}</span>
    </button>
  );
}
export default function AdminPage() {
  const { logout, isAdmin, reauthenticate } = useAdminAuth();

  const [shows, setShows] = useState([]);
  const [connection, setConnection] = useState('loading');
  const [dataLoaded, setDataLoaded] = useState({ shows: false, bookings: false });
  const [notifications, setNotifications] = useState([]);
  const seenBookings = useRef(null);
  const notify = (title, text) => setNotifications(n => [...n, { id: crypto.randomUUID(), title, text, time: new Date().toLocaleTimeString('it-IT', {hour:'2-digit',minute:'2-digit'}) }]);
  useEffect(() => {
    const offline = () => { setConnection('error'); notify('Connessione interrotta', 'I dati visualizzati potrebbero non essere aggiornati.'); };
    const online = () => setConnection('loading');
    window.addEventListener('offline', offline); window.addEventListener('online', online);
    return () => { window.removeEventListener('offline',offline); window.removeEventListener('online',online); };
  }, []);
  const [bookings, setBookings] = useState([]);
  const [activeTab, setActiveTab] = useState("map");
  const [currentId, setCurrentId] = useState("");
  const [archiveId, setArchiveId] = useState("");
  const [bookingsLoadedFor, setBookingsLoadedFor] = useState(null);
  const [archiveView,setArchiveView]=useState('summary');
  const inArchive = activeTab === 'archive';
  const selectedShowId = inArchive ? archiveId : currentId;
  const setSelectedShowId = inArchive ? setArchiveId : setCurrentId;
  const [blockMode,setBlockMode] = useState(false);
  const [blockBusy,setBlockBusy] = useState(false);
  const [liveLocks, setLiveLocks] = useState({ showId: '', seats: [] });
  const lockedSeatSet = useMemo(() => new Set(liveLocks.showId === selectedShowId ? liveLocks.seats : []), [liveLocks, selectedShowId]);
  const blockedSeatSet = useMemo(() => new Set(liveLocks.showId === selectedShowId ? liveLocks.blocked : []), [liveLocks,selectedShowId]);
  useEffect(() => {
    if (!isAdmin || !selectedShowId) return;
    return watchRows('showAvailability', rows => {
      setLiveLocks({showId:selectedShowId,seats:(rows[0]?.lockedSeats || []).map(String),blocked:(rows[0]?.blockedSeats || []).map(String)});
    }, () => notify('Disponibilità da verificare','Connessione non disponibile.'), {id:selectedShowId});
  }, [isAdmin, selectedShowId]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const needsReceipts = ['archive','overview','bookings','payments','documents'].includes(activeTab);
  const {rows: cancellations, retainedRevenue, retainedCash, retainedOnline, ready: ledgerReady, error: cancellationError}
    = useCancellationLedger(selectedShowId, isAdmin && needsReceipts);
  const receiptsReady = ledgerReady && bookingsLoadedFor === selectedShowId;

  const [reconciling, setReconciling] = useState(false);
  const reconciliationCursor = useRef({showId:null,afterId:null});
  async function reconcilePayments() {
    setReconciling(true);
    try {
      if (!selectedShowId) throw new Error('Seleziona uno spettacolo.');
      const afterId = reconciliationCursor.current.showId === selectedShowId ? reconciliationCursor.current.afterId : null;
      const result = await invoke('reconcile-checkouts', {showId:selectedShowId,afterId});
      reconciliationCursor.current = {showId:selectedShowId,afterId:result.nextCursor};
      const detail = result.unresolved.length
        ? `Verificate ${result.checked} sessioni. Richiedono controllo in Stripe: ${result.unresolved.join(', ')}`
        : `Verificate ${result.checked} sessioni.`;
      setMessage(detail + (result.nextCursor ? ' Premi nuovamente per verificare le successive.' : ' Verifica terminata.'));
    } catch (error) { setMessage(error.message || 'Verifica pagamenti non disponibile.'); }
    finally { setReconciling(false); }
  }

  const adminVenue = 'diana';
  const [saveFeedback,setSaveFeedback]=useState(null);
  const venue = {id:adminVenue,logo:'/logo-compagnia.png',name:'Artenauta Teatro',city:'Teatro Comunale Diana'};
  const visibleShows = shows;
  const [seatDrafts, setSeatDrafts] = useState([]);
  const [seatTariffs, setSeatTariffs] = useState({});
  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [paymentsStatusFilter, setPaymentsStatusFilter] = useState("all");
  const [snapshotLocali, setSnapshotLocali] = useState({});
  const [reopenModal, setReopenModal] = useState(false);
  const [reopenPassword, setReopenPassword] = useState("");
  const [reopenError, setReopenError] = useState("");
  const [seatBookingModal, setSeatBookingModal] = useState(null);
  const [removeBookingModal, setRemoveBookingModal] = useState(null);
  const [removingBooking, setRemovingBooking] = useState(false);
  useEffect(() => {
    if (!reopenModal) return;
    const previous=document.activeElement;
    const dialogs=document.querySelectorAll('[data-admin-dialog]');
    const dialog=dialogs[dialogs.length-1];
    if(!dialog)return;
    const focusable=()=>[...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select, textarea, [tabindex="0"]')].filter(el=>el.getClientRects().length);
    focusable()[0]?.focus();
    const keydown=e=>{if(e.key==='Escape')setReopenModal(false);if(e.key==='Tab'){const items=focusable(),first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};
    dialog.addEventListener('keydown',keydown);
    return()=>{dialog.removeEventListener('keydown',keydown);previous?.focus?.({preventScroll:true});};
  }, [reopenModal]);
  const [onlineLimitDraft, setOnlineLimitDraft] = useState('');
  const [savingOnlineLimit, setSavingOnlineLimit] = useState(false);

  const [form, setForm] = useState(EMPTY_BOOKING_FORM);

  useEffect(() => {
    setSnapshotLocali(readLocalSnapshots());
  }, []);

  useEffect(() => {
    if (!isAdmin) { setShows([]); return; }
    return watchRows('spettacoli', data => {
      setShows(data); setDataLoaded(v => ({...v, shows:true}));
    }, () => {setConnection('error');setDataLoaded(v=>({...v,shows:true}));}, {order:['data','asc']});
  }, [isAdmin]);
  useEffect(() => {
    setBookingsLoadedFor(null);
    seenBookings.current=null;
    setBookings([]);
    if (!isAdmin || !selectedShowId) {setDataLoaded(v=>({...v,bookings:true}));return;}
    setDataLoaded(v=>({...v,bookings:false}));
    return watchRows('prenotazioni', next => {
      setConnection('live');
      if(seenBookings.current) {
        const fresh=next.filter(b=>!seenBookings.current.has(b.id));
        if(fresh.length)notify('Nuove prenotazioni',fresh.length+' nuove prenotazioni per questo spettacolo.');
      }
      seenBookings.current=new Set(next.map(b=>b.id));
      setBookingsLoadedFor(selectedShowId);
      setBookings(next);setDataLoaded(v=>({...v,bookings:true}));
    }, () => {setBookingsLoadedFor(null);setConnection('error');setDataLoaded(v=>({...v,bookings:true}));}, {showId:selectedShowId,order:['createdAt','desc']});
  }, [isAdmin,selectedShowId]);

  useEffect(() => {
    setSeatDrafts([]);
    setBlockMode(false);
    setMessage("");

    setSeatBookingModal(null);
    setRemoveBookingModal(null);

    setForm(EMPTY_BOOKING_FORM);
    setSeatTariffs({});
    setSearch('');
    setPaymentFilter('all');
  }, [selectedShowId]);
  const {current:futureShows,archive:pastShows,now}=useAdminCalendar(visibleShows);
  const selectableShows=inArchive ? pastShows : futureShows;
  const selectedShow=selectableShows.find(show=>show.id===selectedShowId) || null;
  const started=!!selectedShow && showTime(selectedShow)<=now;
  function openArchiveView(view,filter='all'){
    setArchiveView(view);
    setPaymentFilter(filter);
    setSearch('');
    setMessage('');
    setBlockMode(false);
  }
  function navigate(tab){
    if(tab==='archive'||inArchive)openArchiveView('summary');
    setActiveTab(tab);
  }
  useEffect(()=>{
    if(!dataLoaded.shows || selectedShow) return;
    if(inArchive) {
      setArchiveId(pastShows[0]?.id||'');
      return;
    }
    // Never silently redirect a sale in progress to the next performance.
    if(currentId && pastShows.some(show=>show.id===currentId) && ['map','bookings','overview','documents','payments','attendance','sms','subscribers'].includes(activeTab)){
      setArchiveId(currentId);
      setArchiveView(['bookings','map'].includes(activeTab)?activeTab:'summary');
      setActiveTab('archive');
      setCurrentId('');
      return;
    }
    setCurrentId(futureShows[0]?.id||'');
  },[activeTab,currentId,dataLoaded.shows,futureShows,inArchive,pastShows,selectedShow]);

  async function handleSaveOnlineLimit() {
  if (!selectedShow) {
    setMessage("Seleziona prima uno spettacolo.");
    return;
  }

  try {
    setSavingOnlineLimit(true);
    setMessage("");

    const rawValue = String(onlineLimitDraft ?? "").trim();
    const parsedValue = rawValue === "" ? null : Number(rawValue);

    if (rawValue !== "" && (!Number.isInteger(parsedValue) || parsedValue < 0)) {
      setMessage("Inserisci un numero valido maggiore o uguale a 0.");
      return;
    }

    await saveShow(selectedShow.id, {
      onlineBookingLimit: parsedValue,
    });


    setMessage(
      parsedValue === null
        ? "Limite prenotazioni online rimosso."
        : "Limite prenotazioni online salvato."
    );
  } catch (error) {
    console.error("Errore salvataggio limite online:", error);
    setMessage("Errore durante il salvataggio del limite online.");
  } finally {
    setSavingOnlineLimit(false);
  }
}
  useEffect(() => {
    if (!selectedShow) {
      setOnlineLimitDraft('');
      return;
    }


    setOnlineLimitDraft(
      selectedShow.onlineBookingLimit === null || selectedShow.onlineBookingLimit === undefined
        ? ''
        : String(selectedShow.onlineBookingLimit)
    );
  }, [selectedShow]);

  const snapshotSpettacolo = useMemo(() => {
    if (!selectedShow?.titolo) return null;
    return snapshotLocali[selectedShow.titolo] || null;
  }, [snapshotLocali, selectedShow]);

  const normalizedBookings = useMemo(
    () => bookings.map(normalizeBooking),
    [bookings]
  );

  const showBookings = useMemo(
    () =>
      selectedShow
        ? normalizedBookings.filter((item) => matchesShow(item, selectedShow))
        : [],
    [normalizedBookings, selectedShow]
  );

  const selectedSeatMapKey = getSeatMapKey(selectedShow);
  useEffect(() => { setSeatDrafts([]); setForm(previous => ({ ...previous, seats: "" })); }, [selectedSeatMapKey]);
  const seatMap = useMemo(
    () =>
      getSeatMapForShow(selectedShow),
    [selectedShow, selectedShowId]
  );

  const allSeats = useMemo(
    () => flattenSeats(seatMap).map(String),
    [seatMap]
  );

  const seatMetaMap = useMemo(() => {
    const map = new Map();

    seatMap.forEach((row, rowIndex) => {
      row.forEach((seat, colIndex) => {
        if (seat === null || seat === undefined || seat === "") return;
        const seatId = String(seat);
        map.set(seatId, {
          rowIndex,
          colIndex,
          rowLabel: /^[A-Z]\d+$/.test(seatId) || isAccessibleSeat(seatId) ? seatId[0] : getRowLabelFromIndex(rowIndex),
          seatNumber: getSeatNumberOnly(seatId),
        });
      });
    });

    return map;
  }, [seatMap]);

  const occupiedSeatEntries = useMemo(() => {
  const map = new Map();

  showBookings.forEach((booking) => {
    const seatsFromArray = Array.isArray(booking.seats)
      ? booking.seats.map(String)
      : [];

    const seatsFromLegacyPosto = booking.posto
      ? [String(booking.posto)]
      : [];

    const normalizedSeats = seatsFromArray.length
      ? seatsFromArray
      : seatsFromLegacyPosto;

    normalizedSeats.forEach((seat) => {
      map.set(String(seat), booking);
    });
  });

  return map;
}, [showBookings]);

  const occupiedSeatSet = useMemo(
    () => new Set(hasOfficialSeatMap(selectedShow) ? [...occupiedSeatEntries.keys()] : []),
    [occupiedSeatEntries, selectedShow]
  );

  const adminSeatStates = useMemo(() => {
    if (!hasOfficialSeatMap(selectedShow)) return {};
    return Object.fromEntries(
      [...Array.from(occupiedSeatEntries, ([seat, booking]) => [seat, auditoriumBookingSeatStatus(booking, seat)]), ...Array.from(blockedSeatSet, seat => [seat, "blocked"])]
    );
  }, [occupiedSeatEntries, blockedSeatSet, selectedShow]);
  const subscriberSeats = useMemo(() => new Set(showBookings.filter(booking => booking.subscriberId).flatMap(booking => booking.seats)), [showBookings]);
  const freeSeatCount = allSeats.filter(seat => !occupiedSeatSet.has(seat) && !blockedSeatSet.has(seat) && !lockedSeatSet.has(seat)).length;
  const occupiedCount = allSeats.length - freeSeatCount;

  const paidBookings = useMemo(
    () => showBookings.filter((item) => item.displayPaid && !item.displayAccredito && !item.subscriberId),
    [showBookings]
  );

  const onlinePaidBookingsCount = useMemo(
    () =>
      showBookings
        .filter((item) => item.displayStatus === 'paid' && !item.displayAccredito)
        .reduce((sum, item) => sum + item.seats.length, 0),
    [showBookings]
  );

  const onlineBookingLimit = useMemo(
    () => parseOnlineBookingLimit(selectedShow?.onlineBookingLimit),
    [selectedShow]
  );

  const onlineBookingRemaining = useMemo(
    () => (onlineBookingLimit === null ? null : Math.max(0, onlineBookingLimit - onlinePaidBookingsCount)),
    [onlineBookingLimit, onlinePaidBookingsCount]
  );

  const totalRevenue = useMemo(
    () => retainedRevenue+paidBookings.reduce((sum, item) => sum + Number(item.displayAmountEuro || 0), 0),
    [paidBookings,retainedRevenue]
  );

  const totalSpectators = useMemo(
    () => showBookings.reduce((sum, item) => sum + item.seats.length, 0),
    [showBookings]
  );

  const seatEntries = useMemo(
    () =>
      showBookings.flatMap((booking) =>
        [...paidAmountsBySeat(booking)].map(([seat, paidCents]) => ({
          paidCents,
          key: `${booking.id}-${seat}`,
          booking,
          seat: String(seat),
          seatMeta: seatMetaMap.get(String(seat)) || null,
        }))
      ),
    [showBookings, seatMetaMap]
  );

  const paidTicketsCount = useMemo(
    () => paidBookings.reduce((sum, item) => sum + item.seats.length, 0),
    [paidBookings]
  );

  const unpaidTicketsCount = useMemo(
    () =>
      showBookings
        .filter((item) => !item.displayPaid && !item.displayAccredito)
        .reduce((sum, item) => sum + item.seats.length, 0),
    [showBookings]
  );

  const accreditiCount = useMemo(
    () => showBookings.filter((item) => item.displayAccredito).reduce((sum, item) => sum + item.seats.length, 0),
    [showBookings]
  );

  const occupancyRate = useMemo(
    () => (allSeats.length ? Math.round((occupiedCount / allSeats.length) * 100) : 0),
    [allSeats.length, occupiedCount]
  );

  const averageTicketPrice = useMemo(
    () => (paidTicketsCount ? (totalRevenue / paidTicketsCount).toFixed(2) : "0.00"),
    [paidTicketsCount, totalRevenue]
  );

  const unpaidCount = unpaidTicketsCount;

  const paidCount = paidTicketsCount;

  const unpaidPickups=useMemo(()=>seatEntries.filter(needsPaymentCheck),[seatEntries]);
  const filteredBookings = useMemo(() => {
    let result = [...seatEntries];

    if (paymentFilter === 'review') {
      result=result.filter(needsPaymentCheck);
    } else if (paymentFilter === 'reduced') {
      result = result.filter(({booking,seat}) => Boolean(reducedSeatPrice(booking,seat)));
    } else if (paymentFilter !== "all") {
      result = result.filter(({ booking }) => spectatorCategory(booking) === paymentFilter);
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      result = result.filter((item) => {
        const fullName = `${item.booking.displayFirstName} ${item.booking.displayLastName}`.toLowerCase();
        return (
          fullName.includes(q) ||
          item.seat.toLowerCase().includes(q) ||
          String(item.booking.id || "").toLowerCase().includes(q) ||
          String(item.booking.displayPhone || "").toLowerCase().includes(q)
        );
      });
    }

    return result;
  }, [seatEntries, paymentFilter, search]);


  const filteredOccupiedSeatSet = useMemo(
    () => new Set(filteredBookings.map((item) => String(item.seat))),
    [filteredBookings]
  );


const sortedShowBookings = useMemo(() => {
  return [...showBookings].sort((a, b) => getBookingTimestamp(b.createdAt) - getBookingTimestamp(a.createdAt));
}, [showBookings]);

const paymentSearch = useMemo(() => search.trim().toLowerCase(), [search]);

const paymentSummary = useMemo(() => summarizePayments(showBookings, retainedCash, retainedOnline),
  [showBookings, retainedCash, retainedOnline]);

const filteredPaymentBookings = useMemo(() => {
  return sortedShowBookings.filter((item) => {
    if (paymentsStatusFilter === "accredito") {
      if (!item.displayAccredito) return false;
    } else {
      if (item.displayAccredito) return paymentsStatusFilter === "all";
      if (paymentsStatusFilter !== "all" && item.displayStatus !== paymentsStatusFilter) {
        return false;
      }
    }

    if (!paymentSearch) return true;

    const fullName = `${item.displayFirstName} ${item.displayLastName}`.toLowerCase();
    const bookedBy = String(item.displayBookedBy || "").toLowerCase();
    const seatsLabel = (item.seats || []).map(String).join(" ").toLowerCase();

    return (
      fullName.includes(paymentSearch) ||
      String(item.displayEmail || "").toLowerCase().includes(paymentSearch) ||
      String(item.displayPhone || "").toLowerCase().includes(paymentSearch) ||
      bookedBy.includes(paymentSearch) ||
      seatsLabel.includes(paymentSearch)
    );
  });
}, [sortedShowBookings, paymentsStatusFilter, paymentSearch]);

const filteredPaymentTotals = useMemo(() => {
  return filteredPaymentBookings.reduce((acc, item) => {
    const seatCount = Array.isArray(item.seats) && item.seats.length ? item.seats.length : 1;
    acc.entries += 1;
    acc.seats += seatCount;
    if (item.displayPaid && !item.displayAccredito) acc.totalEuro += Number(item.displayAmountEuro || 0);
    return acc;
  }, { entries: 0, seats: 0, totalEuro: 0 });
}, [filteredPaymentBookings]);

const paymentsCollectionLabel = useMemo(() => {
  if (paymentsStatusFilter === "paid") return "online";
  if (paymentsStatusFilter === "manual_paid") return "al botteghino";
  if (paymentsStatusFilter === "manual_unpaid") return "non pagati";
  if (paymentsStatusFilter === "accredito") return "con accredito";
  return "totali";
}, [paymentsStatusFilter]);
  const selectedSeatLabel = seatDrafts.length ? seatDrafts.join(", ") : "—";

  function setFormValue(event) {
    const { name, value, type, checked } = event.target;
    setForm((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  }

  function syncSeatsField(seats) {
    const cleaned = seats.map(String);
    setSeatDrafts(cleaned);
    setForm((prev) => ({ ...prev, seats: cleaned.join(", ") }));
  }

  async function toggleBlockedSeat(seat) {
    if (blockBusy || !selectedShowId) return;
    const blocked = !blockedSeatSet.has(seat);
    setBlockBusy(true);
    try {
      await invoke("adminSetSeatBlocked",{showId:selectedShowId,seat,blocked,seatMapKey:getSeatMapKey(selectedShow)});
      setMessage("Posto "+seat+(blocked ? " bloccato." : " sbloccato."));
    } catch(error) { setMessage(error.message || "Modifica non riuscita."); }
    finally { setBlockBusy(false); }
  }

  function handleMapSeatToggle(seat) {
    if (!hasOfficialSeatMap(selectedShow)) { setMessage("Attiva la piantina ufficiale da Spettacoli per assegnare nuovi posti."); return; }
    const seatId = String(seat);
    if (blockedSeatSet.has(seatId)) { setMessage("Posto bloccato. Usa la modalità Blocca o sblocca posti per liberarlo."); return; }
    if (lockedSeatSet.has(seatId)) { setMessage(`Il posto ${seatId} è temporaneamente in acquisto. Attendi che venga liberato.`); return; }
    const booking = occupiedSeatEntries.get(seatId);

    if (booking?.subscriberId) {
      if(inArchive){openArchiveView('bookings','subscriber');setSearch(seatId);}
      else setActiveTab('subscribers');
      return;
    }
    if (booking) {
      setMessage("");
      setSeatBookingModal({ ...booking, selectedSeat: seatId });
      return;
    }

    setMessage("");
    const next = seatDrafts.includes(seatId)
      ? seatDrafts.filter((item) => item !== seatId)
      : [...seatDrafts, seatId];

    syncSeatsField(next);
  }

  const manualSeats = [...new Set(form.seats.split(',').map(seat => seat.trim()).filter(Boolean))];

  function applyReductionVerification(id, seat, verified) {
    setBookings(current => current.map(booking => {
      if (booking.id !== id || !reducedSeatPrice(booking,seat)) return booking;
      return {...booking,seatPrices:{...booking.seatPrices,[seat]:{...booking.seatPrices[seat],reductionVerified:verified}}};
    }));
  }

  function resetForm() {
    setSeatTariffs({});
    setForm(EMPTY_BOOKING_FORM);
    setSeatDrafts([]);
  }

  async function handleManualBooking(event) {
    event.preventDefault();
    if (saving) return;
    setMessage("");

    if (!selectedShow) {
      setMessage("Seleziona prima uno spettacolo.");
      return;
    }

    const seats = manualSeats;

    const invalidSeat = seats.find(seat => !allSeats.includes(seat) || lockedSeatSet.has(seat) || blockedSeatSet.has(seat));
    if (invalidSeat) { setMessage(`Il posto ${invalidSeat} non è disponibile. Controlla la selezione.`); return; }
    const invalidTakenSeat = seats.find((seat) => occupiedSeatSet.has(seat));
    if (invalidTakenSeat) {
      setMessage(`Il posto ${invalidTakenSeat} è già occupato.`);
      return;
    }

    if (!form.firstName || !form.lastName || !form.phone || seats.length === 0) {
      setMessage("Compila nome, cognome, telefono e almeno un posto.");
      return;
    }

    const prenotatoDa = (form.prenotatoDa === OTHER_BOOKER ? form.nomeAltroPrenotante : form.prenotatoDa).trim();
    if (!prenotatoDa) {
      setMessage("Indica chi sta registrando la prenotazione.");
      return;
    }

    const ticketChoices=selectedTariffs(selectedShow, seats, form.accredito ? {} : seatTariffs);
    setSaving(true);
    setSaveFeedback({phase:"pending",title:"Aggiungiamo lo spettatore…",detail:selectedShow.titolo});

    try {
      await addBooking( {
        showId: selectedShow.id,
        seatMapKey: getSeatMapKey(selectedShow),
        showTitle: selectedShow.titolo,
        spettacolo: selectedShow.titolo,
        seats,
        posto: seats[0] || "",
        ticketChoices,
        expectedReducedTopUpCents: reductionTopUp(selectedShow,ticketChoices),
        firstName: form.firstName,
        lastName: form.lastName,
        nome: form.firstName,
        cognome: form.lastName,
        email: inArchive ? "" : form.email,
        phone: form.phone,
        telefono: form.phone,
        accredito: !!form.accredito,
        prenotatoDa,
        status: form.paymentStatus,
        pagato: form.paymentStatus === "manual_paid" || form.paymentStatus === "paid",
        createdAt: new Date().toISOString(),
        source: "admin_manual",
      });

      resetForm();
      setMessage("Spettatore aggiunto correttamente.");
      setSaveFeedback({phase:"success",title:"Spettatore aggiunto!",detail:"Posti "+seats.join(", ")});
      if (!inArchive) setActiveTab("map");
    } catch (error) {
      console.error(error);
      setMessage("Errore durante il salvataggio.");
      setSaveFeedback({phase:"error",title:"Prenotazione non salvata",detail:error.message||"Riprova."});
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteBooking(bookingId) {
    setMessage("");
    setRemovingBooking(true);
    try {
      await deleteBooking(bookingId);
      setSeatDrafts([]);
      setForm((prev) => ({ ...prev, seats: "" }));
      setSeatBookingModal(null);
      setRemoveBookingModal(null);

      setMessage("Prenotazione rimossa.");
    } catch (error) {
      console.error(error);
      setMessage("Errore durante la rimozione.");
    } finally {
      setRemovingBooking(false);
    }
  }

  async function handleRemoveSeat(booking, seatId) {
    if (!booking || !seatId) return;
    setMessage("");
    setRemovingBooking(true);

    try {
      await removeSeat(booking.id, seatId);

      setSeatDrafts([]);
      setForm((prev) => ({ ...prev, seats: "" }));
      setSeatBookingModal(null);
      setRemoveBookingModal(null);

      setMessage(`Posto ${seatId} rimosso.`);
    } catch (error) {
      console.error(error);
      setMessage("Errore durante la rimozione del posto.");
    } finally {
      setRemovingBooking(false);
    }
  }

  async function handleCloseBookings() {
    if (!selectedShow) return;

    const snapshot = {
      chiuso: true,
      chiusoAt: new Date().toISOString(),
      spettacoloId: selectedShow.id,
      titolo: selectedShow.titolo,
      prenotazioni: showBookings.map((item) => ({ ...item })),
      totalePrenotazioni: showBookings.length,
    };

    const updated = {
      ...snapshotLocali,
      [selectedShow.titolo]: snapshot,
    };

    saveLocalSnapshots(updated);
    setSnapshotLocali(updated);

    try {
      await saveShow(selectedShow.id, {
        prenotazioniChiuse: true,
        prenotazioniChiuseAt: new Date().toISOString(),
      });
      setMessage("Prenotazioni chiuse.");
    } catch (error) {
      console.error(error);
      setMessage("Snapshot locale salvato, ma il database non è stato aggiornato.");
    }
  }

  async function confirmReopen() {
    try { await reauthenticate(reopenPassword); } catch {
      setReopenError("Inserisci la password del tuo account amministratore.");
      return;
    }

    if (!selectedShow) return;

    const updated = { ...snapshotLocali };
    delete updated[selectedShow.titolo];
    saveLocalSnapshots(updated);
    setSnapshotLocali(updated);

    try {
      await saveShow(selectedShow.id, {
        prenotazioniChiuse: false,
      });
      setMessage("Prenotazioni riaperte.");
      setReopenModal(false);
      setReopenPassword("");
      setReopenError("");
    } catch (error) {
      console.error(error);
      setMessage("Errore riapertura.");
    }
  }

  function handleToggleShowBookings() {
    if (!selectedShow) return;
    if (selectedShow.prenotazioniChiuse || snapshotSpettacolo?.chiuso) {
      setReopenModal(true);
      return;
    }
    handleCloseBookings();
  }

  function handleExportSpettatoriPDF() {
    if (!selectedShow) {
      setMessage("Seleziona prima uno spettacolo.");
      return;
    }

    const docPdf = new jsPDF({orientation:'landscape'});
    const title = selectedShow.titolo || "Spettacolo";
    const showDateTime = formatDateTime(selectedShow.data);
    const currency = new Intl.NumberFormat('it-IT', {style: 'currency', currency: 'EUR'});
    const amountColumn = isAuditorium(selectedShow) ? 7 : 6;
    const rows = [...seatEntries].sort(compareSeatEntries).map((entry) => {
      const rowLabel = entry.seatMeta?.rowLabel || "-";
      const seatNumber = entry.seatMeta?.seatNumber || entry.seat || "-";
      const contacts = [normalizePhone(entry.booking.displayPhone), entry.booking.displayEmail].filter(Boolean).join("\n") || "-";
      const pagamentoFinale = entry.booking.displayAccredito ? "–" : getPaymentLabel(entry.booking);

      return [
        (entry.booking.displayLastName || "-") + (entry.booking.displayAccredito ? " (accredito)" : ""),
        entry.booking.displayFirstName || "-",
        `${seatNumber} (Fila ${rowLabel})`,
        contacts,
        entry.booking.displayBookedBy || "-",
        pagamentoFinale,
        ...(isAuditorium(selectedShow)?[entry.booking.ticketCollectedSeats?.[entry.seat]===true?"Ritirato":"Non ritirato"]:[]),
        currency.format(entry.paidCents / 100),
      ];
    });

    docPdf.setFontSize(16);
    docPdf.text(`Elenco spettatori - ${title}`, 14, 18);
    docPdf.setFontSize(10);
    docPdf.text(`Data e orario: ${showDateTime}`, 14, 26);
    docPdf.text(`Totale posti prenotati: ${rows.length}`, 14, 32);
    docPdf.text(`Pagati online: ${paymentSummary.onlineSeats}    Pagati al botteghino: ${paymentSummary.manualSeats}    Accrediti: ${paymentSummary.accreditiSeats}    Abbonati: ${paymentSummary.subscriberSeats}    Da pagare: ${paymentSummary.unpaidSeats}`, 14, 38);
    autoTable(docPdf, {
      startY: 44,
      head: [["Cognome", "Nome", "Posto", "Telefono / email", "Prenotato da", "Pagamento", ...(isAuditorium(selectedShow)?["Biglietto"]:[]), "Importi"]],
      body: rows,
      foot: [
        ...(retainedRevenue > 0 ? [
          [{content: 'Totale posti in elenco', colSpan: amountColumn}, currency.format(seatEntries.reduce((n, entry) => n + entry.paidCents, 0) / 100)],
          [{content: 'Incasso trattenuto per disdette', colSpan: amountColumn}, currency.format(retainedRevenue)],
        ] : []),
        [{content: 'Incasso totale', colSpan: amountColumn}, currency.format(paymentSummary.totalEuro)],
      ],
      showFoot: 'lastPage',
      footStyles: {fillColor: [26, 26, 26], halign: 'right'},
      margin: { left: 14, right: 14 },
      rowPageBreak: "avoid",
      styles: { fontSize: 9, cellPadding: 2, overflow: "linebreak", valign: "middle" },
      headStyles: { fillColor: [26, 26, 26] },
      columnStyles: {
        0: {fontStyle: 'bold'},
        3: {cellWidth: 55},
        [amountColumn]: {cellWidth: 26, halign: 'right'},
      },
    });

    docPdf.save(`elenco-spettatori-${slugify(title)}.pdf`);
  }

  function handleExportPiantinaPDF() {
    if (!selectedShow) {
      setMessage("Seleziona prima uno spettacolo.");
      return;
    }

    if (!hasOfficialSeatMap(selectedShow)) { setMessage("Attiva la piantina ufficiale per esportare questa data."); return; }
    const plan = getSeatPlan(seatMap);
    const docPdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageWidth = docPdf.internal.pageSize.getWidth();
    const pageHeight = docPdf.internal.pageSize.getHeight();
    const margin = 12;
    const title = selectedShow.titolo || "Spettacolo";

    docPdf.setFontSize(15);
    docPdf.setTextColor(0, 0, 0);
    const titleLines = docPdf.splitTextToSize("Piantina - " + title, pageWidth - 2 * margin).slice(0, 2);
    docPdf.text(titleLines, margin, 13);
    const dateY = 14 + 5.5 * titleLines.length;
    docPdf.setFontSize(10);
    docPdf.text(formatShowSchedule(selectedShow.data), margin, dateY);

    const top = dateY + 4;
    const scale = Math.min((pageWidth - margin * 2) / plan.width, (pageHeight - top - 15) / plan.height);
    const originX = (pageWidth - plan.width * scale) / 2;
    const x = value => originX + value * scale;
    const y = value => top + value * scale;
    const boxW = plan.seatWidth * scale;
    const boxH = plan.seatHeight * scale;
    const seatFont = Math.min(9, boxH * 1.28);

    docPdf.setFillColor(48, 23, 35);
    const stageWidth = plan.stageWidth * scale;
    docPdf.roundedRect(x(plan.stageX) - stageWidth / 2, y(plan.stageY) - 3, stageWidth, 6, 1, 1, "F");
    docPdf.setFontSize(9);
    docPdf.setTextColor(255,255,255);
    docPdf.text("PALCOSCENICO", x(plan.stageX), y(plan.stageY), { align:"center", baseline:"middle" });

    for (const row of plan.rows) {
      docPdf.setFont("helvetica", "bold");
      docPdf.setFontSize(8);
      docPdf.setTextColor(65,20,39);
      for (const labelX of [row.leftLabelX, plan.rightLabelX]) {
        docPdf.text(row.label, x(labelX), y(row.y), { align:"center", baseline:"middle" });
      }
      for (const seat of row.seats) {
        const booking = occupiedSeatEntries.get(seat.id);
        const subscriber = Boolean(booking?.subscriberId);
        const paid = booking?.displayPaid || subscriber;
        const status = adminSeatStates[seat.id];
        const fill = booking ? (paid ? [25,25,25] : [195,195,195])
          : status === "blocked" ? [232,196,171] : seat.accessible ? [250,225,171] : [255,255,255];
        docPdf.setFillColor(...fill);
        docPdf.setTextColor(...(paid ? [255,255,255] : [0,0,0]));
        docPdf.setDrawColor(...(seat.accessible ? [146,92,28] : [85,65,75]));
        docPdf.setLineWidth(seat.accessible ? 0.35 : 0.13);
        const centerX = x(seat.x), centerY = y(seat.y);
        docPdf.roundedRect(centerX - boxW / 2, centerY - boxH / 2, boxW, boxH, 0.6, 0.6, "FD");
        if (subscriber) drawPdfStar(docPdf, centerX + boxW * 0.34, centerY - boxH * 0.27, boxH * 0.18);
        const surname = String(booking?.displayLastName || booking?.cognome || "").trim().toUpperCase();
        docPdf.setFontSize(seatFont);
        docPdf.text(getSeatNumberOnly(seat.id), centerX, centerY - (surname ? boxH * 0.18 : 0), { align:"center", baseline:"middle" });
        if (surname) {
          docPdf.setFontSize(Math.min(7, boxH * 1.04));
          let short = surname;
          while (short.length > 1 && docPdf.getTextWidth(short === surname ? short : short + "…") > boxW - 0.7) {
            short = short.slice(0, -1);
          }
          docPdf.text(short === surname ? short : short + "…", centerX, centerY + boxH * 0.23, { align:"center", baseline:"middle" });
        }
      }
    }

    docPdf.setTextColor(58,38,53);
    docPdf.setFontSize(8);
    if (plan.aisleY) docPdf.text("CORRIDOIO TRASVERSALE", x(plan.stageX), y(plan.aisleY), { align:"center", baseline:"middle" });
    docPdf.text("INGRESSO", x(plan.stageX), y(plan.entranceY), { align:"center", baseline:"middle" });

    const legendY = y(plan.height) + 2;
    drawLegend(docPdf, margin, legendY, [255,255,255], "Libero");
    drawLegend(docPdf, margin + 44, legendY, [25,25,25], "Pagato");
    drawLegend(docPdf, margin + 88, legendY, [195,195,195], "Non pagato");
    drawLegend(docPdf, margin + 132, legendY, [232,196,171], "Bloccato");
    drawLegend(docPdf, margin + 176, legendY, [250,225,171], "PMR · Riservato");
    drawLegend(docPdf, margin + 223, legendY, [25,25,25], "Abbonato", true);
    docPdf.save(`piantina-${slugify(title)}.pdf`);
  }

  const showClosed = started || selectedShow?.attivo === false || !!selectedShow?.prenotazioniChiuse || !!snapshotSpettacolo?.chiuso;

  return (
    <AdminLoginGate>
      <AdminShell venue={venue} activeTab={activeTab} onNavigate={navigate} logout={logout} connection={connection} notifications={notifications}>
        {saveFeedback&&<AdminSaveModal state={saveFeedback} onClose={()=>setSaveFeedback(null)}/>}
        <button type="button" hidden={activeTab !== 'payments'} className="sa-primary sa-reconcile" disabled={reconciling} onClick={reconcilePayments}>
          {reconciling ? 'Verifica in corso…' : 'Verifica pagamenti in sospeso'}
        </button>
      <div className="space-y-4 md:space-y-5">
      <div className="sa-legacy sa-show-selector" hidden={["database","settings"].includes(activeTab)}>
        <section className="rounded-[26px] border border-neutral-200 bg-white p-3 shadow-sm  md:p-5">
          <div className="rounded-[22px] border border-neutral-200 bg-neutral-50 p-4">
            <div className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-red-600">
              {inArchive ? "Spettacoli passati" : "Spettacolo e data da gestire"}
            </div>

            <select
              aria-label={inArchive ? "Spettacoli passati" : "Spettacolo e data da gestire"}
              value={selectedShowId}
              disabled={saving || !selectableShows.length}
              onChange={(e) => {if(inArchive) openArchiveView('summary');setSelectedShowId(e.target.value);}}
              className="mt-2 w-full rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm font-bold text-neutral-950 outline-none focus:border-red-500"
            >
              <option value="" disabled={inArchive} className="bg-white text-neutral-500">
                Seleziona uno spettacolo
              </option>
              {selectableShows.map((show) => (
  <option key={show.id} value={show.id} className="bg-white text-neutral-950">
    {formatShowOptionLabel(show)}
  </option>
))}
            </select>

            {selectedShow && <p className="sa-current-show"><strong>{selectedShow.titolo}</strong><span>{formatDateTime(selectedShow.data)}</span>{inArchive ? <span>Concluso</span> : <span className={showClosed?'is-closed':'is-open'}>{showClosed?'Prenotazioni online chiuse':'Prenotazioni online aperte'}</span>}{started && !inArchive && <span>Botteghino attivo fino a mezzanotte, poi in Archivio</span>}</p>}

          </div>
        </section>


      </div>
      {selectedShow && cancellationError && <p role="alert">{cancellationError}</p>}
      {inArchive && dataLoaded.shows && !pastShows.length && <p className="sa-panel">Nessuno spettacolo in archivio.</p>}
      {!inArchive && !futureShows.length && pastShows.length>0 && ['map','bookings','overview','documents'].includes(activeTab) &&
        <button className="sa-text-button" onClick={()=>navigate('archive')}>Apri l’archivio delle date passate →</button>}
      {inArchive && selectedShow && <section className="sa-panel ar-archive">
        <nav aria-label="Gestione serata in archivio">
          {[['summary','Incassi e PDF'],['bookings','Gestisci spettatori'],['map','Aggiungi spettatore']].map(([key,label])=>
            <button type="button" key={key} aria-pressed={archiveView===key} disabled={saving || (key==='map'&&!hasOfficialSeatMap(selectedShow))}
              onClick={()=>openArchiveView(key)}>{label}</button>)}
        </nav>
        {archiveView!=='summary' && <p role="status">Stai modificando una data passata. Le vendite online restano chiuse.{archiveView==='map' && ' Le registrazioni in archivio non inviano email.'}</p>}
        {bookingsLoadedFor!==selectedShowId && archiveView!=='summary' && <p role="status">{connection==='error'?'Dati non disponibili. Verifica la connessione.':'Caricamento posti…'}</p>}
        {archiveView==='summary' && <>
        <h2>Incassi · {selectedShow.titolo}</h2>
        {receiptsReady ? <>
          <RevenueBreakdown summary={paymentSummary} showTotal />
          <p>Posti registrati <strong>{paymentSummary.totalSeats}</strong> · Pagati <strong>{paymentSummary.paidSeats}</strong> · Ritiri <strong>{seatEntries.filter(({booking,seat})=>booking.ticketCollectedSeats?.[seat]===true).length}</strong></p>
          <TicketBreakdown summary={paymentSummary} />
          {unpaidPickups.length>0 && <button className="ar-review" type="button" onClick={()=>openArchiveView('bookings','review')}>Controlla i ritiri senza pagamento registrato ({unpaidPickups.length}) →</button>}
          {retainedRevenue > 0 && <p>Di cui {retainedRevenue.toFixed(2).replace('.', ',')} € trattenuti per disdette.</p>}
        </> : <p role="status">{cancellationError || connection === 'error' ? 'Incassi non disponibili.' : 'Caricamento incassi…'}</p>}
        </>}
      </section>}
      {['payments','overview'].includes(activeTab)&&retainedRevenue>0&&<section className="sa-panel"><h2>Disdette già pagate</h2><p>{retainedRevenue.toFixed(2)} € di incassi conservati nello storico. I posti sono stati liberati; non è stato emesso un rimborso automatico.</p>{cancellations.filter(c=>c.retainedAmountTotal>0).map(c=><p key={c.id}>{[c.booking?.firstName||c.booking?.nome,c.booking?.lastName||c.booking?.cognome].filter(Boolean).join(' ')} · Posti {c.booking?.seats?.join(', ')} · {(c.retainedAmountTotal/100).toFixed(2)} €</p>)}</section>}
      {selectedShow && !hasOfficialSeatMap(selectedShow) && ['map','bookings','overview','documents','subscribers'].includes(activeTab) && <p className="sa-panel">Per assegnare nuovi posti a questa data, attiva la piantina ufficiale in Spettacoli. Le prenotazioni già registrate sono consultabili in Spettatori.</p>}
      {activeTab === 'overview' && <DashboardOverview receiptsReady={receiptsReady} show={selectedShow} shows={futureShows} bookings={sortedShowBookings} paymentSummary={paymentSummary} map={seatMap} occupied={occupiedSeatSet} adminSeatStates={adminSeatStates} occupiedSeatEntries={occupiedSeatEntries} lockedSeats={lockedSeatSet} loading={!dataLoaded.shows || !dataLoaded.bookings} onNavigate={setActiveTab} onSeat={id => { setActiveTab('map'); handleMapSeatToggle(id); }} />}
      {activeTab === 'subscribers' && <SubscriberPanel show={selectedShow} shows={futureShows} occupied={new Set([...occupiedSeatSet, ...blockedSeatSet])} adminSeatStates={adminSeatStates} occupiedSeatEntries={occupiedSeatEntries} subscriberSeats={subscriberSeats} locked={lockedSeatSet} ready={hasOfficialSeatMap(selectedShow) && dataLoaded.bookings && connection==='live'}/>}
      {activeTab === 'settings' && <><SiteSettingsPanel /><BoxOfficeAccess /></>}
      {activeTab === 'database' && <SpectatorDatabase company="Artenauta Teatro"/>}
          {(activeTab === 'documents' || (inArchive && archiveView==='summary')) && selectedShow && <section className="sa-panel ma-document-center"><h2>Documenti dello spettacolo</h2><div><button onClick={handleExportSpettatoriPDF} disabled={!receiptsReady}><FileText size={24}/><strong>Elenco spettatori</strong><span>Scarica PDF</span></button><button onClick={handleExportPiantinaPDF} disabled={!dataLoaded.bookings}><Download size={24}/><strong>Piantina della sala</strong><span>Scarica PDF</span></button></div></section>}
{activeTab === 'events' && <><SimpleEventTimeline key={adminVenue} venueId={adminVenue} shows={futureShows} onSelect={id=>{setSelectedShowId(id);setActiveTab('map');}}/>{selectedShow&&<section className="sa-panel sa-online-policy"><h2>Vendite online · {selectedShow.titolo}</h2><div className="mt-4 flex items-start justify-between gap-3">
                  

                  <button
                    type="button"
                    disabled={started || selectedShow.attivo===false} onClick={handleToggleShowBookings}
                    className={`inline-flex shrink-0 items-center gap-2 rounded-2xl px-3 py-2 text-[11px] font-black uppercase tracking-[0.12em] ${
                      showClosed
                        ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border border-red-200 bg-red-50 text-red-700"
                    }`}
                  >
                    {showClosed ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                    {started ? "Spettacolo iniziato · online chiuso" : showClosed ? "Riapri prenotazioni online" : "Chiudi prenotazioni online"}
                  </button>
                </div>

                <div className="mt-4 rounded-[20px] border border-neutral-200 bg-white p-3">
                  <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
                    <div>
                      <div className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-red-600">Limite prenotazioni online</div>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <label className="sa-field"><span>Numero massimo di posti online</span><input aria-label="Numero massimo di posti online"
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={onlineLimitDraft}
                        onChange={(e) => setOnlineLimitDraft(e.target.value)}
                        placeholder="Nessun limite"
                        className="w-full rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm font-bold text-neutral-950 outline-none focus:border-red-500 sm:w-[180px]"
                      /></label>

                      <button
                        type="button"
                        onClick={handleSaveOnlineLimit}
                        disabled={savingOnlineLimit}
                        className="inline-flex items-center justify-center rounded-2xl bg-red-600 px-4 py-3 text-sm font-black text-white transition hover:bg-red-700 disabled:opacity-60"
                      >
                        {savingOnlineLimit ? 'Salvataggio...' : 'Salva limite'}
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <MiniStat label="Limite online" value={onlineBookingLimit === null ? 'Illimitato' : String(onlineBookingLimit)} />
                    <MiniStat label="Pagati online" value={String(onlinePaidBookingsCount)} />
                    <MiniStat label="Posti online rimasti" value={onlineBookingRemaining === null ? '∞' : String(onlineBookingRemaining)} />
                  </div>
                </div>

                </section>}</>}
      <div className="sa-legacy" hidden={["database","settings"].includes(activeTab)}>
            {selectedShow ? (<>
        {message ? (
      <div role="status" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
        {message}
      </div>
    ) : null}

       
        {(activeTab === "map" || (inArchive && bookingsLoadedFor===selectedShowId && archiveView==="map")) ? (
      <section className="sa-booking-panel mx-auto max-w-7xl rounded-[26px] border border-neutral-200 bg-white p-3 shadow-sm md:p-5">
            <div className={`sa-booking-layout${isAuditorium(selectedShow) ? " sa-booking-layout-auditorium" : ""}`}>
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-red-600">
                      1. Scegli i posti
                    </div>
                    <div className="mt-1 text-sm font-bold text-neutral-950">
                      Puoi selezionare più posti prima di continuare. 
                    </div>
                  </div>
                  <div className="rounded-2xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-bold text-neutral-700">
                    {selectedSeatLabel}
                  </div>
                </div>

                <button type="button" className="sa-text-button" aria-pressed={blockMode} onClick={()=>{setBlockMode(!blockMode);syncSeatsField([]);}}>
                  {blockMode?'Torna alla prenotazione':'Blocca o sblocca posti'}
                </button>
                {blockMode && <p role="status">{blockBusy?'Aggiornamento del posto…':'Tocca un posto libero per bloccarlo o un posto bloccato per liberarlo.'}</p>}
                <div className="sa-booking-map-wrap">
                  <SeatMap
                    map={seatMap}
                    vipSeats={new Set((selectedShow?.vipSeats || []).map(String))}
                    lockedSeats={lockedSeatSet}
                    mode="admin"
                    adminOccupiedSeats={occupiedSeatSet} adminSeatStates={adminSeatStates} occupiedSeatEntries={occupiedSeatEntries}
                    adminPendingSeats={new Set(seatDrafts.map(String))}
                    onToggle={blockMode ? toggleBlockedSeat : handleMapSeatToggle}
                  />
                </div>
                <div className="sa-selection-summary"><p aria-live="polite">{seatDrafts.length ? <><strong>{seatDrafts.length} {seatDrafts.length===1?'posto selezionato':'posti selezionati'}</strong><span>{selectedSeatLabel}</span></> : 'Seleziona almeno un posto libero.'}</p><button type="button" disabled={!seatDrafts.length} onClick={()=>{const el=document.getElementById('admin-booking-form');el?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});el?.querySelector('input')?.focus({preventScroll:true});}}>Continua con i dati ↓</button></div>
              </div>

              <div id="admin-booking-form" tabIndex={-1} className="sa-booking-form rounded-[24px] border border-neutral-200 bg-neutral-50 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-red-600">
                      2. Dati e conferma
                    </div>
                    <div className="mt-1 text-sm font-bold text-neutral-950">
                      Seleziona i posti e inserisci i dati dello spettatore.
                    </div>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-red-200 bg-red-50 text-red-600">
                    <UserPlus2 className="h-4 w-4" />
                  </div>
                </div>

                <form onSubmit={handleManualBooking} className="grid gap-3">
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-1">
                    <label className="sa-field"><span>Nome</span><input aria-label="Nome"
                      name="firstName"
                      value={form.firstName}
                      onChange={setFormValue}
                      placeholder="Nome"
                      className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-950 outline-none focus:border-red-500"
                    /></label>
                    <label className="sa-field"><span>Cognome</span><input aria-label="Cognome"
                      name="lastName"
                      value={form.lastName}
                      onChange={setFormValue}
                      placeholder="Cognome"
                      className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-950 outline-none focus:border-red-500"
                    /></label>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-1">
                    <label className="sa-field"><span>Telefono</span><input aria-label="Telefono" type="tel" inputMode="tel"
                      name="phone"
                      value={form.phone}
                      onChange={setFormValue}
                      placeholder="Telefono"
                      className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-950 outline-none focus:border-red-500"
                    /></label>
                    {!inArchive && <label className="sa-field"><span>Email</span><input aria-label="Email" type="email"
                      name="email"
                      value={form.email}
                      onChange={setFormValue}
                      placeholder="Email"
                      className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-950 outline-none focus:border-red-500"
                    /></label>}
                  </div>

                  <label className="sa-field"><span>Posti selezionati</span><input aria-label="Posti selezionati"
                    name="seats"
                    value={form.seats}
                    onChange={setFormValue}
                    placeholder="Posti selezionati"
                    className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-950 outline-none focus:border-red-500"
                  /></label>

                  {hasReductions(selectedShow) && manualSeats.length > 0 && !form.accredito && (
                    <SeatTariffPicker show={selectedShow} seats={manualSeats} choices={seatTariffs}
                      online={form.paymentStatus === 'paid'} disabled={saving}
                      onChange={(seat, category) => setSeatTariffs(current => ({...current, [seat]:category}))} />
                  )}
                  {!form.accredito && reductionTopUp(selectedShow,selectedTariffs(selectedShow,manualSeats,seatTariffs)) > 0 && <p className="text-sm">Avvisa chi prenota che, in assenza dei requisiti, il botteghino può applicare la differenza per il posto ridotto.</p>}

                  <label className="sa-field"><span>Stato del pagamento</span><select
                    aria-label="Stato del pagamento"
                    name="paymentStatus"
                    value={form.paymentStatus}
                    onChange={setFormValue}
                    className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm font-bold text-neutral-950 outline-none focus:border-red-500"
                  >
                    {PAYMENT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value} className="bg-white text-neutral-950">
                        {option.label}
                      </option>
                    ))}
                  </select></label>

                  <label className="sa-field"><span>Prenotato da</span><select
                    name="prenotatoDa"
                    value={form.prenotatoDa}
                    onChange={setFormValue}
                    required
                    className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-950 outline-none focus:border-red-500"
                  >
                    <option value="">Seleziona un operatore</option>
                    {BOOKED_BY_OPTIONS.map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                    <option value={OTHER_BOOKER}>Altro nome</option>
                  </select></label>
                  {form.prenotatoDa === OTHER_BOOKER && (
                    <label className="sa-field"><span>Nome di chi registra la prenotazione</span><input
                      name="nomeAltroPrenotante"
                      value={form.nomeAltroPrenotante}
                      onChange={setFormValue}
                      placeholder="Nome e cognome"
                      required
                      className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-950 outline-none focus:border-red-500"
                    /></label>
                  )}

                  <label className="inline-flex items-center gap-3 rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm font-semibold text-neutral-700">
                    <input
                      type="checkbox"
                      name="accredito"
                      checked={form.accredito}
                      onChange={setFormValue}
                      className="h-4 w-4"
                    />
                    Accredito
                  </label>

                  {showClosed && <p role="status">Le prenotazioni online sono chiuse. Dal botteghino puoi comunque aggiungere spettatori ai posti disponibili.</p>}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="submit"
                      disabled={saving || !form.seats.trim()}
                      className="inline-flex items-center justify-center gap-2 rounded-2xl bg-red-600 px-4 py-3 text-sm font-black text-black disabled:opacity-50"
                    >
                      <UserPlus2 className="h-4 w-4" />
                      {saving ? "Salvataggio..." : inArchive ? "Registra in archivio" : "Conferma prenotazione"}
                    </button>

                    <button
                      type="button"
                      onClick={resetForm}
                      className="inline-flex items-center justify-center gap-2 rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm font-black text-neutral-700 hover:border-red-200 hover:bg-red-50"
                    >
                      <X className="h-4 w-4" />
                      Svuota i campi
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </section>
        ) : null}

        {(activeTab === "bookings" || (inArchive && bookingsLoadedFor===selectedShowId && archiveView==="bookings")) ? (
      <section className="spectator-list mx-auto max-w-5xl rounded-[26px] border border-neutral-200 bg-white p-4 shadow-sm  md:p-5">
            <div className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-red-600">
                    Elenco prenotazioni
                  </div>
                  {!started && <button type="button" className="sa-text-button" onClick={()=>setActiveTab("attendance")}>Richiedi conferme di presenza</button>}
                  
                </div>
                <div className="rounded-2xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-bold text-neutral-700">
                  {filteredBookings.length} posti
                </div>
              </div>

              {dataLoaded.bookings && <TicketBreakdown summary={paymentSummary} />}
              <RevenueBreakdown summary={paymentSummary} />

              <div className="grid gap-2">
                <label className="sa-field">
                  <span>Cerca spettatore</span>
                  <span className="sa-spectator-search">
                    <Search size={17} aria-hidden="true" />
                    <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
                      placeholder="Nome, posto, telefono o codice" />
                  </span>
                </label>

                <div className="flex flex-wrap gap-2">
                  {(unpaidPickups.length>0 || paymentFilter==='review') &&
                    <ChipButton active={paymentFilter==='review'} onClick={()=>setPaymentFilter('review')}>Ritirati non pagati ({unpaidPickups.length})</ChipButton>}
                  <ChipButton active={paymentFilter === "all"} onClick={() => setPaymentFilter("all")}>
                    Tutti
                  </ChipButton>
                  <ChipButton active={paymentFilter === "online"} onClick={() => setPaymentFilter("online")}>
                    Pagati online
                  </ChipButton>
                  <ChipButton active={paymentFilter === "boxoffice"} onClick={() => setPaymentFilter("boxoffice")}>
                    Pagati al botteghino
                  </ChipButton>
                  <ChipButton active={paymentFilter === "unpaid"} onClick={() => setPaymentFilter("unpaid")}>
                    Non pagati
                  </ChipButton>
                  <ChipButton active={paymentFilter === "accredito"} onClick={() => setPaymentFilter("accredito")}>
                    Accrediti
                  </ChipButton>
                  <ChipButton active={paymentFilter === 'reduced'} onClick={() => setPaymentFilter('reduced')}>Biglietti ridotti</ChipButton>
                  <ChipButton active={paymentFilter === "subscriber"} onClick={() => setPaymentFilter("subscriber")}>Abbonati</ChipButton>
                </div>
              </div>

              <details className="spectator-map overflow-hidden rounded-[24px] border border-neutral-200 bg-neutral-50 p-2 md:p-4">
                <summary>Mostra la piantina della sala</summary>

                <SeatMap
                  map={seatMap}
                    vipSeats={new Set((selectedShow?.vipSeats || []).map(String))}
                    lockedSeats={lockedSeatSet}
                  mode="admin"
                  adminOccupiedSeats={occupiedSeatSet} adminSeatStates={adminSeatStates} occupiedSeatEntries={occupiedSeatEntries}
                  adminPendingSeats={new Set()}
                  onToggle={handleMapSeatToggle}
                />
              </details>

              <div className="sa-spectator-list">
                {filteredBookings.map(({ key, booking, seat }) => (
                  <article key={key} className="sa-spectator-card">
                    <header className="sa-spectator-heading">
                      <div className="sa-spectator-person">
                        <span className="sa-spectator-seat">Posto {seat}</span>
                        <h3>{booking.displayFirstName} {booking.displayLastName}</h3>
                      </div>
                      <span className="sa-spectator-payment" data-payment={spectatorCategory(booking)}>
                        {getPaymentLabel(booking)}
                      </span>
                    </header>
                    <dl className="sa-spectator-meta">
                      {booking.displayPhone && <div><dt>Telefono</dt><dd>{booking.displayPhone}</dd></div>}
                      {booking.displayBookedBy && <div><dt>Prenotato da</dt><dd>{booking.displayBookedBy}</dd></div>}
                      {booking.beyondOnlineLimit && <div><dt>Posto oltre il limite online</dt></div>}
                    </dl>
                    <AuditoriumTicketCollection show={selectedShow} booking={booking} seat={seat}
                      showPayment={!booking.subscriberId} />
                    <ReductionCheck booking={booking} seat={seat} onSaved={applyReductionVerification} />
                    <div className="sa-spectator-actions">
                      {booking.subscriberId ? (
                        !inArchive && <button type="button" onClick={() => setActiveTab("subscribers")}>Gestisci abbonato</button>
                      ) : (
                        <>
                          <button type="button" onClick={() => setSeatBookingModal({ ...booking, selectedSeat: seat })}>
                            <CreditCard size={16} aria-hidden="true" /> Gestisci pagamento
                          </button>
                          <button type="button" className="sa-spectator-remove"
                            onClick={() => setRemoveBookingModal({ ...booking, selectedSeat: seat })}>
                            <Trash2 size={16} aria-hidden="true" /> Rimuovi posto
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                ))}

                {!filteredBookings.length ? (
                  <div className="rounded-[22px] border border-dashed border-neutral-200 bg-neutral-50 px-4 py-8 text-center text-sm font-semibold text-neutral-500">
                    Nessuna prenotazione trovata.
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}
{activeTab === "payments" ? (
  <section className="mx-auto max-w-5xl rounded-[26px] border border-neutral-200 bg-white p-3 shadow-sm md:p-5">
    <div className="space-y-4">
      <div className="overflow-hidden rounded-[28px] border border-neutral-200 bg-[radial-gradient(circle_at_top_right,_rgba(239,68,68,0.12),_transparent_38%),linear-gradient(180deg,_#ffffff_0%,_#faf7f7_100%)] p-4 sm:p-5">
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-red-600">
                Riepilogo pagamenti
              </div>
              
            </div>

            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700">
              <ReceiptText className="h-5 w-5" />
            </div>
          </div>

          <div className="rounded-[24px] border border-neutral-200 bg-white p-4 shadow-sm">
            <div className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-neutral-400">Totale incassato</div>
            <div className="mt-2 text-3xl font-black leading-none text-neutral-950 sm:text-4xl">
              {paymentSummary.totalEuro.toFixed(2)} €
            </div>
            <RevenueBreakdown summary={paymentSummary} />
            <p className="mt-2 text-xs font-semibold text-neutral-500">{paymentSummary.paidSeats} posti pagati</p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <MiniStat compact label="Online" value={`${paymentSummary.onlineEntries} mov.`} />
            <MiniStat compact label="Al botteghino" value={`${paymentSummary.manualEntries} mov.`} />
            <MiniStat compact label="Non pagati" value={`${paymentSummary.unpaidEntries} mov.`} />
            <MiniStat compact label="Accrediti" value={`${paymentSummary.accreditiSeats} posti`} />
          </div>
          <div className="mt-2 rounded-2xl border border-neutral-200 bg-white px-3 py-2.5 text-xs text-neutral-600">
            <span className="font-extrabold uppercase tracking-[0.14em] text-neutral-400">Ultimo incasso</span>
            <div className="mt-1 font-black text-neutral-950">{paymentSummary.latestPaidAt ? formatDateTime(paymentSummary.latestPaidAt) : "—"}</div>
          </div>
        </div>
      </div>

      <div className="rounded-[24px] border border-neutral-200 bg-neutral-50 p-3 sm:p-4">
        <div className="grid gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <label className="sa-field"><span>Cerca nome, email, telefono, posti</span><input aria-label="Cerca nome, email, telefono, posti"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cerca nome, email, telefono, posti"
              className="w-full rounded-2xl border border-neutral-200 bg-white py-3 pl-10 pr-4 text-sm text-neutral-950 outline-none focus:border-red-500"
            /></label>
          </div>

          <div className="-mx-1 overflow-x-auto px-1">
            <div className="flex min-w-max gap-2">
              <ChipButton active={paymentsStatusFilter === "all"} onClick={() => setPaymentsStatusFilter("all")}>
                Tutti
              </ChipButton>
              <ChipButton active={paymentsStatusFilter === "paid"} onClick={() => setPaymentsStatusFilter("paid")}>
                Online
              </ChipButton>
              <ChipButton active={paymentsStatusFilter === "manual_paid"} onClick={() => setPaymentsStatusFilter("manual_paid")}>
                Al botteghino
              </ChipButton>
              <ChipButton active={paymentsStatusFilter === "manual_unpaid"} onClick={() => setPaymentsStatusFilter("manual_unpaid")}>
                Non pagati
              </ChipButton>
              <ChipButton active={paymentsStatusFilter === "accredito"} onClick={() => setPaymentsStatusFilter("accredito")}>
                Accrediti
              </ChipButton>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-white bg-white px-3 py-2">
              <div className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-neutral-400">Movimenti</div>
              <div className="mt-1 text-sm font-black text-neutral-950">{filteredPaymentTotals.entries}</div>
            </div>
            <div className="rounded-2xl border border-white bg-white px-3 py-2">
              <div className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-neutral-400">Posti</div>
              <div className="mt-1 text-sm font-black text-neutral-950">{filteredPaymentTotals.seats}</div>
            </div>
            <div className="rounded-2xl border border-white bg-white px-3 py-2">
              <div className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-neutral-400">Totale</div>
              <div className="mt-1 text-sm font-black text-neutral-950">{filteredPaymentTotals.totalEuro.toFixed(2)} €</div>
            </div>
          </div>
        </div>
      </div>

      {filteredPaymentBookings.length ? (
        <div className="grid gap-3">
          {filteredPaymentBookings.map((booking) => (
            <article
              key={booking.id}
              className="overflow-hidden rounded-[22px] border border-neutral-200 bg-[linear-gradient(180deg,_#ffffff_0%,_#fafafa_100%)] p-3 shadow-sm transition hover:border-red-200 sm:rounded-[24px] sm:p-4"
            >
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="min-w-0 text-base font-black text-neutral-950">
                        {booking.displayFirstName || "—"} {booking.displayLastName || ""}
                      </h3>

                      <span
                        className={`inline-flex max-w-full items-center rounded-full border px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] ${
                          booking.displayAccredito
                            ? getAccreditoBadgeClasses()
                            : getPaymentBadgeClasses(booking.displayStatus)
                        }`}
                      >
                        {getPaymentLabel(booking)}
                      </span>
                    </div>

                    <div className="mt-2 grid gap-1.5 text-xs text-neutral-600 sm:text-sm">
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
                        <span className="font-semibold text-neutral-500">Telefono:</span>
                        <span className="break-all">{booking.displayPhone || "Non disponibile"}</span>
                      </div>

                      <div className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
                        <span className="font-semibold text-neutral-500">Email:</span>
                        <span className="break-all">{booking.displayEmail || "Non disponibile"}</span>
                      </div>

                      <div className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
                        <span className="font-semibold text-neutral-500">Prenotato da:</span>
                        <span className="break-all">{booking.displayBookedBy || "—"}</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:min-w-[190px] sm:grid-cols-1">
                    <div className="rounded-[18px] border border-neutral-200 bg-neutral-50 px-3 py-2.5">
                      <div className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-neutral-400">Importo</div>
                      <div className="mt-1 text-sm font-black text-neutral-950">
                        {booking.displayAccredito
                          ? "Accredito"
                          : booking.displayPaid
                          ? `${Number(booking.displayAmountEuro || 0).toFixed(2)} €`
                          : "Da incassare"}
                      </div>
                    </div>

                    <div className="rounded-[18px] border border-neutral-200 bg-neutral-50 px-3 py-2.5">
                      <div className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-neutral-400">Data / Ora</div>
                      <div className="mt-1 text-xs font-black leading-snug text-neutral-950 sm:text-sm">
                        {formatDateTime(booking.createdAt)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-[18px] border border-neutral-200 bg-neutral-50 p-3">
                  <div className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-neutral-400">Posti</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(booking.seats || []).length ? (
                      booking.seats.map((seat) => (
                        <span
                          key={`${booking.id}-${seat}`}
                          className="inline-flex min-h-7 items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-bold leading-none text-red-700"
                        >
                          {seat}
                        </span>
                      ))
                    ) : (
                      <span className="text-sm text-neutral-500">-</span>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-[24px] border border-dashed border-neutral-300 bg-neutral-50 px-4 py-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
            <CreditCard className="h-6 w-6" />
          </div>
          <div className="mt-4 text-sm font-black text-neutral-950">
            Nessun movimento {paymentsCollectionLabel}
          </div>
          <p className="mt-1 text-sm text-neutral-500">
            Prova a cambiare filtro oppure cerca con nome, telefono o email.
          </p>
        </div>
      )}
    </div>
  </section>
) : null}

{activeTab === 'attendance' && dataLoaded.bookings && <CashAttendancePanel key={selectedShow.id} show={selectedShow} bookings={sortedShowBookings} />}
{activeTab === 'attendance' && !dataLoaded.bookings && <p role="status">Caricamento prenotazioni…</p>}
{activeTab === "sms" && <ShowReminderPanel key={`reminder-${selectedShow.id}`} show={selectedShow} bookings={sortedShowBookings} />}
{activeTab === "sms" && <ManualSmsPanel key={`manual-sms-${selectedShow.id}`} show={selectedShow} bookings={sortedShowBookings} />}
  </>
) : null}
        {seatBookingModal ? (
          <BookingDialog label="Dettagli prenotazione" onDismiss={() => setSeatBookingModal(null)}>
            <div className="sa-booking-dialog-content">
              <div className="shrink-0 border-b border-neutral-200 bg-gradient-to-r from-white via-amber-300/10 to-red-500/10 px-3 pb-3 pt-2.5 sm:px-4 sm:pb-4 sm:pt-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-[9px] font-extrabold uppercase tracking-[0.22em] text-red-600">
                      Dettaglio posto occupato
                    </div>
                    <h3 className="mt-1 pr-2 text-lg font-black leading-tight text-neutral-950 sm:text-xl">
                      Posto {seatBookingModal.selectedSeat || seatBookingModal.seats[0] || "-"}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSeatBookingModal(null)}
                    aria-label="Chiudi dettaglio posto"
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-neutral-200 bg-white text-neutral-950"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="sa-booking-dialog-scroll">
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 gap-2">
                    <div className="rounded-2xl border border-neutral-200 bg-white p-3">
                      <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-neutral-400">
                        Nome e cognome
                      </div>
                      <div className="mt-1 break-words text-sm font-bold text-neutral-950">
                        {`${seatBookingModal.displayFirstName || "-"} ${seatBookingModal.displayLastName || ""}`.trim() || "-"}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-neutral-200 bg-white p-3">
                      <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-neutral-400">
                        Telefono
                      </div>
                      <div className="mt-1 break-all text-sm font-bold text-neutral-950">
                        {seatBookingModal.displayPhone || "-"}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-neutral-200 bg-white p-3">
                      <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-neutral-400">
                        Email
                      </div>
                      <div className="mt-1 break-all text-sm font-bold text-neutral-950">
                        {seatBookingModal.displayEmail || "-"}
                      </div>
                    </div>
                  </div>

                  <div className={`rounded-[20px] border p-3 ${getPaymentTone(seatBookingModal)}`}>
                    <div className="text-[10px] font-extrabold uppercase tracking-[0.18em]">
                      Stato pagamento
                    </div>
                    <div className="mt-1.5 break-words text-sm font-black sm:text-base">
                      {getPaymentLabel(seatBookingModal)}
                    </div>
                  </div>
                  <p className="break-all text-xs">Codice prenotazione <strong>{seatBookingModal.id}</strong></p>
                  <ReductionCheck key={"reduction:" + seatBookingModal.id + ":" + seatBookingModal.selectedSeat}
                    booking={showBookings.find(booking=>booking.id===seatBookingModal.id)}
                    seat={seatBookingModal.selectedSeat} onSaved={applyReductionVerification} />
                  <SeatStatusEditor
                    key={'payment:' + seatBookingModal.id + ':' + seatBookingModal.selectedSeat}
                    booking={seatBookingModal}
                    onSaved={(status) => {
                      setSeatBookingModal(null);
                      setMessage(`Posto ${seatBookingModal.selectedSeat} aggiornato: ${status}.`);
                    }}
                  />
                </div>
              </div>

              <div className="shrink-0 border-t border-neutral-200 bg-white/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur sm:px-4 sm:pb-4">
                <div className="grid grid-cols-1 gap-2">
                  <AuditoriumTicketCollection show={selectedShow} booking={seatBookingModal} seat={seatBookingModal.selectedSeat} showPayment={false}/>
                  <button
                    type="button"
                    onClick={() => setRemoveBookingModal(seatBookingModal)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-500/10 px-3 py-2.5 text-sm font-black text-red-700"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" />
                    <span className="text-center leading-tight">Rimuovi posto</span>
                  </button>
                </div>
              </div>
            </div>
          </BookingDialog>
        ) : null}

        {removeBookingModal ? (
          <BookingDialog label="Conferma rimozione posto" onDismiss={() => {if(!removingBooking)setRemoveBookingModal(null);}}>
            <div className="sa-booking-dialog-scroll sa-booking-removal">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-300">
                <Trash2 className="h-6 w-6" />
              </div>

              <h3 className="text-center text-2xl font-black">
                Rimuovere il posto?
              </h3>

              <p className="mt-3 text-center text-sm leading-6 text-neutral-600">
                {isOnlinePaidBooking(removeBookingModal)
                  ? "Questo posto risulta pagato online. Sicuro di voler rimuovere solo questo posto?"
                  : "Confermi la rimozione del solo posto selezionato?"}
              </p>

              <div className="mt-4 rounded-2xl border border-neutral-200 bg-white p-4 text-sm">
                <div className="font-black text-neutral-950">
                  {removeBookingModal.displayFirstName} {removeBookingModal.displayLastName}
                </div>
                <div className="mt-1 text-neutral-600">
                  Posto: {removeBookingModal.selectedSeat || removeBookingModal.seats?.[0] || "-"}
                </div>
                <div className="mt-1 text-neutral-600">
                  {getPaymentLabel(removeBookingModal)}
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRemoveBookingModal(null)}
                  className="rounded-full border border-neutral-200 bg-white px-4 py-3 font-bold text-neutral-950"
                >
                  Annulla
                </button>

                <button
                  type="button"
                  disabled={removingBooking}
                  onClick={() => handleRemoveSeat(removeBookingModal, removeBookingModal.selectedSeat || removeBookingModal.seats?.[0])}
                  className="rounded-full bg-gradient-to-r from-red-600 to-orange-500 px-4 py-3 font-bold text-neutral-950 disabled:opacity-50"
                >
                  {removingBooking ? "Rimozione..." : "Conferma"}
                </button>
              </div>
            </div>
          </BookingDialog>
        ) : null}
        {reopenModal ? (
          <div data-admin-dialog role="dialog" aria-modal="true" aria-label="Riapri prenotazioni" className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
            <div className="w-full max-w-sm rounded-t-[30px] border border-yellow-300/30 bg-[linear-gradient(180deg,#fff7dc_0%,#ffffff_100%)] p-4 text-black shadow-[0_0_60px_rgba(0,0,0,0.45)] sm:rounded-[30px] sm:p-6">
              <div className="mb-4 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 to-red-500 text-3xl shadow-lg">
                  🔐
                </div>
                <h2 className="text-2xl font-black text-red-700">Riapri prenotazioni</h2>
                <p className="mt-2 text-sm text-zinc-700">
                  Inserisci la password per riaprire <strong>{selectedShow?.titolo}</strong>.
                </p>
              </div>

              <label className="sa-field"><span>Inserisci password</span><input aria-label="Inserisci password"
                type="password"
                value={reopenPassword}
                onChange={(e) => {
                  setReopenPassword(e.target.value);
                  setReopenError("");
                }}
                placeholder="Inserisci password"
                className="w-full rounded-2xl border border-zinc-300 bg-white px-4 py-3 text-base text-black outline-none focus:border-red-500"
              /></label>

              {reopenError ? (
                <p className="mt-2 text-sm font-semibold text-red-600">{reopenError}</p>
              ) : null}

              <div className="mt-5 flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setReopenModal(false);
                    setReopenPassword("");
                    setReopenError("");
                  }}
                  className="flex-1 rounded-full bg-zinc-300 px-4 py-3 font-bold text-black"
                >
                  Annulla
                </button>

                <button
                  type="button"
                  onClick={confirmReopen}
                  className="flex-1 rounded-full bg-gradient-to-r from-red-600 to-orange-500 px-4 py-3 font-bold text-neutral-950 shadow-lg"
                >
                  Conferma
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
      </div>
      </AdminShell>
    </AdminLoginGate>
  );
}
