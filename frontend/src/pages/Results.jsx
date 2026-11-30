// Results.jsx — products for a search (/results?q=iphone) or for a whole category
// (/results?category=smartphone), with filters, sorting and a comparison table per product.
//
// Everything the shopper chose lives in the URL (q, category, stores, price, sort, and each facet),
// so a view can be bookmarked or shared and the back button steps through it. The server is asked
// only when the search text or the browsed category changes; filtering and sorting happen here on
// the offers already loaded (see lib/filters.js).

import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { getCatalog, searchListings } from "../api/endpoints.js";
import { useAsync } from "../hooks/useAsync.js";
import { usePageTitle } from "../hooks/usePageTitle.js";
import { categoryName, FEATURED_CATEGORIES } from "../lib/categories.js";
import { splitByCondition } from "../lib/condition.js";
import {
  FACET_KEYS_FOR_RESET, activeCategory, applyFilters, buildFacets, categoryCounts, emptyFilters, filterGroups, filtersToParams, withCategoryBrands,
  groupKey, inCategory, isFiltered, offersWithProductStorage, parseFilters, platformOptions, priceBounds, sortGroups,
} from "../lib/filters.js";
import { formatNumber, timeAgo } from "../lib/format.js";
import { linkStoreName } from "../lib/productLink.js";
import { biggestSaving, headlinePrices, newestScrape, summarizeOffers } from "../lib/summary.js";
import ErrorState from "../components/ErrorState.jsx";
import FilterPanel from "../components/results/FilterPanel.jsx";
import IntegrityStrip from "../components/results/IntegrityStrip.jsx";
import LinkNotice from "../components/results/LinkNotice.jsx";
import ProductCard from "../components/ProductCard.jsx";
import SummaryCards from "../components/results/SummaryCards.jsx";
import { CardSkeleton } from "../components/Skeleton.jsx";
import "../components/results/results.css";

// The catalog serves at most 50 products per request; the list below draws PAGE at a time.
const CATALOG_LIMIT = 50;
const PAGE = 20;

// A search answered from stored prices while the server fetches new ones from the stores (refreshing) is asked again after
// REFRESH_DELAY_MS, which is about how long the stores take, and the new answer replaces the old in place: no loading state, the
// filters and scroll position stay. At most REFRESH_ATTEMPTS times, in case the stores are slow.
export const REFRESH_DELAY_MS = 20000;
const REFRESH_ATTEMPTS = 3;

const searchResult = (result) => ({
  groups: result.groups, total: result.groupCount, refreshing: result.refreshing,
  // A broad search ("tv") groups only its most relevant listings; the page says so, and how to narrow it.
  narrowed: result.matched > result.grouped ? { matched: result.matched, grouped: result.grouped } : null,
  // Nothing matched the search as typed, only close spellings of its words: the page says so rather than pass them off as matches.
  spelling: result.matchedBy === "spelling",
  // Found by the first words only (a pasted store title, or junk after the model): the page names the words that found them.
  searchedFor: result.matchedBy === "fewer_words" ? result.searchedFor ?? null : null,
  notForSale: result.notForSale ?? null,
});

