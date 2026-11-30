// phoneIdentity.service.js — which phone a listing is, read from its title as a key: maker, model, 5G or not, RAM, storage, and
// whether it says non-PTA (2026-11-27). AlfaMall's sellers write one phone a dozen ways ("Samsung A17 5G 8GB 256GB At 0% Markup On
// Upto 6 Months Installments with 1 Year Warranty & PTA Approved By AllTech", "Samsung Galaxy A17 5G | (8GB RAM 256GB) | PTA Approved
// | Official Warranty With Free SURPRISE GIFT", "Samsung Galaxy A17 8GB 256GB 5G Samsung Official Store"), and their store wording
// outweighed the phone's name for the matcher: the A17 5G 8GB 256GB was four products. Two titles with the same key name one phone.
//
// The model is the words before its number (the series: "Hot", "Spark", "Galaxy Z Fold", "Phone"), the number or code ("50", "A17",
// "15C", "X6c"), and the version words right after it ("Pro", "Max", "Plus", "Ultra", "FE", "Lite"); a colour or anything else after
// the number ends it ("Infinix Hot 50 Saga Green" is the Hot 50). "5G" anywhere marks the 5G version (the 4G one seldom says "4G").

import { withoutStoreWording } from "./similarityModel.service.js";
import { extractStorage, extractPtaStatus } from "./normalizeTitle.service.js";
import { extractBrand, extractRamGb } from "./productAttributes.service.js";
import { memoize } from "./memoize.js";

// The maker's own names, left out of the model: "Samsung Galaxy A17" and "Samsung A17" are one phone, as are "Xiaomi Redmi 15C" and
// "Redmi 15C". Not "Redmi", "Poco", "iPhone" or "Pixel": those are the line.
const MAKER_WORDS = new Set([
  "samsung", "galaxy", "apple", "xiaomi", "mi", "oppo", "vivo", "infinix", "tecno", "realme", "honor", "huawei", "nokia", "motorola",
  "google", "oneplus", "nothing", "itel", "sparx", "zte", "lenovo", "sony", "asus", "dcode", "vgotel", "qmobile", "cmf",
]);
const VERSION_WORDS = new Set([
  "pro", "max", "plus", "ultra", "mini", "lite", "fe", "neo", "prime", "edge", "air", "play", "power", "turbo", "xl", "s", "x", "e",
  "go", "slim", "flip", "fold", "classic", "zoom", "curve", "speed", "free", "hd", "i", "c",
]);
// Words that end the model before any number ("Samsung Galaxy 8GB …" names no model).
const NOT_MODEL = /^(\d+(gb|tb|mah|mp|hz|w)|gb|tb|ram|rom|storage|memory|pta|approved|non|official|warranty|with|dual|sim|single|esim|by|on|at|in|for|and|price|pakistan|new|brand|original|box|pack|sealed|mobile|smartphone|cellphone|5g|4g|lte|nfc|version|global|international|edition|black|white|blue|green|gold|silver|grey|gray|purple|red|pink|sky|midnight|starlight|titanium|natural|desert|deep|cosmic|mist|sage|lavender|teal|cloud|ocean|light|dark|space|jet|graphite|phantom|cream|mint|coral|violet|orange|yellow|olive|cyan|lime)$/;
const SERIES_WORD = /^[a-z]+$/; // one letter too: "Galaxy Z Fold 7"

// "8/256", "4/64", "8+256GB": the storage, when extractStorage does not read it.
function storageShorthand(text) {
  const m = String(text).match(/(?<![\d.])\d{1,2}\s*(?:gb)?\s*[+/-]\s*(\d{2,4})\s*(?:gb)?(?![\d.])/i);
  const n = m ? Number(m[1]) : null;
  return n !== null && n >= 16 && n <= 2048 ? n : null;
}

// A storage size written without "GB": "Apple Iphone 17 Pro Max 256 | PTA Approved", "VIVO Y500 (8GB | 256)" (2026-11-27). One of
// the sizes phones are sold in, standing alone (not "256GB", "5000mAh", "6/128", "1/2").
function bareStorage(text) {
  // Blocked when a unit follows ("256GB", "256 nits", "5000mAh"), or a digit/slash/plus/decimal, but allowed before a word of store
  // wording ("256 Official PTA Approved", AlfaMall, 2026-11-30: it had shown "only at this store", apart from the 256GB group).
  const m = String(text).match(/(?<![\d./+-])\b(64|128|256|512)\b(?!\s*(?:(?:gb|tb|mah|mp|mega|hz|nits?|bit|mm|cm|inch|px|w|wh|kg|watt)\b|\d|\/|\+|-\s*\d|\.\d))/i);
  return m ? Number(m[1]) : null;
}

