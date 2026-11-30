// productCategory.js

/**
 * Brand names that imply a category on their own. A carousel filters by brand
 * alone, so "hp" or "acer" must resolve without a product word alongside them.
 */
/**
 * Keywords short or common enough to appear as a substring of an unrelated
 * word rather than as the word itself -- "tv" inside a longer token, "oven"
 * inside "TechWoven" (Apple's name for its woven-fabric case material).
 * Matched with a word-boundary regex instead of a plain substring check.
 */
// "rog" too: as a substring it made an "MXG PGC-01 Frog Mechanism Gaming Chair" a laptop.
// "tablet" too: "Edifier Tabletop Wireless Bluetooth Speaker" was filed as a tablet (2026-11-30).
const WORD_BOUNDARY_KEYWORDS = new Set(["tv", "oven", "rog", "hub", "tablet"]);

// Phone makers' bare names: they also sell earbuds, cameras, air purifiers, scooters... ("Redmi Buds 8", "Xiaomi Smart Air Purifier 4
// Lite" and "XIAOMI SOLAR OUTDOOR CAMERA" were filed as phones, 2026-11-08: the brand tied with the product's own word, and the phone
// list came first). A bare brand counts for less than any word that names the product, and still decides when nothing else does
// ("Xiaomi 15T Pro 12GB 512GB").
const BRAND_ONLY_KEYWORDS = new Set(["xiaomi", "redmi", "poco", "oppo", "vivo", "realme", "huawei", "nokia", "motorola", "oneplus"]);

// When a maker's name is a title's only sign of a phone, a phone's model must follow it: a number or code ("Xiaomi 15T Pro", "Vivo
// Y05", "Huawei P40", "Nokia 3210") or a phone line ("Huawei Enjoy Max", "Vivo iQOO Neo"). Xiaomi alone sells hair dryers,
// toothbrushes, power strips, scales and luggage, all filed as phones on its name (2026-11-10). A number that is a wattage, a size or
// a count is not a model ("Xiaomi 20W Power Strip", "Xiaomi 65 inch", "Xiaomi 16-in-1 Ratchet Screwdriver").
// "Vivo - V80 Lite 5G", "Oppo A6-S Pro": a dash may stand between the maker and the model, or inside the model.
const PHONE_MODEL_AFTER_BRAND = new RegExp(
  "\\b(xiaomi|redmi|poco|oppo|vivo|realme|huawei|nokia|motorola|oneplus)\\s*[-|:]?\\s+(mi\\s+|xiaomi\\s+|redmi\\s+|poco\\s+|honor\\s+|moto\\s+)?" +
    "(([a-z]{0,3}\\d{1,4}[a-z]{0,3})(?!\\w|-in-1|-port|\\s*(w|watts?|inch(es)?|in-1|\"|mah|mm|l|ch|pcs|pack)\\b)" +
    "|redmi (go|pro)|pocophone|shark|note|mix|civi|black shark|iqoo|ascend|x ?fold|x ?flip|p ?smart|enjoy|y ?max|nova|mate|pura|max|play|reno|find|nord|ace|narzo|clover|x\\b|edge|moto|razr|smart|honor|pocket|neo)",
  "i",
);

/**
 * Words that name what a product IS, never a phone (each checked against the 6,300 phone titles on 2026-11-10: in none of them).
 * Xiaomi's range among the "phones" found that day.
 */
const NOT_A_PHONE_KINDS = [
  "hair dryer", "dryer", "clipper", "toothbrush", "steam iron", "steamer", "luggage", "carry-on", "scale", "gel pen", "pen pro",
  "lantern", "flashlight", "range extender", "repeater", "power strip", "charging combo", "hypercharge combo", "type a combo", "combo charging",
  "screwdriver", "pressure washer", "induction cooker", "humidifier", "dehumidifier", "grooming kit", "reading light", "light bar",
  "doorbell", "smart plug", "lightstrip", "led bulb", "diffuser", "audio glasses", "gopods", "water dispenser",
  // The cheapest "phones" (audit, 2026-11-12, finding 7): a book about the iPhone (PKR 900), an "iPhone" cigarette lighter, a walkie
  // talkie, screen glass, a phone's display panel, Boya's Lightning adapters, a Galaxy SmartTag. Not "power adapter" (iPhones come
  // "Free Original Apple USB-C 20W Power Adapter") nor "battery" (Daraz phone titles end with it).
  "book", "lighter", "walkie", "privacy glass", "clear glass", "anti ?static", "glas\\.tr", "screen shield", "pathfinder", "uag",
  "boya", "handfree", "pd adapter", "audio adapter", "lightning", "display panel", "smart ?tag",
  // Smartphone audit, 2026-11-27: "Logitech P710e Bluetooth Mobile Speakerphone", "Razer Barracuda X … Mobile Headset", "Huawei 1TB
  // … NVMe SSD", "Enviro 1.5 Ton Galaxy Series AC", "SX6 … Lapel Mic Set For Type-C & iPhone", AlfaMall's "Custom Leather Mobile
  // Sheet – Machine Cut … for All iPhones" were phones on "mobile", "galaxy" or "iphone". In none of the 8,100 phone titles.
  "speakerphone", "headset", "ssd", "nvme", "\\d(\\.\\d)?\\s?ton", "lapel", "mic set", "mobile sheet", "jelly paper", "machine cut",
];

