import { ArrowRight, Clock3, LayoutGrid, MapPin, RefreshCw, Search, SlidersHorizontal, Tag, Trophy } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { dateTime, money, type Category, type Comparison, type Offer } from "./api";
import { useApi } from "./hooks";
import { Empty, ErrorNotice, GroceryPhoto, Loading } from "./shared";

const quickSearch = ["Milk", "Salt", "Atta", "Cooking oil"];
const platformClasses: Record<string, string> = { blinkit: "blinkit", zepto: "zepto", instamart: "instamart" };

function OfferRow({ offer, best }: { offer: Offer; best: boolean }) {
  const discount = offer.mrp && offer.mrp > offer.price ? Math.round((1 - offer.price / offer.mrp) * 100) : 0;
  const availability = offer.available === true ? "In stock" : offer.available === false ? "Out of stock" : "Stock unknown";
  return (
    <li className={`offer-row${best ? " best" : ""}${offer.available === false ? " unavailable" : ""}`}>
      <span className={`platform-mark ${platformClasses[offer.platform_slug] ?? "provider"}`} aria-hidden="true">{offer.platform.slice(0, 1)}</span>
      <div className="offer-info">
        <strong>{offer.platform}</strong>
        <small>{availability}{offer.available && offer.eta_minutes ? ` · ${offer.eta_minutes} min` : ""}</small>
        <time dateTime={offer.observed_at} title={`Last updated ${dateTime(offer.observed_at)} IST`}>
          {offer.source === "fixture" ? "Sample · " : offer.stale ? "Stale · " : "Updated · "}{dateTime(offer.observed_at)}
        </time>
      </div>
      <div className="offer-price">
        <strong>{money(offer.price)}</strong>
        {discount ? <small><s>{money(offer.mrp!)}</s> <span>{discount}% off</span></small> : null}
        {best ? <small className="best-text">Lowest price</small> : null}
      </div>
    </li>
  );
}

function CompareCard({ product }: { product: Comparison }) {
  return (
    <article className="compare-card">
      <div className="compare-product">
        <GroceryPhoto product={product} />
        <div className="product-name">
          <span className="product-category">{product.category}</span>
          <h3>{product.name}</h3>
          <p>{product.pack}</p>
        </div>
      </div>
      <ul className="offer-list" aria-label={`Offers for ${product.name}`}>
        {product.offers.map(offer => (
          <OfferRow key={offer.platform_slug} offer={offer} best={offer.available === true && offer.price === product.best_price} />
        ))}
      </ul>
    </article>
  );
}

