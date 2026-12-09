import { ClipboardList, PackagePlus, Pencil, Plus, Store, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, dateTime, errorMessage, money, type Category, type Listing, type Product, type Session, type Status, type User, type VendorOrder } from "./api";
import { useApi } from "./hooks";
import { Empty, ErrorNotice, GroceryPhoto, Loading, OrderGroup, PageHeading, statusText } from "./shared";

const nextStatus: Partial<Record<Status, Status>> = { placed: "processing", processing: "shipped", shipped: "delivered" };

export function VendorPage({ user, categories, saveSession }: {
  user: User | null; categories: Category[]; saveSession: (session: Session) => void;
}) {
  return !user ? <>
    <PageHeading title="Sell on Basketwise">List groceries, manage stock, and fulfil orders from one vendor desk.</PageHeading>
    <section className="panel inline-links"><Link className="button primary" to="/account?apply=1"><Store size={18} /> Register as a vendor</Link><Link className="button" to="/account">Sign in</Link></section>
  </> : user.vendor?.status === "approved" ?
    <VendorDesk key={user.username} username={user.username} store={user.vendor.name} categories={categories} /> :
    <VendorApplication key={user.username} user={user} saveSession={saveSession} />;
}

function VendorApplication({ user, saveSession }: { user: User; saveSession: (session: Session) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const vendor = user.vendor;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const store = new FormData(event.currentTarget).get("store");
      saveSession(await api<Session>("/vendor/application/", { method: "POST", body: { store } }));
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  async function refresh() {
    setBusy(true);
    setError("");
    try { saveSession(await api<Session>("/auth/session/")); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  return <div className="narrow-page">
    <PageHeading title={vendor?.name ?? "Become a vendor"}>Vendor applications are reviewed before listings can go live.</PageHeading>
    <div className="panel stack">
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
      {vendor ? <>
        <h2>{vendor.status === "pending" ? "Application pending" : "Application rejected"}</h2>
        <p>{vendor.status === "pending" ? "You can publish products once an administrator approves your store." : "Contact an administrator if you need to resubmit your application."}</p>
        <button className="button" disabled={busy} onClick={() => void refresh()}>Check application status</button>
      </> : user.admin ? <a className="button primary" href="/admin/">Open administration</a> :
        <form className="stack" onSubmit={submit}>
          <label>Store name<input name="store" autoComplete="organization" maxLength={100} required /></label>
          <button className="button primary" disabled={busy}>Submit application</button>
        </form>}
    </div>
  </div>;
}

function VendorDesk({ username, store, categories }: { username: string; store: string; categories: Category[] }) {
  const [tab, setTab] = useState<"listings" | "orders">("listings");
  const [editing, setEditing] = useState<Listing | "new" | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const query = `?account=${encodeURIComponent(username)}`;
  const listings = useApi<Listing[]>(tab === "listings" ? `/vendor/listings/${query}` : null);
  const orders = useApi<VendorOrder[]>(tab === "orders" ? `/vendor/orders/${query}` : null);

  async function archive(listing: Listing) {
    setBusy(true); setError(""); setMessage("");
    try {
      await api<void>(`/vendor/listings/${listing.id}/`, { method: "DELETE" });
      setRemoving(null);
      if (typeof editing === "object" && editing?.id === listing.id) setEditing(null);
      setMessage(`${listing.product.name} removed from your listings.`);
      listings.reload();
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  async function advance(order: VendorOrder, status: Status) {
    setBusy(true); setError(""); setMessage("");
    try {
      await api(`/vendor/orders/${order.id}/status/`, { method: "PATCH", body: { status } });
      setMessage(`Order #${order.order_id.slice(0, 8)} updated to ${statusText[status]}.`);
      orders.reload();
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  function switchTab(next: typeof tab) { setTab(next); setError(""); setMessage(""); setEditing(null); setRemoving(null); }

  return <>
    <PageHeading title={store}>Manage your listings, inventory, and customer orders.</PageHeading>
    <div className="vendor-toolbar">
      <div className="category-tabs" aria-label="Vendor desk">
        <button aria-pressed={tab === "listings"} className={tab === "listings" ? "selected" : ""} onClick={() => switchTab("listings")}><Store size={16} /> Listings</button>
        <button aria-pressed={tab === "orders"} className={tab === "orders" ? "selected" : ""} onClick={() => switchTab("orders")}><ClipboardList size={16} /> Customer orders</button>
      </div>
      {tab === "listings" ? <button className="button primary" onClick={() => setEditing("new")}><Plus size={18} /> Add product</button> : null}
    </div>
    {message ? <p className="notice success" role="status">{message}</p> : null}
    {error ? <ErrorNotice>{error}</ErrorNotice> : null}
    {tab === "listings" ? <>
      {editing ? <ListingForm key={typeof editing === "string" ? editing : editing.id} listing={editing === "new" ? undefined : editing}
        categories={categories} onCancel={() => setEditing(null)} onSave={() => {
          setEditing(null);
          setMessage("Product listing saved.");
          listings.reload();
        }} /> : null}
      {listings.loading ? <Loading>Loading listings…</Loading> : null}
      {listings.error ? <ErrorNotice>{listings.error} <button className="text-button" onClick={listings.reload}>Retry</button></ErrorNotice> : null}
      {listings.data?.length === 0 ? <Empty title="No listings yet"><button className="button primary" onClick={() => setEditing("new")}><PackagePlus size={18} /> Add your first product</button></Empty> : null}
      {listings.data?.length ? <div className="panel vendor-list">
        {listings.data.map(listing => <article className="vendor-item" key={listing.id}>
          <GroceryPhoto product={listing.product} />
          <div><h3>{listing.product.name}</h3><p>{listing.product.pack} · {listing.stock} in stock</p></div>
          <strong>{money(listing.price)}</strong>
          <div className="inline-links">
            {removing === listing.id ? <>
              <button className="button danger" disabled={busy} onClick={() => void archive(listing)}>Confirm removal</button>
              <button className="button" disabled={busy} onClick={() => setRemoving(null)}>Cancel</button>
            </> : <>
              <button className="button" aria-label={`Edit ${listing.product.name}`} onClick={() => setEditing(listing)}><Pencil size={15} /> Edit</button>
              <button className="button square" aria-label={`Remove ${listing.product.name}`} onClick={() => setRemoving(listing.id)}><Trash2 size={17} /></button>
            </>}
          </div>
        </article>)}
      </div> : null}
    </> : <>
      {orders.loading ? <Loading>Loading customer orders…</Loading> : null}
      {orders.error ? <ErrorNotice>{orders.error} <button className="text-button" onClick={orders.reload}>Retry</button></ErrorNotice> : null}
      {orders.data?.length === 0 ? <Empty title="No orders for your store yet" /> : null}
      <div className="stack">{orders.data?.map(order => {
        const next = nextStatus[order.status];
        return <article className="panel order-card" key={order.id}>
          <h2>Order #{order.order_id.slice(0, 8)}</h2>
          <p>{dateTime(order.created_at)} IST</p>
          <p>{order.recipient} · {order.address}, {order.pin}</p>
          <OrderGroup group={order}>{next ? <button className="button primary" disabled={busy} onClick={() => void advance(order, next)}>Mark {statusText[next].toLowerCase()}</button> : null}</OrderGroup>
        </article>;
      })}</div>
    </>}
  </>;
}

function ListingForm({ listing, categories, onCancel, onSave }: {
  listing?: Listing; categories: Category[]; onCancel: () => void; onSave: () => void;
}) {
  const [useCatalog, setUseCatalog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const catalog = useApi<Product[]>(!listing && useCatalog ? "/vendor/catalog/" : null);
  const custom = listing ? listing.can_edit_product : !useCatalog;
  const product = listing?.product;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {
      price: Math.round(Number(data.get("price")) * 100),
      stock: Number(data.get("stock")),
    };
    if (custom) {
      body.product = {
        name: data.get("name"), brand: data.get("brand"), pack: data.get("pack"),
        description: data.get("description"), image: data.get("image"), category: Number(data.get("category")),
      };
    } else if (!listing) {
      body.product_id = Number(data.get("product_id"));
    }
    setBusy(true); setError("");
    try {
      await api(listing ? `/vendor/listings/${listing.id}/` : "/vendor/listings/", { method: listing ? "PATCH" : "POST", body });
      onSave();
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  return <form className="panel listing-form stack" onSubmit={submit}>
    <div className="group-header"><h2>{listing ? `Edit ${product?.name}` : "Add product"}</h2><button className="button" type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
    {!listing ? <label className="checkbox-label"><input type="checkbox" checked={useCatalog} onChange={event => setUseCatalog(event.target.checked)} /> Use an existing catalog product</label> : null}
    {catalog.loading ? <Loading>Loading catalog…</Loading> : null}
    {catalog.error ? <ErrorNotice>{catalog.error} <button type="button" className="text-button" onClick={catalog.reload}>Retry</button></ErrorNotice> : null}
    {useCatalog ? <label>Catalog product<select name="product_id" required defaultValue=""><option value="" disabled>Choose a product</option>
      {catalog.data?.map(row => <option key={row.id} value={row.id}>{row.name} · {row.pack}</option>)}
    </select></label> : null}
    {custom ? <div className="form-grid">
      <label>Product name<input name="name" maxLength={120} defaultValue={product?.name} required /></label>
      <label>Brand<input name="brand" maxLength={80} defaultValue={product?.brand} /></label>
      <label>Pack size<input name="pack" maxLength={40} placeholder="500 g" defaultValue={product?.pack} required /></label>
      <label>Category<select name="category" required defaultValue={product?.category_id ?? ""}><option value="" disabled>Choose a category</option>
        {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select></label>
      <label className="form-wide">Description<textarea name="description" rows={2} maxLength={500} defaultValue={product?.description} /></label>
      <label className="form-wide">Image URL (optional)<input name="image" type="url" maxLength={500} placeholder="https://…" defaultValue={product?.image} /></label>
    </div> : null}
    <div className="form-grid">
      <label>Price (₹)<input name="price" type="number" min="0" max="100000" step="0.01" defaultValue={listing ? listing.price / 100 : ""} required /></label>
      <label>Stock quantity<input name="stock" type="number" min="0" max="100000" step="1" defaultValue={listing?.stock ?? ""} required /></label>
    </div>
    {error ? <ErrorNotice>{error}</ErrorNotice> : null}
    <button className="button primary" disabled={busy || catalog.loading}>{busy ? "Saving…" : "Save listing"}</button>
  </form>;
}