/**
 * Not a laptop, whatever laptop word the title names (finding 7): a child's writing notebook (PKR 361) on "notebook", backpacks and a
 * riser on "laptop", a MacBook shell, an HP battery (VI04), Super Asia's "Aspire" ceiling fans on Acer's "aspire". Each word was
 * checked against the laptop titles: in no laptop's.
 */
const NOT_A_LAPTOP = /\b(back ?pack|learn to write|riser|crystal shield|ikevlar|inverter fan|ceiling fan|super asia|laptop back|vi04)\b/;

/**
 * A tablet's accessory (finding 7: covers, cases, a camera lens protector, a bag, a stand, a musical toy "iPad"). Only when the title
 * states no storage capacity: tablets come "With Free cover" or with a case ("Redmi Pad 2 Wifi 8GB 256GB ( With Free cover)").
 */
// Also styluses ("UGREEN 90915 ... Smart Stylus Pen for Apple iPad", "Galaxy Tab S9 ... S Pen") and a drawing tablet ("XP-Pen Deco
// Fun S Graphic Tablet").
const TABLET_ACCESSORY = /\b(cover|case|camera lens|protector|bag|stand|riser|charger|musical|hard shell|keyboard|stylus|s pen|graphic tablet)\b/;
// A tablet sold with one is a tablet: "Samsung Galaxy Tab S10 Ultra (X920) Wifi With Keyboard" (PKR 285,999), "Xiaomi Pad 8 With Keyboard".
// Not "With Pen Slot": that is a cover ("IPAD 11 Pro 2024 With Pen Slot Back Cover").
const SOLD_WITH = /\bwith (free )?(magnetic |smart )?(keyboard|cover|case|s pen|pen(?! slot))\b/;
const STATES_CAPACITY = /\d\s*(gb|tb)\b/;

/**
 * "... for iPhone 17 Pro", "... for Galaxy S25": a product made for a phone, never the phone. Like
 * "for laptop" below, the phrasing marks an accessory. Without it a "Torras Ostand Q3 VegSkin for
 * iPhone 17 Pro Max" scored as a smartphone on "iphone" alone, and a PKR 8,990 UNIQ bundle "for iPhone
 * 17 Pro" was shown as the lowest price of the iPhone 17 Pro (found 2026-10-26; 27 listings).
 */
const FOR_A_PHONE = [
    "for iphone", "for apple iphone", "for samsung", "for galaxy", "for xiaomi", "for redmi", "for poco",
    "for oppo", "for vivo", "for realme", "for infinix", "for tecno", "for pixel", "for google pixel",
    "for oneplus", "for huawei", "for honor", "for nokia", "for motorola", "for nothing phone",
    "for mobile", "for smartphone", "for phone",
];
// The same for tablets: "Apple Magic Keyboard for iPad Pro", "Targus Triad for Samsung Galaxy Tab 3" were filed as tablets.
const FOR_A_TABLET = ["for ipad", "for tablet", "for galaxy tab"];
// And for TVs: "Speedx Air Mouse MX3 for Android and Smart TV" (PKR 1,499) was the "lowest price" of a search for TVs, and a
// soundbar "for TV" was a TV (found 2026-11-07). Phrases, not the word "for": 76 TV titles say "only for Karachi".
const FOR_A_TV = ["for smart tv", "for android tv", "for android and smart tv", "for tv", "for led tv", "for television"];
// Boxes and sticks that make a TV smart: neither TVs nor phones ("Xiaomi TV Box S" would score as a phone on "xiaomi").
const TV_DEVICES = ["tv box", "mi box", "tv stick", "streaming media player"];
// A product that names a laptop but is kept out of laptops by an exclusion below ("G-Mart Laptop Back Skin Protector", "Easy
// Shop Foldable Wooden Laptop Table") is an accessory too, rather than "other".
const NAMES_A_LAPTOP = ["laptop", "macbook", "notebook", "chromebook"];
// Things made to hold, steady or power a device, named with the device: "Multi-Angle Smartphone Car Mount" (phone 3 points, "mount" 2)
// was a phone, "Universal Car Back Seat Tablet Holder" a tablet, "3V Lithium Button Cell Battery For Camera (CR2025)" a camera
// (found 2026-11-09 among one AlfaMall seller's 182 accessories; 11 were filed as devices). Excluded from the device categories, as
// the laptop category already excludes "cell battery" and "microphone".
const FOR_A_DEVICE = [
    "holder", "mount", "stabilizer", "stabiliser", "gimbal", "handle rig", "video rig", "selfie stick", "tripod",
    "microphone", "mic for", "button cell", "cell battery", "battery for", "lithium battery",
];

