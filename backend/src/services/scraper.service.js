// scraper.service.js
// Bridges the scraper layer (Muzammil) with the backend API layer (Arsalan).
//
// When the search API is called, this service:
//   1. Checks if fresh data exists in MongoDB for this query
//   2. If data is missing, runs live scrapers and waits for them; if it is only stale, starts them in the
//      background and returns at once (the search answers from what is stored)
//   3. Saves results to MongoDB (listings + price history)
//   4. Returns so the controller can proceed with grouping/ranking
//
// This makes ShopSavvy a "live" system — searches always return
// up-to-date prices, not just whatever was last seeded manually.

import { VISIBLE_PLATFORMS_FILTER } from "../config/platforms.js";
import Listing from "../models/listing.model.js";
import PriceHistory from "../models/priceHistory.model.js";
import { normalizeTitle, ramStorageShorthand } from "./normalizeTitle.service.js";
import { scrapeAllPlatforms } from "../scrapers/index.js";
import { extractAttributes, extractBrand } from "./productAttributes.service.js";
import { extractExtras } from "./scrapedExtras.service.js";
import { retryOnDuplicateKey } from "./retryOnDuplicateKey.js";
import { sanitizePrices } from "./priceSanity.service.js";
import { quote } from "../config/logSafe.js";
// How old data can be before we re-scrape: 30 minutes (searchFreshness.js, shared with the search controller).
import { STALE_THRESHOLD_MINUTES } from "./searchFreshness.js";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Query parameters that identify a *search session*, not a product. Telemart
// (Shopify) appends _pos/_sid/_ss to every result link, and they change on
// every search -- because listings and price history are keyed on
// platform + sourceUrl, each search inserted the same product again. Found
// 2026-09-29: 182 of 248 Telemart listings were duplicates of 66 products,
// and none of them could accumulate price history. Only known tracking
// params are stripped; anything else (e.g. a Shopify ?variant=) can identify
// a genuinely different product and is kept.
const TRACKING_PARAMS = new Set(["_pos", "_sid", "_ss", "_fid", "fbclid", "gclid"]);

export function canonicalSourceUrl(url) {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key) || key.startsWith("utm_")) parsed.searchParams.delete(key);
    }
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url;
  }
}

/** The stored listings a query's freshness is judged on: visible ones whose title contains the query. */
function storedFilter(query) {
  const trimmed = query.trim();
  const normalizedQuery = normalizeTitle(trimmed);

  // A query made only of words normalizeTitle strips (e.g. "apple" alone)
  // normalises to an empty string, and an empty regex matches every
  // document -- see search.controller.js for the same guard on the actual
  // search filter. Skipping the clause here keeps a freshness check for
  // "apple" from being satisfied by literally any recently scraped listing.
  return {
    ...VISIBLE_PLATFORMS_FILTER,
    $or: [
      { title: { $regex: escapeRegex(trimmed), $options: "i" } },
      ...(normalizedQuery
        ? [{ normalizedTitle: { $regex: escapeRegex(normalizedQuery), $options: "i" } }]
        : []),
    ],
  };
}

const staleBefore = () => new Date(Date.now() - STALE_THRESHOLD_MINUTES * 60 * 1000);

/**
 * Checks if we have fresh listings in MongoDB for a given query.
 * "Fresh" means scraped within the last STALE_THRESHOLD_MINUTES.
 */
async function hasFreshData(query) {
  const count = await Listing.countDocuments({ ...storedFilter(query), lastScrapedAt: { $gte: staleBefore() } });
  return count > 0;
}

/**
 * What we hold for a query: "fresh" (some matching listing scraped within STALE_THRESHOLD_MINUTES), "stale" (matching
 * listings, all older) or "missing" (none at all).
 */
async function storedDataState(query) {
  if (await hasFreshData(query)) return "fresh";
  const any = await Listing.exists(storedFilter(query));
  return any ? "stale" : "missing";
}

