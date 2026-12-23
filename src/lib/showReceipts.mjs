// All allocations use integer cents, including bookings imported without per-seat fares.
export function paidAmountsBySeat(booking) {
  const seats = booking.seats?.length ? booking.seats.map(String) : [String(booking.posto || '-')];
  const amounts = new Map(seats.map(seat => [seat, 0]));
  if (!booking.displayPaid || booking.displayAccredito || booking.subscriberId) return amounts;

  const fares = new Map(Object.entries(booking.seatPrices || {})
    .filter(([, fare]) => Number.isSafeInteger(fare?.amountCents) && fare.amountCents >= 0)
    .map(([seat, fare]) => [seat, fare.amountCents]));
  const known = seats.reduce((sum, seat) => sum + (fares.get(seat) || 0), 0);
  const total = Number.isSafeInteger(booking.amountTotal) ? booking.amountTotal
    : Number.isFinite(booking.importo) ? Math.round(booking.importo * 100) : known;
  const missing = seats.filter(seat => !fares.has(seat));
  // Preserve recorded fares whenever they reconcile with the amount collected.
  if (known === total || (missing.length && known <= total)) {
    for (const seat of seats) amounts.set(seat, fares.get(seat) || 0);
    split(total - known, missing, amounts);
  } else {
    split(total, seats, amounts);
  }
  return amounts;
}

function split(cents, seats, amounts) {
  seats.forEach((seat, index) => amounts.set(seat,
    Math.floor(cents / seats.length) + (index < cents % seats.length ? 1 : 0)));
}

export function summarizePayments(bookings, retainedCash, retainedOnline) {
  let onlineCents = Math.round(retainedOnline * 100);
  let cashCents = Math.round(retainedCash * 100);
  const result = {totalEntries: bookings.length, totalSeats: 0, onlineBookedSeats: 0, onlineSeats: 0, manualSeats: 0,
    onlineEntries: 0, manualEntries: 0, unpaidEntries: 0, unpaidSeats: 0, accreditiSeats: 0,
    subscriberSeats: 0, latestPaidAt: null};
  let latest = -Infinity;
  for (const booking of bookings) {
    const amounts = paidAmountsBySeat(booking);
    const count = amounts.size;
    result.totalSeats += count;
    // A public cash booking keeps its limit flag after a payment split.
    const fromWebsite = booking.source === 'public_cash' || booking.source === 'stripe' || booking.stripeSessionId ||
      (booking.source === 'admin_split_payment_status' && typeof booking.beyondOnlineLimit === 'boolean');
    if (fromWebsite && !booking.subscriberId && !booking.displayAccredito) result.onlineBookedSeats += count;
    if (booking.subscriberId) result.subscriberSeats += count;
    else if (booking.displayAccredito) result.accreditiSeats += count;
    else if (!booking.displayPaid) {
      result.unpaidSeats += count;
      result.unpaidEntries++;
    } else {
      const cents = [...amounts.values()].reduce((sum, amount) => sum + amount, 0);
      if (booking.displayStatus === 'paid') {
        result.onlineSeats += count;
        result.onlineEntries++;
        onlineCents += cents;
      } else {
        result.manualSeats += count;
        result.manualEntries++;
        cashCents += cents;
      }
      const date = booking.createdAt;
      const timestamp = date?.toMillis?.() ?? (typeof date?.seconds === 'number' ? date.seconds * 1000 : Date.parse(date));
      if (timestamp > latest) { latest = timestamp; result.latestPaidAt = date; }
    }
  }
  const totalEuro = (onlineCents + cashCents) / 100;
  return {...result, onlineEuro: onlineCents / 100, manualEuro: cashCents / 100,
    paidSeats: result.onlineSeats + result.manualSeats, paidEuro: totalEuro, totalEuro};
}
