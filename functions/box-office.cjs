'use strict';
const M = require('./model.cjs');
const { normalizeChoices } = require('./ticket-pricing.cjs');

const officeShow = (db, id) => db.collection('boxOfficeShows').doc(id);
const officeMember = (db, uid) => db.collection('boxOfficeStaff').doc(uid);

function spectatorRecord(data) {
  const booking = M.normalizeBooking(data);
  const { seats } = booking;
  const total = Number.isSafeInteger(booking.amountTotal) ? booking.amountTotal : null;
  const tickets = Object.fromEntries(seats.map((seat, index) => {
    const price = booking.seatPrices?.[seat]?.amountCents;
    const share = total === null ? null :
      Math.round(total * (index + 1) / seats.length) - Math.round(total * index / seats.length);
    return [seat, { amountCents: Number.isSafeInteger(price) ? price : share,
      collected: booking.ticketCollectedSeats?.[seat] === true }];
  }));
  return {
    firstName: String(booking.firstName || booking.nome || ''),
    lastName: String(booking.lastName || booking.cognome || ''),
    status: booking.status,
    accredito: Boolean(booking.accredito),
    subscriber: Boolean(booking.subscriberId),
    seats,
    tickets,
  };
}


function officeBooking(input) {
  function text(value, limit, required=false) {
    if (value == null && !required) return '';
    if (typeof value !== 'string' || value.length > limit || (required && !value.trim()))
      M.fail('Controlla i dati dello spettatore.');
    return value.trim();
  }
  const firstName = text(input.firstName, 100, true);
  const lastName = text(input.lastName, 100, true);
  const phone = text(input.phone, 40);
  const email = text(input.email, 254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    M.fail('Controlla l’indirizzo email dello spettatore.');
  if (phone && (!/^[+\d(). /-]+$/.test(phone) || !/^\d{6,18}$/.test(phone.replace(/\D/g, ''))))
    M.fail('Controlla il numero di telefono dello spettatore.');
  if (typeof input.paid !== 'boolean' || typeof input.collected !== 'boolean')
    M.fail('Indica lo stato del pagamento e del ritiro.');
  if (!Number.isSafeInteger(input.expectedTotalCents) || input.expectedTotalCents <= 0 ||
      !Number.isSafeInteger(input.expectedReducedTopUpCents) || input.expectedReducedTopUpCents < 0)
    M.fail('Verifica il prezzo dei posti selezionati.');
  const seats = M.seats(input.seats);
  return { firstName, lastName, phone, email, seats, paid: input.paid, collected: input.collected,
    choices: normalizeChoices(seats, input.ticketChoices), expectedTotalCents: input.expectedTotalCents,
    expectedReducedTopUpCents: input.expectedReducedTopUpCents };
}

module.exports = { officeShow, officeMember, spectatorRecord, officeBooking };
