// Product.jsx — one product and every store's offer for it, side by side (reached by clicking a card).
// The top is the comparison: photo, name, verdict, best price, and the offers table with deal scores.
// Below it, about the listing the shopper opened: the three checks behind its verdict (with the server's
// reasons), every store's price history, the price alert form, the specifications, and the cross-store summary.

import { useEffect } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { getListing } from "../api/endpoints.js";
import { useAsync } from "../hooks/useAsync.js";
import { useCanonical, usePageDescription, usePageTitle } from "../hooks/usePageTitle.js";
import { formatPrice } from "../lib/format.js";
import { platformName } from "../lib/platforms.js";
import { listingIdFromParam, productPath } from "../lib/productPath.js";
import { jsonLdText, productDescription, productJsonLd } from "../lib/structuredData.js";
import { summarizeOffers } from "../lib/summary.js";
import ErrorState from "../components/ErrorState.jsx";
import AlertForm from "../components/product/AlertForm.jsx";
import CrossStoreSummary from "../components/product/CrossStoreSummary.jsx";
import DealVerdict from "../components/product/DealVerdict.jsx";
import DropChance from "../components/product/DropChance.jsx";
import PriceOutlook from "../components/product/PriceOutlook.jsx";
import ShareButton from "../components/product/ShareButton.jsx";
import Specifications from "../components/product/Specifications.jsx";
import CompareButton from "../components/CompareButton.jsx";
import ResultGroup from "../components/results/ResultGroup.jsx";
import { Skeleton } from "../components/Skeleton.jsx";
import "../components/product/product.css";
import "./Product.css";
import { displayName } from "../lib/displayName.js";

function Explainer() {
  return (
    <section className="explain" aria-labelledby="explain-heading">
      <h2 id="explain-heading" className="explain__title">How we check a discount</h2>
      <ol className="explain__steps">
        <li><strong>History.</strong> <span className="muted">Was it ever near the "was" price? Needs three recorded prices.</span></li>
        <li><strong>Other stores.</strong> <span className="muted">Is the "was" price above what they all charge?</span></li>
        <li><strong>Plausible.</strong> <span className="muted">Far out of line is unusual, never the lowest or a saving.</span></li>
      </ol>
      <p className="small"><Link to="/how-it-works">How ShopSavvy checks prices</Link> · <Link to="/honest-prices">How accurate the checks are</Link></p>
    </section>
  );
}

/** The page's schema.org description for search engines (lib/structuredData.js); nothing when there is no price to state. */
function StructuredData({ data }) {
  if (!data) return null;
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />;
}

// The API always includes the listing itself; the fallback only guards an empty answer.
const offersOf = ({ listing, offers }) => (offers?.length > 0 ? offers : [listing]);

/** The name the shopper clicked (kept in the link's state), else the product's, else the listing's title. */
function productName({ listing, productGroup }, state) {
  const clickedName = typeof state?.name === "string" && state.name.trim() ? state.name : null;
  return clickedName || productGroup?.productName || listing.title;
}

/**
 * The product's one address: its page at the offer with the lowest price we believe, the one its card links to and the sitemap
 * lists (backend/src/services/sitemap.service.js follows the same rule).
 */
function canonicalAddress(offers) {
  const lowest = summarizeOffers(offers).lowest;
  return lowest?._id ? `${window.location.origin}${productPath(lowest._id, lowest.title)}` : null;
}

/** The tab title: the product and its lowest price ("Apple iPhone 17 Pro 256GB from PKR 439,999"). */
function productTitle(data, state) {
  const lowest = summarizeOffers(offersOf(data)).lowest;
  const name = displayName(productName(data, state), data.listing?.productCategory);
  return lowest ? `${name} from ${formatPrice(lowest.price)}` : name;
}

