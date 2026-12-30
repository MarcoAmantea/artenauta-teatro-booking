const MAINTENANCE = false;
const previewDigest = '506ddca4bb8f9cd2a405483a5f6841083588d95db62f2d2dae34fab8f83cbc71';
const cookieName = '__Host-artenauta-staff';
const markerName = 'artenauta_preview';
const staffPath = '/accesso-staff';
const previousStaffPath = '/anteprima-staff';

const common = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

async function valid(value) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(value || '')) return false;
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  const hex = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  return hex === previewDigest;
}

function page(staff, status, error = false) {
  const title = staff ? 'Accesso riservato' : 'Il sipario si riapre presto.';
  return new Response(`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#160c13"><title>${title} | Artenauta Teatro</title>
  <style>
   :root{color-scheme:dark;font:16px/1.5 system-ui;color:#fff4e8;background:#160c13}*{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at 50% 10%,#632438 0,transparent 58%),linear-gradient(115deg,#100910,#21101b,#110910)}main{width:min(650px,100%);padding:clamp(26px,7vw,64px);border:1px solid #91627170;background:#1a0e17e8;box-shadow:0 24px 80px #08030590;text-align:center}img{width:128px;height:auto;margin-bottom:16px}small{display:block;color:#ffadc0;text-transform:uppercase;letter-spacing:.15em;font-size:.78rem}h1{font:500 clamp(2.6rem,7vw,5.25rem)/1 Georgia,serif;letter-spacing:-.05em;margin:.22em 0 .28em}p{color:#ead7da;margin:0 auto 24px;max-width:38ch}a,button{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:8px 18px;border:1px solid #c87387;background:#a52a48;color:#fff;text-decoration:none;font:inherit;font-weight:650}a:hover,button:hover{background:#bd3455}label{display:grid;text-align:left;gap:6px;color:#ffe9ef}form{max-width:335px;margin:auto;display:grid;gap:12px}input{width:100%;padding:12px;background:#120a10;border:1px solid #a47783;color:#fff;font:inherit}input:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid #fff4e8;outline-offset:3px}[role=alert]{color:#ffb7c5;margin-bottom:12px}
  </style><main><img src="/logo-compagnia.png" alt="Artenauta Teatro"><small>Teatro Comunale Diana</small><h1>${title}</h1>
  ${staff ? `<p>Inserisci il codice ricevuto per accedere al botteghino.</p>${error ? '<p role="alert">Il codice inserito non è valido.</p>' : ''}<form method="post" action="${staffPath}"><label>Codice di accesso<input type="password" name="code" maxlength="24" autocomplete="current-password" required></label><button>Accedi al botteghino</button></form>` : '<p>La biglietteria online è temporaneamente in manutenzione. Per informazioni sugli spettacoli, visita il sito di Artenauta Teatro.</p><a href="https://www.artenautateatro.it/">Visita Artenauta Teatro</a>'}
  </main></html>`, {status, headers: {...common, 'Content-Type': 'text/html; charset=utf-8', ...(status === 503 ? {'Retry-After': '3600'} : {})}});
}

export default async function maintenance(request, context) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (!MAINTENANCE) {
    // Drop preview flags on the first public navigation, including in staff browsers.
    if (context.cookies.get(markerName) || context.cookies.get(cookieName)) {
      for (const name of [cookieName, markerName]) context.cookies.delete({name, path: '/'});
    }
    if ([staffPath, previousStaffPath, staffPath + '/esci', previousStaffPath + '/esci'].includes(path)) {
      return new Response(null, {status:303, headers:{...common, Location:'/'}});
    }
    return;
  }
  if (['/privacy', '/privacy.html', '/condizioni', '/condizioni.html', '/info.css'].includes(path)) return;
  if (path === previousStaffPath && request.method !== 'POST') {
    return new Response(null, {status: 303, headers: {...common, Location: staffPath}});
  }
  if (path === staffPath + '/esci' || path === previousStaffPath + '/esci') {
    for (const name of [cookieName, markerName]) context.cookies.delete({name, path: '/'});
    return new Response(null, {status: 303, headers: {...common, Location: staffPath}});
  }
  if (path === staffPath || path === previousStaffPath) {
    if (request.method !== 'POST') return page(true, 200);
    // A same-origin form is enough for the shared preview code, with no external login.
    if (request.headers.get('origin') !== url.origin) return page(true, 403, true);
    let code;
    try { code = String((await request.formData()).get('code') || '').trim(); }
    catch { return page(true, 400, true); }
    if (!await valid(code)) return page(true, 401, true);
    const options = {path: '/', secure: true, sameSite: 'lax', maxAge: 28800};
    context.cookies.set({...options, name: cookieName, value: code, httpOnly: true});
    context.cookies.set({...options, name: markerName, value: '1'});
    return new Response(null, {status: 303, headers: {...common, Location: '/'}});
  }
  if (['/admin', '/botteghino', '/botteghino/index.html', '/success'].includes(path)) return;
  if (await valid(context.cookies.get(cookieName))) {
    const response = await context.next();
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(common)) headers.set(name, value);
    return new Response(response.body, {status: response.status, headers});
  }
  return page(false, 503);
}

export const config = {
  path: '/*',
  excludedPath: [
    '/assets/*', '/pdfjs/*', '/logo-compagnia.png', '/*.png', '/*.js', '/*.webmanifest',
    // Shared artwork and fonts used by the staff desk during maintenance.
    '/scena/logo-360w.webp', '/scena/sipario.webp', '/scena/dm-sans.woff2',
    '/scena/instrument-serif.woff2', '/scena/instrument-serif-italic.woff2',
  ],
};
