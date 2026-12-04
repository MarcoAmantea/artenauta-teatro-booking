import { isStaffPreview } from './lib/staffPreview';
import EveningGuide from './pages/EveningGuide';
import CheckoutCancellation from './components/CheckoutCancellation';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import PublicNav from './components/PublicNav';
import HomePage from './pages/HomePage';
import PublicBookingPage from './pages/PublicBookingPage';
import SuccessPage from './pages/SuccessPage';
const AdminPage = lazy(() => import('./pages/AdminPage'));
import { AdminAuthProvider } from './context/AdminAuthContext';
import WelcomePageIntro from "./pages/WelcomePageIntro";
import TheatreFooter from './components/TheatreFooter';
import { useSoundtrack } from './components/Soundtrack';
import { configured } from './lib/firebase';
import './artenauta.css';
import './welcome-stage.css';
const demo = !configured && import.meta.env.DEV;

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const soundtrack = useSoundtrack();
  const [curtain, setCurtain] = useState('');
  const transitionTimers = useRef([]);
  const entering = useRef(false);
  const main = useRef(null);
  const isAdminRoute = location.pathname === '/admin';
  const welcome = location.pathname === '/';
  const pauseMusic = isAdminRoute || welcome;

  useEffect(() => { window.scrollTo(0,0); }, [location.pathname]);
  useEffect(() => {
    if (pauseMusic) soundtrack.pause();
  }, [pauseMusic]);
  useEffect(() => () => transitionTimers.current.forEach(clearTimeout), []);

  function enterTheatre() {
    if (entering.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      soundtrack.start();
      navigate('/home');
      return;
    }
    entering.current = true;
    setCurtain('closed');
    // Keep playback inside the visitor's click so mobile browsers can allow it.
    soundtrack.start();
    transitionTimers.current = [
      setTimeout(() => { navigate('/home'); setCurtain('opening'); }, 170),
      setTimeout(() => {
        setCurtain('');
        entering.current=false;
        main.current?.focus({preventScroll:true});
      }, 1450),
    ];
  }

  return (
    <AdminAuthProvider>
      <CheckoutCancellation />
      <div id="top" className={isAdminRoute ? 'min-h-screen bg-white text-black' : welcome ? 'cinematic-public ar-landing-shell' : 'min-h-screen cinematic-public'}>
        {!isAdminRoute && !welcome && <PublicNav soundtrack={soundtrack} />}
        {isStaffPreview() && !isAdminRoute && <p className="ar-demo-banner">Anteprima staff · Prenotazioni disattivate · <a href="/anteprima-staff/esci">Esci</a></p>}
        {demo && !isAdminRoute && !welcome && <p className="ar-demo-banner">Anteprima locale · Spettacoli di esempio</p>}
        <main ref={main} tabIndex={-1} className={isAdminRoute || welcome ? undefined : 'mx-auto max-w-7xl px-4 py-6 md:px-6 md:py-8'}>
          <Suspense fallback={<p role="status">Caricamento…</p>}>
            <Routes>
              <Route path="/" element={<WelcomePageIntro onEnter={enterTheatre} entering={!!curtain} />} />
              <Route path="/home" element={<HomePage />} />
              <Route path="/s" element={<EveningGuide />} />
              <Route path="/prenota" element={<PublicBookingPage soundtrack={soundtrack} />} />
              <Route path="/success" element={<SuccessPage />} />
              <Route path="/admin" element={configured ? <AdminPage /> : <section className="ar-welcome"><h1>Area riservata</h1><p>Collega Firebase per accedere al pannello del Teatro Diana.</p></section>} />
            </Routes>
          </Suspense>
        </main>
        {!isAdminRoute && !welcome && <TheatreFooter />}
        {soundtrack.element}
        {curtain && <div className={`ar-stage-curtain is-${curtain}`} aria-hidden="true">
          <div className="ar-stage-panel ar-stage-left" />
          <div className="ar-stage-panel ar-stage-right" />
          <div className="ar-stage-valance" />
        </div>}
      </div>
    </AdminAuthProvider>
  );
}
