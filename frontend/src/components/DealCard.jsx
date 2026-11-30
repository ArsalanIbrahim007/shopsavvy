// DealCard.jsx — one verified deal on the home page. The saving shown is the server's:
// the cheapest offer against the median of the offers considered, never a store's own
// "was" price (see the deals feed rules in the backend).

import { Link } from "react-router-dom";

import { formatPrice, timeAgo } from "../lib/format.js";
import { categoryName } from "../lib/categories.js";
import { platformName } from "../lib/platforms.js";
import { productPath } from "../lib/productPath.js";
import { prefetchProps } from "../lib/prefetch.js";
import { StoreMark } from "./StoreLogo.jsx";
import ProductImage from "./ProductImage.jsx";
import VerdictBadge from "./VerdictBadge.jsx";
import "./cards.css";
import { displayName } from "../lib/displayName.js";

export default function DealCard({ deal }) {
  const lowest = deal.lowest ?? {};

  return (
    <article className="product-card card">
      <Link {...prefetchProps(lowest._id)} to={productPath(lowest._id, lowest.title)} className="product-card__link">
        <ProductImage src={deal.imageUrl} alt="" />
        <p className="product-card__kicker small muted">{categoryName(deal.category)}</p>
        <h3 className="product-card__name">{displayName(deal.productName, deal.category)}</h3>
      </Link>

      <div className="product-card__price">
        <span className="price product-card__amount">{formatPrice(lowest.price)}</span>
        <span className="product-card__store small muted">
          <StoreMark platform={lowest.platform} size={18} /> {platformName(lowest.platform)}
        </span>
      </div>

      <div className="product-card__badges">
        <VerdictBadge
          tone="good"
          label={`${Math.round(deal.savingPercent)}% below typical`}
          title={`Typical price ${formatPrice(deal.referencePrice)}, so you save about ${formatPrice(deal.savingAmount)}`}
        />
      </div>

      {/* one short line (2026-11-21): the offer count and the update time are on the product page */}
      <p className="small muted" title={deal.updatedAt ? `${deal.offerCount} offers, updated ${timeAgo(deal.updatedAt)}` : undefined}>
        Save about {formatPrice(deal.savingAmount)} · compared at {deal.storeCount} stores
      </p>
    </article>
  );
}
