import { Check, MapPin, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { dateTime, money, type Category, type Comparison, type Offer } from "./api";
import { useApi } from "./hooks";
import { CategorySelect, Empty, ErrorNotice, GroceryPhoto, Loading, PageHeading, ProductSearch } from "./shared";

function OfferRow({ offer, best, mixedSources }: { offer: Offer; best: boolean; mixedSources: boolean }) {
  const discount = offer.mrp && offer.mrp > offer.price ? Math.round((1 - offer.price / offer.mrp) * 100) : 0;
  const stock = offer.available === true ? "In stock" : offer.available === false ? "Out of stock" : "Stock unknown";
  return <li className={`offer-row${best ? " best" : ""}`}>
    <div className="offer-heading">
      <strong>{offer.platform}</strong>
      {best ? <span className="best-text"><Check size={13} aria-hidden="true" /> Lowest price</span> : null}
    </div>
    <div className="offer-amount">
      <strong>{money(offer.price)}</strong>
      {discount ? <small><s>{money(offer.mrp!)}</s> {discount}% off</small> : null}
    </div>
    <div className="offer-meta">
      <span>{stock}{offer.available && offer.eta_minutes ? ` · ${offer.eta_minutes} min` : ""}</span>
      <time dateTime={offer.observed_at} title="Time shown in IST">
        {offer.source === "fixture" && mixedSources ? "Sample · " : offer.source === "approved" && offer.stale ? "Stale · " : "Updated "}
        {dateTime(offer.observed_at)}
      </time>
    </div>
  </li>;
}

function ComparisonRow({ product, mixedSources, marketplaceUrl }: {
  product: Comparison; mixedSources: boolean; marketplaceUrl?: string;
}) {
  const isLowest = (offer: Offer) => offer.available === true && offer.price === product.best_price;
  const offers = [...product.offers].sort((left, right) => Number(isLowest(right)) - Number(isLowest(left)));
  const shopUrl = marketplaceUrl ? new URL("/shop", marketplaceUrl) : undefined;
  shopUrl?.searchParams.set("q", product.name);
  return <article className="comparison-row">
    <div className="compare-product">
      <GroceryPhoto product={product} />
      <div><h2>{product.name}</h2><p>{product.pack}</p>
        {shopUrl ? <a className="compare-shop-link" href={shopUrl.href} aria-label={`Shop for ${product.name}`}>Shop</a> : null}
      </div>
    </div>
    <ul className="offer-list" aria-label={`Offers for ${product.name}`}>
      {offers.map(offer => <OfferRow key={offer.platform_slug} offer={offer} best={isLowest(offer)} mixedSources={mixedSources} />)}
    </ul>
  </article>;
}

export function ComparePage({ pin, categories, onPinChange, marketplaceUrl }: {
  pin: string; categories: Category[]; onPinChange: (pin: string) => void; marketplaceUrl?: string;
}) {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const category = params.get("category") ?? "";
  const sort = params.get("sort") ?? "featured";
  const min = params.get("min") ?? "";
  const max = params.get("max") ?? "";
  const request = new URLSearchParams({ q, pin, category, sort, summary: "1" });
  if (min !== "") request.set("min_price", String(Math.round(Number(min) * 100)));
  if (max !== "") request.set("max_price", String(Math.round(Number(max) * 100)));
  const results = useApi<Comparison[]>(`/compare/?${request}`);
  const hasSample = results.data?.some(product => product.offers.some(offer => offer.source === "fixture"));
  const hasApproved = results.data?.some(product => product.offers.some(offer => offer.source === "approved"));
  const count = results.data?.length;

  function update(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  }

  return <>
    <PageHeading title="Compare prices" />
    <div className="catalog-controls">
      <ProductSearch query={q} label="Search groceries" onSearch={value => update({ q: value })} />
      <PinControl pin={pin} onChange={onPinChange} />
      <div className="catalog-filters">
        <CategorySelect categories={categories} value={category} onChange={value => update({ category: value })} />
        <select aria-label="Sort by" value={sort} onChange={event => update({ sort: event.target.value })}>
          <option value="featured">Sort by</option><option value="price_asc">Price: low to high</option>
          <option value="price_desc">Price: high to low</option><option value="name">Name: A–Z</option>
        </select>
        <PriceFilter min={min} max={max} onApply={(low, high) => update({ min: low, max: high })} />
      </div>
    </div>
    <div className="result-bar">
      <div aria-live="polite">
        {count !== undefined ? <span>{count} {count === 1 ? "product" : "products"}{q ? ` for “${q}”` : ""}</span> : null}
        {hasSample ? <span className="source-label">{hasApproved ? "Includes sample prices" : "Sample prices"} · IST</span> : hasApproved ? <span className="source-label">Times in IST</span> : null}
      </div>
      <button className="text-button refresh-button" type="button" onClick={results.reload} disabled={results.loading} aria-label="Reload prices"><RefreshCw size={15} aria-hidden="true" /> Refresh</button>
    </div>
    {results.loading ? <Loading>Loading prices…</Loading> : null}
    {results.error ? <ErrorNotice>{results.error} <button className="text-button" onClick={results.reload}>Retry</button></ErrorNotice> : null}
    {count === 0 ? <Empty title="No matching offers">
      {pin !== "560001" ? <><p>Sample prices are available for PIN 560001.</p><button className="button" onClick={() => onPinChange("560001")}>Use PIN 560001</button></> : null}
      {params.size ? <button className="button" onClick={() => setParams({})}>Clear filters</button> : null}
    </Empty> : null}
    {count ? <div className="comparison-list">{results.data?.map(product => <ComparisonRow product={product} key={product.id} mixedSources={Boolean(hasSample && hasApproved)} marketplaceUrl={marketplaceUrl} />)}</div> : null}
  </>;
}

function Popover({ label, name, active, children }: {
  label: ReactNode; name?: string; active?: boolean; children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return <div className="popover-anchor" ref={anchor}>
    <button ref={trigger} className={`button${active ? " selected" : ""}`} type="button" aria-label={name} aria-expanded={open} onClick={() => setOpen(value => !value)}>{label}</button>
    {open ? children(close) : null}
  </div>;
}

function PinControl({ pin, onChange }: { pin: string; onChange: (pin: string) => void }) {
  return <Popover name={`Delivery PIN ${pin}`} label={<><MapPin size={17} aria-hidden="true" /> PIN {pin}</>}>
    {close => <form className="popover stack" onSubmit={event => {
      event.preventDefault();
      onChange(String(new FormData(event.currentTarget).get("pin")));
      close();
    }}>
      <label>Delivery PIN<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} defaultValue={pin} required autoFocus /></label>
      <small>Sample prices are available for 560001.</small>
      <button className="button primary">Set PIN code</button>
    </form>}
  </Popover>;
}

function PriceFilter({ min, max, onApply }: { min: string; max: string; onApply: (min: string, max: string) => void }) {
  const active = min !== "" || max !== "";
  const label = active ? `${min ? money(Number(min) * 100) : "₹0"} – ${max ? money(Number(max) * 100) : "Any"}` : "Price filter";
  return <Popover label={label} name={active ? `Price filter, ${label}` : undefined} active={active}>
    {close => <PriceFields min={min} max={max} onApply={(low, high) => { onApply(low, high); close(); }} />}
  </Popover>;
}

function PriceFields({ min, max, onApply }: { min: string; max: string; onApply: (min: string, max: string) => void }) {
  const [error, setError] = useState("");

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const low = String(data.get("min") ?? "");
    const high = String(data.get("max") ?? "");
    if (low && high && Number(low) > Number(high)) {
      setError("Minimum price must be at or below maximum price.");
      return;
    }
    onApply(low, high);
  }

  return <form className="popover stack filter-popover" onSubmit={apply}>
    <label>Minimum (₹)<input name="min" type="number" min="0" max="100000" step="0.01" defaultValue={min} autoFocus /></label>
    <label>Maximum (₹)<input name="max" type="number" min="0" max="100000" step="0.01" defaultValue={max} /></label>
    {error ? <ErrorNotice>{error}</ErrorNotice> : null}
    <div className="inline-links">
      <button className="button primary">Apply price filter</button>
      {min !== "" || max !== "" ? <button className="text-button" type="button" onClick={() => onApply("", "")}>Clear</button> : null}
    </div>
  </form>;
}
