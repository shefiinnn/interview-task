import { ArrowLeft } from "lucide-react";
import { Link, useLocation, useParams } from "react-router-dom";
import { money, type Listing } from "./api";
import { useApi } from "./hooks";
import { ErrorNotice, GroceryPhoto, Loading } from "./shared";
import { AddButton, type AddToCart, type CartLine } from "./shop";

export default function ProductPage({ cart, add }: { cart: CartLine[]; add: AddToCart }) {
  const { id } = useParams();
  const { search } = useLocation();
  const result = useApi<Listing>(id && /^\d+$/.test(id) ? `/products/${id}/` : null);
  const listing = result.data;
  return <div className="detail-page">
    <Link className="back-link" to={{ pathname: "/shop", search }}><ArrowLeft size={16} aria-hidden="true" /> Back to shop</Link>
    {result.loading ? <Loading>Loading product…</Loading> : null}
    {result.error || !result.loading && !listing ? <ErrorNotice>{result.error || "Product not found."}</ErrorNotice> : null}
    {listing ? <article className="detail-panel panel">
      <GroceryPhoto product={listing.product} priority />
      <div className="stack">
        <h1>{listing.product.name}</h1>
        <p>{listing.product.pack} · {listing.vendor}</p>
        {listing.product.description ? <p>{listing.product.description}</p> : null}
        <strong className="big-price">{money(listing.price)}</strong>
        <p>{listing.stock > 0 ? `${listing.stock} in stock` : "Out of stock"}</p>
        <AddButton listing={listing} quantity={cart.find(line => line.listing.id === listing.id)?.quantity ?? 0} add={add} />
      </div>
    </article> : null}
  </div>;
}
