# Artenauta Teatro · Teatro Comunale Diana

Piattaforma di prenotazione per la rassegna di Artenauta Teatro a Nocera Inferiore, direzione artistica di Simona Tortora. Frontend React/Vite, Firebase Authentication, Firestore, Cloud Functions, Stripe Checkout e Brevo. Il progetto ha un solo teatro e si configura separatamente da Sipario Aperto.

## Anteprima sul computer

In PowerShell, dalla cartella del progetto:

```powershell
npm ci
npm ci --prefix functions
npm run dev
```

Apri l’indirizzo indicato da Vite. Senza configurazione Firebase, l’anteprima di sviluppo ha spettacoli e disponibilità di prova. Puoi provare la scelta del posto. Pagamenti, invio di email e scrittura del pannello sono disattivati.

## Provare il botteghino in locale

Occorrono la CLI Firebase e Java 21 per il simulatore Firestore.

1. Copia `.env.demo.example` in `.env.development.local` e `functions/.secret.local.example` in `functions/.secret.local`.
2. Avvia `firebase emulators:start --only auth,firestore,functions --project demo-artenauta-booking`.
3. Da un secondo terminale, imposta `$env:FIRESTORE_EMULATOR_HOST="127.0.0.1:8087"`, `$env:FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9099"` e `$env:ARTENAUTA_DEMO_PASSWORD` con una password temporanea di almeno 8 caratteri. Esegui `node functions/seed-demo.cjs`.
4. Riavvia Vite e accedi su `/admin` con `admin@artenauta.example` e la password temporanea. Usa le prenotazioni in cassa per la prova senza Stripe. Gli invii automatici sono spenti finché `ENABLE_EMAILS` non è impostato esplicitamente a `true` sul server.


## Aggiungere un amministratore

