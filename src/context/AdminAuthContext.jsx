import { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  onAuthStateChanged,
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
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      try {
        if (!currentUser) {
          setUser(null);
          setIsAdmin(false);
          setLoading(false);
          return;
        }

        const tokenResult = await currentUser.getIdTokenResult(true);
        setUser(currentUser);
        setIsAdmin(tokenResult.claims?.admin === true);
      } catch (error) {
        console.error("Errore controllo admin:", error);
        setUser(null);
        setIsAdmin(false);
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  async function login(email, password) {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const tokenResult = await cred.user.getIdTokenResult(true);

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