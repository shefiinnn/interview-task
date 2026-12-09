import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

export function ProductDetailLayout({ children }: { children: ReactNode }) {
  const { search } = useLocation();
  return <div className="detail-page">
    <Link className="back-link" to={{ pathname: "/shop", search }}>
      <ArrowLeft size={16} aria-hidden="true" /> Back to shop
    </Link>
    {children}
  </div>;
}

export function ProductDetailSkeleton() {
  return <div className="detail-panel panel" role="status">
    <span className="screen-reader-only">Loading product…</span>
    <div className="grocery-photo loading-skeleton" aria-hidden="true" />
    <div className="stack detail-skeleton" aria-hidden="true">
      <div className="loading-skeleton detail-skeleton-title" />
      <div className="loading-skeleton detail-skeleton-meta" />
      <div className="loading-skeleton detail-skeleton-description" />
      <div className="loading-skeleton detail-skeleton-price" />
      <div className="loading-skeleton detail-skeleton-button" />
    </div>
  </div>;
}
