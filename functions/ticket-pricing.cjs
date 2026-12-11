'use strict';
const {onlineFeePerSeatCents, ticketLabels}=require('./booking-policy.json');
const {fail}=require('./model.cjs');

const validCents = value => Number.isSafeInteger(value) && value > 0;

function ticketPrice(base, count, paymentMethod) {
  if (!validCents(base) || !Number.isSafeInteger(count) || count<1)
    throw new Error('Prezzo o numero di posti non valido');
  const fee = paymentMethod==='online' ? onlineFeePerSeatCents : 0;
  const amountTotal = (base + fee) * count;
  if (!Number.isSafeInteger(amountTotal)) throw new Error('Importo non valido');
  return {amountTotal, originalUnitPriceCents:base, onlineFeePerSeatCents:fee};
}

function isReduced(category) {
  return category==='under25' || category==='over65' ||
    (typeof category==='string' && /^reduced-[a-f0-9-]{36}$/.test(category));
}

function reducedTariffs(show) {
  if (!show.riduzioniAttive) return [];
  return show.tariffeRidotte ?? ['under25','over65'].map(id=>({
    id,label:ticketLabels[id],priceCents:show.prezzoRidotto,
  }));
}

function validateTariffs(show) {
  if (!validCents(show.prezzoBase)) fail('Inserisci un prezzo intero valido.');
  if (show.riduzioniAttive !== undefined && typeof show.riduzioniAttive !== 'boolean')
    fail('Configurazione delle riduzioni non valida.');
  if (show.integrazioneRidotti !== undefined && typeof show.integrazioneRidotti !== 'boolean')
    fail('Configurazione dell’integrazione ridotti non valida.');
  if (show.prezzoRidotto != null && !validCents(show.prezzoRidotto))
    fail('Inserisci un prezzo ridotto valido.');
  if (show.tariffeRidotte != null) {
    const rates=show.tariffeRidotte;
    if (!Array.isArray(rates) || rates.length>8 || (show.riduzioniAttive && !rates.length))
      fail('Aggiungi da 1 a 8 tariffe ridotte.');
    const ids=new Set(), labels=new Set();
    for (const rate of rates) {
      if (!rate || Object.keys(rate).length!==4 || !isReduced(rate.id) ||
        typeof rate.label!=='string' || !rate.label.trim() || rate.label.length>65 ||
        rate.label.trim().toLowerCase()==='intero' ||
        typeof rate.requirement!=='string' || !rate.requirement.trim() || rate.requirement.length>140 ||
        !validCents(rate.priceCents) || rate.priceCents>=show.prezzoBase ||
        ids.has(rate.id) || labels.has(rate.label.trim().toLowerCase()))
        fail('Ogni riduzione richiede un nome distinto, un requisito e un prezzo inferiore all’intero.');
      ids.add(rate.id);
      labels.add(rate.label.trim().toLowerCase());
    }
    return;
  }
  if (show.riduzioniAttive && (!validCents(show.prezzoRidotto) || show.prezzoRidotto >= show.prezzoBase))
    fail('Il prezzo ridotto deve essere inferiore al prezzo intero.');
}

function normalizeChoices(seats, value) {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Tariffe non valide.');
  for (const [seat, category] of Object.entries(value)) {
    if (!seats.includes(seat) || typeof category !== 'string' || (category !== 'full' && !isReduced(category)))
      fail('Tariffa o posto non valido.');
  }
  return Object.fromEntries(seats.filter(seat => Object.hasOwn(value, seat) && value[seat] !== 'full')
    .map(seat => [seat, value[seat]]));
}

function priceSeats(show, seats, choices, paymentMethod, {credit=false, expectedTopUp}={}) {
  validateTariffs(show);
  if (!show.riduzioniAttive && Object.keys(choices).length)
    fail('Questo spettacolo ha una tariffa unica. Aggiorna la scelta delle tariffe.');
  const rates=new Map(reducedTariffs(show).map(rate=>[rate.id,rate]));
  const chosen=Object.values(choices).map(id=>rates.get(id));
  if (chosen.some(rate=>!rate)) fail('Una tariffa selezionata non è più disponibile. Aggiorna la scelta.');
  const supplements=!credit && show.integrazioneRidotti===true;
  const topUp=supplements ? Math.max(0,...chosen.map(rate=>show.prezzoBase-rate.priceCents)) : 0;
  if (expectedTopUp!==undefined && expectedTopUp!==topUp)
    fail('Le condizioni della riduzione sono cambiate. Verifica e riprova.');
  const pricing = ticketPrice(show.prezzoBase, 1, paymentMethod);
  const seatPrices = Object.fromEntries(seats.map(seat => {
    const category = choices[seat] || 'full';
    const rate=rates.get(category);
    const baseCents = rate?.priceCents ?? show.prezzoBase;
    const record={category, baseCents, amountCents:credit ? 0 : baseCents + pricing.onlineFeePerSeatCents};
    if (rate && show.tariffeRidotte) {
      record.label=rate.label;
      record.requirement=rate.requirement;
    }
    // Record the per-seat supplement only when the customer accepted the quoted conditions.
    if (rate && supplements && expectedTopUp===topUp) record.topUpCents=show.prezzoBase-baseCents;
    return [seat,record];
  }));
  const amountTotal = Object.values(seatPrices).reduce((sum, item) => sum + item.amountCents, 0);
  if (!Number.isSafeInteger(amountTotal)) fail('Importo non valido.');
  return {...pricing, seatPrices, amountTotal};
}

function priceSubset(booking, seats) {
  if (!booking.seatPrices)
    return {amountTotal:Math.round((booking.amountTotal || 0) * seats.length / booking.seats.length)};
  const seatPrices = Object.fromEntries(seats.map(seat => [seat, booking.seatPrices[seat]]));
  return {seatPrices, amountTotal:Object.values(seatPrices).reduce((sum, item) => sum + item.amountCents, 0)};
}

function ticketGroups(seatPrices) {
  const groups = new Map();
  for (const [seat, {category, amountCents, label}] of Object.entries(seatPrices || {})) {
    const key = category + ':' + amountCents;
    if (!groups.has(key)) groups.set(key, {label:label || ticketLabels[category] || 'Ridotto', amountCents, seats:[]});
    groups.get(key).seats.push(seat);
  }
  return [...groups.values()];
}

module.exports={ticketPrice,isReduced, validateTariffs, normalizeChoices, priceSeats, priceSubset, ticketGroups};