// "8+256", "8/256", "8-256GB", "(256GB - 8GB RAM)", "8GB RAM": the RAM, when extractRamGb does not read it.
function ramOf(text) {
  // RAM and "extended" RAM (part of the storage): "(3+5GB External RAM)", "3+5=8GB" is a 3GB phone (Realme Note 60x, 2026-11-27)
  const virtual = String(text).match(/(?<![\d.])(\d{1,2})\s*(?:gb)?\s*\+\s*(\d{1,2})\s*(?:gb)?\s*(?:=\s*\d{1,2}\s*gb|gb\s*(?:external|extended|virtual|expandable))/i);
  if (virtual && Number(virtual[2]) < 32) return Number(virtual[1]);
  const stated = extractRamGb(text);
  if (stated !== null) return stated;
  // (the second number a storage, 32 and up: "OnePlus 13 - 12GB" is not 13GB RAM)
  const short = text.match(/(?<![\d.])(\d{1,2})\s*(?:gb)?\s*[+/-]\s*(?:3[2-9]|[4-9]\d|\d{3,4})\s*(?:gb|tb)?(?![\d.])/i) ?? text.match(/\b(\d{2,4})\s*(?:gb|tb)\s*[-/,|]\s*(\d{1,2})\s*gb\s*(?:ram)?\b/i);
  if (!short) return null;
  const n = Number(short[2] ?? short[1]);
  return n >= 1 && n <= 24 ? n : null;
}

function phoneIdentityUncached(title = "") {
  const raw = String(title);
  // Huawei sold Honor phones under its own name: "Huawei Honor 9X" is the Honor 9X.
  const brand = /\bhonor\b/i.test(raw) ? "honor" : extractBrand(raw);
  if (!brand) return null;
  // A bracket without digits is a colour or the box's contents, and may come before the version: "Apple iPhone 13 (Sierra Blue) PRO
  // 128 GB" is the 13 Pro, and was read as the 13 (2026-11-27).
  const text = withoutStoreWording(raw).replace(/\([^()\d]*\)/g, " ").replace(/\b(pro|max|ultra|note)\s*\+/gi, "$1 plus")
    // a model code with a "+" is the Plus: "Galaxy S26+" (was read as the S26, 2026-11-27); not "8+256" or "12GB+ 256GB"
    .replace(/\b([a-z]+\d+[a-z]?)\+/gi, (m, code) => (/^\d|gb$|tb$/i.test(code) ? m : `${code} plus`)).toLowerCase();
  const words = text.match(/[a-z0-9]+/g) ?? [];
  const model = [];
  let numbered = false;
  for (const word of words) {
    if (MAKER_WORDS.has(word) || word === brand) { if (model.length) break; continue; }
    if (NOT_MODEL.test(word)) break;
    const isNumberish = /\d/.test(word);
    if (!numbered) {
      if (isNumberish) { model.push(word); numbered = true; continue; }
      if (SERIES_WORD.test(word)) { model.push(word); if (model.length > 4) return null; continue; }
      break;
    }
    // after the number: version words only
    if (VERSION_WORDS.has(word)) { model.push(word); continue; }
    break;
  }
  if (model.length === 0) return null;
  // The model spelt one way: spaces left out ("Z Fold7" / "Z Fold 7", "Y05 E" / "Y05e", "Hot50" / "Hot 50"); Apple's "iPhone 17 Air"
  // is the iPhone Air, and Samsung's "Galaxy Fold 5" / "Flip 5" the Z Fold 5 / Z Flip 5.
  let name = model.join("");
  if (brand === "apple") name = name.replace(/^iphone\d+air/, "iphoneair");
  if (brand === "samsung") name = name.replace(/^(fold|flip)/, "z$1");
  // A size under 32GB read as the storage is the RAM ("VIVO Y500 (8GB | 256)": its storage is the bare 256)
  const read = extractStorage(raw);
  const small = read !== null && read < 32 ? read : null;
  const twoStorages = /\b(32|64|128|256|512)\s*\/\s*(64|128|256|512|1024)\s*gb\b/i.test(raw);
  return {
    brand,
    model: name,
    network: /\b5g\b/i.test(raw) ? "5g" : "",
    ram: brand === "apple" ? null : ramOf(raw) ?? small,
    storage: twoStorages ? null : (small === null ? read : null) ?? storageShorthand(raw) ?? bareStorage(raw),
    nonPta: extractPtaStatus(raw) === "non_pta",
  };
}
export const phoneIdentity = memoize(phoneIdentityUncached);

