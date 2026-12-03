import { Link } from 'react-router-dom';
import { address, directions, theatre } from '../lib/brand.mjs';
export default function EveningGuide(){
  return <section className="ar-welcome"><h1>La tua serata al Diana</h1><p>{theatre}</p><p>{address}</p><a className="ar-cta" href={directions}>Apri le indicazioni</a>
    <p>Botteghino <a href="tel:+393287892486">+39 328 789 2486</a></p>
    <p><a href="mailto:teatrocomunalediananocera@gmail.com">Scrivi al botteghino</a></p><Link to="/home">Torna al cartellone</Link>
  </section>;
}
