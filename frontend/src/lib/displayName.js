// displayName.js — the product name as the site shows it: the product, not the seller's sales text (2026-11-30, Arsalan).
//
// Stores, AlfaMall above all, put their offer in the title: "Redmi Note 15 8Gb 128GB Official Pta Approved 1Year Official Warranty
// At 0% Markup On Upto 6 Months Installments By Microtel Trading". A phone or tablet is shown as its model, RAM / storage, PTA or
// non-PTA and network ("Redmi Note 15 · 8GB + 128GB · PTA Approved"); anything else loses the sales text after the product.
// Only for showing: search, matching and grouping still read the store's own title (the server's normalizeTitle for those).

const PHONE_CATEGORIES = new Set(["smartphone", "tablet"]);
const COLOURS = "awesome|black|white|silver|gold|blue|green|red|pink|purple|grey|gray|graphite|midnight|starlight|lavender|titanium|cream|beige|bronze|orange|yellow|teal|mint|navy";

// Where the product's name ends: the first memory size, bracket, bar, dash, PTA word, SIM wording, colour or sales word.
const NAME_ENDS = new RegExp([
  String.raw`\(`, String.raw`\|`, String.raw`\s[-–]\s`, String.raw`\s[-–](?=\s*[A-Za-z])`,
  String.raw`\b\d{1,4}\s*(?:gb|tb)\b`, String.raw`\b\d{1,2}\s*[/+]\s*\d{2,4}\b`,
  String.raw`\b(?:non[\s-]?pta|pta\b)`, String.raw`\bofficial\b`, String.raw`\bwith\b`, String.raw`\bat\s+0%`, String.raw`\bon\s+(?:easy\s+)?(?:monthly\s+)?install`,
  String.raw`\bby\s+\w`, String.raw`\bstorage\b`, String.raw`\b(?:dual|single)\s+(?:e[\s-]?)?sim\b`, String.raw`\bmercantile\b`, String.raw`\bwarranty\b`,
  String.raw`\bispk\b`, String.raw`\b\d+\s*years?\b`, `\\b(?:${COLOURS})\\b`,
].join("|"), "i");

// The sales text cut from any other product's name.
const SALES_TEXT = /\s*(?:\|.*|\s[-–]\s*\d+\s*(?:Months?|Years?)\s+(?:Official\s+)?Warranty.*|\b\d+\s*Months?\s+(?:Official\s+)?Warranty.*|\b100%\s+Original\b.*|\bOriginal\s+(?:Box|Sealed)\s+Pack.*|\bBrand\s+New\s+With\s+FREE\b.*|\bStock[_ ]On\s+Install.*|\s[-–]\s*\(?ISPK.*|\(?\bISPK-?\d+.*|\bAt\s+0%.*|\bOn\s+(?:Easy\s+)?(?:Monthly\s+)?Install.*|\bBy\s+(?:Tech House|Microtel|Future Cell|Optus|ALI'?s|3AZ|Urban Hub|OneStop|Onestopmall|Electro Ease|Pak Mobiles|Cube Online|AllTech|Zimh)\b.*|\bWith\s+\d+\s*Years?\s+(?:Official\s+)?Warranty.*|\b\d+\s*Years?\s+(?:Official\s+)?Warranty.*)$/i;

function memoryOf(title) {
  const sizes = [...String(title).matchAll(/(\d{1,4})\s*(gb|tb)\b(\s*ram)?/gi)].map((m) => ({ gb: Number(m[1]) * (/tb/i.test(m[2]) ? 1024 : 1), ram: Boolean(m[3]) }));
  if (sizes.length === 0) {
    const short = String(title).match(/\b(\d{1,2})\s*[/+-]\s*(\d{2,4})\b(?!\s*(?:mm|mah|hz))/i);
    if (short && Number(short[1]) <= 24 && Number(short[2]) >= 32) return { ram: Number(short[1]), storage: Number(short[2]) };
    return { ram: null, storage: null };
  }
  const storage = Math.max(0, ...sizes.filter((s) => !s.ram && s.gb >= 32).map((s) => s.gb)) || null;
  const ramSize = sizes.find((s) => s.ram && s.gb <= 24) ?? sizes.find((s) => s.gb <= 24 && s.gb !== storage);
  return { ram: ramSize ? ramSize.gb : null, storage };
}

const size = (gb) => (gb >= 1024 ? `${gb / 1024}TB` : `${gb}GB`);

/** "IPHONE 17 PRO MAX" -> "iPhone 17 Pro Max"; a name already in mixed case is kept as written. */
function tidyCase(text) {
  if (text !== text.toUpperCase() || !/[A-Z]{3}/.test(text)) return text;
  return text.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bIphone\b/g, "iPhone").replace(/\bIpad\b/g, "iPad");
}

/**
 * The name to show for a product.
 * @param {string} name      the store's title, or the product's name from the server
 * @param {string} [category] the product's category ("smartphone", "laptop", ...): phones and tablets get the model / memory / PTA form
 */
export function displayName(name, category) {
  let title = String(name ?? "").replace(/\s+/g, " ").trim();
  // Bars between every part ("Apple | iPad Pro | 11inch | M5 Chip | 256GB | WiFi | Black", AlfaMall): not the start of sales text but
  // separators, when the part before the first bar is one word. They became "Apple · 256GB" (2026-11-30).
  const first = title.split("|")[0].trim();
  if (title.includes("|") && first.split(" ").length < 2) title = title.replace(/\s*\|\s*/g, " ");
  if (!title) return title;
  if (!PHONE_CATEGORIES.has(category)) {
    const cut = title.replace(SALES_TEXT, "").replace(/[\s,;:|–-]+$/, "").trim();
    return cut.length >= 6 ? cut : title;
  }
  const end = title.search(NAME_ENDS);
  const model = tidyCase((end > 0 ? title.slice(0, end) : title).replace(/[\s,;:|–-]+$/, "").trim());
  if (model.length < 3 || !/[a-z]/i.test(model)) return title;
  const { ram, storage } = memoryOf(title);
  // RAM and storage joined with "+" ("8GB + 256GB"), not a slash (2026-11-30, Arsalan: the slash looked bad).
  const memory = ram && storage ? `${size(ram)} + ${size(storage)}` : storage ? size(storage) : ram ? `${size(ram)} RAM` : "";
  const pta = /\bnon[\s-]?pta\b/i.test(title) ? "Non-PTA" : /\bpta\b/i.test(title) ? "PTA Approved" : "";
  const network = /\b5g\b/i.test(title) && !/\b5g\b/i.test(model) ? "5G" : "";
  // Never hide that a phone is not new: "Samsung Galaxy A17 256GB (Used)".
  const condition = /\brefurbished|\brenewed\b/i.test(title) ? "Refurbished" : /\bopen[\s-]?box\b/i.test(title) ? "Open Box"
    : /\blike\s+(?:a\s+)?new\b/i.test(title) ? "Like New" : /\b(?:used|pre-?owned)\b/i.test(title) ? "Used" : "";
  return [model, memory, pta, network, condition].filter(Boolean).join(" · ");
}
