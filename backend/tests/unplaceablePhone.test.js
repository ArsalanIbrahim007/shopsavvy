// AlfaMall phone listings that name no storage are not stored (2026-11-30): they could not be placed with their version and each
// showed as a product "only at this store" (scraper.service.js unplaceablePhone).
import { describe, expect, it } from "vitest";

import { unplaceablePhone } from "../src/services/scraper.service.js";

const alfamall = (title) => unplaceablePhone({ platform: "alfamall", title });

describe("unplaceablePhone", () => {
  it("skips an AlfaMall phone whose title names no storage", () => {
    expect(alfamall("Apple iPhone 17 Pro Max Official Pta Approved Mercantile Stock With 2Years and Care Official Warranty__On Installment By Microtel Trading")).toBe(true);
    expect(alfamall("Samsung Galaxy S26 Ultra 6.9 inches Display On Installment By Onestopmall")).toBe(true);
  });

  it("skips one listing for several capacities", () => {
    expect(alfamall("iPhone 16 Pro Max 128, 256 , 512 & 1Tb Official Pta Approved With 2Years and Care+")).toBe(true);
  });

  it("keeps a phone that states its storage, however it is written", () => {
    expect(alfamall("Apple iPhone 17 Pro Max 256GB PTA Approved")).toBe(false);
    expect(alfamall("Infinix Note Edge 8/256 | PTA Approved")).toBe(false);
    expect(alfamall("Samsung Galaxy A56 5G Awesome Pink (08-256) PTA Approved | One Year Official Warranty")).toBe(false);
    expect(alfamall("Apple Iphone 17 Pro Max 256 | PTA Approved | With Official Warranty")).toBe(false);
  });

  it("leaves other stores and other products alone", () => {
    expect(unplaceablePhone({ platform: "priceoye", title: "Apple iPhone 17 Pro Max" })).toBe(false);
    expect(alfamall("Samsung Galaxy Fit 3 Black - Pak Mobiles")).toBe(false);
    expect(alfamall("Apple AirPods Pro 3")).toBe(false);
  });
});