/** The key two listings of one phone share, or null when the title does not say its maker, model, RAM and storage. */
export function phoneKey(title) {
  const id = phoneIdentity(title);
  // Apple never states an iPhone's RAM: its storage is enough. Other makers sell one model with several RAMs at one storage.
  if (!id || id.storage === null || (id.ram === null && id.brand !== "apple")) return null;
  return `${id.brand}|${id.model}|${id.ram ?? ""}|${id.storage}|${id.nonPta ? "nonpta" : ""}`;
}

/**
 * "5g" when a title says it, else "". Not part of the key: many phones are sold in one version, which some stores call "5G" and
 * others do not (Vivo V70 FE, Galaxy A27 5G), while a few come as a 4G and a 5G phone at different prices (Galaxy A17 8GB 256GB:
 * PKR 80,000 and 97,000). Listings that differ only in it are one phone when priced alike (productGrouping mergeSamePhones).
 */
export const phoneNetwork = (title) => phoneIdentity(title)?.network ?? "";

/**
 * Maker, model and RAM, for a title that states no storage ("Samsung A17 5G 8GB RAM", DigiMall's way): the phone is known when only
 * one storage of that model and RAM is sold (productGrouping placeStoragelessPhones). Apple's need no RAM. Null otherwise.
 */
export function phonePartialKey(title) {
  const id = phoneIdentity(title);
  if (!id || id.storage !== null || (id.ram === null && id.brand !== "apple")) return null;
  return `${id.brand}|${id.model}|${id.ram ?? ""}`;
}

/**
 * A MacBook as one product: line (Air, Pro), screen size (13.6" is a 13, 15.3" a 15), chip (M1-M5, Pro, Max), RAM and storage
 * (2026-11-27). Apple gives every colour its own part number (the 13" M5 16GB 512GB is MDHH4 Sky Blue, MDHA4 Starlight, MDHE4
 * Midnight, MDH74 Silver), and the grouping kept each code a product, with the titles that name none in another: the 13" M5 16GB
 * 512GB was about fifteen products. Colours are one product (its colour picker chooses). The size is read from the title, else from
 * an M5 part number (MDH… 13", MDV… 15"). Null when any part is missing.
 */
