import {useEffect,useState,useMemo} from 'react';
import {upcomingShows} from './spectatorDocuments';
export function useUpcomingShows(shows) {
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{const refresh=()=>setNow(Date.now());const timer=setInterval(refresh,30000);window.addEventListener('focus',refresh);return()=>{clearInterval(timer);window.removeEventListener('focus',refresh);};},[]);
 return useMemo(()=>upcomingShows(shows,now),[shows,now]);
}
