import { ArrowLeft, ArrowRight } from 'lucide-react';

export default function SceneControls({ index, total, onChange, item }) {
  if (total < 2) return null;
  const number = value => String(value).padStart(2, '0');
  return (
    <div className="ar-scenes" role="group" aria-label={item === 'Foto' ? 'Foto di scena' : 'Spettacoli in evidenza'}>
      <span className="ar-scenes-count" aria-hidden="true">
        {number(index + 1)} <i /> {number(total)}
      </span>
      <button type="button" aria-label={item + ' precedente'} onClick={() => onChange((index + total - 1) % total)}>
        <ArrowLeft size={20} aria-hidden="true" />
      </button>
      <button type="button" aria-label={item === 'Foto' ? 'Foto successiva' : 'Spettacolo successivo'} onClick={() => onChange((index + 1) % total)}>
        <ArrowRight size={20} aria-hidden="true" />
      </button>
    </div>
  );
}
