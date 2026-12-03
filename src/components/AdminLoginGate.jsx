import { useState } from "react";
import { useAdminAuth } from "../context/AdminAuthContext";

export default function AdminLoginGate({ children }) {
  const { user, isAdmin, loading, login } = useAdminAuth();
  const [email, setEmail] = useState("");
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      await login(email, password);
    } catch (err) {
      setError("Accesso non autorizzato o credenziali errate.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="sa-login"><div className="sa-skeleton" role="status" aria-label="Verifica accesso in corso" /></div>;
  }

  if (user && isAdmin) {
    return children;
  }

  return (
    <div className="sa-login"><div><div className="sa-brand"><span>◈</span><div>Artenauta Teatro<small>AMMINISTRAZIONE</small></div></div>
      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border p-6 shadow-sm bg-white">
        <h1 className="text-xl font-bold">Accedi al pannello</h1><p>Accedi per gestire spettacoli, posti e prenotazioni.</p>

        <label>Email amministratore<input
          aria-label="Email amministratore"
          autoComplete="username"
          type="email"
          placeholder="nome@esempio.it"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-xl border px-4 py-3"
          required
        /></label>

        <label>Password<input
          aria-label="Password"
          autoComplete="current-password"
          type={visible ? "text" : "password"}
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-xl border px-4 py-3"
          required
        /></label><button className="sa-password-toggle" type="button" aria-pressed={visible} onClick={() => setVisible(v=>!v)}>{visible ? "Nascondi password" : "Mostra password"}</button>

        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-red-600 px-4 py-3 font-semibold text-white"
        >
          {submitting ? "Accesso..." : "Entra"}
        </button>
      </form><a className="sa-site-link" href="/home">← Torna al sito</a></div>
    </div>
  );
}