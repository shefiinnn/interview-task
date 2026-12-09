import { Layers, Package, Store } from "lucide-react";
import { useDeferredValue, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, NavLink, Route, Routes } from "react-router-dom";
import { api, dateTime, errorMessage, type Category, type Product, type Session } from "./api";
import { useApi } from "./hooks";
import { Empty, ErrorNotice, GroceryPhoto, Loading, PageHeading } from "./shared";
import "./admin.css";

type VendorStatus = "pending" | "approved" | "rejected";
type Vendor = { id: number; name: string; owner: string; username: string; created_at: string; status: VendorStatus };
type CatalogProduct = Product & { variant: string; barcode: string | null; active: boolean };
type CatalogCategory = Category & { product_count: number };
const vendorStates: Record<VendorStatus, string> = { pending: "Pending", approved: "Approved", rejected: "Rejected" };

function useAdminAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  function clear() { setError(""); setMessage(""); }
  async function run(work: () => Promise<unknown>, success: string, refresh: () => void) {
    setBusy(true);
    clear();
    try {
      await work();
      refresh();
      setMessage(success);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, message, clear, run };
}

function Feedback({ error, message }: { error: string; message: string }) {
  if (error) return <ErrorNotice>{error}</ErrorNotice>;
  return message ? <p className="notice success" role="status">{message}</p> : null;
}

