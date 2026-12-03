'use strict';
const {onlineFeePerSeatCents}=require('./booking-policy.json');

function ticketPrice(base, count, paymentMethod) {
  if (!Number.isSafeInteger(base) || base<=0 || !Number.isSafeInteger(count) || count<1)
    throw new Error('Prezzo o numero di posti non valido');
  const fee = paymentMethod==='online' ? onlineFeePerSeatCents : 0;
  const amountTotal = (base + fee) * count;
  if (!Number.isSafeInteger(amountTotal)) throw new Error('Importo non valido');
  return {amountTotal, originalUnitPriceCents:base, onlineFeePerSeatCents:fee};
}

module.exports={ticketPrice};
