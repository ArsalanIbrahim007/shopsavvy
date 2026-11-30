import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

vi.mock("../src/api/endpoints.js", () => ({
  getSuggestions: vi.fn(async () => []),
  getHealth: vi.fn(async () => ({ status: "ok", lastScrapeAt: new Date().toISOString() })),
  searchListings: vi.fn(),
  getCatalog: vi.fn(),
}));

import * as api from "../src/api/endpoints.js";
import { ApiError } from "../src/api/errors.js";
import Results, { REFRESH_DELAY_MS } from "../src/pages/Results.jsx";

const NOW = new Date().toISOString();
const offer = (id, platform, price, over = {}) => ({
  _id: id, platform, price, title: "Phone", productCategory: "smartphone", imageUrl: "https://img.example.com/a.jpg",
  lastScrapedAt: NOW, inStock: true, storageGb: 256, ptaStatus: "pta_approved", colour: "Black", condition: "new",
  productUrl: `https://${platform}.example.com/${id}`, dealScore: 70, recommendation: { action: "FAIR_PRICE", reason: "fine" }, ...over,
});
const group = (name, offers) => ({ productName: name, offerCount: offers.length, offers });

const A17 = group("Samsung Galaxy A17 256GB", [
  offer("a1", "priceoye", 64000, { dealScore: 92, recommendation: { action: "GOOD_DEAL", reason: "cheapest" } }),
  offer("a2", "mega", 65500),
  offer("a3", "shophive", 66000),
  offer("a4", "telemart", 67000),
]);
const A57 = group("Samsung Galaxy A57 128GB", [
  offer("b1", "priceoye", 110000, { storageGb: 128 }),
  offer("b2", "mega", 112000, { storageGb: 128, ptaStatus: "non_pta" }),
]);
const TV = group("Samsung 55 inch 4K TV", [
  offer("c1", "telemart", 90000, { productCategory: "tv", storageGb: null, ptaStatus: "unknown", screenInches: 55, resolution: "4K" }),
  offer("c2", "mega", 92000, { productCategory: "tv", storageGb: null, ptaStatus: "unknown", screenInches: 55, resolution: "FHD" }),
]);

const useLocationState = () => ({ state: useLocation().state });
const Where = () => {
  const { pathname, search } = useLocation();
  const { state } = useLocationState();
  return <><p data-testid="where">{decodeURIComponent(pathname + search)}</p><p data-testid="state">{state ? JSON.stringify(state) : ""}</p></>;
};

function renderResults(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="*" element={<><Results /><Where /></>} /></Routes>
    </MemoryRouter>
  );
}
const where = () => screen.getByTestId("where").textContent;
const titles = () => screen.getAllByRole("article").map((a) => within(a).getByRole("heading", { level: 3 }).textContent);
const stores = () => within(screen.getByRole("complementary", { name: /filters/i }));
const store = (name) => stores().getByRole("checkbox", { name: new RegExp(`^${name}`, "i") });

function serve(groups, { total } = {}) {
  vi.mocked(api.searchListings).mockReset().mockResolvedValue({ offers: [], groups, groupCount: total ?? groups.length, summary: null });
  vi.mocked(api.getCatalog).mockReset().mockResolvedValue({ groups, total: total ?? groups.length, offset: 0, generatedAt: NOW });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  serve([A17, A57, TV]);
});
afterEach(() => vi.restoreAllMocks());