function EditorTitle({ title, cancel, busy }: { title: string; cancel: () => void; busy: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <div className="group-header">
    <h3 ref={heading} tabIndex={-1}>{title}</h3>
    <button className="button" type="button" onClick={cancel} disabled={busy}>Cancel</button>
  </div>;
}

export function AdminPage({ session, sessionError, categories, onCategoriesChanged }: {
  session: Session | null; sessionError: string; categories: Category[]; onCategoriesChanged: () => void;
}) {
  if (sessionError) return <ErrorNotice>{sessionError} <Link to="/account">Open account</Link></ErrorNotice>;
  if (!session) return <Loading>Checking account…</Loading>;
  if (!session.user?.admin) return <>
    <PageHeading title="Admin workspace" />
    <Empty title="Administrator access required">
      <Link className="button primary" to={session.user ? "/account" : "/account?next=admin"}>{session.user ? "Open account" : "Sign in"}</Link>
    </Empty>
  </>;

  return <>
    <PageHeading title="Admin workspace" />
    <div className="admin-space">
      <nav className="admin-navigation" aria-label="Admin sections">
        <NavLink to="/admin/vendors"><Store size={17} aria-hidden="true" /> Vendors</NavLink>
        <NavLink to="/admin/products"><Package size={17} aria-hidden="true" /> Products</NavLink>
        <NavLink to="/admin/categories"><Layers size={17} aria-hidden="true" /> Categories</NavLink>
      </nav>
      <Routes>
        <Route index element={<Navigate to="/admin/vendors" replace />} />
        <Route path="vendors" element={<VendorsPanel />} />
        <Route path="products" element={<ProductsPanel categories={categories} />} />
        <Route path="categories" element={<CategoriesPanel onChanged={onCategoriesChanged} />} />
        <Route path="*" element={<Navigate to="/admin/vendors" replace />} />
      </Routes>
    </div>
  </>;
}

function VendorsPanel() {
  const records = useApi<Vendor[]>("/admin/vendors/");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [rejectId, setRejectId] = useState<number | null>(null);
  const action = useAdminAction();
  const search = useDeferredValue(query.trim().toLowerCase());
  const vendors = records.data?.filter(vendor =>
    (!status || vendor.status === status) &&
    [vendor.name, vendor.owner, vendor.username].some(value => value.toLowerCase().includes(search)));
  const pending = records.data?.filter(vendor => vendor.status === "pending").length;

  function decide(vendor: Vendor, decision: "approved" | "rejected") {
    void action.run(
      () => api(`/admin/vendors/${vendor.id}/`, { method: "PATCH", body: { status: decision } }),
      `${vendor.name}: application ${decision}.`,
      () => { setRejectId(null); records.reload(); },
    );
  }

  return <section className="admin-panel" aria-labelledby="admin-vendors-title">
    <div className="admin-heading"><h2 id="admin-vendors-title">Vendors</h2>
      {pending !== undefined ? <span>{pending} pending</span> : null}
    </div>
    <div className="admin-filters">
      <input type="search" aria-label="Search vendors" placeholder="Search by store or owner" value={query} onChange={event => setQuery(event.target.value)} />
      <select aria-label="Vendor status" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All statuses</option>
        {Object.entries(vendorStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    <Feedback error={action.error} message={action.message} />
    {records.loading ? <Loading>Loading vendors…</Loading> : null}
    {records.error ? <ErrorNotice>{records.error} <button className="text-button" onClick={records.reload}>Retry</button></ErrorNotice> : null}
    {vendors?.length === 0 ? <Empty title="No vendors found" /> : null}
    {vendors?.length ? <div className="admin-records">
      {vendors.map(vendor => <article className="admin-record" key={vendor.id}>
        <div className="admin-record-name">
          <h3>{vendor.name}</h3><p>{vendor.owner} · @{vendor.username}</p>
          <time dateTime={vendor.created_at}>Applied {dateTime(vendor.created_at)} IST</time>
        </div>
        <span className={`admin-status ${vendor.status}`}>{vendorStates[vendor.status]}</span>
        {vendor.status === "pending" ? <div className="admin-row-actions">
          {rejectId === vendor.id ? <>
            <button className="button danger" disabled={action.busy} onClick={() => decide(vendor, "rejected")}>Confirm rejection</button>
            <button className="button" disabled={action.busy} onClick={() => setRejectId(null)}>Cancel</button>
          </> : <>
            <button className="button primary" aria-label={`Approve ${vendor.name}`} disabled={action.busy} onClick={() => decide(vendor, "approved")}>Approve</button>
            <button className="button" aria-label={`Reject ${vendor.name}`} disabled={action.busy} onClick={() => { action.clear(); setRejectId(vendor.id); }}>Reject</button>
          </>}
        </div> : null}
      </article>)}
    </div> : null}
  </section>;
}

function ProductsPanel({ categories }: { categories: Category[] }) {
  const records = useApi<CatalogProduct[]>("/admin/products/");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<CatalogProduct | "new" | null>(null);
  const action = useAdminAction();
  const search = useDeferredValue(query.trim().toLowerCase());
  const products = records.data?.filter(product =>
    (!status || product.active === (status === "active")) &&
    [product.name, product.brand, product.category].some(value => value.toLowerCase().includes(search)));

  function openEditor(product: typeof editing) {
    action.clear();
    setEditing(product);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || action.busy) return;
    const data = new FormData(event.currentTarget);
    const body = { ...Object.fromEntries(data), category: Number(data.get("category")) };
    const isNew = editing === "new";
    void action.run(
      () => api(isNew ? "/admin/products/" : `/admin/products/${editing.id}/`, { method: isNew ? "POST" : "PATCH", body }),
      isNew ? "Product added." : "Product saved.",
      () => { setEditing(null); records.reload(); },
    );
  }

  function toggleActive(product: CatalogProduct) {
    void action.run(
      () => api(`/admin/products/${product.id}/`, { method: "PATCH", body: { active: !product.active } }),
      product.active ? `${product.name} archived.` : `${product.name} restored.`, records.reload,
    );
  }

  const product = editing === "new" ? null : editing;
  return <section className="admin-panel" aria-labelledby="admin-products-title">
    <div className="admin-heading"><h2 id="admin-products-title">Products</h2>
      <button className="button primary" disabled={action.busy || Boolean(editing) || !categories.length} onClick={() => openEditor("new")}>Add product</button>
    </div>
    {!categories.length ? <p className="field-note">Products need a category. <Link className="text-button" to="/admin/categories">Manage categories</Link></p> : null}
    {editing ? <form className="panel stack admin-editor" onSubmit={save} key={editing === "new" ? "new" : editing.id}>
      <EditorTitle title={product ? `Edit ${product.name}` : "New product"} cancel={() => openEditor(null)} busy={action.busy} />
      <div className="form-grid">
        <label>Product name<input name="name" defaultValue={product?.name} maxLength={120} required /></label>
        <label>Pack size<input name="pack" defaultValue={product?.pack} placeholder="500 g" maxLength={40} required /></label>
        <label>Category<select name="category" defaultValue={product?.category_id ?? ""} required>
          <option value="" disabled>Choose a category</option>
          {categories.map(category => <option value={category.id} key={category.id}>{category.name}</option>)}
        </select></label>
      </div>
      <details className="optional-fields">
        <summary>Optional product details</summary>
        <div className="form-grid">
          <label>Brand<input name="brand" defaultValue={product?.brand} maxLength={80} /></label>
          <label>Variant<input name="variant" defaultValue={product?.variant} maxLength={80} /></label>
          <label>Barcode<input name="barcode" defaultValue={product?.barcode ?? ""} maxLength={32} /></label>
          <label>Image URL<input name="image" defaultValue={product?.image} maxLength={500} /></label>
          <label className="form-wide">Description<textarea name="description" defaultValue={product?.description} maxLength={500} rows={3} /></label>
        </div>
      </details>
      <Feedback error={action.error} message="" />
      <button className="button primary" disabled={action.busy}>{action.busy ? "Saving…" : "Save product"}</button>
    </form> : <Feedback error={action.error} message={action.message} />}
    <div className="admin-filters">
      <input type="search" aria-label="Search products" placeholder="Search products" value={query} onChange={event => setQuery(event.target.value)} />
      <select aria-label="Product status" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All products</option><option value="active">Active</option><option value="archived">Archived</option>
      </select>
    </div>
    {records.loading ? <Loading>Loading products…</Loading> : null}
    {records.error ? <ErrorNotice>{records.error} <button className="text-button" onClick={records.reload}>Retry</button></ErrorNotice> : null}
    {products?.length === 0 ? <Empty title="No products found" /> : null}
    {products?.length ? <div className="admin-records">
      {products.map(item => <article className="admin-record" key={item.id}>
        <div className="admin-record-with-image">
          <GroceryPhoto product={item} />
          <div className="admin-record-name"><h3>{item.name}</h3><p>{item.pack} · {item.category}</p></div>
        </div>
        <span className={`admin-status ${item.active ? "approved" : "archived"}`}>{item.active ? "Active" : "Archived"}</span>
        <div className="admin-row-actions">
          <button className="button" aria-label={`Edit ${item.name}`} disabled={action.busy || Boolean(editing)} onClick={() => openEditor(item)}>Edit</button>
          <button className="button" aria-label={`${item.active ? "Archive" : "Restore"} ${item.name}`} disabled={action.busy || Boolean(editing)} onClick={() => toggleActive(item)}>{item.active ? "Archive" : "Restore"}</button>
        </div>
      </article>)}
    </div> : null}
  </section>;
}

function CategoriesPanel({ onChanged }: { onChanged: () => void }) {
  const records = useApi<CatalogCategory[]>("/admin/categories/");
  const [editing, setEditing] = useState<CatalogCategory | "new" | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const action = useAdminAction();

  function refresh() { records.reload(); onChanged(); }
  function openEditor(category: typeof editing) {
    action.clear();
    setDeleting(null);
    setEditing(category);
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || action.busy) return;
    const name = new FormData(event.currentTarget).get("name");
    const isNew = editing === "new";
    void action.run(
      () => api(isNew ? "/admin/categories/" : `/admin/categories/${editing.id}/`, { method: isNew ? "POST" : "PATCH", body: { name } }),
      isNew ? "Category added." : "Category renamed.",
      () => { setEditing(null); refresh(); },
    );
  }
  function remove(category: CatalogCategory) {
    void action.run(
      () => api(`/admin/categories/${category.id}/`, { method: "DELETE" }),
      `${category.name} deleted.`,
      () => { setDeleting(null); refresh(); },
    );
  }

  const category = editing === "new" ? null : editing;
  return <section className="admin-panel" aria-labelledby="admin-categories-title">
    <div className="admin-heading"><h2 id="admin-categories-title">Categories</h2>
      <button className="button primary" disabled={action.busy || Boolean(editing)} onClick={() => openEditor("new")}>Add category</button>
    </div>
    {records.data?.some(item => item.product_count > 0) ? <p className="field-note">Move products to another category before deleting a category in use.</p> : null}
    {editing ? <form className="panel stack admin-editor" onSubmit={save} key={editing === "new" ? "new" : editing.id}>
      <EditorTitle title={category ? `Rename ${category.name}` : "New category"} cancel={() => openEditor(null)} busy={action.busy} />
      <label>Category name<input name="name" defaultValue={category?.name} maxLength={80} required /></label>
      <Feedback error={action.error} message="" />
      <button className="button primary" disabled={action.busy}>{action.busy ? "Saving…" : "Save category"}</button>
    </form> : <Feedback error={action.error} message={action.message} />}
    {records.loading ? <Loading>Loading categories…</Loading> : null}
    {records.error ? <ErrorNotice>{records.error} <button className="text-button" onClick={records.reload}>Retry</button></ErrorNotice> : null}
    {records.data?.length === 0 ? <Empty title="No categories yet" /> : null}
    {records.data?.length ? <div className="admin-records">
      {records.data.map(item => <article className="admin-record admin-category-record" key={item.id}>
        <div className="admin-record-name"><h3>{item.name}</h3>
          <p>{item.product_count} {item.product_count === 1 ? "product" : "products"}</p>
        </div>
        <div className="admin-row-actions">
          {deleting === item.id ? <>
            <button className="button danger" disabled={action.busy} onClick={() => remove(item)}>Confirm deletion</button>
            <button className="button" disabled={action.busy} onClick={() => setDeleting(null)}>Cancel</button>
          </> : <>
            <button className="button" aria-label={`Rename ${item.name}`} disabled={action.busy || Boolean(editing)} onClick={() => openEditor(item)}>Rename</button>
            <button className="button" aria-label={`Delete ${item.name}`} disabled={action.busy || Boolean(editing) || item.product_count > 0} onClick={() => { action.clear(); setDeleting(item.id); }}>Delete</button>
          </>}
        </div>
      </article>)}
    </div> : null}
  </section>;
}