// Not a phone, whatever phone maker or phone word the title names (2026-11-10: the phones' brand filter listed Audionic, Dell, HP,
// Ronin and Zero, and Xiaomi's kettles, vacuums, fans and projectors were phones on "xiaomi" alone). Each word was checked against the
// 6,300 phone titles: none is in a real phone's. Not "powerbank": AlfaMall's phones come "With Free XP05 Powerbank" (handled below).
const NOT_A_PHONE = new RegExp(
  [
    "vacuum", "kettle", "projector", "heater", "lamp", "router", "soundbar", "speaker", "printer", "printing", "workstation",
    "connector", "otg", "type[- ]?c to", "power bank", "norton", "antivirus", "breakout box", "magsafe battery", "wallet",
    "watch", "(4[0-9]|3[89])\\s?mm", "galaxy active", "enco", "pad", "mediapad", "matepad", "brushbar", "brush", "drill",
    "straightener", "trimmer", "shaver", "filter", "tower fan", "circulation fan", "mini fan", "desk fan", "sennheiser",
    "(xiaomi|mi) smart (?!phone)",
    ...NOT_A_PHONE_KINDS,
  ].map((word) => `\\b${word}\\b`).join("|"),
  "i",
);
const isNotAPhone = (text) =>
  NOT_A_PHONE.test(text) ||
  (/\bpower ?bank\b/.test(text) && !/\bfree\b[^|]{0,24}power ?bank/.test(text)) || // a power bank, not one given with a phone
  // A power adapter, not one given with a phone ("Apple iPhone USB-C 20W Power Adapter", PKR 6,694; but "APPLE IPHONE 17 PRO MAX (Free
  // Original Apple USB-C 20W Power Adapter)"), and a replacement battery ("MyEshop IPhone 11 Pro Max Battery": a title ending in
  // "battery" with no capacity; Daraz's phone titles end with "5000 mAh Battery" and state their storage). 2026-11-12.
  (/\bpower adapter\b/.test(text) && !/\bfree\b[^|)]{0,40}power adapter/.test(text)) ||
  (/\bbattery\s*$/.test(text) && !/\d\s*(gb|tb)\b/.test(text));