describe("Results: summary", () => {
  // 2026-11-07: a broad search groups only its 500 most relevant listings (it took 34 s for "tv"); the page says so.
  it("says when a broad search shows only its best matches, and how to narrow it", async () => {
    vi.mocked(api.searchListings).mockReset().mockResolvedValue({ offers: [], groups: [A17, A57, TV], groupCount: 3, summary: null, matched: 5117, grouped: 500 });
    renderResults("/results?q=tv");
    expect(await screen.findByText("The 500 best matches of 5,117 listings. Add a brand, model or size to narrow it.")).toBeInTheDocument();
  });

  it("says so when only close spellings of the search were found", async () => {
    vi.mocked(api.searchListings).mockReset().mockResolvedValue({ offers: [], groups: [A17], groupCount: 1, summary: null, matched: 1, grouped: 1, matchedBy: "spelling" });
    renderResults("/results?q=samsnug");
    expect(await screen.findByText(/^No exact matches for "samsnug"\. Showing products whose names are spelt nearly the same/)).toBeInTheDocument();
  });

  it("names the words it searched when the whole name matched nothing (a pasted store title)", async () => {
    vi.mocked(api.searchListings).mockReset().mockResolvedValue({ offers: [], groups: [A17], groupCount: 1, summary: null, matched: 1, grouped: 1, matchedBy: "fewer_words", searchedFor: "Samsung Galaxy A17" });
    renderResults("/results?q=Samsung%20Galaxy%20A17%20blah%20blah");
    expect(await screen.findByText(/^No exact match for the whole name, so these are the results for/)).toBeInTheDocument();
    expect(screen.getByText("Samsung Galaxy A17", { selector: "strong" })).toBeInTheDocument();
  });

  it("says a product is no longer sold when the stores only list it as discontinued (2026-11-30, the Galaxy J5)", async () => {
    vi.mocked(api.searchListings).mockReset().mockResolvedValue({ offers: [], groups: [], groupCount: 0, summary: null, matched: 0, grouped: 0, matchedBy: null, notForSale: "discontinued" });
    renderResults("/results?q=samsung%20galaxy%20j5");
    expect(await screen.findByText('"samsung galaxy j5" is discontinued')).toBeInTheDocument();
    expect(screen.getByText(/is no longer sold: the stores list it as discontinued/)).toBeInTheDocument();
  });

  it("says nothing of the kind when every match is shown", async () => {
    vi.mocked(api.searchListings).mockReset().mockResolvedValue({ offers: [], groups: [A17], groupCount: 1, summary: null, matched: 3, grouped: 3 });
    renderResults("/results?q=galaxy");
    await screen.findAllByRole("article");
    expect(screen.queryByText(/best matches of/)).toBeNull();
  });

  it("shows the headline numbers for what is on screen, and when the data is from", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article"); // the loading state has a heading too; wait for the real page
    expect(screen.getByRole("heading", { level: 1, name: /results for "samsung"/i })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("3 products from 4 stores");

    const cards = screen.getByRole("group", { name: /summary of these results/i });
    expect(cards).toHaveTextContent("Stores compared4");
    // The results hold phones and a TV: the price figures are about the phones, and say so.
    expect(cards).toHaveTextContent("PKR 64,000Smartphones, at PriceOye");
    // The biggest gap on one product (A17: 67,000 - 64,000); no average, which across different products describes nothing.
    expect(cards).toHaveTextContent("Biggest savingPKR 3,000on Samsung Galaxy A17 · 256GB");
    expect(cards).not.toHaveTextContent(/average/i);
    expect(cards).toHaveTextContent("PriceOyeSmartphones, deal score 92 out of 100");
    expect(screen.getByText(/last updated just now/i)).toBeInTheDocument();
  });

  it("follows the filters: the numbers describe the offers still shown", async () => {
    renderResults("/results?q=samsung&platforms=mega");
    await screen.findAllByRole("article");
    // Filtered to one store there is nothing to compare: the four figures are left out (2026-11-21), and the line says what is left.
    expect(screen.queryByRole("group", { name: /summary of these results/i })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/your filters leave/i);
  });

  it("never takes the lowest price or the biggest saving from another category", async () => {
    // Live, 2026-10-26: "iphone 17 pro" found cases too, and a PKR 8,990 case was shown as the lowest price.
    const cases = group("iPhone 17 Pro Silicone Case", [
      offer("k1", "eezepc", 8990, { productCategory: "accessory", storageGb: null, ptaStatus: "unknown" }),
      offer("k2", "mega", 19990, { productCategory: "accessory", storageGb: null, ptaStatus: "unknown" }),
    ]);
    serve([A17, cases]);
    renderResults("/results?q=a17");
    const cards = await screen.findByRole("group", { name: /summary of these results/i });
    expect(cards).toHaveTextContent("PKR 64,000Smartphones, at PriceOye");
    expect(cards).not.toHaveTextContent("PKR 8,990");
    expect(cards).toHaveTextContent("Biggest savingPKR 3,000"); // not the cases' PKR 11,000
  });

  it("names no category when everything shown is in one", async () => {
    serve([A17]);
    renderResults("/results?q=a17");
    const cards = await screen.findByRole("group", { name: /summary of these results/i });
    expect(cards).toHaveTextContent("PKR 64,000at PriceOye");
  });

  it("never presents an offer flagged as an unusual price as the lowest price", async () => {
    const odd = group("Samsung Galaxy A17 256GB", [
      offer("z1", "priceoye", 6400, { priceCheck: { status: "suspect_low", reason: "far below the other stores" } }),
      offer("z2", "mega", 65500), offer("z3", "shophive", 66000),
    ]);
    serve([odd]);
    renderResults("/results?q=a17");
    const cards = await screen.findByRole("group", { name: /summary of these results/i });
    expect(cards).toHaveTextContent("PKR 65,500at Mega.pk");
    expect(screen.getByRole("article")).not.toHaveTextContent("PKR 6,400");
  });
});

