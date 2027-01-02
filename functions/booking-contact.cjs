'use strict';
function contactUrl(booking,show={}){
 const text=`Vorrei comunicare una disdetta per ${booking.showTitle||show.titolo||'lo spettacolo'}, posti ${(booking.seats||[]).join(', ')}. Intestatario: ${[booking.firstName||booking.nome,booking.lastName||booking.cognome].filter(Boolean).join(' ')}.`;
 let phone=String(show.whatsappNumber||show.telefonoWhatsapp||show.whatsapp||show.phone||show.telefono||'').replace(/\D/g,'');
 if(phone.length>=9&&phone.length<=15){if(!phone.startsWith('39'))phone='39'+phone;return 'https://wa.me/'+phone+'?text='+encodeURIComponent(text);}
 const email=require('./brand.cjs').companyContactEmail;
 if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return 'mailto:'+email+'?subject='+encodeURIComponent('Disdetta prenotazione · Artenauta Teatro')+'&body='+encodeURIComponent(text);
 return require('./brand.cjs').publicUrl('/home');
}
module.exports={contactUrl};
