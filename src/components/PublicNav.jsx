import { useState } from "react";
import { Link } from "react-router-dom";
import { Menu, X, Search, UserRound } from 'lucide-react';
import MusicControl from './Soundtrack';

export default function PublicNav({soundtrack}) {
  const [open, setOpen] = useState(false);
  return (
    <header className="sa-nav">
      <Link to="/" className="sa-brand ar-nav-brand" onClick={() => setOpen(false)}>
        <img src="/logo-compagnia.png" alt="Artenauta Teatro · Benvenuto" width="88" height="56" />
      </Link>
      <nav
        aria-label="Navigazione principale"
        className={open ? "sa-links is-open" : "sa-links"}
      >
        <Link to="/home?categoria=programma#cartellone" onClick={() => setOpen(false)}>
          In programmazione
        </Link>
        <Link
          to="/home?categoria=prossimamente#cartellone"
          onClick={() => setOpen(false)}
        >
          Prossimamente
        </Link>
        <Link
          to="/home?categoria=speciali#cartellone"
          onClick={() => setOpen(false)}
        >
          Eventi speciali
        </Link>
      </nav>
      <div className="sa-nav-actions">
        <MusicControl soundtrack={soundtrack} />
        <Link to="/home?cerca=1#cartellone" aria-label="Cerca uno spettacolo">
          <Search size={20} />
        </Link>
        <Link to="/admin" aria-label="Area amministrazione">
          <UserRound size={20} />
        </Link>
        <button
          className="sa-menu"
          aria-label={open ? "Chiudi menu" : "Apri menu"}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}
