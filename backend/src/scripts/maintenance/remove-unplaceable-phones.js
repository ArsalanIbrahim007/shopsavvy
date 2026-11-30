// remove-unplaceable-phones.js — deletes the AlfaMall phone listings that name no storage (2026-11-30, Arsalan's request after the
// showcase): "Apple iPhone 17 Pro Max Official Pta Approved Mercantile Stock ..." at PKR 499,999 to 1,187,000 with no 256 / 512 / 1TB,
// each shown as a product "only at this store". scraper.service.js unplaceablePhone no longer stores new ones; this removes those
// already stored, with their price histories.
//
//   node src/scripts/maintenance/remove-unplaceable-phones.js           dry run: counts and examples, deletes nothing
//   node src/scripts/maintenance/remove-unplaceable-phones.js --apply   delete them (back up the database first)
import { config } from "dotenv";
config({ quiet: true });
import mongoose from "mongoose";

import Listing from "../../models/listing.model.js";
import PriceHistory from "../../models/priceHistory.model.js";
import { UNPLACEABLE_PHONE_STORES, unplaceablePhone } from "../../services/scraper.service.js";

const apply = process.argv.includes("--apply");
await mongoose.connect(process.env.MONGO_URI);
try {
  const listings = await Listing.find({ platform: { $in: UNPLACEABLE_PHONE_STORES }, productCategory: "smartphone" }, { title: 1, platform: 1, price: 1, sourceUrl: 1 }).lean();
  const doomed = listings.filter(unplaceablePhone);
  console.log(`${listings.length} AlfaMall phone listings; ${doomed.length} name no storage and would be removed; ${listings.length - doomed.length} stay.`);
  for (const l of doomed.slice(0, 25)) console.log(`  ${String(l.price).padStart(9)}  ${l.title.slice(0, 110)}`);
  if (doomed.length > 25) console.log(`  ... and ${doomed.length - 25} more`);
  if (apply && doomed.length) {
    const ids = doomed.map((l) => l._id);
    const histories = await PriceHistory.deleteMany({ $or: [{ listingId: { $in: ids } }, { listing: { $in: ids } }] });
    const removed = await Listing.deleteMany({ _id: { $in: ids } });
    console.log(`Deleted ${removed.deletedCount} listings and ${histories.deletedCount} price histories.`);
  } else if (!apply) {
    console.log("\nDry run: nothing deleted. Add --apply to delete.");
  }
} finally {
  await mongoose.disconnect();
}