export default function Product() {
  // The address is /product/<words of the title>-<id> (lib/productPath.js); only the id is read, so an old /product/<id> works too.
  const { id: param } = useParams();
  const id = listingIdFromParam(param);
  const { state, search } = useLocation();
  const navigate = useNavigate();
  const product = useAsync((signal) => getListing(id, { signal }), [id]);

  // An old or cut address is replaced by the readable one in the address bar (same page, no reload), so what a shopper copies
  // names the product. Only when the readable address leads back to this same id: otherwise the page would load again elsewhere.
  const readable = product.status === "success" ? productPath(product.data.listing._id, product.data.listing.title) : null;
  const leadsBack = readable && listingIdFromParam(decodeURIComponent(readable.slice("/product/".length))) === id;
  useEffect(() => {
    if (leadsBack && `/product/${param}` !== readable) navigate({ pathname: readable, search }, { replace: true, state });
  }, [leadsBack, readable, param, search, state, navigate]);
  usePageTitle(product.status === "success" ? productTitle(product.data, state) : product.status === "error" ? "Product" : null);
  const loaded = product.status === "success" ? { name: productName(product.data, state), offers: offersOf(product.data) } : null;
  usePageDescription(loaded ? productDescription(loaded) : null);
  const canonical = loaded ? canonicalAddress(loaded.offers) : null;
  useCanonical(canonical);

  // The chosen colour lives in the address (?colour=Blue), so a colour can be shared and survives a reload.
  const [searchParams, setSearchParams] = useSearchParams();
  const colour = searchParams.get("colour");
  const chooseColour = (next) => setSearchParams((params) => {
    const updated = new URLSearchParams(params);
    if (next) updated.set("colour", next);
    else updated.delete("colour");
    return updated;
  }, { replace: true, state });

  // The card that led here remembers the list it was in (filters and all), so "Back" returns to it.
  // Only a path inside this site is followed ("//host" and full addresses are not).
  const from = typeof state?.from === "string" && /^\/(?!\/)/.test(state.from) ? state.from : null;
  const back = (
    <p className="small">
      <Link to={from ?? "/"}>{from ? "← Back to results" : "← Home"}</Link>
    </p>
  );

  if (product.status === "loading") {
    return (
      <div className="container product" aria-busy="true">
        {back}
        <Skeleton height={28} width="60%" />
        <Skeleton height={260} />
      </div>
    );
  }

  if (product.status === "error") {
    return (
      <div className="container product">
        {back}
        <ErrorState error={product.error} onRetry={product.reload} />
      </div>
    );
  }

  const { listing, outlook, dropChances, specs } = product.data;
  const allOffers = offersOf(product.data);
  // with the phone the server read from the offers (model, RAM, storage), which the storage / RAM choices go by (2026-11-27)
  const group = { productName: productName(product.data, state), offers: allOffers, phone: product.data.productGroup?.phone ?? null };
  const shared = summarizeOffers(allOffers).lowest ?? listing; // the share page opens the product at its canonical offer

  return (
    <div className="container product">
      <div className="product__bar">
        {back}
        <span className="product__actions">
          <CompareButton item={{ id: String(shared._id), name: group.productName, category: listing.productCategory, image: shared.imageUrl ?? listing.imageUrl }} />
          <ShareButton id={shared._id} title={shared.title} name={group.productName} />
        </span>
      </div>
      <StructuredData data={productJsonLd({ name: group.productName, offers: allOffers, url: canonical })} />
      <ResultGroup group={group} currentId={listing._id} colour={colour} onColour={chooseColour} />

      <PriceOutlook outlook={outlook} offers={allOffers} />
      <DropChance chances={dropChances} />

      <section className="product-section" aria-labelledby="verdict-heading">
        <h2 id="verdict-heading">Deal verdict for {platformName(listing.platform)}</h2>
        <DealVerdict listing={listing} lowestPrice={summarizeOffers(allOffers).lowest?.price ?? null} />
      </section>

      {/* The every-store "Price history" chart is gone (2026-11-21): ten lines at once said little. The best-price chart under "Wait
          or buy?" says, for any day, the price and which store had it. */}
      <div className="product-facts">
        <section className="product-section" aria-labelledby="alert-heading">
          <h2 id="alert-heading">Price alert</h2>
          <AlertForm listing={listing} />
        </section>
        <div className="product-section">
          <CrossStoreSummary offers={allOffers} />
          <Specifications listing={listing} specs={specs} />
        </div>
      </div>

      <Explainer />
    </div>
  );
}
