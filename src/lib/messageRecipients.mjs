export const messageRecipientOptions = [
  { value: 'all', label: 'Tutti gli spettatori' },
  { value: 'paid', label: 'Pagato online' },
  { value: 'manual_unpaid', label: 'Non pagato' },
  { value: 'manual_paid', label: 'Pagato al botteghino' },
];

export function matchesMessageRecipient(booking, filter) {
  if (filter === 'all') return true;
  if (booking.displayAccredito) return false;
  return booking.displayStatus === filter;
}
