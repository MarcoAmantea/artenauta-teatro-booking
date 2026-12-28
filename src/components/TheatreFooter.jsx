import { isStaffPreview } from '../lib/staffPreview';
import { ArrowUp, MapPin } from 'lucide-react';
import { FaFacebook, FaGlobe, FaInstagram } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { address, directions, website } from '../lib/brand.mjs';

const socials = [
  { href:import.meta.env.VITE_INSTAGRAM_URL || 'https://instagram.com', label:'Instagram', Icon:FaInstagram },
  { href:'https://www.facebook.com/artenauta.teatro/', label:'Facebook', Icon:FaFacebook },
  { href:website, label:'Sito ufficiale', Icon:FaGlobe },
];

export default function TheatreFooter() {
  return (
    <footer className="theatre-footer ar-footer">
      <div className="ar-footer-inner">
        <div className="ar-footer-top">
          <div className="ar-footer-brand">
            <Link to="/"><img src="/logo-compagnia.png" alt="Artenauta Teatro" width="144" height="93" /></Link>
            <p>Direzione artistica di Simona Tortora</p>
          </div>
          <div className="ar-social">
            {socials.map(({href,label,Icon})=>(
              <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label}><Icon size={20}/></a>
            ))}
          </div>
          <div className="ar-footer-actions">
            <a className="ar-back-top" href="#top">Torna su <ArrowUp size={16}/></a>
            <a className="ar-footer-credit" href="https://marcoamantea.it" target="_blank" rel="noopener noreferrer">
              Piattaforma realizzata da <strong>Marco Amantea Web Developer</strong>
            </a>
          </div>
        </div>
        <div className="ar-footer-contacts">
          <address>
            <h2>Artenauta Teatro</h2>
            <a href="mailto:infoartenautateatro@gmail.com">infoartenautateatro@gmail.com</a>
            <a href="tel:+393394212114">+39 339 4212114</a>
            <a href="tel:+393205591797">+39 320 5591797</a>
          </address>
          <address>
            <h2>Botteghino Teatro Diana</h2>
            <a href="mailto:teatrocomunalediananocera@gmail.com">teatrocomunalediananocera@gmail.com</a>
            <a href="tel:+393287892486">+39 328 789 2486</a>
            <a href={directions} target="_blank" rel="noopener noreferrer"><MapPin size={16}/>{address}</a>
          </address>
        </div>
        <div className="ar-footer-bottom">
          <span>© {new Date().getFullYear()} Artenauta Teatro</span><a href="/privacy.html" target="_blank" rel="noopener">Privacy</a>
          <a href="/condizioni.html" target="_blank" rel="noopener">Condizioni di prenotazione</a>
          <Link to="/admin">Area riservata</Link>
          {isStaffPreview() && <a href="/accesso-staff/esci">Esci</a>}
        </div>
      </div>
    </footer>
  );
}
