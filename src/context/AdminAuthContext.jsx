import { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  onIdTokenChanged,
  browserSessionPersistence,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  EmailAuthProvider,
  reauthenticateWithCredential,
} from "firebase/auth";
import { auth } from "../lib/firebase";

const AdminAuthContext = createContext(null);

export function AdminAuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!auth) { setLoading(false); return; }
    let revision = 0;
    let checked;
    const unsubscribe = onIdTokenChanged(auth, async (currentUser) => {
      const current = ++revision;
      try {
        if (!currentUser) {
          checked = undefined;
          setUser(null);
          setIsAdmin(false);
          setLoading(false);
          return;
        }

        // Force a fresh claims check at session start, not on every token refresh.
        const firstCheck = checked !== currentUser.uid;
        checked = currentUser.uid;
        const tokenResult = await currentUser.getIdTokenResult(firstCheck);
        if (revision !== current || auth.currentUser !== currentUser) return;
        setUser(currentUser);
        setIsAdmin(tokenResult.claims?.admin === true);
      } catch (error) {
        if (revision !== current) return;
        console.error("Errore controllo admin", error?.code);
        setUser(null);
        setIsAdmin(false);
      } finally {
        if (revision === current) setLoading(false);
      }
    });

    return () => { revision++; unsubscribe(); };
  }, []);

  async function login(email, password) {
    await setPersistence(auth, browserSessionPersistence);
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const tokenResult = await cred.user.getIdTokenResult();

    if (tokenResult.claims?.admin !== true) {
      await signOut(auth);
      throw new Error("Utente non autorizzato come admin.");
    }

    return cred.user;
  }

  async function logout() {
    await signOut(auth);
  }

  async function reauthenticate(password) {
    if (!auth?.currentUser?.email) throw new Error("Accesso richiesto");
    await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, password));
  }

  const value = useMemo(
    () => ({
      user,
      isAdmin,
      loading,
      login,
      logout,
      reauthenticate,
    }),
    [user, isAdmin, loading]
  );

  return (
    <AdminAuthContext.Provider value={value}>
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth() {
  const context = useContext(AdminAuthContext);
  if (!context) {
    throw new Error("useAdminAuth deve essere usato dentro AdminAuthProvider");
  }
  return context;
}