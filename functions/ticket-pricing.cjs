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
  return category==='under25' || category==='over65';
}

function reductionTopUp(show, choices) {
  return show.riduzioniAttive === true && show.integrazioneRidotti === true && Object.keys(choices).length
    ? show.prezzoBase - show.prezzoRidotto : 0;
}

function validateTariffs(show) {
  if (!validCents(show.prezzoBase)) fail('Inserisci un prezzo intero valido.');
  if (show.riduzioniAttive !== undefined && typeof show.riduzioniAttive !== 'boolean')
    fail('Configurazione delle riduzioni non valida.');
  if (show.integrazioneRidotti !== undefined && typeof show.integrazioneRidotti !== 'boolean')
    fail('Configurazione dell’integrazione ridotti non valida.');
  if (show.prezzoRidotto != null && !validCents(show.prezzoRidotto))
    fail('Inserisci un prezzo ridotto valido.');
  if (show.riduzioniAttive && (!validCents(show.prezzoRidotto) || show.prezzoRidotto >= show.prezzoBase))
    fail('Il prezzo ridotto deve essere inferiore al prezzo intero.');
}

function normalizeChoices(seats, value) {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Tariffe non valide.');
  for (const [seat, category] of Object.entries(value)) {
    if (!seats.includes(seat) || typeof category !== 'string' || !Object.hasOwn(ticketLabels, category))
      fail('Tariffa o posto non valido.');
  }
  return Object.fromEntries(seats.filter(seat => Object.hasOwn(value, seat) && value[seat] !== 'full')
    .map(seat => [seat, value[seat]]));
}

function priceSeats(show, seats, choices, paymentMethod, {credit=false, expectedTopUp}={}) {
  validateTariffs(show);
  if (!show.riduzioniAttive && Object.keys(choices).length)
    fail('Questo spettacolo ha una tariffa unica. Aggiorna la scelta delle tariffe.');
  const topUp=credit ? 0 : reductionTopUp(show,choices);
  if (expectedTopUp!==undefined && expectedTopUp!==topUp)
    fail('Le condizioni della riduzione sono cambiate. Verifica e riprova.');
  const pricing = ticketPrice(show.prezzoBase, 1, paymentMethod);
  const seatPrices = Object.fromEntries(seats.map(seat => {
    const category = choices[seat] || 'full';
    const baseCents = category === 'full' ? show.prezzoBase : show.prezzoRidotto;
    const record={category, baseCents, amountCents:credit ? 0 : baseCents + pricing.onlineFeePerSeatCents};
    // Record a supplement only when its amount was shown before this booking.
    if (isReduced(category) && topUp>0 && expectedTopUp===topUp) record.topUpCents=topUp;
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
  for (const [seat, {category, amountCents}] of Object.entries(seatPrices || {})) {
    const key = category + ':' + amountCents;
    if (!groups.has(key)) groups.set(key, {label:ticketLabels[category], amountCents, seats:[]});
    groups.get(key).seats.push(seat);
  }
  return [...groups.values()];
}

module.exports={ticketPrice,isReduced, validateTariffs, normalizeChoices, priceSeats, priceSubset, ticketGroups};
