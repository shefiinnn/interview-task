import { ShoppingBasket } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { api, errorMessage, type Category, type ListingSummary, type Session } from "./api";
import { AccountPage } from "./account";
import { AdminPage } from "./admin";
import { ComparePage } from "./compare";
import { useApi } from "./hooks";
import { ProductDetailLayout, ProductDetailSkeleton } from "./product-detail-layout";
import { CartPage, OrdersPage, ShopPage, type CartLine } from "./shop";
import { VendorPage } from "./vendor";

const ProductPage = lazy(() => import("./product-page"));
const comparisonUrl = import.meta.env.VITE_COMPARE_URL as string | undefined;
const marketplaceUrl = import.meta.env.VITE_MARKETPLACE_URL as string | undefined;
const marketplaceOnly = import.meta.env.VITE_BASKETWISE_SITE === "marketplace";
const home = marketplaceOnly ? "/shop" : "/compare";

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

function usePin() {
  const [pin, setPin] = useState(loadPin);
  useEffect(() => {
    try { localStorage.setItem("basketwise.pin", pin); } catch { /* Storage can be disabled. */ }
  }, [pin]);
  return [pin, setPin] as const;
}

export function ComparisonApp() {
  const [pin, setPin] = usePin();
  const categories = useApi<Category[]>("/categories/");
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="topbar">
      <div className="topbar-inner">
        <Link className="brand" to="/compare"><ShoppingBasket size={20} aria-hidden="true" /> Basketwise</Link>
        <nav className="main-nav" aria-label="Main navigation">
          <NavLink to="/compare">Compare</NavLink>
          {marketplaceUrl ? <a href={marketplaceUrl}>Marketplace</a> : null}
        </nav>
      </div>
    </header>
    <main id="main" className="main">
      <Routes>
        <Route path="/compare" element={<ComparePage pin={pin} categories={categories.data ?? []} onPinChange={setPin} marketplaceUrl={marketplaceUrl} />} />
        <Route path="*" element={<Navigate to="/compare" replace />} />
      </Routes>
    </main>
  </>;
}

export function App() {
  const [pin, setPin] = usePin();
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
    try { localStorage.setItem("basketwise.cart.v1", JSON.stringify(cart)); } catch { /* Storage can be disabled. */ }
  }, [cart]);

  function add(listing: ListingSummary, quantity = 1) {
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
          <Link className="brand" to={home}><ShoppingBasket size={20} aria-hidden="true" /> Basketwise</Link>
          <nav className="main-nav" aria-label="Main navigation">
            {marketplaceOnly && comparisonUrl ? <a href={comparisonUrl}>Compare</a> : <NavLink to="/compare">Compare</NavLink>}
            <NavLink to="/shop">Shop</NavLink>
            <NavLink to="/orders">Orders</NavLink>
            {user?.vendor ? <NavLink to="/vendor">Vendor desk</NavLink> : null}
            {user?.admin ? <NavLink to="/admin">Admin</NavLink> : null}
          </nav>
          <div className="header-actions">
            <NavLink to="/account">Account</NavLink>
            <NavLink to="/cart" aria-label={`Cart, ${count} items`}>Cart{count ? ` (${count})` : ""}</NavLink>
          </div>
        </div>
      </header>
      <main id="main" className="main">
        <Routes>
          <Route path="/" element={<Navigate to={home} replace />} />
          {!marketplaceOnly ? <Route path="/compare" element={<ComparePage pin={pin} categories={categories.data ?? []} onPinChange={setPin} />} /> : null}
          <Route path="/shop" element={<ShopPage categories={categories.data ?? []} cart={cart} add={add} />} />
          <Route path="/shop/:id" element={
            <Suspense fallback={<ProductDetailLayout><ProductDetailSkeleton /></ProductDetailLayout>}>
              <ProductPage cart={cart} add={add} />
            </Suspense>
          } />
          <Route path="/cart" element={<CartPage cart={cart} setCart={setCart} session={session} pin={pin} />} />
          <Route path="/orders" element={<OrdersPage user={user} />} />
          <Route path="/account" element={<AccountPage session={session} save={setSession} loadError={sessionError} retry={() => setAccountAttempt(value => value + 1)} />} />
          <Route path="/vendor" element={<VendorPage user={user} categories={categories.data ?? []} saveSession={setSession} />} />
          <Route path="/admin/*" element={<AdminPage session={session} sessionError={sessionError} categories={categories.data ?? []} onCategoriesChanged={categories.reload} />} />
          <Route path="*" element={<Navigate to={home} replace />} />
        </Routes>
      </main>
      {!user?.vendor && !user?.admin ? <footer className="footer">
        <div className="footer-inner">
          <Link to="/vendor">Sell on Basketwise</Link>
        </div>
      </footer> : null}
    </>
  );
}
