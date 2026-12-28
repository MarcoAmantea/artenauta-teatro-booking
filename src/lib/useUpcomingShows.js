import {useEffect,useMemo,useState} from 'react';
import {adminCalendar} from './adminCalendar';

export function useAdminCalendar(shows){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    const refresh=()=>setNow(Date.now());
    const timer=setInterval(refresh,15000);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{
      clearInterval(timer);
      window.removeEventListener('focus',refresh);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[]);
  return useMemo(()=>adminCalendar(shows,now),[shows,now]);
}
