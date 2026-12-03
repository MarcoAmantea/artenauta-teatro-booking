import AuditoriumSeatMap from './AuditoriumSeatMap';
import SeatViewport from './SeatViewport';

function getSeatStatus({ id, reservedSeats, lockedSeats, selectedSeats, adminOccupiedSeats, adminPendingSeats, mode }) {
  const isReserved = reservedSeats?.has?.(id) || adminOccupiedSeats?.has?.(id);
  const isLocked = lockedSeats?.has?.(id);
  const isSelected = Array.isArray(selectedSeats) && selectedSeats.includes(id);
  const isPending = adminPendingSeats?.has?.(id);

  if (mode === 'admin') {
    return {
      isReserved,
      isLocked,
      isSelected: false,
      isPending,
      disabled: false,
    };
  }

  return {
    isReserved,
    isLocked,
    isSelected,
    isPending: false,
    disabled: isReserved || isLocked,
  };
}

export default function SeatMap({
  map,
  selectedSeats = [],
  reservedSeats,
  lockedSeats,
  subscriberSeats,
  onToggle,
  mode = 'public',
  adminOccupiedSeats,
  adminPendingSeats,
}) {
  const safeMap = Array.isArray(map) && map.length ? map : [[null]];
  if (safeMap.flat().some(seat => /^[A-Z]\d+$/.test(String(seat)))) return <AuditoriumSeatMap map={safeMap} selectedSeats={selectedSeats} reservedSeats={reservedSeats} lockedSeats={lockedSeats} subscriberSeats={subscriberSeats} onToggle={onToggle} />;
  const maxCols = Math.max(...safeMap.map((row) => row.length), 1);

  const content = (
    <section className={`w-full ${mode === 'admin' ? '' : 'cinema-seat-map'}`}>
      <div className="mb-3 flex justify-center">
  <div className="inline-flex items-center justify-center rounded-full border border-red-200 bg-red-50 px-6 py-2 text-[11px] font-black uppercase tracking-[0.34em] text-red-700 shadow-sm sm:text-xs">
    PALCO
  </div>
</div>

      <div className="w-full rounded-[20px] bg-white px-2 py-3 sm:px-4 sm:py-4">
        <div
          className="mx-auto grid w-full max-w-none"
          style={{
            gridTemplateColumns: `repeat(${maxCols}, minmax(0, 1fr))`,
            gap: 'clamp(1px, 0.55vw, 5px)',
          }}
        >
          {safeMap.flatMap((row, rowIndex) =>
            row.map((seat, seatIndex) => {
              if (seat === null) {
                return <div key={`${rowIndex}-${seatIndex}-empty`} aria-hidden="true" className="aspect-square w-full opacity-0" />;
              }

              const id = String(seat).trim().toUpperCase();
              const { isReserved, isLocked, isSelected, isPending, disabled } = getSeatStatus({
                id,
                reservedSeats,
                lockedSeats,
                selectedSeats,
                adminOccupiedSeats,
                adminPendingSeats,
                mode,
              });

              const className = [
                'aspect-square w-full min-w-0 rounded-[10px] border px-0 text-[clamp(7px,2.3vw,12px)] font-black leading-none transition duration-150',
                'flex items-center justify-center shadow-[0_2px_8px_rgba(0,0,0,0.08)]',
                mode === 'admin' ? 'cursor-pointer' : 'active:scale-[0.98]',
                disabled ? 'cursor-not-allowed' : 'hover:-translate-y-[1px]',
                isReserved
                  ? 'border-red-200 bg-red-500 text-white'
                  : isLocked
                  ? 'border-slate-200 bg-slate-500 text-white'
                  : isPending
                  ? 'border-amber-200 bg-amber-400 text-black'
                  : isSelected
                  ? 'border-amber-200 bg-amber-400 text-black'
                  : 'border-emerald-200 bg-emerald-500 text-white',
              ].join(' ');

              return (
                <button
                  key={`${rowIndex}-${seatIndex}-${id}`}
                  type="button"
                  className={className}
                  onClick={() => onToggle?.(id)}
                  disabled={mode !== 'admin' && disabled}
                  title={`Posto ${id}`}
                  aria-label={`Posto ${id}, ${isReserved ? 'occupato' : isLocked ? 'temporaneamente bloccato' : isSelected ? 'selezionato' : isPending ? 'in attesa' : 'disponibile'}`}
                  aria-pressed={mode === 'admin' ? undefined : isSelected}
                  data-seat-status={isReserved ? 'reserved' : isLocked ? 'locked' : isPending ? 'pending' : isSelected ? 'selected' : 'available'}
                >
                  <span className="truncate">{id}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
  return mode === 'admin' ? content : <SeatViewport columns={maxCols}>{content}</SeatViewport>;
}
