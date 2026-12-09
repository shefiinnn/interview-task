import { ArrowLeft, Check, Minus, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError, dateTime, errorMessage, money, type Category, type Listing, type Order, type Session, type User } from "./api";
import { useApi } from "./hooks";
import { CategorySelect, Empty, ErrorNotice, GroceryPhoto, Loading, OrderGroup, PageHeading, ProductSearch, ShopLink } from "./shared";

export type CartLine = { listing: Listing; quantity: number };
type AddToCart = (listing: Listing, quantity?: number) => void;

function AddButton({ listing, quantity, add }: { listing: Listing; quantity: number; add: AddToCart }) {
  const atLimit = quantity >= Math.min(listing.stock, 99);
  return <div className="add-action">
    <button className="button primary" disabled={atLimit} aria-label={atLimit ? undefined : `Add ${listing.product.name} to cart`} onClick={() => add(listing)}>
      {listing.stock === 0 ? "Out of stock" : atLimit ? "Limit reached" : "Add to cart"}
    </button>
    {quantity ? <small role="status">{quantity} in cart</small> : null}
  </div>;
}

export function ShopPage({ categories, cart, add }: { categories: Category[]; cart: CartLine[]; add: AddToCart }) {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const category = params.get("category") ?? "";
  const listings = useApi<Listing[]>(`/products/?${new URLSearchParams({ q, category })}`);

  return <>
    <PageHeading title="Shop groceries" />
    <div className="catalog-controls shop-controls">
      <ProductSearch query={q} label="Search marketplace" onSearch={value => setParams({ q: value, category })} />
      <CategorySelect categories={categories} value={category} onChange={value => setParams({ q, category: value })} />
    </div>
    {listings.data ? <div className="result-bar" aria-live="polite">{listings.data.length} {listings.data.length === 1 ? "product" : "products"}{q ? ` for “${q}”` : ""}</div> : null}
    {listings.loading ? <Loading>Loading marketplace…</Loading> : null}
    {listings.error ? <ErrorNotice>{listings.error} <button className="text-button" onClick={listings.reload}>Retry</button></ErrorNotice> : null}
    {listings.data?.length === 0 ? <Empty title="No products found"><button className="button" onClick={() => setParams({})}>Clear filters</button></Empty> : null}
    {listings.data?.length ? <div className="card-grid shop-grid">
      {listings.data.map(listing => <article className="shop-card" key={listing.id}>
        <Link to={{ pathname: `/shop/${listing.id}`, search: params.toString() }} className="shop-product-link">
          <GroceryPhoto product={listing.product} />
          <div className="shop-product">
            <h2>{listing.product.name}</h2><p>{listing.product.pack} · {listing.vendor}</p>
          </div>
        </Link>
        <div className="shop-card-bottom"><strong className="big-price">{money(listing.price)}</strong><AddButton listing={listing} quantity={cart.find(line => line.listing.id === listing.id)?.quantity ?? 0} add={add} /></div>
      </article>)}
    </div> : null}
  </>;
}

export function ProductPage({ cart, add }: { cart: CartLine[]; add: AddToCart }) {
  const { id } = useParams();
  const { search } = useLocation();
  const result = useApi<Listing>(id && /^\d+$/.test(id) ? `/products/${id}/` : null);
  const listing = result.data;
  return <div className="detail-page">
    <Link className="back-link" to={{ pathname: "/shop", search }}><ArrowLeft size={16} aria-hidden="true" /> Back to shop</Link>
    {result.loading ? <Loading>Loading product…</Loading> : null}
    {result.error || !result.loading && !listing ? <ErrorNotice>{result.error || "Product not found."}</ErrorNotice> : null}
    {listing ? <article className="detail-panel panel">
      <GroceryPhoto product={listing.product} />
      <div className="stack">
        <h1>{listing.product.name}</h1>
        <p>{listing.product.pack} · {listing.vendor}</p>
        <p>{listing.product.description}</p>
        <strong className="big-price">{money(listing.price)}</strong>
        <p>{listing.stock > 0 ? `${listing.stock} in stock` : "Out of stock"}</p>
        <AddButton listing={listing} quantity={cart.find(line => line.listing.id === listing.id)?.quantity ?? 0} add={add} />
      </div>
    </article> : null}
  </div>;
}

async function checkoutKey(username: string, payload: unknown) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([username, payload])));
  const hash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
  try {
    const stored = JSON.parse(sessionStorage.getItem("basketwise.checkout.v1") ?? "null");
    if (stored?.hash === hash && typeof stored.key === "string") return String(stored.key);
  } catch { /* Use a new key when storage is unavailable or corrupt. */ }
  const key = crypto.randomUUID();
  try { sessionStorage.setItem("basketwise.checkout.v1", JSON.stringify({ hash, key })); } catch { /* The key still works. */ }
  return key;
}

