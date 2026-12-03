export const theatre = 'Teatro Comunale Diana';
export const address = 'Piazza Luigi Guerritore 17, 84014 Nocera Inferiore (SA)';
export const website = 'https://www.artenautateatro.it/';
export const directions = 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(theatre+' '+address);
export const publicUrl = (path = '/') => new URL(path, import.meta.env?.VITE_PUBLIC_SITE_ORIGIN || globalThis.location?.origin || website).href;
