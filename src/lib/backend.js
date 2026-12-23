import { collection, doc, documentId, getDoc, onSnapshot, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';
import { demoRows } from './demo.mjs';

export function normalize(value) {
  if (value?.toDate) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,normalize(v)]));
  return value;
}
// Only changed documents are billed after the first snapshot. No timer/polling.
// Hidden tabs disconnect after a grace period, avoiding needless background reads.
export function watchRows(table, callback, onError=console.error, {id,ids,showId,order}={}) {
  let subscriptions=[],hiddenTimer,closed=false;
  const groups=new Map();
  const stop=()=>{subscriptions.forEach(unsub=>unsub());subscriptions=[];};
  const emit=()=>{
    if(closed) return;
    let rows=[...groups.values()].flat();
    if(order) rows.sort((a,b)=>(a[order[0]]<b[order[0]]?-1:a[order[0]]>b[order[0]]?1:0)*(order[1]==='desc'?-1:1));
    callback(rows);
  };
  const start=()=>{
    if(closed || subscriptions.length || document.hidden) return;
    if(!db) { if(import.meta.env.DEV) callback(demoRows(table,{id,ids})); else onError(new Error('Firebase non configurato')); return; }
    if(['prenotazioni','attendanceRequests'].includes(table) && !showId || ids && !ids.length) {callback([]);return;}
    const refs=[];
    if(id) refs.push(doc(db,table,id));
    else if(ids) for(let i=0;i<ids.length;i+=30) refs.push(query(collection(db,table),where(documentId(),'in',ids.slice(i,i+30))));
    else refs.push(showId?query(collection(db,table),where('showId','==',showId)):collection(db,table));
    groups.clear();
    refs.forEach((ref,index)=>{
      subscriptions.push(onSnapshot(ref,snap=>{
        const docs=id?(snap.exists()?[snap]:[]):snap.docs;
        groups.set(index,docs.map(item=>({...normalize(item.data()),id:item.id})));
        if(groups.size===refs.length) emit();
      },onError));
    });
  };
  const visibility=()=>{
    clearTimeout(hiddenTimer);
    if(document.hidden) hiddenTimer=setTimeout(stop,60000);
    else start();
  };
  document.addEventListener('visibilitychange',visibility);
  start();
  return ()=>{closed=true;clearTimeout(hiddenTimer);stop();document.removeEventListener('visibilitychange',visibility);};
}
export async function getShowAvailability(showId) {
  const snap=await getDoc(doc(db,'showAvailability',showId));
  if(!snap.exists()) return {reservedSeats:[],lockedSeats:[]};
  return normalize(snap.data());
}
export async function invoke(name,body={}) {
  const names={'create-checkout':'createCheckoutSession','checkout-status':'getCheckoutStatus','reconcile-checkouts':'reconcileCheckouts','reserve-cash':'createCashReservation','cash-status':'getCashReservationStatus'};
  if(!functions) throw new Error('Firebase non configurato');
  return (await httpsCallable(functions,names[name] || name)(body)).data;
}
export const saveShow=(id,data)=>invoke('adminSaveShow',{id:id || crypto.randomUUID(),data});
export const addBooking=data=>invoke('adminAddBooking',{id:crypto.randomUUID(),data});
export const deleteBooking=id=>invoke('adminDeleteBooking',{id});
export const removeSeat=(id,seat)=>invoke('adminRemoveSeat',{id,seat:String(seat)});
export const setSeatPayment=(id,seat,status)=>invoke('adminSetSeatPayment',{id,seat:String(seat),status});