describe("Results: integrity strip", () => {
  it("says when offers with a doubtful discount or price are in view, quoting the server's reason", async () => {
    const fake = group("Samsung Galaxy S26 Plus", [
      offer("f1", "priceoye", 300000, { originalPrice: 400000, discountAnalysis: { classification: "likely_fake", isFakeDiscount: true, reason: "never sold at the claimed price" } }),
      offer("f2", "mega", 305000),
    ]);
    serve([fake]);
    renderResults("/results?q=s26");
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("ShopSavvy flagged 1 offer with a doubtful discount or price.");
    expect(note).toHaveTextContent("PriceOye: never sold at the claimed price");
  });

  it("quotes only the first sentence of a long reason (the product page has the rest)", async () => {
    const reason = "The claimed original price is far above its usual price. The current price is not lower than usual. It is not a saving.";
    serve([group("Samsung Galaxy S26 Plus", [
      offer("f1", "priceoye", 300000, { originalPrice: 400000, discountAnalysis: { classification: "likely_fake", isFakeDiscount: true, reason } }),
      offer("f2", "mega", 305000),
    ])]);
    renderResults("/results?q=s26");
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("PriceOye: The claimed original price is far above its usual price.");
    expect(note).not.toHaveTextContent("not lower than usual");
  });

  it("titles the tab after the search, or the category being browsed", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    await waitFor(() => expect(document.title).toBe("samsung prices · ShopSavvy"));
  });

  it("is absent when nothing is doubtful", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("counts only what the filters leave in view: hiding the flagged store hides the note", async () => {
    const fake = group("Samsung Galaxy S26 Plus", [
      offer("f1", "priceoye", 300000, { discountAnalysis: { isFakeDiscount: true, classification: "likely_fake", reason: "why" } }), offer("f2", "mega", 305000),
    ]);
    serve([fake]);
    renderResults("/results?q=s26");
    await screen.findAllByRole("article");
    expect(screen.getByRole("note")).toBeInTheDocument();

    fireEvent.click(store("PriceOye"));
    expect(screen.queryByRole("note")).toBeNull();
  });
});