const BRAND_CATEGORY = {
  iphone: "smartphone", apple: "smartphone", samsung: "smartphone",
  xiaomi: "smartphone", redmi: "smartphone", oppo: "smartphone",
  vivo: "smartphone", realme: "smartphone", infinix: "smartphone",
  tecno: "smartphone", nokia: "smartphone", motorola: "smartphone",
  hp: "laptop", dell: "laptop", lenovo: "laptop", acer: "laptop",
  asus: "laptop", msi: "laptop", macbook: "laptop", thinkpad: "laptop",
};
const CATEGORIES = {
    smartphone: {
        keywords: [
            "smartphone",
            "mobile phone",
            "mobile",
            "iphone",
            "galaxy s",
            "galaxy z",
            "galaxy z fold",
            "galaxy z flip",
            "galaxy fold",
            "galaxy flip",
            "galaxy note",
            "galaxy a",
            "galaxy m",
            "pixel",
            "oneplus",
            "xiaomi",
            "redmi",
            "poco",
            "oppo",
            "vivo",
            "realme",
            "huawei",
            "nokia",
            "motorola",
            "rog phone", // Asus: no other smartphone word ("Asus ROG Phone 5")
            // Phone lines whose titles have no phone word: "Infinix Hot 50" was filed as "other" (2026-11-07). The lines, not the
            // brands: Infinix and itel also sell speakers, trimmers, air fryers and power stations, and "tecno" is in "TECNOGAS".
            "infinix hot",
            "infinix note",
            "infinix zero",
            "infinix gt",
            "tecno spark",
            "tecno camon",
            "tecno pova",
            "tecno phantom",
            "honor magic",
            "honor x",
            // "Samsung A17 8/256" and "Infinix Smart 20 4/64" (no "Galaxy", no phone word) were "other" (2026-11-08). A digit after
            // the "a", so "Samsung AC" and "Samsung A/C" never match.
            ...[0, 1, 2, 3, 4, 5, 7].map((n) => `samsung a${n}`),
            "infinix smart",
            "nothing phone", // "Nothing Phone 3a Lite 5G | 8/256 GB" was "other" (2026-11-08)
            "cmf phone",
            // "Samsung S23 Ultra 12GB RAM" (no "Galaxy") was "other". Not "samsung s2": Samsung's monitors are S24C310, S27D...
            ...[21, 22, 23, 24, 25, 26].flatMap((n) => [`s${n} ultra`, `s${n} plus`, `s${n} fe`, `s${n}+`]),
            "s25 edge",
        ],
        exclude: [
            "case",
            "cover",
            "charger",
            "cable",
            "protector",
            "tempered glass",
            "screen protector",
            "back cover",
            "battery (bl", // "Infinix Note 12 Battery (BL-44FX)": a replacement battery, not the phone
            "benks", // a phone-case brand: "Benks iPhone 16 Pro Max Montage Kevlar Limited Edition" was shown as a phone (2026-11-30)
            "purifier", // "Infinix Smart Air Purifier": a phone line's name on an appliance (2026-11-08)
            ...FOR_A_DEVICE,
            ...FOR_A_PHONE,
            ...TV_DEVICES,
        ],
    },

    laptop: {
        keywords: [
            "laptop",
            "notebook",
            "macbook",
            "thinkpad",
            "mobile workstation", // "Dell Precision 15 5520 Mobile Workstation" was a phone on "mobile" (2026-11-10)
            "ideapad",
            "thinkbook",
            "latitude",
            "inspiron",
            "xps",
            "vostro",
            "pavilion",
            "elitebook",
            "probook",
            "envy",
            "vivobook",
            "zenbook",
            "rog",
            "tuf gaming",
            "aspire",
            "nitro",
            "inbook", // Infinix's laptops
            "gtbook", // Infinix's gaming laptops: "Infinix GTBOOK ... Core i9 13900H" was a phone on the brand (audit, 2026-11-24)
        ],
        exclude: [
            "bag",
            "backpack",
            "backpack",
            "bacpack",
            "notebooks &",
            "sleeve",
            "case",
            "cover",
            "charger",
            "stand",
            "cooling pad",
            "cooling fan",
            "laptop cooler",
            "laptop battery",
            "laptop cell",
            "cell laptop",
            "keyboard",
            "mouse",
            // Component listings name the component and then the platform,
            // for example "DDR5 16GB Ram For Laptop". Genuine laptop titles
            // state RAM and SSD as specifications, so only the "for laptop"
            // and "laptop <component>" phrasings are excluded here.
            "for laptop",
            "laptop ram",
            "laptop memory",
            "laptop ssd",
            "laptop screen",
            "laptop lcd",
            "laptop adapter",
            "laptop charger",
            "laptop stand",
            "laptop skin",
            "laptop sticker",
            "power adapter",
            "adapter for",
            "charger for",
            "for macbook",
            "for notebook",
            "gan charger",
            "wall charger",
            "so-dimm",
            "sodimm",
            "docking station",
            "hard drive",
            "power supply",
            "tablets holder",
            "notebooks &",
            "laptop desk",
            "ac adapter",
            "tablet holder",
            // Parts and add-ons that name a laptop model ("Dell Latitude DJ1J0 For Battery Connection Cable", PKR 990, was the
            // "dell latitude" search's lowest price; found 2026-10-26). Not a bare "battery": real laptop titles say "Long
            // Battery Life".
            "cell battery",
            "original battery",
            "battery for",
            "cable",
            "protector",
            "laptop table",
            "security alarm",
            "mic for",
            "microphone",
            "multimedia speaker",
            "sound card",
            "book light",
            "webcam",
            // "tuf gaming" and "rog" are laptop keywords, and Asus sells PC parts under the same names.
            "motherboard",
            "cpu cooler",
            "argb fan",
            // More of them that name no part above (31 listings filed as laptops, found 2026-10-26). None of these phrases is in
            // any laptop's title in the database. A headset or monitor then goes to its own category, a ROG Phone to smartphones.
            "rog phone",
            "headset",
            "headphone",
            "monitor",
            "gaming chair",
            "oc edition", // graphics cards ("Asus TUF Gaming Radeon RX9060 XT 16GB GDDR6 OC Edition")
            "graphics card",
            "graphic card",
            "card holder",
            "enclosure",
            "thermal paste",
            "strix scope", // keyboards
            "nvlink",
            "casing",
            "best laptops under",
        ],
    },

    tv: {
        keywords: [
            "smart tv",
            "android tv",
            "google tv",
            "qled",
            "oled tv",
            "mini led",
            "led tv",
            "television",
            // Bare "tv" is matched on its own word (see the special-cased
            // check below), not as a substring. Real listings often
            // separate "Smart" and "TV" with other words ("Smart & 4K
            // Crystal UHD TV"), so the compound phrases above miss them.
            // Without this, those titles fall through to "other", or worse,
            // get claimed by a brand keyword from another category (a
            // Xiaomi TV loses to "xiaomi" in the smartphone list).
            "tv",
        ],
        exclude: [
            "wall mount",
            "tv mount",
            "tv stand",
            "remote",
            "remote control",
            "screen protector",
            "air mouse", // "MX3 Smart TV Voice Air Mouse": a pointer for a TV
            ...FOR_A_TV,
            // Things that plug into a TV, filed as TVs and among the cheapest "TVs" (2026-11-07): "itel TV Plus Mini Soundbar",
            // "Xiaomi Mi Box S", "Amazon Fire TV Stick 4K Max", "Logitech K400 Plus Wireless Touch TV Keyboard", "Nintendo
            // Switch HDMI Tv Dock", "Y3 Lite Game Stick ... Connect TV", "Mini LED Bluetooth Speaker".
            "soundbar",
            "speaker",
            ...TV_DEVICES,
            "tv keyboard",
            "tv dock",
            "game stick",
        ],
    },

    tablet: {
        keywords: [
            "tablet",
            "ipad",
            "galaxy tab",
            "xiaomi pad",
            "redmi pad",
            "lenovo tab",
            // Tablets that were phones on their maker's name (2026-11-10): "Oppo Pad 3", "Vivo Pad", "Xiaomi Poco Pad", "Huawei MediaPad".
            "oppo pad", "vivo pad", "poco pad", "oneplus pad", "honor pad", "realme pad", "mediapad", "matepad",
        ],
        exclude: [
            "tablet case",
            "tablet cover",
            "tablet stand",
            "tablet keyboard",
            "screen protector",
            ...FOR_A_DEVICE,
            // An LCD writing or drawing pad is not a tablet computer ("8.5 inch Gracile Font LCD Tablet Drawing", PKR 879).
            "lcd tablet",
            "writing tablet",
            "drawing",
            "breakout box", // "RODE SC6 Smartphones And Tablets Breakout Box"
            // "Headset for iPhone/iPod/iPad", "Hub For iPhone IPAD": made for the device, not the device.
            ...FOR_A_PHONE,
            ...FOR_A_TABLET,
            // "UGREEN USB C to DisplayPort 1.4 Cable ... MacBook, iPad": a cable that lists the iPad among what it fits.
            "cable",
        ],
    },

    smartwatch: {
        keywords: [
            "watch",
            "smartwatch",
            "smart watch",
            "apple watch",
            "galaxy watch",
            "pixel watch",
            "xiaomi watch",
            "watch fit",
            "band",
            "galaxy active", // "Samsung Galaxy Active 2 Aluminum (44mm)"
            "huawei gt", // "Huawei GT6 Pro 46mm Titanium": no "watch" in the title (2026-11-10)
            "fitness tracker",
        ],
        exclude: [
            "watch strap",
            "watch band",
            "watch case",
            "watch charger",
            "screen protector",
            ...FOR_A_DEVICE,
            // Exercise bands are not fitness bands ("Chest Expander Silicone Bands 5 Tubes", "Resistance Exercise Bands Sets").
            "resistance band",
            "resistance exercise",
            "exercise band",
            "chest expander",
        ],
    },

    gaming_console: {
        keywords: [
            "playstation",
            "ps5",
            "ps4",
            "xbox",
            "xbox series",
            "nintendo switch",
            "switch oled",
            "steam deck",
        ],

        exclude: [
            "controller",
            "gamepad",
            "case",
            "cover",
            "skin",
            "charging dock",
        ],
    },

    monitor: {
        // Not "display": hair clippers, chargers and cables "with Digital Display", and laptops listing their display, were all
        // read as monitors (2026-10-22, before monitors became a category of their own on the site).
        keywords: [
            "monitor",
            "gaming monitor",
            "computer monitor",
            "led monitor",
            "lcd monitor",
        ],
        exclude: [
            "monitor stand",
            "monitor arm",
            "monitor mount",
            "screen protector",
            "baby monitor",
            "blood pressure",
            "bp monitor",
            "heart rate",
            "glucose",
            "tyre pressure",
            "tire pressure",
        ],
    },

    headphones: {
        keywords: [
            "headphone",
            "headphones",
            "earphone",
            "earphones",
            "earbuds",
            "earbud",
            "airpods",
            "air buds",
            "airbud",
            "airbuds",
            "buds",
            "galaxy buds",
            "tws",
            "headset",
            "oppo enco", // "Oppo Enco Air", "OPPO Enco Free 2"
        ],
        exclude: [
            "headphone case",
            "earphone case",
            "earbuds case",
            "replacement ear pads",
            "audio adapter", // "Boya Lightning to 3.5mm Headphone Jack Audio Adapter" (2026-11-12)
            "ear pads",
        ],
    },

    camera: {
        keywords: [
            "camera",
            "dslr",
            "mirrorless",
            "digital camera",
            "action camera",
            "gopro",
        ],
        exclude: [
            "camera bag",
            "camera case",
            "camera strap",
            "camera tripod",
            "camera battery",
            "camera charger",
            "camera lens",
            // Not a bare "microphone": "USB Web Camera with Microphone" is a camera. A microphone made for a camera is not.
            ...FOR_A_DEVICE.filter((word) => word !== "microphone"),
            "on-camera",
            "shotgun microphone",
            "lavalier",
            "videomic",
            "camera microphone",
            // A phone's title lists its cameras with its battery and memory ("Vivo V70 RAM 12GB ROM 256 GB Camera 50mp Battery
            // 6500 Mah"): those are phones, not cameras (2026-11-08).
            "mah",
            "gb ram",
            "ram 1",
            "ram 4",
            "ram 6",
            "ram 8",
            "main camera",
            "front camera",
            "back camera",
            "rear camera",
        ],
    },

    printer: {
        keywords: [
            "printer",
            "laser printer",
            "inkjet printer",
            "multifunction printer",
            "all in one printer",
        ],
        exclude: [
            "printer ink",
            "ink cartridge",
            "toner",
            "printer cable",
        ],
    },

    // Air conditioners, refrigerators and washing machines are categories of their own (2026-10-22, Arsalan's go-ahead): they
    // are compared on tonnage, volume and drum weight (productAttributes.service.js), not lumped in with ovens and vacuums.
    air_conditioner: {
        keywords: [
            "air conditioner",
            "split ac",
            "inverter ac",
            "window ac",
            "portable ac",
            "floor standing ac",
            "dc inverter",
            "ton inverter",
            "ton split",
            "0.75 ton",
            "1 ton",
            "1.0 ton",
            "1.5 ton",
            "2 ton",
            "2.0 ton", // "Enviro 2.0 Ton Galaxy Series AC" (2026-11-27)
            "2.5 ton",
            "4 ton",
        ],
        // Accessories named after the appliance. Not plain "stand": "floor standing" and "free-standing" are the appliance itself.
        exclude: [
            "stabilizer",
            "stabiliser",
            "cover",
            "remote",
            "bracket",
            "ac stand",
            "copper pipe",
            "gas refill",
        ],
    },

    refrigerator: {
        keywords: [
            "refrigerator",
            "fridge",
            "deep freezer",
            "chest freezer",
            "upright freezer",
            "freezer",
        ],
        exclude: [
            "fridge magnet",
            "cover",
            "fridge stand",
            "refrigerator stand",
            "fridge mat",
            "water filter",
            "gasket",
            // "Adjustable Basket Rack For Fridge" (PKR 825).
            "basket",
            "rack",
            "organizer",
            "organiser",
        ],
    },

    washing_machine: {
        keywords: [
            "washing machine",
            "washer dryer",
            "washer & dryer",
            "front load",
            "top load",
            "twin tub",
            "automatic washer",
            // a spinner (spin dryer) is laundry, and was "other": Super Asia's SD-550 in 10 listings, out of every washing-machine
            // page and rule (2026-11-26)
            "spin dryer",
            "spin power", // "Spin Power Full Spinner 10KG" ("spinner" alone is also a fidget spinner)
            "dryer machine",
        ],
        exclude: [
            "cover",
            "washing machine stand",
            "inlet",
            "hose",
            "pressure washer",
            "car washer",
            "dish",
            "bag", // "Top Load Laptop Bag"
            "backpack",
        ],
    },

    appliance: {
        keywords: [
            "microwave",
            "air cooler",
            "air fryer",
            // Matched on its own word below, not as a substring -- "oven"
            // is also the last four letters of "TechWoven", Apple's name
            // for its woven-fabric case material, which was being
            // classified as an appliance for exactly that reason.
            "oven",
            "dishwasher",
            "vacuum cleaner",
            "robot vacuum", "wet dry vacuum", // Xiaomi's, that were phones (2026-11-10)
            // "Xiaomi Multifunctional Rice Cooker 4L" scored as a phone on "xiaomi" (2026-11-07).
            "rice cooker",
            "pressure cooker",
            "air purifier", // "Xiaomi Smart Air Purifier 4 Lite" was a phone (2026-11-08)
        ],
        exclude: [
            // an air conditioner with an air-purifying filter is an air conditioner ("Haier AC 2 ton ... With Air Purifier")
            "1 ton",
            "1.5 ton",
            "2 ton",
            "2.0 ton",
            "2.5 ton",
            "purifier ac",
            "filter",
            "cover",
            "replacement",
            "spare part",
        ],
    },

    accessory: {
        keywords: [
            "mobile sheet", // phone skins: "Custom Leather Mobile Sheet – Machine Cut … for All iPhones" (2026-11-27)
            "jelly paper",
            "lapel mic",
            "bag",
            "backpack",
            "sleeve",
            "case",
            "cover",
            "charger",
            "cable",
            "adapter",
            "power bank",
            "powerbank",
            "screen protector",
            "screen guard",
            "tempered glass",
            "keyboard",
            "mouse",
            "mouse pad",
            "cooling pad",
            "cooling fan",
            "laptop cooler",
            "hub", // a whole word; sellers named "... Hub" are removed first (SELLER_NAMES)
            "dock",
            "stand",
            "holder",
            "mount",
            "stylus",
            "tripod",
            "gimbal",
            "selfie stick",
            "remote",
            "controller",
            "gamepad",
        ],
    },
};

