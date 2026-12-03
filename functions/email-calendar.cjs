'use strict';
// Only machine-readable instants with explicit offsets are accepted. Never guess
// a date from a legacy Italian label or the server's local timezone.
function instant(value) {
  if(value===null || value===undefined || value==='')return null;
  if(typeof value==='string' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return null;
  const date=value?.toDate?.() || (typeof value==='object' && Number.isFinite(value.seconds)?new Date(value.seconds*1000):new Date(value));
  return Number.isFinite(+date)?date:null;
}
function calendarUrl(booking,show) {
  // The current show is authoritative (including rescheduling). A deleted or
  // unavailable show must not produce an invented location or stale calendar.
  if(!show)return '';
  const start=instant(show.data);
  const bookedStart=instant(booking.showDateTime);
  // Do not show a calendar action that contradicts the date printed in an old
  // confirmation after an event was rescheduled.
  if(bookedStart && start && +bookedStart!==+start)return '';
  const title=String(show.titolo || booking.showTitle || '').trim();
  const location=typeof show.luogo==='string'?show.luogo.trim():'';
  if(!start || !title || !location)return '';
  const stamp=d=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  // The data model has no end time/duration. A zero-duration reminder preserves
  // the actual start without claiming an invented finishing time.
  const dates=`${stamp(start)}/${stamp(start)}`;
  const query=new URLSearchParams({action:'TEMPLATE',text:title,dates,ctz:'Europe/Rome',location});
  return `https://calendar.google.com/calendar/render?${query}`;
}
module.exports={calendarUrl};
