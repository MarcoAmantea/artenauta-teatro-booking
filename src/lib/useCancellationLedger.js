import {useEffect, useState} from 'react';
import {watchRows} from './backend';

export function useCancellationLedger(showId, isAdmin) {
  const [snapshot, setSnapshot] = useState(null);
  useEffect(() => {
    if (!isAdmin || !showId) return;
    let active = true;
    const commit = (rows, error = '') => { if (active) setSnapshot({showId, rows, error}); };
    const stop = watchRows('bookingCancellations', commit,
      () => commit([], 'Storico disdette non disponibile: gli incassi potrebbero essere incompleti.'), {showId});
    return () => { active = false; stop?.(); };
  }, [showId, isAdmin]);
  const current = isAdmin && snapshot?.showId === showId ? snapshot : null;
  const rows = current?.rows || [];
  const sum = list => list.reduce((n, r) => n + Number(r.retainedAmountTotal || 0), 0) / 100;
  return {rows, ready: Boolean(current && !current.error), error: current?.error || '',
    retainedRevenue: sum(rows), retainedCash: sum(rows.filter(r => r.booking?.status !== 'paid')),
    retainedOnline: sum(rows.filter(r => r.booking?.status === 'paid'))};
}
