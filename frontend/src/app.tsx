import { ChevronDown, MapPin, ShoppingBag, ShoppingBasket, Store, UserRound } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { api, errorMessage, type Category, type Listing, type Session } from "./api";
import { AccountPage } from "./account";
import { ComparePage } from "./compare";
import { useApi } from "./hooks";
import { CartPage, OrdersPage, ProductPage, ShopPage, type CartLine } from "./shop";
import { VendorPage } from "./vendor";

function loadCart(): CartLine[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem("basketwise.cart.v1") ?? "[]");
    if (!Array.isArray(data)) return [];
    return data.filter(line => Number.isSafeInteger(line?.listing?.id) && line.listing.product
      && Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 99);
  } catch { return []; }
}

function loadPin() {
  try {
    const pin = localStorage.getItem("basketwise.pin") ?? "";
    return /^[1-9][0-9]{5}$/.test(pin) ? pin : "560001";
  } catch { return "560001"; }
}

function PinControl({ pin, onChange }: { pin: string; onChange: (pin: string) => void }) {
  const [open, setOpen] = useState(false);
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new FormData(event.currentTarget).get("pin");
    onChange(String(next));
    setOpen(false);
  }
  return (
    <div className="popover-anchor pin-control">
      <button className="button pin-button" type="button" aria-label={`Delivery PIN ${pin}`} aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <MapPin size={18} /> <span><small>Delivery PIN</small><strong>{pin}</strong></span><ChevronDown size={14} />
      </button>
      {open ? <form className="popover stack" onSubmit={save}>
        <label>Delivery PIN<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} defaultValue={pin} required /></label>
        <small>Sample prices are available for 560001.</small>
        <button className="button primary">Set PIN code</button>
      </form> : null}
    </div>
  );
}

export function App() {
  const [pin, setPin] = useState(loadPin);
  const [cart, setCart] = useState(loadCart);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionError, setSessionError] = useState("");
  const [accountAttempt, setAccountAttempt] = useState(0);
  const categories = useApi<Category[]>("/categories/");

  useEffect(() => {
    const controller = new AbortController();
    api<Session>("/auth/session/", { signal: controller.signal }).then(
      value => { if (!controller.signal.aborted) { setSession(value); setSessionError(""); } },
      error => { if (!controller.signal.aborted) setSessionError(errorMessage(error)); },
    );
    return () => controller.abort();
  }, [accountAttempt]);

  useEffect(() => {
    try { localStorage.setItem("basketwise.pin", pin); } catch { /* Storage can be disabled. */ }
  }, [pin]);

  useEffect(() => {
    try { localStorage.setItem("basketwise.cart.v1", JSON.stringify(cart)); } catch { /* Storage can be disabled. */ }
  }, [cart]);

  function add(listing: Listing, quantity = 1) {
    setCart(items => {
      const previous = items.find(line => line.listing.id === listing.id);
      const count = Math.min((previous?.quantity ?? 0) + quantity, listing.stock, 99);
      if (count < 1) return items;
      return previous
        ? items.map(line => line.listing.id === listing.id ? { listing, quantity: count } : line)
        : [...items, { listing, quantity: count }];
    });
  }

  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const user = session?.user ?? null;

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" to="/compare"><span className="brand-icon"><ShoppingBasket size={23} strokeWidth={2.4} /></span>Basketwise<span className="brand-period">.</span></Link>
          <nav className="main-nav" aria-label="Main navigation">
            <NavLink to="/compare"><ShoppingBasket size={17} /> Compare</NavLink>
            <NavLink to="/shop"><Store size={17} /> Marketplace</NavLink>
            {user?.vendor ? <NavLink to="/vendor">Vendor desk</NavLink> : null}
          </nav>
          <div className="header-actions">
            <PinControl pin={pin} onChange={setPin} />
            <NavLink to="/account" className="button square account-link" aria-label="Account" title="Account"><UserRound size={19} /></NavLink>
            <NavLink to="/cart" className="button dark cart-link" aria-label={`Cart, ${count} items`}><ShoppingBag size={17} /><span>Cart</span><b>{count}</b></NavLink>
          </div>
        </div>
      </header>
      <main id="main" className="main">
        <Routes>
          <Route path="/" element={<Navigate to="/compare" replace />} />
          <Route path="/compare" element={<ComparePage pin={pin} categories={categories.data ?? []} />} />
          <Route path="/shop" element={<ShopPage categories={categories.data ?? []} add={add} />} />
          <Route path="/shop/:id" element={<ProductPage add={add} />} />
          <Route path="/cart" element={<CartPage cart={cart} setCart={setCart} session={session} pin={pin} />} />
          <Route path="/orders" element={<OrdersPage user={user} />} />
          <Route path="/account" element={<AccountPage session={session} save={setSession} loadError={sessionError} retry={() => setAccountAttempt(value => value + 1)} />} />
          <Route path="/vendor" element={<VendorPage user={user} categories={categories.data ?? []} saveSession={setSession} />} />
          <Route path="*" element={<Navigate to="/compare" replace />} />
        </Routes>
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <Link className="brand" to="/compare"><span className="brand-icon"><ShoppingBasket size={20} /></span>Basketwise<span className="brand-period">.</span></Link>
          <nav aria-label="More options"><Link to="/orders">My orders</Link><Link to="/vendor">Sell on Basketwise</Link>{user?.admin ? <a href="/admin/">Admin</a> : null}</nav>
        </div>
      </footer>
    </>
  );
}