describe("Results: the product cards", () => {
  it("shows one compact card per product: name, best price and store, verdict, offers and stores", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    const card = screen.getAllByRole("article").find((a) => a.textContent.includes("Galaxy A17"));

    expect(card).toHaveTextContent("Samsung Galaxy A17 · 256GB");
    expect(card).toHaveTextContent("PKR 64,000");
    expect(card).toHaveTextContent("PriceOye"); // the store: its mark and name
    expect(card).toHaveTextContent("Good deal");
    expect(card).toHaveTextContent("Compared at 4 stores");
    expect(within(card).queryByRole("table")).toBeNull(); // the comparison table is on the product page
    expect(within(card).getByRole("link", { name: "Samsung Galaxy A17 · 256GB" })).toHaveAttribute("href", "/product/phone-a1"); // the offer's own title, then its id (lib/productPath.js)
  });

  it("opens the product page from a card, remembering this exact list so Back can return to it", async () => {
    renderResults("/results?q=samsung&sort=lowestPrice&platforms=mega,priceoye");
    await screen.findAllByRole("article");
    fireEvent.click(screen.getAllByRole("link", { name: "Samsung Galaxy A17 · 256GB" })[0]);
    expect(where()).toBe("/product/phone-a1"); // the card opens its cheapest offer
    expect(screen.getByTestId("state")).toHaveTextContent("/results?q=samsung&sort=lowestPrice&platforms=mega,priceoye"); // the address as it was, filters included
  });

  it("does not show a good-deal badge next to a fake-discount warning on a card", async () => {
    const fake = group("Samsung Galaxy S26 Plus", [
      offer("f1", "priceoye", 300000, { recommendation: { action: "GOOD_DEAL", reason: "cheap" }, discountAnalysis: { classification: "likely_fake", isFakeDiscount: true, reason: "why" } }),
    ]);
    serve([fake]);
    renderResults("/results?q=s26");
    const card = await screen.findByRole("article");
    expect(card).toHaveTextContent("Fake discount");
    expect(card).not.toHaveTextContent("Good deal");
  });

  it("prices a card at the lowest believable offer, never at an unusual price", async () => {
    const odd = group("Samsung Galaxy A17 256GB", [
      offer("z1", "priceoye", 6400, { priceCheck: { status: "suspect_low", reason: "far below the other stores" } }),
      offer("z2", "mega", 65500), offer("z3", "shophive", 66000),
    ]);
    serve([odd]);
    renderResults("/results?q=a17");
    const card = await screen.findByRole("article");
    expect(card).toHaveTextContent("PKR 65,500");
    expect(card).toHaveTextContent("Mega.pk");
    expect(card).not.toHaveTextContent("PKR 6,400");
  });
});

