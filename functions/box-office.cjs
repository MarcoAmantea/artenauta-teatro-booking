'use strict';
const M = require('./model.cjs');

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

module.exports = { officeShow, officeMember, spectatorRecord };
