import { ArrowRight, LogOut, Package, Settings, Store, UserRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, errorMessage, type Session } from "./api";
import { ErrorNotice, Loading, PageHeading } from "./shared";

const demos = [
  ["Shopper", "shopper"], ["Greenleaf Grocers", "greenleaf"], ["The Pantry Co.", "pantry"],
  ["Pending vendor", "morning"], ["Administrator", "demo-admin"],
];

export function AccountPage({ session, save, loadError, retry }: {
  session: Session | null; save: (session: Session) => void; loadError: string; retry: () => void;
}) {
  const [params] = useSearchParams();
  const [mode, setMode] = useState(params.get("apply") ? "vendor" : "login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function action(endpoint: string, body?: Record<string, FormDataEntryValue>) {
    setBusy(true);
    setError("");
    try {
      const next = await api<Session>(`/auth/${endpoint}/`, { method: "POST", body });
      save(next);
      if (next.user && params.get("next") === "cart") navigate("/cart");
      else if (next.user && params.get("next") === "orders") navigate("/orders");
      else if (endpoint === "register" && mode === "vendor") navigate("/vendor");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void action(mode === "login" ? "login" : "register", Object.fromEntries(new FormData(event.currentTarget)));
  }

  if (loadError) return <ErrorNotice>{loadError} <button className="text-button" onClick={retry}>Retry</button></ErrorNotice>;
  if (!session) return <Loading>Loading account…</Loading>;
  if (session.user) return (
    <div className="narrow-page">
      <PageHeading title={`Hi, ${session.user.name}.`}>Manage your orders and account.</PageHeading>
      <section className="panel stack">
        {error ? <ErrorNotice>{error}</ErrorNotice> : null}
        <Link className="account-row" to="/orders"><Package size={20} /> My orders <ArrowRight size={17} /></Link>
        <Link className="account-row" to="/vendor"><Store size={20} /> {session.user.vendor ? "Vendor desk" : "Become a vendor"} <ArrowRight size={17} /></Link>
        {session.user.admin ? <a className="account-row" href="/admin/"><Settings size={20} /> Django administration <ArrowRight size={17} /></a> : null}
        <button className="button" disabled={busy} onClick={() => void action("logout")}><LogOut size={17} /> Sign out</button>
      </section>
    </div>
  );

  return (
    <div className="narrow-page">
      <PageHeading title={mode === "login" ? "Sign in" : mode === "vendor" ? "Become a vendor" : "Create an account"}>
        {mode === "vendor" ? "Apply to sell groceries on Basketwise." : "Shop, check out, and track your orders."}
      </PageHeading>
      <div className="panel stack">
        <form className="stack" onSubmit={submit} key={mode}>
          {mode !== "login" ? <label>Your name<input name="name" autoComplete="given-name" maxLength={80} required /></label> : null}
          {mode === "vendor" ? <label>Store name<input name="store" autoComplete="organization" maxLength={100} required /></label> : null}
          <label>Username<input name="username" autoComplete="username" maxLength={150} required /></label>
          <label>Password<input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "login" ? 1 : 8} maxLength={128} required /></label>
          {error ? <ErrorNotice>{error}</ErrorNotice> : null}
          <button className="button primary" disabled={busy}><UserRound size={17} /> {busy ? "Please wait…" : mode === "login" ? "Sign in" : mode === "vendor" ? "Submit application" : "Create account"}</button>
        </form>
        <div className="inline-links">
          {mode === "login" ? <button className="text-button" onClick={() => { setMode("signup"); setError(""); }}>Create an account</button>
            : <button className="text-button" onClick={() => { setMode("login"); setError(""); }}>Back to sign in</button>}
          {mode !== "vendor" ? <button className="text-button" onClick={() => { setMode("vendor"); setError(""); }}>Register as a vendor</button> : null}
        </div>
      </div>
      {session.demo ? <section className="panel demo-accounts">
        <h2>Try a demo account</h2>
        <div className="inline-links">{demos.map(([label, username]) => <button className="button" key={username} disabled={busy} onClick={() => void action("login", { username, password: "BasketwiseDemo2026!" })}>{label}</button>)}</div>
      </section> : null}
    </div>
  );
}
