import { AlertCircle, ImageOff, Search } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { money, type Category, type Group, type ProductSummary } from "./api";

export function ProductSearch({ query, label, onSearch }: { query: string; label: string; onSearch: (query: string) => void }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSearch(String(new FormData(event.currentTarget).get("search") ?? "").trim());
  }
  return <form className="product-search" role="search" aria-label={label} onSubmit={submit}>
    <Search size={18} aria-hidden="true" />
    <input type="search" key={query} name="search" aria-label={label} placeholder="Search by product name" defaultValue={query} maxLength={100} />
    <button className="button primary">Search</button>
  </form>;
}

export function CategorySelect({ categories, value, onChange }: {
  categories: Category[]; value: string; onChange: (category: string) => void;
}) {
  return <select aria-label="Product category" value={value} onChange={event => onChange(event.target.value)}>
    <option value="">All categories</option>
    {categories.map(category => <option key={category.id} value={category.slug}>{category.name}</option>)}
  </select>;
}

export function GroceryPhoto({ product, priority = false }: {
  product: Pick<ProductSummary, "name" | "image">;
  priority?: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const [loaded, setLoaded] = useState("");
  const [failed, setFailed] = useState("");
  const shouldLoad = priority || nearViewport || typeof IntersectionObserver === "undefined";
  const hasImage = Boolean(product.image) && failed !== product.image;
  const imageReady = loaded === product.image;

  useEffect(() => {
    if (shouldLoad || !product.image || !frame.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setNearViewport(true);
      observer.disconnect();
    }, { rootMargin: "240px 0px" });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [product.image, shouldLoad]);

  return (
    <div className="grocery-photo" ref={frame}>
      {hasImage && shouldLoad && !imageReady ? <div className="loading-skeleton image-skeleton" aria-hidden="true" /> : null}
      {hasImage && shouldLoad ? <img src={product.image} alt={product.name} loading={priority ? "eager" : "lazy"}
        className={imageReady ? "product-photo-ready" : undefined}
        fetchPriority={priority ? "high" : "auto"} decoding="async"
        onLoad={() => setLoaded(product.image)} onError={() => setFailed(product.image)} /> : null}
      {!hasImage ? <ImageOff aria-hidden="true" size={30} /> : null}
    </div>
  );
}

export function ErrorNotice({ children }: { children: ReactNode }) {
  return <p className="notice error" role="alert"><AlertCircle size={19} /> <span>{children}</span></p>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return <p className="loading" role="status">{children}</p>;
}

export function PageHeading({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="page-heading"><h1>{title}</h1>{children ? <p>{children}</p> : null}</header>;
}

export const statusText = { placed: "Placed", processing: "Processing", shipped: "Shipped", delivered: "Delivered" };

export function OrderGroup({ group, children }: { group: Group; children?: ReactNode }) {
  return (
    <section className="order-group">
      <div className="group-header"><h3>{group.vendor}</h3><span className={`status-pill ${group.status}`}>{statusText[group.status]}</span></div>
      <ul className="order-lines">
        {group.items.map((item, index) => (
          <li key={index}><span>{item.quantity} × {item.name} <small>{item.pack}</small></span><strong>{money(item.unit_price * item.quantity)}</strong></li>
        ))}
      </ul>
      <div className="summary-line"><span>Vendor subtotal</span><strong>{money(group.subtotal)}</strong></div>
      {children}
    </section>
  );
}

export function ShopLink() {
  return <Link className="button primary" to="/shop">Shop groceries</Link>;
}
