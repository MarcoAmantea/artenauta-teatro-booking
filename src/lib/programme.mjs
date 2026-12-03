export const isSpecial = show => show?.eventoSpeciale === true;
export function showTime(value) {
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  return new Date(value).getTime();
}
export function monthKey(value) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit' }).formatToParts(new Date(value));
  return `${parts.find(p => p.type === 'year').value}-${parts.find(p => p.type === 'month').value}`;
}
export const titleKey = show => String(show.titolo || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('it');
function programmeKeys(upcoming) {
  const regular = upcoming.filter(show => !isSpecial(show));
  const firstKey = regular.length ? titleKey(regular[0]) || regular[0].id : null;
  const keys = new Set(firstKey ? [firstKey] : []);
  if (firstKey && regular.filter(show => (titleKey(show) || show.id) === firstKey).length === 1) {
    const next = regular.find(show => (titleKey(show) || show.id) !== firstKey);
    if (next) keys.add(titleKey(next) || next.id);
  }
  return keys;
}
export function programmeCategory(shows, show, now = Date.now()) {
  if (isSpecial(show)) return 'speciali';
  return programmeGroups(shows, 'programma', '', now).some(group => group.key === (titleKey(show) || show.id)) ? 'programma' : 'prossimamente';
}
export function programmeGroups(shows, category, query = '', now = Date.now()) {
  const groups = new Map();
  const active = shows.filter(s => s.attivo !== false && Number.isFinite(showTime(s.data)));
  const upcoming = active.filter(s => showTime(s.data) >= now).sort((a,b) => showTime(a.data) - showTime(b.data));
  const currentKeys = programmeKeys(upcoming);
  for (const show of upcoming) {
    const key = titleKey(show) || show.id;
    const include = category === 'speciali'
      ? isSpecial(show)
      : category === 'prossimamente' ? !isSpecial(show) && !currentKeys.has(key) : isSpecial(show) || currentKeys.has(key);
    if (!include) continue;
    if (!groups.has(key)) groups.set(key, { key, show, dates: [], poster: active.find(s => titleKey(s) === titleKey(show) && s.locandinaUrl)?.locandinaUrl });
    groups.get(key).dates.push(show);
  }
  const search = query.trim().toLocaleLowerCase('it');
  return [...groups.values()].filter(group => group.dates.some(s => `${s.titolo} ${s.genere || ''} ${s.luogo || ''}`.toLocaleLowerCase('it').includes(search)));
}