describe("Results: filters and sorting live in the URL", () => {
  it("lists the stores with their offer counts, all selected to begin with", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    for (const [name, count] of [["PriceOye", 2], ["Mega.pk", 3], ["Shophive", 1], ["Telemart", 2]]) {
      const box = store(name.replace(".", "\\."));
      expect(box).toBeChecked();
      expect(box.closest("label")).toHaveTextContent(String(count));
    }
  });

  it("filters by store, writes it to the URL, and does not ask the server again", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    expect(titles()).toHaveLength(3);

    fireEvent.click(store("Telemart"));
    expect(where()).toBe("/results?q=samsung&platforms=mega,priceoye,shophive"); // in the order the stores are listed (most offers first)
    // every product still has an offer somewhere else, so all three stay; the A17 loses only its Telemart row
    expect(titles()).toHaveLength(3);
    expect(screen.getAllByRole("article").find((a) => a.textContent.includes("A17"))).toHaveTextContent("Compared at 3 stores");
    expect(screen.getAllByRole("article").find((a) => a.textContent.includes("TV"))).toHaveTextContent("Only at this store");
    expect(api.searchListings).toHaveBeenCalledTimes(1);
  });

  it("always keeps at least one store selected", async () => {
    renderResults("/results?q=samsung&platforms=shophive");
    await screen.findAllByRole("article");
    fireEvent.click(store("Shophive"));
    expect(store("Shophive")).toBeChecked();
    expect(where()).toContain("platforms=shophive");
  });

  it("selecting every store again removes the store filter from the URL", async () => {
    renderResults("/results?q=samsung&platforms=priceoye,mega,shophive");
    await screen.findAllByRole("article");
    fireEvent.click(store("Telemart"));
    expect(where()).toBe("/results?q=samsung");
  });

  it("sorts by lowest price, reorders the products, and remembers it in the URL", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    expect(titles()[0]).toBe("Samsung Galaxy A17 · 256GB"); // most offers first by default

    fireEvent.click(stores().getByRole("radio", { name: /lowest price/i }));
    expect(where()).toContain("sort=lowestPrice");
    expect(titles()).toEqual(["Samsung Galaxy A17 · 256GB", "Samsung 55 inch 4K TV", "Samsung Galaxy A57 · 128GB"]);
    expect(stores().getByRole("radio", { name: /lowest price/i })).toBeChecked();
  });

  it("applies a price range when the field is left, and shows it in the URL", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    const min = stores().getByLabelText("Min");
    expect(min).toHaveAttribute("placeholder", "64,000");

    fireEvent.change(min, { target: { value: "100000" } });
    expect(where()).toBe("/results?q=samsung"); // typing alone changes nothing
    fireEvent.blur(min);
    expect(where()).toContain("minPrice=100000");
    expect(titles()).toEqual(["Samsung Galaxy A57 · 128GB"]);

    fireEvent.change(stores().getByLabelText("Max"), { target: { value: "111000" } });
    fireEvent.keyDown(stores().getByLabelText("Max"), { key: "Enter" });
    expect(where()).toContain("maxPrice=111000");
    expect(titles()).toEqual(["Samsung Galaxy A57 · 128GB"]);
    expect(screen.getByRole("status")).toHaveTextContent(/your filters leave/i);
  });

  it("offers the options of the results' main category with counts, and filters by them", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    const storage = stores().getByText("Storage").closest("fieldset");
    expect(within(storage).getByRole("checkbox", { name: /256 GB/ }).closest("label")).toHaveTextContent("4");
    expect(within(storage).getByRole("checkbox", { name: /128 GB/ }).closest("label")).toHaveTextContent("2");
    expect(stores().queryByText("Screen size")).toBeNull(); // a TV-only facet is not offered for phones

    fireEvent.click(within(storage).getByRole("checkbox", { name: /128 GB/ }));
    expect(where()).toContain("storage=128");
    expect(titles()).toEqual(["Samsung Galaxy A57 · 128GB"]);
  });

  it("offers the brand as a filter, formatted, and keeps the choice in the URL", async () => {
    serve([
      group("Samsung Galaxy A17 256GB", [offer("a1", "priceoye", 64000, { brand: "samsung" }), offer("a2", "mega", 65000, { brand: "samsung" })]),
      group("Apple iPhone 16 128GB", [offer("i1", "priceoye", 300000, { brand: "apple", storageGb: 128 }), offer("i2", "mega", 305000, { brand: "apple", storageGb: 128 })]),
    ]);
    renderResults("/results?q=phone");
    await screen.findAllByRole("article");
    const brand = stores().getByText("Brand").closest("fieldset");
    expect(within(brand).getByRole("checkbox", { name: /^Samsung/ }).closest("label")).toHaveTextContent("2");
    expect(within(brand).getByRole("checkbox", { name: /^Apple/ })).toBeInTheDocument();

    fireEvent.click(within(brand).getByRole("checkbox", { name: /^Apple/ }));
    expect(where()).toBe("/results?q=phone&brand=apple");
    expect(titles()).toEqual(["Apple iPhone 16 · 128GB"]);
  });

  it("switches category, clears the previous category's facet choices, and offers the new category's filters", async () => {
    renderResults("/results?q=samsung&storage=256");
    await screen.findAllByRole("article");
    fireEvent.click(stores().getByRole("button", { name: /^tv/i }));
    expect(where()).toBe("/results?q=samsung&category=tv");
    expect(titles()).toEqual(["Samsung 55 inch 4K TV"]);
    expect(stores().getByText("Resolution")).toBeInTheDocument();
    expect(stores().queryByText("Storage")).toBeNull();

    fireEvent.click(stores().getByRole("button", { name: /^all/i }));
    expect(where()).toBe("/results?q=samsung");
  });

  it("does not accept a negative price bound", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    fireEvent.change(stores().getByLabelText("Min"), { target: { value: "-5" } });
    fireEvent.blur(stores().getByLabelText("Min"));
    expect(where()).toBe("/results?q=samsung");
    expect(titles()).toHaveLength(3);
  });

  it("starts from a shared URL: everything in it is applied", async () => {
    renderResults("/results?q=samsung&platforms=priceoye,mega&minPrice=100000&sort=lowestPrice&storage=128");
    await screen.findAllByRole("article");
    expect(titles()).toEqual(["Samsung Galaxy A57 · 128GB"]);
    expect(store("Telemart")).not.toBeChecked();
    expect(stores().getByRole("radio", { name: /lowest price/i })).toBeChecked();
    expect(stores().getByLabelText("Min")).toHaveValue(100000);
  });

  it("ignores junk in the URL instead of breaking", async () => {
    renderResults("/results?q=samsung&sort=bogus&minPrice=abc&platforms=,,&storage=x,y");
    await screen.findAllByRole("article");
    expect(titles()).toHaveLength(3);
  });

  it("offers Reset only when something is selected, and it puts the URL back", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    expect(screen.queryByRole("button", { name: /reset filters/i })).toBeNull();

    fireEvent.click(store("Mega\\.pk"));
    fireEvent.click(screen.getByRole("button", { name: /reset filters/i }));
    expect(where()).toBe("/results?q=samsung");
    expect(store("Mega\\.pk")).toBeChecked();
  });

  it("says so when the filters leave nothing, with a way back", async () => {
    renderResults("/results?q=samsung&minPrice=900000");
    expect(await screen.findByRole("heading", { name: /no products match these filters/i })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /reset filters/i }).at(-1));
    expect(await screen.findAllByRole("article")).toHaveLength(3);
    expect(where()).toBe("/results?q=samsung");
  });

  it("opens and closes the filters on a phone with the toggle button", async () => {
    renderResults("/results?q=samsung");
    await screen.findAllByRole("article");
    const toggle = screen.getByRole("button", { name: /filters and sorting/i });
    const panel = screen.getByRole("complementary", { name: /filters/i });
    expect(panel).not.toHaveClass("is-open");
    fireEvent.click(toggle);
    expect(panel).toHaveClass("is-open");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });
});

