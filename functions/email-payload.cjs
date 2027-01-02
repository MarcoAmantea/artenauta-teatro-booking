'use strict';
const {formatEmailDate,describeSeats}=require('./email-format.cjs');
const {calendarUrl}=require('./email-calendar.cjs');
const {contactUrl}=require('./booking-contact.cjs');
const {cancellationNoticeHours,reductionDocumentNotice}=require('./booking-policy.json');
const {isReduced,ticketGroups}=require('./ticket-pricing.cjs');
const euro=new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'});
const {publicUrl,publicOrigin,functionsUrl,venue,address,companyContactEmail}=require('./brand.cjs');
function emailParams(b,bookingId,kind,to,show,managementUrl='') {
  const internal=kind!=='customer';
  const cash=b.status!=='paid'&&(b.paymentMethod==='cash'||b.source==='admin_manual');
  const cashPaid=cash&&(b.status==='manual_paid'||b.pagato===true);
  const method=cash?'In Cassa':'Online';
  const notice=cash?'Puoi disdire fino a '+cancellationNoticeHours+' ore prima dello spettacolo.':'';
  const cashLabel=cash?(b.beyondOnlineLimit?'Pagamento in Cassa - Prenotazione Oltre Limite Online':'Pagamento in Cassa'):'Pagamento Online';
  const status=cashPaid?'Confermata — pagata al botteghino.':cash?`Confermata — da pagare in cassa. ${kind==='customer'?notice:cashLabel}`:'Confermata';
  const groups=ticketGroups(b.seatPrices);
  const ticketDetails=!b.accredito && groups.some(group=>group.label!=='Intero')
    ? groups.map(group=>group.label+' · '+euro.format(group.amountCents/100)+' · '+describeSeats(group.seats)).join('\n')
    : '';
  const reducedPrices=!b.accredito ? Object.values(b.seatPrices || {}).filter(price=>isReduced(price.category)) : [];
  const reducedConditions=[...new Set(reducedPrices.map(price=>[
    price.requirement ? price.label + ' · ' + price.requirement : reductionDocumentNotice,
    price.topUpCents > 0 ? 'Se manca il requisito, il botteghino può chiedere ' + euro.format(price.topUpCents/100) + ' di differenza per quel posto.' : '',
  ].filter(Boolean).join(' ')))];
  const documentNotice=reducedConditions.join('\n');
  const params = {
    venue,address,company_contact_email:companyContactEmail,box_office_phone:'+39 328 789 2486',
    logo_url:publicOrigin()?publicUrl('/logo-compagnia.png'):functionsUrl('bookingEmailLogo'),
    calendar_url:calendarUrl(b,show),
    programme_url:!internal&&typeof b.showId==='string'&&/^[\w-]{1,120}$/.test(b.showId)
      ? 'https://artenautateatro.it/programma-di-sala.html?show='+encodeURIComponent(b.showId):'',
    email_heading:internal?'Nuova prenotazione':'Prenotazione confermata',
    email_eyebrow:internal?(kind==='boxoffice'?'Notifica al botteghino':'Notifica alla compagnia'):'Prenotazione confermata',
    email_intro:internal?'Una nuova prenotazione è stata registrata.':cashPaid?'Pagamento ricevuto al botteghino. I tuoi posti sono confermati.':cash?'I tuoi posti sono riservati. Pagherai in cassa.':'Pagamento ricevuto. I tuoi posti sono confermati.',
    email_note:internal?cashLabel:cash?'Puoi disdire dal link di gestione fino a '+cancellationNoticeHours+' ore prima dello spettacolo. Nessun rimborso automatico.':'Per assistenza o modifiche scrivi ad Artenauta.',
    email_cta_label:internal?'Apri prenotazioni':managementUrl?(cash?'Gestisci la prenotazione':'Vedi la prenotazione'):'Scopri il cartellone',
    management_url:kind==='customer'?managementUrl:'',
    contact_url:kind==='customer'?contactUrl(b,show):'',
    email_cta_url:internal?(publicOrigin()?publicUrl('/admin'):''):managementUrl||publicUrl('/home'),
    is_attendance_request:false,show_title_plain:b.showTitle,
    to_email:to,first_name:b.firstName || b.nome || '',last_name:b.lastName || b.cognome || '',
    customer_email:b.email || '',phone:b.phone || b.telefono || '',
    // Existing templates already consume these fields, so cash details do not depend solely on new placeholders.
    show_title:internal && cash?`${cashLabel} · ${b.showTitle}`:b.showTitle,
    show_date_time:formatEmailDate(b.showDateTime),seats:describeSeats(b.seats || []),seats_count:b.seats?.length || 0,booking_id:bookingId,
    booking_created_at:b.createdAt?.toDate?.().toLocaleString('it-IT',{timeZone:'Europe/Rome'}) || '',
    booking_status:status,metodo_pagamento:method,payment_method:method,
    avviso_disdetta:notice,oltre_limite_online:b.beyondOnlineLimit?'Sì':'No',
    oggetto_email:internal?`${cashLabel} · ${b.showTitle}`:`Prenotazione confermata · ${b.showTitle}`,
    ticket_details:ticketDetails,
    reduction_document_notice:documentNotice,
    importo_totale:euro.format((b.amountTotal || 0)/100),
  };
  // Only operational details belong in the desk notification, including its subject.
  if (kind === 'boxoffice') {
    return {
      ...params, oggetto_email:'Prenotazione confermata · '+b.showTitle,
      email_heading:'Prenotazione confermata', show_title:b.showTitle,
      email_intro:'Prenotazione registrata. I posti sono riservati.',
      email_note:'', booking_status:'Confermata', metodo_pagamento:'', payment_method:'',
      ticket_details:'', importo_totale:'', reduction_document_notice:'',
      avviso_disdetta:'', oltre_limite_online:'',
      email_cta_url:publicOrigin()?publicUrl('/botteghino/'):'', email_cta_label:'Apri il botteghino',
    };
  }
  if (b.source === 'admin_manual' && kind === 'customer') {
    const paid = b.status === 'manual_paid' || b.pagato === true;
    params.email_intro = b.status==='paid' ? 'Pagamento ricevuto online. I tuoi posti sono confermati.' : paid ? 'Pagamento ricevuto al botteghino. I tuoi posti sono confermati.' : 'I tuoi posti sono riservati. Pagherai in cassa.';
    if (b.accredito) {
      params.email_intro = 'Il tuo accredito è confermato. I tuoi posti sono riservati.';
      params.metodo_pagamento = 'Accredito';
      params.importo_totale = new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(0);
      params.email_note = 'Per modifiche o assistenza contatta la compagnia.';
    }
  }
  return params;
}
module.exports={emailParams};

