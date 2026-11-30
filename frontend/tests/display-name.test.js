import { describe, expect, it } from "vitest";

import { displayName } from "../src/lib/displayName.js";

describe("displayName: the product, not the seller's sales text (2026-11-30)", () => {
  it("shows a phone as model · RAM / storage · PTA · network", () => {
    expect(displayName("Redmi Note 15 8Gb 128GB Official Pta Approved 1Year Official Warranty At 0% Markup On Upto 6 Months Installments By Microtel Trading", "smartphone"))
      .toBe("Redmi Note 15 · 8GB + 128GB · PTA Approved");
    expect(displayName("Samsung Galaxy A17 8GB RAM 256GB Storage PTA Approved 5G", "smartphone")).toBe("Samsung Galaxy A17 · 8GB + 256GB · PTA Approved · 5G");
    expect(displayName("Xiaomi Redmi Note 13 Pro | (256GB - 8GB RAM) | PTA Approved | Official Warranty With Free SURPRISE GIFT | Electro Ease", "smartphone"))
      .toBe("Xiaomi Redmi Note 13 Pro · 8GB + 256GB · PTA Approved");
    expect(displayName("Apple iPhone 18 Pro Max 256GB Dual E Sim NON PTA", "smartphone")).toBe("Apple iPhone 18 Pro Max · 256GB · Non-PTA");
  });

  it("reads memory however it is written, and drops colours, seller codes and brackets", () => {
    expect(displayName("Redmi Note 14 Pro(8GB- 256GB)", "smartphone")).toBe("Redmi Note 14 Pro · 8GB + 256GB");
    expect(displayName("Infinix Note Edge 8/256 | PTA Approved", "smartphone")).toBe("Infinix Note Edge · 8GB + 256GB · PTA Approved");
    expect(displayName("Samsung Galaxy A56 5G Awesome Pink (08-256) PTA Approved | One Year Official Warranty", "smartphone")).toBe("Samsung Galaxy A56 5G · 8GB + 256GB · PTA Approved");
    expect(displayName("Samsung Galaxy A17 256GB 8GB RAM - ISPK-0542", "smartphone")).toBe("Samsung Galaxy A17 · 8GB + 256GB");
    expect(displayName("iPhone 17 Black 256GB", "smartphone")).toBe("iPhone 17 · 256GB");
    expect(displayName("APPLE IPHONE 17 PRO MAX (Free Original Apple USB-C 20W Power Adapter) | PTA Approved", "smartphone")).toBe("Apple iPhone 17 Pro Max · PTA Approved");
  });

  it("reads bars between every part as separators, not as the start of sales text (2026-11-30: 'Apple · 256GB')", () => {
    expect(displayName("Apple | iPad Pro | 11inch | M5 Chip | 256GB | WiFi | Black", "tablet")).toBe("Apple iPad Pro 11inch M5 Chip · 256GB");
    expect(displayName("Apple | iPad Air 7 | 11inch | M3 Chip | 128GB | WiFi | Grey", "tablet")).toBe("Apple iPad Air 7 11inch M3 Chip · 128GB");
  });

  it("keeps a clean name as it is", () => {
    expect(displayName("Redmi Note 9", "smartphone")).toBe("Redmi Note 9");
    expect(displayName("Samsung 55 Inch Crystal UHD 4K Smart TV", "tv")).toBe("Samsung 55 Inch Crystal UHD 4K Smart TV");
    expect(displayName("", "smartphone")).toBe("");
  });

  it("only cuts the sales text from other products (a laptop's 16GB RAM 512GB is not a phone's memory)", () => {
    expect(displayName("Dell Latitude 7400 14 Core I5 8th Gen 8GB RAM 256GB M2 SSD Laptop - 3 Months Warranty - ISPK-0622", "laptop"))
      .toBe("Dell Latitude 7400 14 Core I5 8th Gen 8GB RAM 256GB M2 SSD Laptop");
    expect(displayName("Ronin Earbuds R-7140 Mashion Pro 100% Original Box Pack Stock_On Installment By Tech House90016", "headphones")).toBe("Ronin Earbuds R-7140 Mashion Pro");
    expect(displayName("Haier 1.5 Ton Inverter AC HSU-18HFCM | 1 Year Warranty", "air_conditioner")).toBe("Haier 1.5 Ton Inverter AC HSU-18HFCM");
  });
});