describe("Results: browsing a category", () => {
  it("loads the catalog, hides the category chips (the category is the page), and says how many products there are", async () => {
    serve([A17, A57], { total: 1034 });
    renderResults("/results?category=smartphone");
    await screen.findAllByRole("article");
    expect(screen.getByRole("heading", { level: 1, name: "Smartphones" })).toBeInTheDocument();
    expect(api.getCatalog).toHaveBeenCalledWith(expect.objectContaining({ category: "smartphone", limit: 50 }));
    expect(api.searchListings).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Showing the 2 most compared of 1,034; filters apply to these");
    expect(stores().queryByText("Category")).toBeNull();
    expect(screen.queryByRole("button", { name: /reset filters/i })).toBeNull(); // the category itself is not a filter to undo
  });

  it("never offers to switch category while browsing one, even if the data holds several", async () => {
    serve([A17, TV], { total: 2 });
    renderResults("/results?category=smartphone");
    await screen.findAllByRole("article");
    expect(stores().queryByRole("button", { name: /^all/i })).toBeNull();
    expect(stores().queryByText("Category")).toBeNull();
  });

  it("keeps the category in the URL when filtering, and Reset keeps it too", async () => {
    serve([A17, A57]);
    renderResults("/results?category=smartphone");
    await screen.findAllByRole("article");
    fireEvent.click(stores().getByRole("radio", { name: /lowest price/i }));
    expect(where()).toBe("/results?category=smartphone&sort=lowestPrice");
    fireEvent.click(store("Telemart"));
    expect(where()).toBe("/results?category=smartphone&platforms=mega,priceoye,shophive&sort=lowestPrice");
    fireEvent.click(screen.getByRole("button", { name: /reset filters/i }));
    expect(where()).toBe("/results?category=smartphone");
    expect(api.getCatalog).toHaveBeenCalledTimes(1);
  });
});

