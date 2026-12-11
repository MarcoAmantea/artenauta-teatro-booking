import policy from '../../functions/booking-policy.json';

export function availableReductions(show) {
  if (show?.riduzioniAttive !== true) return [];
  if (Array.isArray(show.tariffeRidotte)) return show.tariffeRidotte;
  if (!(show.prezzoRidotto > 0 && show.prezzoRidotto < show.prezzoBase)) return [];
  return ['under25','over65'].map(id=>({
    id, label: policy.ticketLabels[id], priceCents: show.prezzoRidotto,
    requirement: policy.reductionDocumentNotice,
  }));
}

export function hasReductions(show) {
  return availableReductions(show).length > 0;
}

export function selectedTariffs(show, seats, choices) {
  const valid = new Set(availableReductions(show).map(rate=>rate.id));
  return Object.fromEntries(seats.filter(seat => valid.has(choices[seat]))
    .map(seat => [seat, choices[seat]]));
}

export function bookingBaseTotal(show, seats, choices) {
  const prices = new Map(availableReductions(show).map(rate=>[rate.id,rate.priceCents]));
  const full = show?.prezzoBase || policy.defaultFullPriceCents;
  return seats.reduce((sum,seat)=>sum+(prices.get(choices[seat]) ?? full),0);
}

export function reductionTopUp(show, choices) {
  if (show?.integrazioneRidotti !== true) return 0;
  const selected=new Set(Object.values(choices));
  return Math.max(0,...availableReductions(show).filter(rate=>selected.has(rate.id))
    .map(rate=>show.prezzoBase-rate.priceCents));
}

export function reducedSeatPrice(booking, seat) {
  const price = booking?.seatPrices?.[seat];
  return !booking?.accredito && price?.category && price.category !== 'full' ? price : null;
}

export function minimumPrice(show) {
  return Math.min(show?.prezzoBase || policy.defaultFullPriceCents,
    ...availableReductions(show).map(rate=>rate.priceCents));
}