/**
 * Detect the category of a product.
 *
 * @param {string} title
 * @returns {{category: string, confidence: number}}
 */
// Sellers' names that some marketplace titles end with, and that read as a product word: "... | Fast Delivery | Electronix Hub" put 40
// phones among the accessories on "hub" once brand names counted for less (2026-11-08). Removed before scoring.
const SELLER_NAMES = ["electronix hub", "urban hub"];

// Before the scores (audit 2026-11-18): the device a thing is FOR outscored what it is. "UNIQ Valencia Case for Apple Watch Series 10"
// was the third product for "Apple Watch Series 10", "UNIQ Glase Lock Case with Magnetic Lid for AirPods Pro" the third for "AirPods
// Pro 2", "Spigen Galaxy Watch 5 Pro Glass Protector" a watch, "PEL Water Dispenser … Without Refrigerator" the first product for
// "refrigerator". "Apple Watch Series 10 42mm with Sport Band" names its band, not what it is for, and stays a watch.
const MADE_FOR = /\b(case|cases|cover|covers|protector|protectors|skin|skins|pouch|sleeve|strap|straps|band|bands|holder|stand|mount|charger|cable|adapter|tray)\s+(for|compatible with)\b/;
const ACCESSORY_THING = /\b(glass|screen|lens|camera) protector\b|\block case\b|\bmagnetic lid\b|\bstorage tray\b|\bfridge (organizer|mat|cover)\b/;
const NOT_A_FRIDGE = /\bwater dispenser\b/;
// Makers of accessories only (cases, protectors, straps): "Spigen Apple AirPods Pro Case Rugged Armor", "ESR AirPods Pro 3 Pulse
// FlickLock Magnetic Case", "UAG AirPods Pro 2" were headphones on the live site (review, 2026-11-18).
const ACCESSORY_MAKER = /^(spigen|esr|uniq|uag|ringke|otterbox|nillkin|torras|pitaka|zagg|mous)\b/;
// Further on in the title, with the thing it makes: "AirPods 4 Spigen Case", "WIWU Mecha Airpods Pro 3 Case" were headphones, the
// case second among the products for "airpods 4" (audit A-06, 2026-11-26). WiWU also makes earbuds, so only with "case" or "cover".
const MAKER_CASE = /\b(spigen|esr|uniq|uag|ringke|otterbox|nillkin|torras|pitaka|zagg|mous|wiwu|baseus|joyroom)\b.*\b(case|cover)\b/;
// A title that ends with what it is: "… Case", "… Cover", a colour after it allowed. Not the case a device comes in ("with Wireless
// Charging Case", a watch's "Aluminum Case") nor one given free.
const ENDS_IN_CASE = /\b(case|cover)\s*(?:[-–|,(]\s*[a-z ]{0,20}\)?)?$/;
// (a watch's case size, "46mm … Case", and stores' spellings: "Apple Watch Series 11 46mm Aliminium Case")
const PART_OF_DEVICE = /\b(charging|magsafe|al[iu]min[iu]*u?m|titanium|steel|stainless steel|ceramic|carbon|resin|gold)\s+case\b|\bwith\b[^|]*\bcase\b|\b\d{2}\s?mm\b[^|]*\bcase\b/;
// A described case is the accessory; Apple's "with MagSafe Charging Case" is part of the AirPods.
const DESCRIBED_CASE = /\b(rugged|armou?r|leather|silicone|magnetic|protective|clear|hard|soft|shockproof|flicklock|flip)\b[^|]*\bcase\b|\bcase\b[^|]*\b(rugged|armou?r)\b/;
// "AirPods" used for any earbuds: "A9 Pro Airpods", "Lunar Airpods Pro Wireless Earbuds", "Shoppingway Airpods Pro With Display" at
// Rs 1,649-2,999 set the "lowest price" of a search for AirPods Pro 2. Apple's are named Apple, or "AirPods Pro 3" with nothing else.
// A known maker's own earbuds that say "Airpods" ("Login True wireless Airpods", "WiWU Airbuds Pro 2") stay headphones.
const EARBUD_MAKER = /^(login|wiwu|audionic|ronin|zero|faster|anker|soundcore|baseus|joyroom|lenovo|xiaomi|redmi|qcy|haylou|realme|oneplus|samsung|jbl|sony|huawei|oppo|vivo|infinix|tecno|itel|awei|remax|mi)\b/;
const GENERIC_AIRPODS = (text) => /\bairpods?\b/.test(text) && !/\bapple\b/.test(text) && !EARBUD_MAKER.test(text)
    && /\b(wireless|bluetooth|tws|anc|enc|earbuds|earphones?|with display|touch screen|a9)\b/.test(text);
