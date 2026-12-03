import { createFirebaseClients } from './firebase-clients';

export { configured } from './firebase-clients';
export const { app, auth, db, functions } = createFirebaseClients();
export default app;
