import { ArrowRight, Building2, Check, ChevronRight, ClipboardList, Eye, EyeOff, LogOut, Pencil, Store } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, errorMessage, type Session, type User } from "./api";
import { ErrorNotice, Loading } from "./shared";
import "./account.css";

const demos = [
  { username: "shopper", label: "Shopper", task: "Browse, check out, and track orders", portrait: "Peach portrait" },
  { username: "greenleaf", label: "Greenleaf Grocers", task: "Manage products and fulfil orders", portrait: "Sage portrait" },
  { username: "pantry", label: "The Pantry Co.", task: "Manage a second store", portrait: "Blue portrait" },
  { username: "morning", label: "Pending vendor", task: "Check a store application", portrait: "Yellow portrait" },
  { username: "demo-admin", label: "Administrator", task: "Review vendors and manage the catalog", portrait: "Lilac portrait" },
] as const;

type AvatarChoice = "initials" | typeof demos[number]["username"];
type Mode = "login" | "signup" | "vendor";
type AccountError = { message: string; source: "form" | "demo" };
type Action = "login" | "register" | "logout";

const headings = { login: "Sign in", signup: "Create an account", vendor: "Apply to sell" };

function Avatar({ choice, name, size = "regular" }: { choice: AvatarChoice; name: string; size?: "regular" | "large" }) {
  const [broken, setBroken] = useState<AvatarChoice | null>(null);
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toLocaleUpperCase();
  return (
    <span className={`account-avatar ${size}`} aria-hidden="true">
      {choice !== "initials" && broken !== choice
        ? <img src={`/avatars/${choice}.webp`} alt="" onError={() => setBroken(choice)} />
        : initials}
    </span>
  );
}

function PasswordField({ registration }: { registration: boolean }) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return <div className="account-password">
    <label htmlFor={id}>Password</label>
    <div className="account-password-input">
      <input id={id} name="password" type={visible ? "text" : "password"} autoComplete={registration ? "new-password" : "current-password"}
        minLength={registration ? 8 : 1} maxLength={128} required aria-describedby={registration ? `${id}-hint` : undefined} />
      <button type="button" className="account-password-toggle" aria-controls={id} aria-label={visible ? "Hide password" : "Show password"}
        onClick={() => setVisible(value => !value)}>
        {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        <span>{visible ? "Hide" : "Show"}</span>
      </button>
    </div>
    {registration ? <small id={`${id}-hint`}>At least 8 characters.</small> : null}
  </div>;
}

function Profile({ user, demo, busy, error, signOut }: {
  user: User; demo: boolean; busy: boolean; error?: AccountError; signOut: () => void;
}) {
  const storageKey = `basketwise.avatar.v1.${encodeURIComponent(user.username)}`;
  const [avatar, setAvatar] = useState<AvatarChoice>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === "initials") return saved;
      const portrait = demos.find(option => option.username === saved);
      if (portrait) return portrait.username;
    } catch { /* The profile still works without storage. */ }
    return demo ? demos.find(option => option.username === user.username)?.username ?? "initials" : "initials";
  });
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const avatarOptions = useId();
  const role = user.admin ? "Administrator"
    : user.vendor?.status === "pending" ? "Vendor application pending"
    : user.vendor?.status === "rejected" ? "Vendor application rejected"
    : user.vendor ? "Vendor" : "Shopper";

  function chooseAvatar(choice: AvatarChoice) {
    setAvatar(choice);
    try {
      localStorage.setItem(storageKey, choice);
      setMessage("Avatar saved on this device.");
    } catch {
      setMessage("Avatar updated for this visit.");
    }
  }

  return <div className="account-page account-profile">
    <header className="account-heading"><h1>Account</h1></header>
    <section className="account-panel" aria-labelledby="profile-name">
      <div className="profile-summary">
        <Avatar choice={avatar} name={user.name} size="large" />
        <div className="profile-identity">
          <h2 id="profile-name">{user.name}</h2>
          <p>@{user.username} · {role}</p>
          {user.vendor ? <p>{user.vendor.name}</p> : null}
        </div>
        <button type="button" className="button" aria-expanded={editing} aria-controls={avatarOptions}
          onClick={() => { setEditing(value => !value); setMessage(""); }}>
          {editing ? <Check size={15} aria-hidden="true" /> : <Pencil size={15} aria-hidden="true" />}
          {editing ? "Done" : "Change avatar"}
        </button>
      </div>
      <fieldset id={avatarOptions} className="profile-avatar-options" hidden={!editing}>
        <legend>Choose an avatar</legend>
        <div className="avatar-choice-list">
          <AvatarRadio choice="initials" label="My initials" current={avatar} name={user.name} onChange={chooseAvatar} />
          {demos.map(option => <AvatarRadio key={option.username} choice={option.username} label={option.portrait} current={avatar} name={user.name} onChange={chooseAvatar} />)}
        </div>
        <p role="status">{message || "Avatar choices are saved on this device."}</p>
      </fieldset>
    </section>
    <section className="account-panel account-actions" aria-label="Account actions">
      <Link className="account-action" to="/orders">
        <ClipboardList size={19} aria-hidden="true" />
        <span><strong>My orders</strong><small>View and track your orders</small></span>
        <ChevronRight size={18} className="account-arrow" aria-hidden="true" />
      </Link>
      {!user.admin || user.vendor ? <Link className="account-action" to="/vendor">
        <Store size={19} aria-hidden="true" />
        <span><strong>{user.vendor ? "Vendor desk" : "Become a vendor"}</strong>
          <small>{user.vendor?.status === "approved" ? "Manage products and customer orders" : user.vendor ? "Check your application status" : "Apply to list your products"}</small></span>
        <ChevronRight size={18} className="account-arrow" aria-hidden="true" />
      </Link> : null}
      {user.admin ? <Link className="account-action" to="/admin">
        <Building2 size={19} aria-hidden="true" />
        <span><strong>Open admin</strong><small>Review vendors and manage products and categories</small></span>
        <ChevronRight size={18} className="account-arrow" aria-hidden="true" />
      </Link> : null}
      <div className="profile-signout">
        {error ? <ErrorNotice>{error.message}</ErrorNotice> : null}
        <button className="button" disabled={busy} onClick={signOut}>
          <LogOut size={16} aria-hidden="true" /> {busy ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </section>
  </div>;
}

