import {address,theatre,publicUrl} from './brand.mjs';
import { phoneNumber, renderSms } from "./manualSms.mjs";
export function reminderRecipients(bookings) {
  const seen = new Set();
  return bookings.flatMap((b) => {
    const phone = phoneNumber(b.displayPhone || b.phone || b.telefono);
    if (!phone || seen.has(phone)) return [];
    seen.add(phone);
    return [
      {
        phone,
        name: [
          b.displayFirstName || b.firstName || b.nome,
          b.displayLastName || b.lastName || b.cognome,
        ]
          .filter(Boolean)
          .join(" "),
      },
    ];
  });
}
export function groupSmsLink(numbers, text, ua = "") {
  const valid = [...new Set(numbers.map(phoneNumber).filter(Boolean))];
  return valid.length && text.trim()
    ? `sms:${valid.join(",")}${/iPhone|iPad|iPod/.test(ua) ? "&" : "?"}body=${encodeURIComponent(text)}`
    : "";
}
export function showIsToday(show, now = new Date()) {
  const raw = show?.data;
  const d =
    raw?.toDate?.() ||
    (Number.isFinite(raw?.seconds)
      ? new Date(raw.seconds * 1000)
      : new Date(raw || NaN));
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return Number.isFinite(d.getTime()) && f.format(d) === f.format(now);
}
export function eveningGuideUrl() { return publicUrl('/s'); }
export function fullShowReminder(show) {
  const occasion=renderSms('{spettacolo} · {data} alle {ora}',{},show);
  return `ARTENAUTA TEATRO
${occasion}
${theatre} · ${address}

Come arrivare e contatti del botteghino: ${eveningGuideUrl()}`;
}
export function showReminder(show) {
  const time=renderSms('{ora}',{},show);
  return 'ARTENAUTA TEATRO: ti aspettiamo al Teatro Diana'+(/^\d{2}:\d{2}$/.test(time)?' alle '+time:'')+'. Info e indicazioni: '+eveningGuideUrl();
}
export { smsLink } from "./manualSms.mjs";
// GSM-7 extension symbols consume two septets. Unicode is measured in UTF-16 units.
const basic=new Set(Array.from("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"));
const extension=new Set(Array.from('^{}\\[~]|€\f'));
export function smsMetrics(text='') {
 const gsm=[...text].every(c=>basic.has(c)||extension.has(c));
 const units=gsm?[...text].reduce((n,c)=>n+(extension.has(c)?2:1),0):text.length;
 const limit=gsm?160:70,part=gsm?153:67;
 return {encoding:gsm?'GSM-7':'Unicode',units,limit,segments:units===0?0:units<=limit?1:Math.ceil(units/part)};
}