// Replicas sold under the real product's name ("Apple AirPods Pro 2 Anc Hengxuan Wireless…" at Rs 3,300, 17 AlfaMall listings, the
// first product for "AirPods Pro 2"; "Airpods Pro 2 With Slicon Pouch TWS Wireless Earbuds"): not the brand's product, so not in its
// category; "other" keeps them findable by their own words but out of device results and best deals.
// A title naming two phone models joined by "and", "&" or "+" is not one product: AlfaMall's "Apple iPhone 18 Pro max 256 and 17 Pro
// 256 GB Special Delivery (AW)" sat among the iPhone 18 Pro Max 256GB offers (without a picture), DigiMall's "iPhone 13 Pro & 13 Pro
// Max PTA Approved (Like New)" (2026-11-29; 4 of 11,722 phone, tablet and watch titles). Filed as "other", like a replica: findable
// by its words, out of device results and deals.
const TWO_MODELS = /\b\d{1,2}\s*(?:pro\s*max|pro|plus|max|mini|air|ultra|e)?\b[^&+|]{0,30}?\s(?:and|&|\+)\s+(?:apple\s+)?(?:iphone|galaxy|pixel)?\s*\d{1,2}\s*(?:pro\s*max|pro|plus|max|mini|air|ultra|fe|e)\b/i;
const REPLICA = /\b(hengxuan|master copy|first copy|1st copy|high copy|copy master|replica|clone)\b|\bairpods?\b.*\btws\b|\btws\b.*\bairpods?\b/;