function macbookKeyUncached(title = "") {
  const text = String(title).toLowerCase();
  if (!/\bmacbook\b/.test(text)) return null;
  const line = /\bmacbook\s*pro\b/.test(text) ? "pro" : /\bmacbook\s*air\b|\bair\b/.test(text) ? "air" : null;
  const sizeText = text.match(/\b(1[3-6])(?:\.\d)?\s*(?:"|″|''|”|-?\s*inch(?:es)?\b|inch)/)?.[1]
    ?? text.match(/\bmacbook\s+(?:air|pro)\s+(1[3-6])\b/)?.[1]
    ?? text.match(/\b(?:air|pro)\s+(1[3-6])(?:\.\d)?\b/)?.[1];
  const sizeCode = /\bmdh[a-z0-9]{2}\b/.test(text) ? "13" : /\bmdv[a-z0-9]{2}\b/.test(text) ? "15" : null;
  const size = sizeText ?? sizeCode;
  const chip = text.match(/\bm([1-5])(?:\s*(pro|max))?\b/);
  // memory: "16GB/512GB", "16GB – 512GB", "16GB RAM 512GB SSD", "16/512", "(16GB-512GB SSD)", "1TB"
  // (Paklap writes "16-GB RAM 512-GB SSD"; AlfaMall's sellers "M5 CHIP-16/1TB")
  const sizes = [...text.matchAll(/(\d{1,4})[\s-]*(gb|tb)\b/g)].map((m) => Number(m[1]) * (m[2] === "tb" ? 1024 : 1));
  const short = text.match(/\b(8|16|18|24|32|36|48|64)\s*\/\s*(256|512|1024|2048|1\s*tb|2\s*tb)\b/);
  const shortStorage = short ? (/tb/.test(short[2]) ? Number(short[2].match(/\d/)[0]) * 1024 : Number(short[2])) : null;
  const ram = short ? Number(short[1]) : sizes.filter((n) => n <= 64).sort((a, b) => a - b)[0] ?? null;
  const storage = short ? shortStorage : sizes.filter((n) => n >= 128).sort((a, b) => b - a)[0] ?? null;
  if (!line || !size || !chip || !ram || !storage) return null;
  return `apple|macbook ${line}|${size}|m${chip[1]}${chip[2] ?? ""}|${ram}|${storage}`;
}
export const macbookKey = memoize(macbookKeyUncached);

/**
 * Maker and model, for a title that states neither RAM nor storage ("Samsung A17 by EasyPay", "Samsung Galaxy A17 6.7 Inches Display
 * On Installment By OneStop"): its version is then told by its price alone (productGrouping placeStoragelessPhones). Null otherwise,
 * and for iPhones (several storages at overlapping prices).
 */
export function phoneModelOnlyKey(title) {
  const id = phoneIdentity(title);
  if (!id || id.storage !== null || id.ram !== null || id.brand === "apple") return null;
  return `${id.brand}|${id.model}`;
}

/**
 * A laptop other than a MacBook as one product (2026-11-28): maker, line and model ("latitude 5400", "elitebook 840 g8", "thinkpad
 * e14 g7", "thinkbook 16 g8"), processor (tier and generation: "Core i5 8th Gen" and "i5-8350U" are both i5-g8; Core Ultra 7 255H
 * is ultra7-s2; Ryzen 5 7533HS ryzen5-g7), RAM and storage. AlfaMall's sellers list one used laptop many times, each ending in a code
 * ("… by Tech House502", "… Tech House504"), and the matcher read the codes as models: 21 "Dell Latitude 3490 Core i5 8th Gen 8GB
 * 256GB" pages were 20 products. Null when any part is missing.
 */
function laptopIdentityUncached(title = "") {
  const t = ` ${String(title).toLowerCase().replace(/[|,()–—[\]{}"”″]/g, " ").replace(/(\d)\s*-\s*(gb|tb)\b/g, "$1$2").replace(/\s+/g, " ")} `;
  if (/\bmacbook\b/.test(t)) return null; // macbookKey
  const maker = t.match(/\b(dell|hp|lenovo|asus|acer|msi|microsoft|samsung|huawei|infinix|toshiba|fujitsu|gigabyte|razer|xiaomi|honor|tecno)\b/)?.[1]
    ?? (/\b(latitude|inspiron|vostro|xps|precision|alienware)\b/.test(t) ? "dell"
      : /\b(elitebook|probook|zbook|pavilion|envy|spectre|victus|omen)\b/.test(t) ? "hp"
        : /\b(thinkpad|ideapad|thinkbook|legion|yoga|loq)\b/.test(t) ? "lenovo" : null);
  if (!maker) return null;
  const gen = (s) => (s ? ` g${s}` : "");
  let model = null;
  let m;
  if ((m = t.match(/\b(latitude|inspiron|vostro|precision|xps)\s+(?:1[2-7]\s+)?(e?\d{4})\b/))) model = `${m[1]} ${m[2]}`;
  else if ((m = t.match(/\b(elitebook|probook|zbook)\s+(?:x360\s+)?(\d{3,4}[a-z]?)\s*(?:g(\d{1,2}))?\b/))) model = `${m[1]} ${m[2]}${gen(m[3])}`;
  else if ((m = t.match(/\bthinkpad\s+(x1\s+(?:carbon|yoga)|[telpxw]\d{2,3}[a-z]?s?)\b(?:\s+(?:gen|g)\s*(\d{1,2}))?/))) model = `thinkpad ${m[1]}${gen(m[2])}`;
  else if ((m = t.match(/\bthinkbook\s+(1[3-6])\b(?:\s+(?:gen\s*|g)(\d{1,2})\b)?/))) model = `thinkbook ${m[1]}${gen(m[2])}`;
  // ("IdeaPad Slim 3 15IRH10": the 15 is its screen)
  else if ((m = t.match(/\bideapad\s+(slim\s+|flex\s+|gaming\s+)?([1-7])i?\b(?:\s+(1[3-6])(?:[a-z]{2,4}\d{0,2})?\b)?/))) model = `ideapad ${m[1] ?? ""}${m[2]}${m[3] ? ` ${m[3]}` : ""}`;
  else if ((m = t.match(/\blegion\s+(pro\s+|slim\s+)?([5-7])i?\b(?:\s+(?:gen|g)\s*(\d{1,2}))?/))) model = `legion ${m[1] ?? ""}${m[2]}${gen(m[3])}`;
  else if ((m = t.match(/\bloq\s+(1[56])\b/))) model = `loq ${m[1]}`;
  else if ((m = t.match(/\byoga\s+(slim\s+|pro\s+)?(\d{1,2})i?\b/))) model = `yoga ${m[1] ?? ""}${m[2]}`;
  else if ((m = t.match(/\b(vivobook|zenbook|expertbook|tuf\s+gaming|rog\s+(?:strix|zephyrus|flow))\b[^0-9|]{0,24}?\b([a-z]{1,2}\d{3,4}[a-z]{0,3})\b/))) model = `${m[1]} ${m[2]}`;
  else if ((m = t.match(/\b(aspire|nitro|swift|predator|travelmate|extensa)\s+(?:lite\s+|go\s+)?([a-z]{0,3}\d{1,3}(?:-\d{2})?)\b/))) model = `${m[1]} ${m[2]}`;
  else if ((m = t.match(/\b(surface\s+(?:laptop|pro)(?:\s+go)?)\s+(\d{1,2})\b/))) model = `${m[1]} ${m[2]}`;
  if (!model) return null;
  model = model.replace(/\s+/g, " ").trim();

  // processor: tier and generation, from the exact chip when it is given
  let cpu = null;
  let chip = null;
  if ((m = t.match(/\b(?:core\s*)?(i[3579])\s*-?\s*(\d{4,5})([a-z]{0,2})\b/))) {
    chip = `${m[1]}-${m[2]}${m[3]}`;
    cpu = `${m[1]}-g${m[2].length === 5 ? m[2].slice(0, 2) : m[2][0]}`;
  } else if ((m = t.match(/\bcore\s*ultra\s*([3579])\s*-?\s*(\d)(\d{2}[a-z]?)\b/))) {
    chip = `ultra${m[1]}-${m[2]}${m[3]}`;
    cpu = `ultra${m[1]}-s${m[2]}`;
  } else if ((m = t.match(/\bryzen\s*([3579])\s*(?:pro\s*)?(\d)(\d{3}[a-z]{0,2})\b/))) {
    chip = `ryzen${m[1]}-${m[2]}${m[3]}`;
    cpu = `ryzen${m[1]}-g${m[2]}`;
  } else {
    const tier = t.match(/\b(?:core\s*-?\s*)?i\s?([3579])\b|\bci([3579])\b|\bcore\s*-?\s*([3579])\b(?!\s*(?:gb|tb|core))/);
    const generation = t.match(/\b(\d{1,2})(?:st|nd|rd|th)\s*gen/);
    if (tier && generation && !/\bultra\b/.test(t)) cpu = `i${tier[1] ?? tier[2] ?? tier[3]}-g${generation[1]}`;
  }

  // memory: "8GB RAM 256GB SSD", "8/256", "(8GB-512GB)", "8-GB 256-GB SSD", "250GB" HDD sizes as 256
  const short = t.match(/\b(4|8|12|16|24|32|64)\s*\/\s*(128|256|512|1024|1\s*tb|2\s*tb)\b/);
  const ramStated = t.match(/\b(\d{1,2})\s*gb\s*(?:ddr\d\w*\s*)?(?:ram|memory)\b|\bram\s*(\d{1,2})\s*gb\b/);
  const sizes = [...t.matchAll(/\b(\d{1,4})\s*(gb|tb)\b/g)].map((x) => Number(x[1]) * (x[2] === "tb" ? 1024 : 1));
  const ram = ramStated ? Number(ramStated[1] ?? ramStated[2]) : short ? Number(short[1]) : sizes.find((n) => n >= 2 && n <= 64) ?? null;
  let storage = short ? (/tb/.test(short[2]) ? Number(short[2].match(/\d/)[0]) * 1024 : Number(short[2]))
    : sizes.filter((n) => n >= 120 && n !== ram).sort((a, b) => b - a)[0] ?? null;
  storage = { 250: 256, 500: 512, 1000: 1024, 2000: 2048 }[storage] ?? storage;
  return { maker, model, cpu, chip, ram, storage };
}
export const laptopIdentity = memoize(laptopIdentityUncached);

/** maker|model|processor|ram|storage, or null when the title does not say all of them. */
export function laptopKey(title) {
  const id = laptopIdentity(title);
  if (!id || !id.cpu || !id.ram || !id.storage) return null;
  return `${id.maker}|${id.model}|${id.cpu}|${id.ram}|${id.storage}`;
}

/** The key without its PTA wording: maker, model, RAM, storage. A product splits only on these (PTA has its own rules). */
export const phoneModelKey = (title) => phoneKey(title)?.replace(/\|(nonpta)?$/, "") ?? null;