describe("Results: paging, and the states around the data", () => {
  it("draws 20 products at a time, and the rest on request", async () => {
    const many = Array.from({ length: 45 }, (_, i) => group(`Phone ${i}`, [offer(`p${i}`, "priceoye", 1000 + i), offer(`q${i}`, "mega", 2000 + i)]));
    serve(many);
    renderResults("/results?q=phone");
    await screen.findAllByRole("article");
    expect(screen.getAllByRole("article")).toHaveLength(20);

    fireEvent.click(screen.getByRole("button", { name: /show more products \(25 left\)/i }));
    expect(screen.getAllByRole("article")).toHaveLength(40);
    fireEvent.click(screen.getByRole("button", { name: /show more products \(5 left\)/i }));
    expect(screen.getAllByRole("article")).toHaveLength(45);
    expect(screen.queryByRole("button", { name: /show more products/i })).toBeNull();
  });

  it("starts from the top again when a filter changes", async () => {
    const many = Array.from({ length: 45 }, (_, i) => group(`Phone ${i}`, [offer(`p${i}`, "priceoye", 1000 + i), offer(`q${i}`, "mega", 2000 + i)]));
    serve(many);
    renderResults("/results?q=phone");
    await screen.findAllByRole("article");
    fireEvent.click(screen.getByRole("button", { name: /show more products/i }));
    expect(screen.getAllByRole("article")).toHaveLength(40);
    fireEvent.click(stores().getByRole("radio", { name: /lowest price/i }));
    expect(screen.getAllByRole("article")).toHaveLength(20);
  });

  it("does not ask the server anything for a missing, unknown or non-browsable category", () => {
    for (const path of ["/results", "/results?category=toaster", "/results?category=accessory", "/results?q="]) {
      const { unmount } = renderResults(path);
      expect(screen.getByText(/no products found/i), path).toBeInTheDocument();
      unmount();
    }
    expect(api.searchListings).not.toHaveBeenCalled();
    expect(api.getCatalog).not.toHaveBeenCalled();
  });

  it("says so when nothing matches the search, and offers a way back", async () => {
    serve([]);
    renderResults("/results?q=zzzz");
    expect(await screen.findByRole("heading", { name: /no products found for "zzzz"/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /home page/i })).toHaveAttribute("href", "/");
  });

  it("shows the server's reason and reference id when the request fails, and no retry when it would not help", async () => {
    vi.mocked(api.searchListings).mockRejectedValueOnce(new ApiError({ status: 429, code: "RATE_LIMITED", message: "Too many searches from this address.", requestId: "r-3" }));
    renderResults("/results?q=iphone");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Too many searches from this address.");
    expect(alert).toHaveTextContent("Reference: r-3");
    expect(within(alert).queryByRole("button", { name: /try again/i })).toBeNull();
  });

  it("retries a failed search when the failure is temporary", async () => {
    vi.mocked(api.searchListings).mockRejectedValueOnce(new ApiError({ status: 0, code: "NETWORK_ERROR" }));
    renderResults("/results?q=iphone");
    fireEvent.click(await screen.findByRole("button", { name: /try again/i }));
    expect(await screen.findAllByRole("article")).toHaveLength(3);
  });

  it("shows a loading state with an honest note about slow first searches", () => {
    vi.mocked(api.searchListings).mockReturnValue(new Promise(() => {}));
    renderResults("/results?q=iphone");
    expect(screen.getByRole("status")).toHaveTextContent(/can take up to a minute/i);
  });
});

