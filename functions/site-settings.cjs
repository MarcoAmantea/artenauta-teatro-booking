'use strict';
const defaults = Object.freeze({
  companyEmail: require('./brand.cjs').companyContactEmail,
  boxOfficeEmail: 'teatrocomunalediananocera@gmail.com',
});
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const posterRef = db => db.collection('sitePublic').doc('rassegna');
const recipientRef = db => db.collection('sitePrivate').doc('notifications');
async function recipients(db) {
  const values = (await recipientRef(db).get()).data() || {};
  return { ...defaults, ...values };
}
function validateSettings(input) {
  const settings = { poster: input.poster ?? '' };
  if (typeof settings.poster !== 'string' || settings.poster.length > 650000 ||
      (settings.poster && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(settings.poster))) {
    throw new Error('Locandina non valida');
  }
  for (const key of Object.keys(defaults)) {
    const value = typeof input[key] === 'string' ? input[key].trim() : '';
    if (value.length > 254 || !email.test(value)) throw new Error('Controlla gli indirizzi email');
    settings[key] = value;
  }
  if (settings.companyEmail.toLowerCase() === settings.boxOfficeEmail.toLowerCase()) {
    throw new Error('Inserisci due indirizzi di notifica distinti');
  }
  return settings;
}
module.exports = {recipients, validateSettings, posterRef, recipientRef};
