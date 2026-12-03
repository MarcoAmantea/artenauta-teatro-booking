import policy from '../../functions/booking-policy.json';

export function hasReductions(show) {
  return show?.riduzioniAttive === true && show.prezzoRidotto > 0 && show.prezzoRidotto < show.prezzoBase;
}

export function selectedTariffs(show, seats, choices) {
  if (!hasReductions(show)) return {};
  return Object.fromEntries(seats.filter(seat => choices[seat] && choices[seat] !== 'full')
    .map(seat => [seat, choices[seat]]));
}

export function reductionTopUp(show, choices) {
  return hasReductions(show) && show.integrazioneRidotti === true && Object.keys(choices).length
    ? show.prezzoBase - show.prezzoRidotto : 0;
}

export function reducedSeatPrice(booking, seat) {
  const price = booking?.seatPrices?.[seat];
  return !booking?.accredito && (price?.category === 'under25' || price?.category === 'over65') ? price : null;
}

export function minimumPrice(show) {
  return hasReductions(show) ? show.prezzoRidotto : show?.prezzoBase || policy.defaultFullPriceCents;
}