export function CartPage({ cart, setCart, session, pin }: {
  cart: CartLine[]; setCart: (lines: CartLine[]) => void; session: Session | null; pin: string;
}) {
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const total = cart.reduce((sum, line) => sum + line.listing.price * line.quantity, 0);
  const unavailable = cart.some(line => line.quantity > line.listing.stock);

  function setQuantity(id: number, quantity: number) {
    setError("");
    setMessage("");
    setCart(cart.flatMap(line => line.listing.id !== id ? [line] : quantity > 0 ? [{ ...line, quantity }] : []));
  }

  async function refreshCart() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const next = await Promise.all(cart.map(async line => {
        try {
          const listing = await api<Listing>(`/products/${line.listing.id}/`);
          return { listing, quantity: Math.min(line.quantity, listing.stock || 1) };
        } catch (failure) {
          if (failure instanceof ApiError && failure.status === 404) return { ...line, listing: { ...line.listing, stock: 0 } };
          throw failure;
        }
      }));
      setCart(next);
      setMessage("Cart prices and stock updated. Review any changes before placing your order.");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally { setBusy(false); }
  }

  async function checkout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session?.user || busy || unavailable) return;
    setBusy(true);
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    const payload = {
      recipient: String(form.get("recipient")).trim(),
      address: String(form.get("address")).trim(),
      pin: String(form.get("pin")).trim(),
      items: cart.map(line => ({ listing_id: line.listing.id, quantity: line.quantity, unit_price: line.listing.price }))
        .sort((left, right) => left.listing_id - right.listing_id),
    };
    try {
      const key = await checkoutKey(session.user.username, payload);
      const order = await api<Order>("/checkout/", { method: "POST", body: { ...payload, idempotency_key: key } });
      setCart([]);
      try { sessionStorage.removeItem("basketwise.checkout.v1"); } catch { /* The completed order is already stored. */ }
      navigate("/orders", { state: { orderId: order.id }, replace: true });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally { setBusy(false); }
  }

  return <>
    <PageHeading title="Cart" />
    {cart.length === 0 ? <Empty title="Your cart is empty"><ShopLink /></Empty> :
      <div className="checkout-grid">
        <section className="panel cart-panel" aria-label="Items in your cart">
          {cart.map(({ listing, quantity }) => <article className="cart-item" key={listing.id}>
            <GroceryPhoto product={listing.product} />
            <div className="cart-item-info">
              <Link to={`/shop/${listing.id}`}>{listing.product.name}</Link>
              <p>{listing.product.pack} · {listing.vendor}</p>
              {quantity > listing.stock ? <small className="error-text">Unavailable at this quantity</small> : null}
              <strong>{money(listing.price * quantity)}</strong>
            </div>
            <div className="cart-actions">
              <button className="button square" aria-label={`Decrease ${listing.product.name} quantity`} disabled={busy || quantity <= 1} onClick={() => setQuantity(listing.id, quantity - 1)}><Minus size={16} /></button>
              <output aria-label={`${listing.product.name} quantity`}>{quantity}</output>
              <button className="button square" aria-label={`Increase ${listing.product.name} quantity`} disabled={busy || quantity >= Math.min(listing.stock, 99)} onClick={() => setQuantity(listing.id, quantity + 1)}><Plus size={16} /></button>
              <button className="button square" aria-label={`Remove ${listing.product.name}`} disabled={busy} onClick={() => setQuantity(listing.id, 0)}><Trash2 size={16} /></button>
            </div>
          </article>)}
          <div className="cart-panel-footer"><Link className="back-link" to="/shop"><ArrowLeft size={16} /> Keep shopping</Link><button className="text-button" disabled={busy} onClick={() => void refreshCart()}>Refresh cart</button></div>
        </section>
        <section className="panel stack">
          <h2>Checkout</h2>
          <div className="summary-line"><span>Basket total</span><strong>{money(total)}</strong></div>
          {message ? <p className="notice" role="status">{message}</p> : null}
          {error ? <ErrorNotice>{error}</ErrorNotice> : null}
          {!session ? <Loading>Loading account…</Loading> : !session.user ?
            <Link className="button primary" to="/account?next=cart">Sign in to check out</Link> : !session.demo ?
            <p className="notice">Demo checkout is currently unavailable.</p> :
            <form className="stack" onSubmit={checkout} key={session.user.username}>
              <label>Recipient<input name="recipient" defaultValue={session.user.name} autoComplete="name" maxLength={100} required /></label>
              <label>Delivery address<textarea name="address" autoComplete="street-address" rows={3} maxLength={240} required /></label>
              <label>Delivery PIN<input key={pin} name="pin" defaultValue={pin} autoComplete="postal-code" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></label>
              <p className="field-note">Demo checkout. No charge.</p>
              <button className="button primary" disabled={busy || unavailable}>{busy ? "Placing order…" : "Place demo order"}</button>
            </form>}
        </section>
      </div>}
  </>;
}

export function OrdersPage({ user }: { user: User | null }) {
  const result = useApi<Order[]>(user ? `/orders/?account=${encodeURIComponent(user.username)}` : null);
  const location = useLocation();
  const recentId = location.state?.orderId;
  return <div className="order-page">
    <PageHeading title="Orders" />
    {recentId ? <p className="notice success" role="status"><Check size={18} /> Demo order placed. Your order number is {String(recentId).slice(0, 8)}.</p> : null}
    {!user ? <Empty title="Sign in to see your orders"><Link className="button primary" to="/account?next=orders">Sign in</Link></Empty> : null}
    {result.loading ? <Loading>Loading your orders…</Loading> : null}
    {result.error ? <ErrorNotice>{result.error} <button className="text-button" onClick={result.reload}>Retry</button></ErrorNotice> : null}
    {result.data?.length === 0 ? <Empty title="No orders yet"><ShopLink /></Empty> : null}
    <div className="stack">{result.data?.map(order => <article className="panel order-card" key={order.id}>
      <div className="group-header"><div><h2>Order #{order.id.slice(0, 8)}</h2><p>{dateTime(order.created_at)} IST · Demo payment confirmed</p></div><strong className="big-price">{money(order.total)}</strong></div>
      {order.groups.map(group => <OrderGroup group={group} key={group.id} />)}
    </article>)}</div>
  </div>;
}