export function ComparePage({ pin, categories }: { pin: string; categories: Category[] }) {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const category = params.get("category") ?? "";
  const sort = params.get("sort") ?? "featured";
  const min = params.get("min") ?? "";
  const max = params.get("max") ?? "";
  const request = new URLSearchParams({ q, pin, category, sort });
  if (min !== "") request.set("min_price", String(Math.round(Number(min) * 100)));
  if (max !== "") request.set("max_price", String(Math.round(Number(max) * 100)));
  const results = useApi<Comparison[]>(`/compare/?${request}`);
  const hasSampleOffers = results.data?.some(product => product.offers.some(offer => offer.source === "fixture"));

  function update(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("search") ?? "").trim();
    update({ q: value, category: "" });
    document.getElementById("comparison-results")?.scrollIntoView({ block: "start" });
  }

  return (
    <>
      <section className="hero">
        <img className="hero-photo" src="/groceries/hero.webp" alt="" fetchPriority="high" />
        <div className="hero-content">
          <div className="hero-label"><Tag size={15} aria-hidden="true" /> Grocery price comparison</div>
          <h1>One basket.<br />Better prices.</h1>
          <p>Compare grocery prices across Blinkit, Zepto, and Instamart in one search.</p>
          <form className="hero-search" onSubmit={submitSearch}>
            <Search size={22} aria-hidden="true" />
            <input key={q} name="search" aria-label="Search groceries" placeholder="Search groceries…" defaultValue={q} maxLength={100} />
            <button className="button dark" type="submit">Compare <ArrowRight size={16} /></button>
          </form>
          <div className="quick-search"><span>Try</span>
            {quickSearch.map(term => <button key={term} type="button" onClick={() => update({ q: term === "Cooking oil" ? "oil" : term, category: "" })}>{term}</button>)}
          </div>
        </div>
      </section>

      <div className="compare-toolbar" aria-label="Comparison coverage">
        <div className="compare-platforms">
          <span>Compare across</span>
          <strong><i className="platform-dot blinkit" />Blinkit</strong>
          <strong><i className="platform-dot zepto" />Zepto</strong>
          <strong><i className="platform-dot instamart" />Instamart</strong>
        </div>
        <div className="compare-location"><MapPin size={15} /> PIN {pin}{hasSampleOffers ? <span className="fixture-label">Includes sample prices</span> : null}</div>
      </div>

      <section className="results" id="comparison-results" aria-labelledby="results-title">
        <div className="section-heading">
          <div><h2 id="results-title">{q ? `Results for “${q}”` : "Compare groceries"}</h2>
            <p>{results.data ? `${results.data.length} ${results.data.length === 1 ? "product" : "products"}` : "Prices by product"} <span>·</span> <Trophy size={14} /> Lowest in-stock offer highlighted</p></div>
          <div className="section-actions">
            <PriceFilter key={`${min}/${max}`} min={min} max={max} onApply={(low, high) => update({ min: low, max: high })} />
            <select aria-label="Sort by" value={sort} onChange={event => update({ sort: event.target.value })}>
              <option value="featured">Featured</option><option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option><option value="name">Name: A–Z</option>
            </select>
            <button className="button square" type="button" onClick={results.reload} aria-label="Reload prices" title="Reload prices"><RefreshCw size={17} /></button>
          </div>
        </div>
        <div className="category-tabs" aria-label="Product categories">
          <button className={!category ? "selected" : ""} aria-pressed={!category} onClick={() => update({ category: "" })}><LayoutGrid size={15} /> All items</button>
          {categories.map(item => <button key={item.id} className={category === item.slug ? "selected" : ""} aria-pressed={category === item.slug} onClick={() => update({ category: item.slug })}>{item.name}</button>)}
          {min !== "" || max !== "" ? <button onClick={() => update({ min: "", max: "" })}>Clear price filter</button> : null}
        </div>
        {results.loading ? <Loading>Loading prices…</Loading> : null}
        {results.error ? <ErrorNotice>{results.error} <button className="text-button" onClick={results.reload}>Retry</button></ErrorNotice> : null}
        {results.data?.length === 0 ? <Empty title="No matching offers"><p>Try another search, price range, or PIN code. Sample offers are available for 560001.</p><button className="button" onClick={() => setParams({})}>Clear filters</button></Empty> : null}
        {results.data?.length ? <div className="card-grid">{results.data.map(product => <CompareCard key={product.id} product={product} />)}</div> : null}
        <p className="source-note"><Clock3 size={15} /> Offer times are shown in IST. Prices and delivery estimates vary by location.</p>
      </section>
    </>
  );
}

function PriceFilter({ min, max, onApply }: { min: string; max: string; onApply: (min: string, max: string) => void }) {
  const [open, setOpen] = useState(false);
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
    setError("");
    onApply(low, high);
    setOpen(false);
  }

  return <div className="popover-anchor">
    <button type="button" className="button" aria-expanded={open} onClick={() => setOpen(value => !value)}><SlidersHorizontal size={16} /> Price filter</button>
    {open ? <form className="popover filter-popover stack" onSubmit={apply}>
      <label>Minimum (₹)<input name="min" type="number" min="0" max="100000" step="0.01" defaultValue={min} /></label>
      <label>Maximum (₹)<input name="max" type="number" min="0" max="100000" step="0.01" defaultValue={max} /></label>
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
      <button className="button primary">Apply price filter</button>
    </form> : null}
  </div>;
}
