import { useState } from "react";
import { Eye, EyeOff, ArrowLeft } from "lucide-react";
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
      setPassword("");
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
    <div className="sa-login"><div><img className="at-logo" src="/scena/logo-360w.webp" alt="Artenauta Teatro" />
      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border p-6 shadow-sm bg-white">
        <h1>Area riservata</h1>

        <label>Email<input
          aria-label="Email amministratore"
          autoComplete="username"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-xl border px-4 py-3"
          required
        /></label>

        <div className="at-password-field"><label htmlFor="admin-password">Password</label>
        <span className="at-password"><input id="admin-password"
          aria-label="Password"
          autoComplete="current-password"
          type={visible ? "text" : "password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-xl border px-4 py-3"
          required
        /><button className="sa-password-toggle" type="button" aria-label={visible ? "Nascondi password" : "Mostra password"} onClick={()=>setVisible(v=>!v)}>{visible?<EyeOff size={19}/>:<Eye size={19}/>}</button></span></div>

        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-red-600 px-4 py-3 font-semibold text-white"
        >
          {submitting ? "Accesso..." : "Entra"}
        </button>
      </form><a className="sa-site-link" href="/home"><ArrowLeft size={16}/> Torna al sito</a></div>
    </div>
  );
}