function AvatarRadio({ choice, label, current, name, onChange }: {
  choice: AvatarChoice; label: string; current: AvatarChoice; name: string; onChange: (choice: AvatarChoice) => void;
}) {
  return <label className="avatar-choice" title={label}>
    <input type="radio" name="profile-avatar" value={choice} aria-label={label} checked={current === choice} onChange={() => onChange(choice)} />
    <span className="avatar-choice-ring">
      <Avatar choice={choice} name={name} />
      {current === choice ? <span className="avatar-selected"><Check size={12} aria-hidden="true" /></span> : null}
    </span>
  </label>;
}

export function AccountPage({ session, save, loadError, retry }: {
  session: Session | null; save: (session: Session) => void; loadError: string; retry: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.has("apply") ? "vendor" : params.get("mode") === "signup" ? "signup" : "login";
  const [error, setError] = useState<AccountError>();
  const [pending, setPending] = useState("");
  const navigate = useNavigate();

  function switchMode(next: Mode) {
    const updated = new URLSearchParams(params);
    updated.delete("apply");
    updated.delete("mode");
    if (next === "vendor") updated.set("apply", "1");
    if (next === "signup") updated.set("mode", "signup");
    setError(undefined);
    setParams(updated);
  }

  async function action(endpoint: Action, body?: Record<string, FormDataEntryValue>, demoUsername?: string) {
    setPending(demoUsername ?? endpoint);
    setError(undefined);
    try {
      const next = await api<Session>(`/auth/${endpoint}/`, { method: "POST", body });
      save(next);
      if (endpoint === "logout") switchMode("login");
      else if (next.user) {
        const destination = params.get("next");
        if (endpoint === "register" && mode === "vendor") navigate("/vendor");
        else if (destination === "cart" || destination === "orders" || destination === "admin" && next.user.admin) navigate(`/${destination}`);
      }
    } catch (failure) {
      setError({ message: errorMessage(failure), source: demoUsername ? "demo" : "form" });
    } finally { setPending(""); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    void action(mode === "login" ? "login" : "register", values);
  }

  if (loadError) return <ErrorNotice>{loadError} <button className="text-button" onClick={retry}>Retry</button></ErrorNotice>;
  if (!session) return <Loading>Loading account…</Loading>;
  if (session.user) return <Profile key={session.user.username} user={session.user} demo={session.demo_accounts}
    busy={pending === "logout"} error={error} signOut={() => void action("logout")} />;

  return <div className={`account-page${session.demo_accounts ? "" : " account-single"}`}>
    <header className="account-heading"><h1>Account</h1></header>
    <div className="account-grid">
      <section className="account-panel" aria-labelledby="account-form-title">
        <div className="account-modes" role="group" aria-label="Account options">
          <button type="button" aria-label="Sign in form" disabled={Boolean(pending)} aria-pressed={mode === "login"} onClick={() => switchMode("login")}>Sign in</button>
          <button type="button" aria-label="Create account form" disabled={Boolean(pending)} aria-pressed={mode === "signup"} onClick={() => switchMode("signup")}>Create account</button>
          <button type="button" disabled={Boolean(pending)} aria-pressed={mode === "vendor"} onClick={() => switchMode("vendor")}>Sell on Basketwise</button>
        </div>
        <h2 id="account-form-title">{headings[mode]}</h2>
        <form className="account-form" onSubmit={submit} key={mode} aria-busy={pending === "login" || pending === "register"}>
          {mode !== "login" ? <label>Your name<input name="name" autoComplete="given-name" maxLength={80} required /></label> : null}
          {mode === "vendor" ? <label>Store name<input name="store" autoComplete="organization" maxLength={100} required /></label> : null}
          <label>Username<input name="username" autoComplete="username" maxLength={150} required /></label>
          <PasswordField registration={mode !== "login"} />
          {error?.source === "form" ? <ErrorNotice>{error.message}</ErrorNotice> : null}
          <button className="button primary account-submit" disabled={Boolean(pending)}>
            {pending === "login" || pending === "register" ? "Please wait…" : mode === "login" ? "Sign in" : mode === "signup" ? "Create account" : "Submit application"}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </form>
      </section>
      {session.demo_accounts ? <section className="account-panel account-demo" aria-labelledby="demo-title">
        <h2 id="demo-title">Demo accounts</h2>
        <p className="account-demo-hint">Choose a role to sign in without a password.</p>
        <div className="demo-role-list">
          {demos.map(option => <button className="demo-role" key={option.username} type="button" disabled={Boolean(pending)}
            aria-label={option.label} aria-describedby={`demo-task-${option.username}`} aria-busy={pending === option.username}
            onClick={() => void action("login", { username: option.username, password: "BasketwiseDemo2026!" }, option.username)}>
            <Avatar choice={option.username} name={option.label} />
            <span><strong>{option.label}</strong><small id={`demo-task-${option.username}`}>{pending === option.username ? "Signing in…" : option.task}</small></span>
            <ChevronRight size={17} className="account-arrow" aria-hidden="true" />
          </button>)}
        </div>
        {error?.source === "demo" ? <ErrorNotice>{error.message}</ErrorNotice> : null}
      </section> : null}
    </div>
  </div>;
}