Il pannello è su [botteghino.artenautateatro.it/admin](https://botteghino.artenautateatro.it/admin). Concedi il ruolo solo a chi deve gestire l’intera piattaforma. Se una persona deve solo registrare pagamenti e ritiri, usa **Impostazioni → Accessi al Botteghino Diana** nel pannello.

### Crea un account personale

1. Apri [Firebase Authentication → Utenti](https://console.firebase.google.com/project/artenauta-teatro/authentication/users) nel progetto **artenauta-teatro** e scegli **Aggiungi utente**.
2. Inserisci l’email della persona e una password casuale univoca. Dal menu dell’utente puoi inviare il [link di reimpostazione della password](https://firebase.google.com/docs/auth/web/manage-users#send_a_password_reset_email) per far scegliere la password alla persona. Se l’account esiste già, controllane la titolarità prima di concedere i privilegi.
3. Copia l’**UID** dalla riga dell’account. È l’identificativo che il comando confronterà con l’email. La creazione dell’account da sola non assegna il [ruolo amministratore](https://firebase.google.com/docs/auth/admin/custom-claims).

### Configura il computer se necessario

Il comando usa le dipendenze in `functions` e le credenziali Google locali (Application Default Credentials). Se sono già configurate per un account di servizio autorizzato, passa alla sezione successiva. Le credenziali del pannello e l’accesso alla CLI Firebase da soli non bastano.

Un’opzione senza scaricare chiavi private è usare un [account di servizio dedicato](https://console.cloud.google.com/iam-admin/serviceaccounts?project=artenauta-teatro). Chi amministra Google Cloud deve abilitare l’API IAM Service Account Credentials e concedere all’account di servizio i [permessi](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaseauth) `firebaseauth.users.get` e `firebaseauth.users.update` sul progetto. Il tuo account Google deve avere il ruolo **Service Account Token Creator** su quell’account di servizio. Questi permessi servono a chi esegue il comando, non alla persona che userà il pannello.

In PowerShell sostituisci `EMAIL_ACCOUNT_DI_SERVIZIO` con l’indirizzo dell’account di servizio e segui la procedura di [autenticazione Google Cloud](https://docs.cloud.google.com/docs/authentication/set-up-adc-local-dev-environment#sa-impersonation). Il comando aggiorna le credenziali predefinite locali di Google.

```powershell
gcloud.cmd auth application-default login --impersonate-service-account=EMAIL_ACCOUNT_DI_SERVIZIO
```

### Abilita il ruolo

Apri PowerShell nella cartella `artenauta-teatro-booking` ed esegui il comando seguente.

```powershell
node .\scripts\abilita-admin.cjs
```

Incolla l’UID, inserisci l’email e controlla i dati mostrati. Scrivi `ABILITA` solo se corrispondono alla persona giusta. Qualsiasi altra risposta annulla l’operazione. Il comando usa il progetto **artenauta-teatro**, mantiene gli altri ruoli e non chiede la password. Dopo la conferma, la persona può accedere a `/admin`. Se aveva già una sessione aperta deve uscire e rientrare.

## App Botteghino Diana

L’app ha un ingresso dedicato su `/botteghino/` e condivide le prenotazioni con il pannello Artenauta. È installabile dal browser quando il sito è servito via HTTPS. Per registrare un pagamento o un ritiro serve una connessione attiva.

1. Distribuisci le regole Firestore e tutte le funzioni con `firebase deploy --only "firestore,functions" --project artenauta-teatro`.
2. Pubblica la nuova build del frontend. Il percorso `/botteghino/` è incluso nell’output `dist`.
3. Crea un account per ogni operatore in Firebase **Authentication → Utenti → Aggiungi utente**.
4. In **Admin → Impostazioni → Accessi al Botteghino Diana**, inserisci l’indirizzo dell’account e scegli **Abilita accesso**. Condividi con l’operatore il link **Apri l’app del botteghino**.
5. Seleziona una replica. Cerca per nome, cognome o posto, oppure tocca una poltrona nella piantina. Da entrambi i punti puoi registrare il pagamento al botteghino, il ritiro o entrambi per il singolo posto.

Se l’abilitazione restituisce un errore di accesso a Firebase Authentication, verifica il permesso di lettura degli utenti per l’account di servizio di adminSetBoxOfficeAccess. Il ruolo [Firebase Authentication Viewer](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaseauth) include il permesso necessario.

L’app mostra solo i dati utili al servizio di sala. Gli account riservati al botteghino non entrano nell’admin e non vedono i recapiti degli spettatori. L’amministratore può revocare l’accesso agli operatori dalle impostazioni. Registrare un pagamento annota un incasso già avvenuto e non addebita la carta dello spettatore. Se occorre correggere una registrazione, usa le azioni già disponibili nel pannello admin. Per un collaudo usa gli emulatori e aggiungi `/botteghino/` all’indirizzo locale di Vite.

## Piantina

La piantina ufficiale del Teatro Diana contiene 418 poltrone numerate e 3 spazi accessibili in fila L. È definita in functions/diana-official-layout.json ed è usata per tutte le nuove date. Per aggiornare le date precedenti usa **Spettacoli → Attiva piantina ufficiale**. Puoi aggiornare anche una singola data dal suo modulo. Il salvataggio verifica che la data sia libera da prenotazioni, blocchi e pagamenti in corso. Le date precedenti con prenotazioni già registrate restano consultabili in Spettatori. Per accettare nuovi posti occorre liberare la data o crearne una nuova sulla piantina ufficiale. Il frontend e le Cloud Functions devono essere pubblicati assieme per consentire il passaggio.

## Configurazione per la pubblicazione

- Crea un progetto Firebase **dedicato**, in modalità Blaze, configura Firestore e abilita l’accesso e-mail/password. Dopo aver creato ciascun account, attribuisci il custom claim `admin: true` con Firebase Admin SDK usando le credenziali del nuovo progetto.
- Compila le variabili frontend usando `.env.example`. Imposta `VITE_PUBLIC_SITE_ORIGIN` sull’URL effettivo della biglietteria e `VITE_INSTAGRAM_URL` sul profilo ufficiale quando hai il link.
- Compila `functions/.env.<ID_PROGETTO>` usando `functions/.env.example`. Imposta l’URL della biglietteria, i due URL di ritorno Stripe e il mittente verificato in Brevo. Imposta `ENABLE_EMAILS=true` dopo aver configurato il mittente.
- Registra `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` e `BREVO_API_KEY` con `firebase functions:secrets:set NOME --project ID_PROGETTO`. Usa le chiavi di test Stripe durante il collaudo. Imposta il webhook su `stripeWebhook`, con gli eventi `checkout.session.completed`, `checkout.session.async_payment_succeeded` e `checkout.session.expired`.
- Pubblica regole, indici e funzioni con `firebase deploy --only "firestore,functions" --project ID_PROGETTO`. Pubblica il frontend Vite con comando `npm run build` e directory `dist`. Il file `public/_redirects` è pronto per Netlify.
- In **Admin → Impostazioni**, carica la locandina e verifica le email della compagnia e del botteghino. L’indirizzo dello spettatore proviene dalla prenotazione. Gli invii sono separati e i fallimenti temporanei vengono ritentati. Ogni prenotazione del pubblico genera tre notifiche. Le prenotazioni immesse dal botteghino inviano la conferma allo spettatore se ha fornito l’email.

Prima della vendita effettiva attiva la piantina ufficiale sulle date precedenti, carica la rassegna e completa una prova con i servizi dedicati in modalità test. I prezzi si impostano per spettacolo. Il prezzo inserito in admin è il prezzo in cassa. Il prezzo online include 0,50 € in più per posto. La disdetta autonoma delle prenotazioni idonee è consentita fino a 48 ore prima dello spettacolo.

## Musica della biglietteria

Copia i file MP3 autorizzati in `src/assets/musica`. Usa un prefisso numerico nel nome, per esempio `01 - Apertura.mp3`, per scegliere l’ordine. Il primo brano parte al clic su **Entra nella biglietteria**. L’icona musicale nella barra permette di scegliere un brano, passare al successivo e mettere in pausa. L’integrazione non richiede Firebase. In assenza di MP3 il controllo rimane nascosto. Riavvia l’anteprima se necessario e ricrea la build quando aggiorni la playlist.