// A free gift is not the product: "HP EliteBook 840 G3 Laptop … (Like New) Free Airpods & Bag" was filed as headphones and shown
// for "AirPods Pro 2" (review, 2026-11-18). "Free …" up to the next bracket, bar or comma is left out before scoring.
// Only a free gift item: "Free Standing Refrigerator", "Soundpeats Free Dot Earbuds" and "Free Delivery Dawlance 9193 Refrigerator"
// keep their words.
const FREE_GIFT = /\b(?:with\s+)?free\s+(?:gift\s+)?(?:air ?buds|airpods?|earbuds|ear ?phones?|handsfree|headphones?|(?:laptop\s+)?bag|backpack|cover|case|charger|cable|mouse|stand|pipe|power ?bank|smart ?watch|surprise gift|gifts?)\b[^|(),]*/g;

function detectCategory(title) {
    const text = SELLER_NAMES.reduce((t, name) => t.split(name).join(" "), title.toLowerCase()).replace(FREE_GIFT, " ").trim();
    // A store's test listing is no product ("Testing COD - Dawlance - Smart LED TV Canvas Series 55 Inch" at PKR 300,000, AlfaMall,
    // in a TV product; Fable's final check, 2026-11-12).
    if (/^(test|testing|dummy)\b/.test(text)) return { category: "other", confidence: 0 };
    if (REPLICA.test(text) || GENERIC_AIRPODS(text) || TWO_MODELS.test(text)) return { category: "other", confidence: 0 };
    if (MADE_FOR.test(text) || ACCESSORY_THING.test(text) || ACCESSORY_MAKER.test(text) || MAKER_CASE.test(text)
        || (ENDS_IN_CASE.test(text) && !PART_OF_DEVICE.test(text))
        || (DESCRIBED_CASE.test(text) && !/\bcharging case\b/.test(text))) return { category: "accessory", confidence: 1 };
    // "Samsung 635L SBS Refrigerator with Water Dispenser" is a fridge that has one; "PEL Water Dispenser (Without Ref)" is not a fridge.
    if (NOT_A_FRIDGE.test(text) && !/\b(with|and|plus|\+) water dispenser\b/.test(text)) return { category: "appliance", confidence: 1 };

    let bestCategory = "other";
    let bestScore = 0;

    for (const [category, config] of Object.entries(CATEGORIES)) {
        let score = 0;
        let brandCounted = false; // "Xiaomi Redmi Watch 5": two brand names are still one brand

        // Excluded terms strongly indicate that this is
        // an accessory rather than the main product.
        const excluded = (config.exclude || []).some((keyword) =>
            text.includes(keyword)
        );

        if (excluded && category !== "accessory") {
            continue;
        }
        if (category === "smartphone" && isNotAPhone(text)) continue;
        if (category === "laptop" && NOT_A_LAPTOP.test(text)) continue;
        if (category === "tablet" && TABLET_ACCESSORY.test(text) && !STATES_CAPACITY.test(text) && !SOLD_WITH.test(text)) continue;

        for (const keyword of config.keywords) {
            // Some keywords are short/common enough to turn up as a
            // substring of an unrelated word ("tv" inside a longer token,
            // "oven" inside "TechWoven"), so they're matched on their own
            // word instead. Longer, more specific phrases are safe to
            // substring-match as before.
            const matched = WORD_BOUNDARY_KEYWORDS.has(keyword)
                ? new RegExp(`\\b${keyword}\\b`).test(text)
                : text.includes(keyword);

            if (matched) {
                // Exact product/category identifiers are strong signals.
                if (
                    keyword === "iphone" ||
                    keyword === "ipad" ||
                    keyword === "ps5" ||
                    keyword === "ps4" ||
                    keyword === "xbox" ||
                    keyword === "macbook" ||
                    keyword === "galaxy s" ||
                    keyword === "galaxy a" ||
                    keyword === "galaxy buds" ||
                    keyword === "thinkpad" ||
                    keyword === "latitude" ||
                    keyword === "inspiron" ||
                    keyword === "gtbook" || // a laptop line only, though its maker sells phones (2026-11-24)
                    keyword === "qled" ||
                    keyword === "oled" ||
                    keyword === "tv"
                ) {
                    score += 6;
                } else if (BRAND_ONLY_KEYWORDS.has(keyword)) {
                    if (!brandCounted) score += 1.5;
                    brandCounted = true;
                } else if (keyword.length >= 8) {
                    score += 3;
                } else {
                    score += 2;
                }
            }
        }

        // Only the maker's name said "phone" (1.5 points, nothing else matched): a phone's model must follow it.
        if (category === "smartphone" && brandCounted && score === 1.5 && !PHONE_MODEL_AFTER_BRAND.test(text)) score = 0;

        if (score > bestScore) {
            bestScore = score;
            bestCategory = category;
        }
    }

    // A product made for a phone or tablet that names nothing else we know ("Torras Ostand Q3 VegSkin for iPhone 17 Pro Max",
    // "Smart Folio for iPad Pro") is an accessory. Only as a fallback: one that names its kind ("Headset for iPhone") keeps it.
    if (bestScore === 0 && [...FOR_A_PHONE, ...FOR_A_TABLET, ...FOR_A_TV, ...NAMES_A_LAPTOP].some((phrase) => text.includes(phrase))) {
        return { category: "accessory", confidence: 1 / 3 };
    }

    const confidence =
        bestScore === 0 ? 0 : Math.min(bestScore / 6, 1);

    return {
        category: bestCategory,
        confidence,
    };
}

