'use strict';
const website = 'https://www.artenautateatro.it/';
const venue = 'Teatro Comunale Diana';
const address = 'Piazza Luigi Guerritore 17, 84014 Nocera Inferiore (SA)';
// Public contact and reply address, independent of private notification recipients.
const companyContactEmail = 'infoartenautateatro@gmail.com';
function publicOrigin() {
  try {
    const url = new URL(process.env.PUBLIC_SITE_ORIGIN || process.env.CHECKOUT_SUCCESS_URL);
    if (url.protocol === 'https:') return url.origin;
  } catch {}
  return '';
}
const publicUrl = (path = '/') => publicOrigin() ? new URL(path, publicOrigin()).href : website;
function functionsUrl(name) {
  let project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  if (!project && process.env.FIREBASE_CONFIG) {
    try { project = JSON.parse(process.env.FIREBASE_CONFIG).projectId; } catch {}
  }
  if (!project) return '';
  if (process.env.FUNCTIONS_EMULATOR === 'true') return 'http://127.0.0.1:5001/'+project+'/europe-west1/'+name;
  return 'https://europe-west1-'+project+'.cloudfunctions.net/'+name;
}
module.exports = {venue,address,companyContactEmail,publicOrigin,publicUrl,functionsUrl};
