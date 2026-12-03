import { collection, doc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { createFirebaseClients } from '../lib/firebase-clients';

export const office = createFirebaseClients('botteghino-diana');
export const callOffice = async (name, data) =>
  (await httpsCallable(office.functions, name)(data)).data;

export function watchOfficeData(path, options) {
  const segments = path.split('/');
  const document = segments.length % 2 === 0;
  const source = document ? doc(office.db, path) : collection(office.db, path);
  return onSnapshot(source, { includeMetadataChanges: true }, snapshot => {
    options.connection?.(!snapshot.metadata.fromCache);
    if (snapshot.metadata.fromCache) return;
    if (document) options.read(snapshot.exists() ? snapshot.data() : null);
    else options.read(snapshot.docs.map(row => ({ ...row.data(), id: row.id })));
  }, options.error);
}