/**
 * Brands that sell across several of the categories above (a phone maker
 * that also sells TVs, tablets or watches). Their name is still a useful
 * classification keyword on an actual product title -- a bare "Xiaomi 14T
 * Pro" listing has nothing else to identify it by -- but forcing a single
 * category when the brand name is searched ALONE is wrong: it would hide
 * every Huawei tablet or Xiaomi TV behind a smartphone-only filter. A bare
 * search for one of these should behave like "apple" or "samsung" already
 * do (returns everything the brand makes, unfiltered by category).
 */
const MULTI_CATEGORY_BRANDS = new Set(["xiaomi", "huawei", "samsung", "apple", "lg", "sony", "google"]);

/**
 * Detect the category of a search query.
 */
function detectQueryCategory(query) {
    // A carousel filters by brand alone, so "hp" or "acer" must resolve
    // without a product word alongside them.
    const trimmed = String(query).trim().toLowerCase();

    if (MULTI_CATEGORY_BRANDS.has(trimmed)) {
        return { category: "other", confidence: 0 };
    }

    if (BRAND_CATEGORY[trimmed]) {
        return { category: BRAND_CATEGORY[trimmed], confidence: 1 };
    }
    return detectCategory(query);
}


// const testProducts = [
//     // Laptops
//     "Dell Latitude 5420 Laptop",
//     "HP EliteBook 840 G8",
//     "Lenovo ThinkPad E14",
//     "ASUS VivoBook 15",
//     "MacBook Air M3",

//     // Laptop accessories
//     "HP Laptop Backpack",
//     "Dell Laptop Bag",
//     "Laptop Sleeve 15.6",
//     "Universal Laptop Charger",
//     "Laptop Cooling Pad",

//     // Phones
//     "Samsung Galaxy S25 Ultra",
//     "Samsung Galaxy A56",
//     "iPhone 15 Pro Max",
//     "Google Pixel 9",
//     "Xiaomi Redmi Note 14",

//     // Phone accessories
//     "Samsung S25 Case",
//     "Samsung Galaxy Charger",
//     "iPhone 15 Screen Protector",
//     "USB-C Charging Cable",

//     // TVs
//     "Samsung 55 Inch QLED Smart TV",
//     "LG 65 Inch OLED TV",
//     "TCL 55 Inch Google TV",

//     // TV accessories
//     "Samsung TV Wall Mount",
//     "Universal TV Remote",
//     "TV Stand",

//     // Audio
//     "Samsung Galaxy Buds 3",
//     "Sony WH-1000XM5 Headphones",
//     "AirPods Pro 2",
//     "JBL Wireless Earbuds",

//     // Consoles
//     "PS5 Slim 1TB",
//     "Xbox Series X",
//     "Nintendo Switch OLED",

//     // Console accessories
//     "PS5 DualSense Controller",
//     "PS5 Controller Charging Dock",
// ];

// for (const product of testProducts) {
//     console.log(`${product} =>`, detectCategory(product));
// }

export {
    detectCategory,
    detectQueryCategory,
};