// Stored-first search (2026-10-26): the server answers from stored prices and refreshes them from the stores in the background.
describe("Results: prices refreshed in the background", () => {
  const answer = (groups, refreshing) => ({ offers: [], groups, groupCount: groups.length, summary: null, refreshing });
  const newer = group("Samsung Galaxy A17 256GB", [offer("a1", "priceoye", 61000), offer("a2", "mega", 65500)]);

  afterEach(() => vi.useRealTimers());

  it("shows the stored prices at once, says it is checking, then updates the list in place", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.searchListings).mockReset()
      .mockResolvedValueOnce(answer([A17], true))
      .mockResolvedValueOnce(answer([newer], false));
    renderResults("/results?q=a17");

    const card = await screen.findByRole("article");
    expect(card).toHaveTextContent("PKR 64,000");
    expect(screen.getByText(/getting newer prices from the stores/i)).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DELAY_MS));
    await waitFor(() => expect(screen.getByRole("article")).toHaveTextContent("PKR 61,000"));
    expect(api.searchListings).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/getting newer prices/i)).toBeNull();
    expect(screen.queryByText(/getting the latest prices/i)).toBeNull(); // never went back to the loading state
  });

  it("asks again at most three times while the stores are still being checked", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.searchListings).mockReset().mockResolvedValue(answer([A17], true));
    renderResults("/results?q=a17");
    await screen.findByRole("article");
    for (let i = 0; i < 5; i++) await act(() => vi.advanceTimersByTimeAsync(REFRESH_DELAY_MS));
    expect(api.searchListings).toHaveBeenCalledTimes(4); // the first answer and three more
  });

  it("does not ask again when the prices were already fresh", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.searchListings).mockReset().mockResolvedValue(answer([A17], false));
    renderResults("/results?q=a17");
    await screen.findByRole("article");
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DELAY_MS * 2));
    expect(api.searchListings).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/getting newer prices/i)).toBeNull();
  });
});

// Non-PTA phones in the summary (2026-10-26): "iphone 17 pro" showed a non-PTA unit at PKR 374,999 as the lowest price, beside
// PTA-approved ones from PKR 434,999, without saying so.
describe("Results: PTA in the summary", () => {
  const summaryCards = () => screen.findByRole("group", { name: /summary of these results/i });

  it("leads with the cheapest PTA-approved price and names the cheaper non-PTA one beside it", async () => {
    serve([
      group("Apple iPhone 17 Pro 256GB", [offer("q1", "shophive", 439999), offer("q2", "priceoye", 449999)]),
      group("Apple iPhone 17 Pro 256GB NON PTA", [offer("q3", "mega", 374999, { ptaStatus: "non_pta", dealScore: 95 })]),
    ]);
    renderResults("/results?q=iphone%2017%20pro");
    const cards = await summaryCards();
    expect(cards).toHaveTextContent("Lowest pricePKR 439,999PTA approved, at Shophive");
    expect(cards).toHaveTextContent("Non-PTA from PKR 374,999 at Mega.pk");
    // the best deal follows the same rule: the non-PTA unit scored higher, but an approved one exists
    expect(cards).toHaveTextContent("Best dealShophivePTA approved, deal score 70 out of 100");
  });

  it("says a price is non-PTA when no PTA-approved offer is in view", async () => {
    serve([group("Apple iPhone 17 Pro NON PTA", [offer("r1", "mega", 374999, { ptaStatus: "non_pta" }), offer("r2", "techroid", 380000, { ptaStatus: "non_pta" })])]);
    renderResults("/results?q=iphone%2017%20pro");
    const cards = await summaryCards();
    expect(cards).toHaveTextContent("PKR 374,999Non-PTA, at Mega.pk");
    expect(cards).not.toHaveTextContent("Non-PTA from");
  });

  it("says nothing about PTA where no non-PTA phone is in view", async () => {
    serve([A17]);
    renderResults("/results?q=a17");
    const cards = await summaryCards();
    expect(cards).toHaveTextContent("PKR 64,000at PriceOye");
    expect(cards).not.toHaveTextContent(/PTA/);
  });
});
