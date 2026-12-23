import AuditoriumSeatMap from './AuditoriumSeatMap';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw, Move } from 'lucide-react';
const palette={available:'#b5b5b5',reserved:'#ef8a8a',locked:'#f6c569',vip:'#bda2ff',selected:'#ffcc00',paid:'#43dc86',credit:'#ff8bc7',unpaid:'#ff6666',collected:'#62adff'};
const labels={available:'Libero',reserved:'Occupato',locked:'In acquisto',vip:'VIP',selected:'Selezionato',paid:'Pagato',credit:'Accredito',unpaid:'Non pagato',collected:'Biglietto ritirato'};
export function auditoriumBookingSeatStatus(booking, seat) {
  if (booking.subscriberId) return 'subscriber';
  if (booking.displayAccredito) return 'credit';
  if (booking.displayStatus === 'paid') return 'online';
  if (booking.displayStatus !== 'manual_paid') return 'unpaid';
  return booking.ticketCollectedSeats?.[seat] === true ? 'collected' : 'boxoffice';
}

export default function AdminSeatMap({map=[],occupiedSeatEntries,adminOccupiedSeats=new Set(),adminSeatStates={},adminPendingSeats=new Set(),lockedSeats=new Set(),vipSeats=new Set(),onToggle}) {
 const cols=Math.max(1,...map.map(row=>row.length));
 const width=cols*48+64,height=map.length*48+135;
 const [scale,setScale]=useState(1),[focus,setFocus]=useState('');
 const viewport=useRef(null),zoomCenter=useRef(null);
 const center=()=>{const el=viewport.current;if(el){el.scrollLeft=(el.scrollWidth-el.clientWidth)/2;el.scrollTop=0;}};
 useEffect(()=>{setScale(1);setFocus('');center();},[map]);
 useLayoutEffect(()=>{const el=viewport.current,c=zoomCenter.current;if(el&&c){el.scrollLeft=c.x*scale-el.clientWidth/2;el.scrollTop=c.y*scale-el.clientHeight/2;zoomCenter.current=null;}},[scale]);
 const zoom=factor=>{const el=viewport.current;if(el)zoomCenter.current={x:(el.scrollLeft+el.clientWidth/2)/scale,y:(el.scrollTop+el.clientHeight/2)/scale};setScale(v=>Math.max(1,Math.min(3,v*factor)));};
 const reset=()=>{zoomCenter.current=null;setScale(1);requestAnimationFrame(center);};
 if(map.flat().some(seat=>/^[A-Z]\d+$/.test(String(seat)))) return <AuditoriumSeatMap occupiedSeatEntries={occupiedSeatEntries} map={map} selectedSeats={[...adminPendingSeats]} reservedSeats={adminOccupiedSeats} lockedSeats={lockedSeats} onToggle={onToggle} admin adminSeatStates={adminSeatStates} />;
 return <div className="sa-map">
  <div className="sa-map-top"><span>Piantina della sala</span><span>{map.flat().filter(s=>s!=null&&s!=='').length} posti</span></div>
  <p className="sa-map-instruction"><Move size={16} aria-hidden="true"/> Sala intera. Usa + per ingrandire e scorrere i posti; Centra ripristina la vista completa.</p>
  <div ref={viewport} className="sa-admin-map-scroll" tabIndex={0} role="region" aria-label="Piantina scorrevole della sala" onKeyDown={e=>{if(e.target!==e.currentTarget)return;if(e.key==='+'||e.key==='='){e.preventDefault();zoom(1.25);}else if(e.key==='-'){e.preventDefault();zoom(1/1.25);}}}>
    <svg className="sa-seat-svg" viewBox={`0 0 ${width} ${height}`} style={{width:width*scale,height:height*scale,'--admin-fit-scale':scale,'--admin-natural-width':width+'px','--spectator-map-width':width*scale+'px','--spectator-map-zoom':scale*100+'%'}} aria-label="Posti della sala" role="group"><g>
        <path d={`M 75 50 Q ${width / 2} 5 ${width - 75} 50`} fill="none" stroke="#ffcc00" strokeWidth="3" />
        <path d={`M 75 50 Q ${width / 2} 5 ${width - 75} 50 L ${width - 90} 66 Q ${width / 2} 30 90 66 Z`} fill="#ffcc00" opacity=".08" />
        <text x={width / 2} y="39" textAnchor="middle" fill="#eeeeee" fontSize="10" letterSpacing="5">PALCOSCENICO</text>
        {map.map((row, r) => <g key={r}><text x="12" y={109 + r * 48} fill="#77798f" fontSize="10">{String(r + 1).padStart(2, "0")}</text>{row.map((seat, c) => {
    if (seat == null || seat === "") return null;
    const id = String(seat), status = adminOccupiedSeats.has(id) ? (adminSeatStates[id] || "reserved") : lockedSeats.has(id) ? "locked" : adminPendingSeats.has(id) ? "selected" : vipSeats.has(id) ? "vip" : "available";
    const activate = () => {
      setFocus(`Posto ${id} \xB7 ${labels[status]}`);
      onToggle?.(id);
    };
    return <g key={id} transform={`translate(${40 + c * 48} ${86 + r * 48})`} tabIndex="0" role="button" aria-label={`Posto ${id}, ${labels[status]}`} aria-pressed={status === "selected"} className={`sa-seat sa-seat-${status}`} onClick={activate} onKeyDown={(e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate();
      }
    }} onFocus={() => setFocus(`Posto ${id} \xB7 ${labels[status]}`)}>
            <title>{`Posto ${id} \xB7 ${labels[status]}`}</title><rect x="-3" y="-3" width="44" height="44" rx="8" fill="transparent" /><rect x="4" y="2" width="30" height="27" rx="7" fill={palette[status]} fillOpacity={status === "selected" ? ".85" : ".4"} stroke={palette[status]} strokeOpacity=".8" /><path d="M 2 19 L 2 32 Q 2 36 7 36 L 31 36 Q 36 36 36 32 L 36 19" fill="none" stroke={palette[status]} strokeWidth="2" /><text x="19" y="19" textAnchor="middle" fill={status === "selected" ? "#151322" : palette[status]} fontSize="10" fontWeight="600">{id}</text>
          </g>;
  })}</g>)}
        <text x={width / 2} y={height - 12} fill="#71748b" textAnchor="middle" fontSize="9" letterSpacing="3">INGRESSO SALA</text>

    </g></svg>
  </div>
  <div className="sa-map-controls"><button type="button" aria-label="Riduci piantina" onClick={()=>zoom(1/1.25)} disabled={scale<=1}><Minus size={18}/></button><output aria-label="Ingrandimento piantina">{Math.round(scale*100)}%</output><button type="button" aria-label="Ingrandisci piantina" onClick={()=>zoom(1.25)} disabled={scale>=3}><Plus size={18}/></button><button type="button" className="sa-map-reset" onClick={reset}><RotateCcw size={16}/> Centra</button></div>
  <div className="sa-legend">{Object.entries(labels).filter(([status])=>(status!=='vip'||vipSeats.size>0)&&(!['paid','credit','unpaid','collected'].includes(status)||Object.keys(adminSeatStates).length>0)).map(([status,label])=><span key={status}><i style={{background:palette[status]}}/>{label}</span>)}</div>
  <div className="sa-map-feedback" aria-live="polite">{focus||'Tocca un posto libero per selezionarlo.'}</div>
 </div>;
}
