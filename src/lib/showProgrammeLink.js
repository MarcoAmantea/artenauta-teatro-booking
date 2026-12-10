export function programmeLink(showId) {
  return typeof showId === 'string' && /^[\w-]{1,120}$/.test(showId)
    ? 'https://artenautateatro.it/programma-di-sala.html?show=' + encodeURIComponent(showId)
    : '';
}