/**
 * Converts a ScrapedListing to a Listing model document.
 */
// AlfaMall phone listings that name no storage (2026-11-30, Arsalan): its sellers write "Apple iPhone 17 Pro Max Official Pta Approved
// Mercantile Stock With 2Years and Care Official Warranty__On Installment By Microtel Trading" at PKR 499,999 to 1,187,000, with no
// 256 / 512 / 1TB anywhere, so the phone cannot be placed with its version and each showed as a product "only at this store".
// They are not stored. A title with the storage written short ("8/256") is kept; other stores are not affected.
export const UNPLACEABLE_PHONE_STORES = ["alfamall"];
// The storage stated in a way the attribute reader does not take: "(08-256)", "12-256", "Pro Max 256 |", "1TB" (a person reads it).
const STORAGE_HINT = /\b\d{1,2}\s*[-/+]\s*(?:32|64|128|256|512)\b|(?<![\d.])(?:64|128|256|512)(?![\d.]|\s*(?:mm|mah|hz|inch|"))|\b[12]\s*tb\b/i;
// Bands and watches a store files under phones ("Samsung Galaxy Fit 3"): not what this is about.
const NOT_A_PHONE = /\b(fit|watch|band|buds|tab|pad)\b/i;
export function unplaceablePhone(item) {
  if (!UNPLACEABLE_PHONE_STORES.includes(item?.platform)) return false;
  const title = item.title ?? "";
  const attributes = extractAttributes(title);
  if (attributes.productCategory !== "smartphone" || NOT_A_PHONE.test(title)) return false;
  // One listing for several capacities ("iPhone 16 Pro Max 128, 256 , 512 & 1Tb ..."): which one the price is for cannot be told.
  const capacities = new Set([...title.matchAll(/(?<![\d.])(32|64|128|256|512)(?![\d.])|\b([12])\s*tb\b/gi)].map((m) => (m[1] ?? `${m[2]}tb`).toLowerCase()));
  if (capacities.size >= 3) return true;
  return attributes.storageGb == null && !ramStorageShorthand(title) && !STORAGE_HINT.test(title);
}

function toListingDoc(scraped) {
  const doc = {
    platform:        scraped.platform,
    title:           scraped.title,
    normalizedTitle: normalizeTitle(scraped.title),
    price:           scraped.price,
    originalPrice:   scraped.originalPrice ?? null,
    currency:        "PKR",
    sourceUrl:       scraped.sourceUrl,
    productUrl:      scraped.sourceUrl,
    imageUrl:        scraped.imageUrl ?? "",
    brand:           extractBrand(scraped.title, scraped.brand), // one lower-case key, read from the title when the store states none
    category:        "Electronics",
    inStock:         scraped.inStock !== false,
    availability:    scraped.availability ?? null, // coming soon / discontinued / out of stock, when the store says (2026-11-18)
    isActive:        true,
    lastScrapedAt:   new Date(),
    notInCatalogueSince: null, // seen at the store again (catalogueRefresh.service.js marks one its whole catalogue no longer lists)
    supersededAt:    null, // found again under this address: current, not an old copy (supersededListings.service.js)
    scrapedAt:       scraped.scrapedAt ? new Date(scraped.scrapedAt) : new Date(),
    ...extractAttributes(scraped.title),
    ...extractExtras(scraped),
  };

  // A title that says nothing about PTA must not undo what the store's product page said on an earlier day
  // (pageEnrichment.service.js): only a status the title itself states is written. A new listing still starts at
  // "unknown" through the schema default.
  // A marketplace's own PTA-approved category (storefront.scraper.js storePtaOf) counts when the title says nothing.
  if (doc.ptaStatus === "unknown" && scraped.storePta === "pta_approved") Object.assign(doc, { ptaStatus: "pta_approved", ptaSource: "store_category" });
  else if (doc.ptaStatus === "unknown") delete doc.ptaStatus;
  else doc.ptaSource = "title";
  // Likewise the condition: a title that says nothing ("new" is the default) must not undo a used phone the page showed
  // (conditionPage.service.js, iShopping's used iPhones under new phones' titles). A new listing starts at "new" through the schema.
  if (doc.condition === "new") delete doc.condition;
  else doc.conditionSource = "title";

  return doc;
}

/**
 * Runs scrapers for a query and saves results to MongoDB.
 * Called automatically when data is missing or stale.
 *
 * @param {string} query - search term e.g. "iphone 15"
 * @param {object} [opts]
 * @param {boolean} [opts.dynamic] - also use Google discovery layer
 * @param {string[]} [opts.platforms] - ask only these stores (the nightly refresh's smart routing); every store when omitted
 * @param {Function} [opts.onReport] - called with the per-store report of the search (one row per store asked)
 * @returns {Promise<number>} - number of listings saved
 */
async function runScrapersAndSave(query, opts = {}) {
  const { dynamic = false } = opts;

  console.log("[scraperService] Running live scrapers for: %s", quote(query));

  let scraped;
  try {
    // opts.onReport: the per-store report (Muzammil's M5) for this query, which the nightly totals to notice a store gone silent
    if (opts.onReport) {
      const { listings, report } = await scrapeAllPlatforms(query, { dynamic, platforms: opts.platforms, withReport: true });
      opts.onReport(report);
      scraped = listings;
    } else {
      scraped = await scrapeAllPlatforms(query, { dynamic, platforms: opts.platforms });
    }
  } catch (err) {
    console.error("[scraperService] Scraping failed for %s: %s", quote(query), err.message);
    return 0;
  }

  if (!scraped || scraped.length === 0) {
    console.log("[scraperService] No results from scrapers for %s", quote(query));
    return 0;
  }

  let saved = 0;
  let skippedPrices = 0;

  for (const scrapedItem of scraped) {
    // A price that cannot be real is skipped, and a "was" price that is not above the
    // current price is dropped (it is not a discount). See priceSanity.service.js.
    const checked = sanitizePrices(scrapedItem);
    if (!checked.ok || unplaceablePhone(scrapedItem)) {
      skippedPrices++;
      continue;
    }

    // Canonicalise before both writes below, which key on sourceUrl.
    const item = {
      ...scrapedItem,
      price: checked.price,
      originalPrice: checked.originalPrice,
      sourceUrl: canonicalSourceUrl(scrapedItem.sourceUrl),
    };

    try {
      // Upsert listing
      // Retried once on a duplicate-key error: two searches saving the same new
      // product at once can both try to insert it; the second attempt then finds
      // and updates the one that won.
      await retryOnDuplicateKey(() =>
        Listing.findOneAndUpdate(
          { platform: item.platform, sourceUrl: item.sourceUrl },
          { $set: toListingDoc(item) },
          { upsert: true, returnDocument: "after" }
        )
      );

      // Record price history
      await PriceHistory.recordPrice(item);

      saved++;
    } catch (err) {
      console.warn("[scraperService] Failed to save %s: %s", quote(item.title), err.message);
    }
  }

  console.log(
    `[scraperService] Saved ${saved}/${scraped.length} listings for "${query}"` +
    (skippedPrices ? ` (${skippedPrices} skipped for an implausible price)` : "")
  );
  return saved;
}

// Tracks scrapes currently in progress, keyed by a normalized query, so a
// second request for the same query while the first is still running joins
// it instead of starting its own redundant scrape. Confirmed live
// 2026-09-29: without this, a slow query (~20s now, was worse before
// today's Playwright page-count fix) that gets requested twice before the
// first finishes -- a double-click, an impatient reload, two of the
// homepage's background fetches racing -- looks "not fresh yet" to both
// requests and each kicks off its own full 8-platform scrape, multiplying
// the load on the shared Playwright queue instead of just waiting.
const inFlightScrapes = new Map();

/** The scrape for `query` already running, or a new one: a second request for the same query joins the first. */
function startOrJoinScrape(query, { dynamic }) {
  const dedupeKey = query.trim().toLowerCase();
  const inFlight = inFlightScrapes.get(dedupeKey);
  if (inFlight) return { promise: inFlight, joined: true };

  // Never rejects: a scrape that fails saves nothing, and a background one has nobody waiting to be told.
  const promise = runScrapersAndSave(query, { dynamic })
    .catch((err) => {
      console.error("[scraperService] Saving the scrape for %s failed: %s", quote(query), err.message);
      return 0;
    })
    .finally(() => inFlightScrapes.delete(dedupeKey));
  inFlightScrapes.set(dedupeKey, promise);
  return { promise, joined: false };
}

/**
 * Main entry point called by the search controller.
 * Checks freshness and runs scrapers if needed.
 *
 * With `background`, a query we hold listings for, only older than STALE_THRESHOLD_MINUTES, is not made to wait: the
 * scrape is started (or joined) and this returns at once with `refreshing: true`, so the shopper sees the stored prices
 * now (each with its own "updated" time) instead of waiting 10 to 20 s for every store. `done` is the scrape's promise
 * (resolving to the number saved), for a caller that finds nothing to show and must wait after all. A query we hold
 * nothing for, and a forced refresh, still wait: there is nothing honest to show yet.
 *
 * @param {string} query
 * @param {object} [opts]
 * @param {boolean} [opts.force] - force re-scrape even if data is fresh
 * @param {boolean} [opts.dynamic] - use Google discovery layer
 * @param {boolean} [opts.background] - refresh stale data without waiting
 * @param {"fresh"|"stale"|"missing"} [opts.state] - what the caller already knows it holds (resultsState); else storedDataState
 * @returns {Promise<{scraped: boolean, refreshing?: boolean, saved?: number, reason: string, done?: Promise<number>}>}
 */
export const MISSING_WAIT_MS = 25 * 1000;
const TIMED_OUT = Symbol("timed out");

async function fetchAndRefreshListings(query, opts = {}) {
  const { force = false, dynamic = false, background = false } = opts;

  const state = opts.state ?? (await storedDataState(query));

  if (state === "fresh" && !force) {
    console.log("[scraperService] Fresh data found for %s, skipping scrape", quote(query));
    return { scraped: false, reason: "fresh_data" };
  }

  const { promise, joined } = startOrJoinScrape(query, { dynamic });

  if (background && state === "stale" && !force) {
    console.log("[scraperService] Stored data for %s is stale: answering now, refreshing in the background", quote(query));
    return { scraped: false, refreshing: true, reason: joined ? "joined_in_flight_background" : "stale_refreshing", done: promise };
  }

  if (joined) console.log("[scraperService] Scrape already in flight for %s, joining it", quote(query));
  // At most MISSING_WAIT_MS (audit 2026-11-18: searches for models no store sells waited 21-306 s, "HP 22f" five minutes, for one
  // slow store). After that the shopper is answered and the stores go on in the background; the page asks again (refreshing).
  const waited = await Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(TIMED_OUT), opts.maxWaitMs ?? MISSING_WAIT_MS))]);
  if (waited === TIMED_OUT) {
    console.log("[scraperService] Stores still answering for %s after %d s: answering now, the rest in the background", quote(query), (opts.maxWaitMs ?? MISSING_WAIT_MS) / 1000);
    return { scraped: false, refreshing: true, reason: "stores_slow", done: promise };
  }
  const saved = waited;
  const reason = joined ? "joined_in_flight" : force && state === "fresh" ? "force_refresh" : "stale_or_missing";
  return { scraped: true, saved, reason };
}

export {
  fetchAndRefreshListings,
  runScrapersAndSave,
  hasFreshData,
  storedDataState,
  toListingDoc,
};