import { useParams } from "react-router-dom";
import { money, type Listing } from "./api";
import { useApi } from "./hooks";
import { ProductDetailLayout, ProductDetailSkeleton } from "./product-detail-layout";
import { ErrorNotice, GroceryPhoto } from "./shared";
import { AddButton, type AddToCart, type CartLine } from "./shop";

export default function ProductPage({ cart, add }: { cart: CartLine[]; add: AddToCart }) {
  const { id } = useParams();
  const result = useApi<Listing>(id && /^\d+$/.test(id) ? `/products/${id}/` : null);
  const listing = result.data;
  return <ProductDetailLayout>
    {result.loading ? <ProductDetailSkeleton /> : null}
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
  </ProductDetailLayout>;
}
