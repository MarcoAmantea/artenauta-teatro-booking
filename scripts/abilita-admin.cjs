'use strict';

// Comando locale. Usa le dipendenze del backend e le credenziali Google dell'operatore.
const { createRequire } = require('node:module');
const { createInterface } = require('node:readline/promises');
const backend = createRequire(require.resolve('../functions/package.json'));
const { initializeApp, deleteApp } = backend('firebase-admin/app');
const { getAuth } = backend('firebase-admin/auth');
const projectId = 'artenauta-teatro';

async function abilita(auth, chiedi) {
  const uid = (await chiedi('UID copiato da Firebase Authentication: ')).trim();
  const email = (await chiedi('Email della persona da abilitare: ')).trim().toLowerCase();
  if (!uid || !email) throw new Error('Servono sia UID che email.');

  const verifica = (user) => {
    if (user.uid !== uid || user.email?.toLowerCase() !== email) {
      throw new Error('UID ed email non corrispondono.');
    }
    if (user.disabled) throw new Error('Account disabilitato.');
    if (!user.providerData.some(p => p.providerId === 'password')) {
      throw new Error('Questo account non ha un accesso con email e password.');
    }
  };
  const user = await auth.getUser(uid);
  verifica(user);
  if (user.customClaims?.admin === true) return 'Account già amministratore.';
  const risposta = await chiedi(
    'Progetto ' + projectId + ' · ' + user.email + ' · UID ' + uid +
    '\nConcedi pieno accesso amministrativo? Scrivi ABILITA per confermare: '
  );
  if (risposta.trim() !== 'ABILITA') return 'Annullato. Nessuna modifica.';

  const corrente = await auth.getUser(uid);
  verifica(corrente);
  await auth.setCustomUserClaims(uid, { ...corrente.customClaims, admin: true });
  if ((await auth.getUser(uid)).customClaims?.admin !== true) {
    throw new Error('Impossibile confermare il nuovo ruolo. Verifica prima di riprovare.');
  }
  return 'Ruolo confermato. Esci e accedi di nuovo su /admin.';
}

async function main() {
  if (!process.stdin.isTTY || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Apri un terminale interattivo senza emulatore Firebase Auth.');
  }
  const app = initializeApp({ projectId });
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(await abilita(getAuth(app), domanda => rl.question(domanda)));
  } finally {
    rl.close();
    await deleteApp(app);
  }
}

if (require.main === module) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { abilita };
