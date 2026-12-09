import { AlertCircle, ArrowRight, ImageOff, PackageSearch } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { money, type Group, type Product } from "./api";

export function GroceryPhoto({ product }: { product: Product }) {
  const [failed, setFailed] = useState("");
  return (
    <div className="grocery-photo">
      {product.image && failed !== product.image
        ? <img src={product.image} alt={product.name} loading="lazy" onError={() => setFailed(product.image)} />
        : <ImageOff aria-hidden="true" size={30} />}
    </div>
  );
}

export function ErrorNotice({ children }: { children: ReactNode }) {
  return <p className="notice error" role="alert"><AlertCircle size={19} /> <span>{children}</span></p>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <PackageSearch size={30} aria-hidden="true" />
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return <p className="loading" role="status"><span />{children}</p>;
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
  return <Link className="button primary" to="/shop">Browse marketplace <ArrowRight size={17} /></Link>;
}