function useResults(query, browseCategory, browseBrand) {
  const first = useAsync(
    async (signal) => {
      // Nothing to look up: no search text and not a category the server can browse. (Hooks run before the
      // page's early return, so without this guard a request with an empty category would be sent.)
      if (!query && !browseCategory) return { groups: [], total: 0, refreshing: false };
      if (query) return searchResult(await searchListings({ q: query, signal }));
      // One brand picked while browsing: that brand's products from the whole category, not only those among the 50 shown.
      const result = await getCatalog({ category: browseCategory, brand: browseBrand || undefined, limit: CATALOG_LIMIT, signal });
      return { groups: result.groups, total: result.total, refreshing: false, brands: result.brands };
    },
    [query, browseCategory, browseBrand]
  );

  // The later answers, tied to the first answer they follow, so a new search never shows an older one's update.
  const [later, setLater] = useState({ after: null, data: null, attempts: 0 });
  const current = later.after === first.data && later.data ? later.data : first.data;
  const attempts = later.after === first.data ? later.attempts : 0;

  useEffect(() => {
    if (first.status !== "success" || !current?.refreshing || !query || attempts >= REFRESH_ATTEMPTS) return undefined;
    const controller = new AbortController();
    const after = first.data;
    const timer = setTimeout(() => {
      searchListings({ q: query, signal: controller.signal }).then(
        (result) => setLater({ after, data: searchResult(result), attempts: attempts + 1 }),
        () => setLater((prev) => ({ after, data: prev.after === after ? prev.data : null, attempts: REFRESH_ATTEMPTS })), // keep what is shown
      );
    }, REFRESH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [first.status, first.data, current, query, attempts]);

  return first.status === "success" ? { ...first, data: current } : first;
}

// A product no store sells any more, or not yet (the server hides listings marked "Discontinued" or "Coming soon", 2026-11-30).
const NOT_FOR_SALE = {
  discontinued: "is no longer sold: the stores list it as discontinued, with no way to buy it, so it is not shown.",
  coming_soon: "is not on sale yet: the stores list it as coming soon, with no way to buy it, so it is not shown.",
};

function Empty({ query, notForSale = null }) {
  const reason = query && NOT_FOR_SALE[notForSale];
  return (
    <div className="card" style={{ padding: "var(--space-6)", maxWidth: 560 }}>
      <h2 style={{ fontSize: "1.125rem" }}>{reason ? `"${query}" ${notForSale === "discontinued" ? "is discontinued" : "is coming soon"}` : `No products found${query ? ` for "${query}"` : ""}`}</h2>
      <p className="muted" style={{ marginTop: "var(--space-2)" }}>
        {reason ? `This product ${reason} Try a current model instead.` : "Check the spelling, or try a shorter search such as the brand and model."}
      </p>
      <p style={{ marginTop: "var(--space-4)" }}>
        <Link className="btn btn-ghost" to="/">Back to the home page</Link>
      </p>
    </div>
  );
}

/** The product cards in a grid, PAGE at a time. Keyed by the URL, so a new filter starts from the top again. */
function GroupList({ groups }) {
  const [visible, setVisible] = useState(PAGE);
  return (
    <>
      <div className="card-grid">
        {groups.slice(0, visible).map((group) => <ProductCard key={groupKey(group)} group={group} />)}
      </div>
      {groups.length > visible && (
        <button type="button" className="btn btn-ghost" onClick={() => setVisible((n) => n + PAGE)}>
          Show more products ({formatNumber(groups.length - visible)} left)
        </button>
      )}
    </>
  );
}

function ResultsView({ groups, total, refreshing = false, narrowed = null, spelling = false, searchedFor = null, brands = null, query, browseCategory, filters, searchParams, setSearchParams }) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  // the phone's filter sheet holds the page still behind it (results.css .filters)
  useEffect(() => {
    document.body.classList.toggle("sheet-open", filtersOpen);
    return () => document.body.classList.remove("sheet-open");
  }, [filtersOpen]);

  // An offer stating no storage counts with its product's for the filters (lib/filters.js offersWithProductStorage).
  const allOffers = offersWithProductStorage(groups);
  const category = activeCategory(allOffers, filters.category);
  // Browsing a category, the brand filter counts the whole category's products (the server's), not the 50 shown: it had listed
  // "Apple 2" (2026-11-10).
  // Each facet counts the offers that pass the other chosen filters. The whole category's brand counts are used only while nothing
  // else is chosen (they cannot follow the other choices).
  const onlyBrandOrNothing = !filters.minPrice && !filters.maxPrice && !filters.platforms?.length && FACET_KEYS_FOR_RESET.every((key) => key === "brand" || !filters[key]?.length);
  const counted = buildFacets(allOffers, category, filters);
  const facets = browseCategory && brands?.length && onlyBrandOrNothing ? withCategoryBrands(counted, brands) : counted;
  const stores = platformOptions(allOffers, filters);
  const categories = categoryCounts(allOffers);
  const bounds = priceBounds(allOffers);

  const keptOffers = applyFilters(allOffers, filters);
  const shown = sortGroups(filterGroups(groups, keptOffers), filters.sort);
  // Used, refurbished and open-box products get a section of their own and are left out of the summary (lib/condition.js).
  const { fresh, preOwned } = splitByCondition(shown);
  // The model searched for, and other models of its line the API added after it (`exact: false`, "gt 5" -> the GT 4, 6, 7):
  // those get a section of their own below and stay out of the summary, as used products do. A page without the flag (the
  // category pages) is not split.
  const searched = fresh.filter((group) => group.exact !== false);
  const otherModels = searched.length > 0 ? fresh.filter((group) => group.exact === false) : [];
  const headlineIds = otherModels.length ? new Set(searched.flatMap((group) => group.offers.map((offer) => String(offer._id)))) : null;
  const summaryOffers = headlineIds ? keptOffers.filter((offer) => headlineIds.has(String(offer._id))) : keptOffers;
  const summary = summarizeOffers(summaryOffers);
  // The lowest price, best deal and biggest saving are about what was searched for (the biggest category in view): a search
  // for "iphone 17 pro" also finds cases, and a PKR 8,990 case is not the lowest price of an iPhone.
  const mainOffers = inCategory(summaryOffers, category);
  const mixed = mainOffers.length < summaryOffers.length;
  const main = { ...(mixed ? summarizeOffers(mainOffers) : summary), ...headlinePrices(mainOffers) };
  const saving = biggestSaving((otherModels.length ? searched : fresh).map((group) => ({ ...group, offers: inCategory(group.offers, category) })));
  const updated = newestScrape(allOffers);

  // When browsing a category, the category itself is not a filter the shopper can undo.
  const filtered = isFiltered(browseCategory ? { ...filters, category: "all" } : filters);

  function update(patch) {
    const next = { ...filters, ...patch };
    // Facet choices belong to one category: changing the category clears them.
    if (patch.category !== undefined && patch.category !== filters.category) {
      for (const key of FACET_KEYS_FOR_RESET) next[key] = [];
    }
    setSearchParams(withLinkOrigin(filtersToParams(next, query)));
  }

  function reset() {
    setSearchParams(withLinkOrigin(filtersToParams({ ...emptyFilters(), category: browseCategory || "all" }, query)));
  }

  // The search came from a pasted link (?from=amazon.com): keep saying so while the shopper filters.
  const linkHost = searchParams.get("from");
  const linkStore = linkStoreName(linkHost);
  const linkCapacity = searchParams.get("cap");
  function withLinkOrigin(params) {
    if (linkHost) params.set("from", linkHost);
    if (linkHost && linkCapacity) params.set("cap", linkCapacity);
    return params;
  }

  const platformCount = new Set(allOffers.map((offer) => offer.platform)).size;
  const heading = query ? `Results for "${query}"` : categoryName(browseCategory);

  return (
    <div className="container page-tall" style={{ paddingBlock: "var(--space-6)", display: "grid", gap: "var(--space-5)" }}>
      <header style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "end", gap: "var(--space-3)" }}>
        <div>
          <h1 className="results-title">{heading}</h1>
          <p className="muted" role="status">
            {allOffers.length === 0
              ? refreshing
                ? "Nothing stored for this yet. The stores are still being asked: anything they have appears here by itself."
                : "No products found."
              : `${formatNumber(groups.length)} ${groups.length === 1 ? "product" : "products"} from ${platformCount} ${platformCount === 1 ? "store" : "stores"}`}
            {allOffers.length > 0 && filtered ? `. Your filters leave ${formatNumber(keptOffers.length)} ${keptOffers.length === 1 ? "offer" : "offers"} in ${formatNumber(shown.length)} ${shown.length === 1 ? "product" : "products"}` : ""}
            {!query && total > groups.length ? `. Showing the ${groups.length} most compared of ${formatNumber(total)}; filters apply to these` : ""}
          </p>
          {query && spelling && (
            <p className="small">
              No exact matches for "{query}". Showing products whose names are spelt nearly the same: check they are what you meant.
            </p>
          )}
          {query && searchedFor && (
            <p className="small">
              No exact match for the whole name, so these are the results for <strong>{searchedFor}</strong>.
            </p>
          )}
          {query && narrowed && (
            <p className="small muted">
              The {formatNumber(narrowed.grouped)} best matches of {formatNumber(narrowed.matched)} listings. Add a brand, model or size to narrow it.
            </p>
          )}
        </div>
        <div className="small muted" style={{ textAlign: "end" }}>
          {updated && <p>Last updated {timeAgo(updated)}</p>}
          {/* Polite: announced once, without interrupting; the list then updates in place (useResults). */}
          <p aria-live="polite">{refreshing ? "Getting newer prices from the stores…" : ""}</p>
        </div>
      </header>

      {linkHost && query && <LinkNotice store={linkStore} query={query} capacity={linkCapacity} host={linkHost} />}

      {/* Only when there is something to compare (2026-11-21): one store's results ("sds") showed four boxes, "Stores compared 1"
          and "Biggest saving PKR 200" among them, above a single card. On a phone the boxes are left out (results.css) so the
          products come first. */}
      {allOffers.length > 0 && summary.platformCount >= 2 && (
        <SummaryCards summary={summary} main={main} mainCategory={mixed ? categoryName(category) : null} saving={saving} platforms={[...new Set(summaryOffers.map((offer) => offer.platform))]} />
      )}
      <IntegrityStrip offers={keptOffers} />

      <div className="results-layout">
        <div>
          <div className="results-toolbar" style={{ marginBottom: "var(--space-3)" }}>
            <button type="button" className="btn btn-ghost filters-toggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)}>
              {filtersOpen ? "Hide filters" : filtered ? "Filters and sorting (on)" : "Filters and sorting"}
            </button>
          </div>
          <FilterPanel
            open={filtersOpen}
            onClose={() => setFiltersOpen(false)}
            resultCount={shown.length}
            filters={filters}
            stores={stores}
            categories={categories}
            facets={facets}
            bounds={bounds}
            canPickCategory={!browseCategory}
            filtered={filtered}
            onChange={update}
            onReset={reset}
          />
          {filtersOpen && <div className="filters-backdrop" aria-hidden="true" onClick={() => setFiltersOpen(false)} />}
        </div>

        <div className="results-list">
          {fresh.length === 0 && preOwned.length === 0 ? (
            <div className="card" style={{ padding: "var(--space-5)" }}>
              <h2 style={{ fontSize: "1.125rem" }}>No products match these filters</h2>
              <p className="muted" style={{ marginTop: "var(--space-2)" }}>Try widening the price range or removing a filter.</p>
              <button type="button" className="btn btn-primary" style={{ marginTop: "var(--space-4)" }} onClick={reset}>Reset filters</button>
            </div>
          ) : (
            <>
              {fresh.length > 0 && (
                <>
                  {/* the product names below are h3s; this keeps the heading levels in order (h1, h2, h3) */}
                  <h2 className="visually-hidden">Products</h2>
                  {preOwned.length > 0 && (
                    <p className="small muted preowned-note" role="note">
                      Also {formatNumber(preOwned.length)} used, refurbished or open-box {preOwned.length === 1 ? "product" : "products"}, <a href="#preowned">further down</a>.
                      Their prices are not counted in the summary above.
                    </p>
                  )}
                  <GroupList key={searchParams.toString()} groups={searched.length ? searched : fresh} />
                </>
              )}
              {searched.length > 0 && otherModels.length > 0 && (
                <section className="other-models" aria-labelledby="other-models-heading">
                  <h2 id="other-models-heading">Other models ({formatNumber(otherModels.length)})</h2>
                  <p className="muted">Not the model you searched for, but the same line or maker. Their prices are not counted in the summary above.</p>
                  <GroupList key={`other-${searchParams.toString()}`} groups={otherModels} />
                </section>
              )}
              {preOwned.length > 0 && (
                <section className="preowned" id="preowned" aria-labelledby="preowned-heading" tabIndex={-1}>
                  <h2 id="preowned-heading">Used, refurbished and open box ({formatNumber(preOwned.length)})</h2>
                  <p className="muted">
                    Not new. These are shown apart, never compared with new prices, and are not counted in the summary above.
                    Ask the store about condition and warranty before you buy.
                  </p>
                  <GroupList key={`preowned-${searchParams.toString()}`} groups={preOwned} />
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Results() {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = (searchParams.get("q") ?? "").trim();
  const filters = parseFilters(searchParams);
  // Browsing without search text is only offered for the categories the server can serve (the featured ones).
  const browseCategory = !query && FEATURED_CATEGORIES.includes(filters.category) ? filters.category : "";
  const browseBrand = browseCategory && filters.brand?.length === 1 ? filters.brand[0] : "";

  const results = useResults(query, browseCategory, browseBrand);
  usePageTitle(query ? `${query} prices` : browseCategory ? `${categoryName(browseCategory)} prices` : "Search");

  if (!query && !browseCategory) {
    return (
      <div className="container page-tall" style={{ paddingBlock: "var(--space-6)" }}>
        <Empty query="" />
      </div>
    );
  }

  if (results.status === "loading") {
    return (
      <div className="container page-tall" style={{ paddingBlock: "var(--space-6)", display: "grid", gap: "var(--space-5)" }}>
        <h1 style={{ fontSize: "1.75rem" }}>{query ? `Results for "${query}"` : categoryName(browseCategory)}</h1>
        <p className="muted" role="status">
          Getting the latest prices. A search nobody has made recently can take up to a minute.
        </p>
        <div className="card-grid" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}
        </div>
      </div>
    );
  }

  if (results.status === "error") {
    return (
      <div className="container page-tall" style={{ paddingBlock: "var(--space-6)", display: "grid", gap: "var(--space-4)" }}>
        <h1 style={{ fontSize: "1.75rem" }}>{query ? `Results for "${query}"` : categoryName(browseCategory)}</h1>
        <ErrorState error={results.error} onRetry={results.reload} />
      </div>
    );
  }

  if (results.data.groups.length === 0) {
    return (
      <div className="container page-tall" style={{ paddingBlock: "var(--space-6)", display: "grid", gap: "var(--space-4)" }}>
        <h1 style={{ fontSize: "1.75rem" }}>{query ? `Results for "${query}"` : categoryName(browseCategory)}</h1>
        <Empty query={query} notForSale={results.data.notForSale} />
      </div>
    );
  }

  return (
    <ResultsView
      groups={results.data.groups}
      total={results.data.total}
      refreshing={results.data.refreshing}
      narrowed={results.data.narrowed}
      spelling={results.data.spelling}
      searchedFor={results.data.searchedFor}
      brands={results.data.brands ?? null}
      query={query}
      browseCategory={browseCategory}
      filters={filters}
      searchParams={searchParams}
      setSearchParams={setSearchParams}
    />
  );
}
