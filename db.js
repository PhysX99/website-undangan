/**
 * Database & Storage layer for Atelier Undangan
 * Uses IndexedDB as primary storage (supports large base64 mockup images)
 * with graceful fallback to localStorage if IndexedDB is unavailable.
 */

const DB_NAME = "AtelierUndanganDB";
const DB_VERSION = 1;
const STORE_CATALOGS = "catalogs";
const STORE_META = "meta";
const LS_FALLBACK_KEY = "atelier_undangan_fallback_v1";

/**
 * Generates crisp offline SVG mockup data URIs for sample catalog items.
 */
function makeInvitationMockupSvg({
  bgTop,
  bgBottom,
  cardBg,
  accent,
  title,
  names,
  subtitle,
  code,
  style = "classic"
}) {
  const esc = (str) =>
    String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const ornament =
    style === "digital"
      ? `<rect x="285" y="42" width="230" height="516" rx="30" fill="#1F1B18" stroke="${accent}" stroke-width="4"/>
         <rect x="298" y="58" width="204" height="484" rx="22" fill="${cardBg}"/>
         <rect x="368" y="68" width="64" height="8" rx="4" fill="#D6CFC7"/>
         <circle cx="400" cy="185" r="46" fill="none" stroke="${accent}" stroke-width="2"/>
         <text x="400" y="193" text-anchor="middle" font-family="Georgia, serif" font-size="22" fill="${accent}">A &amp; R</text>
         <text x="400" y="270" text-anchor="middle" font-family="sans-serif" font-size="11" letter-spacing="3" fill="#6E655F">${esc(subtitle)}</text>
         <text x="400" y="315" text-anchor="middle" font-family="Georgia, serif" font-size="26" font-weight="bold" fill="#1F1B18">${esc(names)}</text>
         <line x1="340" y1="342" x2="460" y2="342" stroke="${accent}" stroke-width="1.5"/>
         <text x="400" y="374" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#6E655F">Sabtu, 24 Oktober 2026</text>
         <rect x="336" y="415" width="128" height="34" rx="17" fill="${accent}"/>
         <text x="400" y="437" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="bold" fill="#FFFFFF">Buka Undangan</text>`
      : `<!-- Back envelope / secondary card -->
         <g transform="translate(220, 70) rotate(-6)">
           <rect x="0" y="0" width="320" height="440" rx="10" fill="${accent}" opacity="0.22"/>
         </g>
         <g transform="translate(248, 78) rotate(-3)">
           <rect x="0" y="0" width="320" height="440" rx="10" fill="#FFFFFF" stroke="${accent}" stroke-width="1.5"/>
         </g>
         <!-- Main invitation card -->
         <g transform="translate(230, 62)">
           <rect x="0" y="0" width="340" height="476" rx="12" fill="${cardBg}" stroke="${accent}" stroke-width="2"/>
           <rect x="14" y="14" width="312" height="448" rx="6" fill="none" stroke="${accent}" stroke-width="1" opacity="0.7"/>
           <circle cx="170" cy="94" r="34" fill="none" stroke="${accent}" stroke-width="1.5"/>
           <path d="M148 94 Q170 68 192 94 Q170 120 148 94 Z" fill="${accent}" opacity="0.18"/>
           <text x="170" y="100" text-anchor="middle" font-family="Georgia, serif" font-size="19" font-weight="bold" fill="${accent}">♥</text>
           <text x="170" y="165" text-anchor="middle" font-family="sans-serif" font-size="11" letter-spacing="3.5" fill="#6E655F">${esc(subtitle)}</text>
           <text x="170" y="228" text-anchor="middle" font-family="Georgia, serif" font-size="31" font-weight="bold" fill="#1F1B18">${esc(names)}</text>
           <line x1="95" y1="254" x2="245" y2="254" stroke="${accent}" stroke-width="1.5"/>
           <text x="170" y="294" text-anchor="middle" font-family="Georgia, serif" font-size="15" font-style="italic" fill="#4A433E">${esc(title)}</text>
           <text x="170" y="348" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#6E655F">Sabtu, 24 Oktober 2026 • 09.00 WIB</text>
           <text x="170" y="370" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#8C827A">Gedung Graha Kirana, Jakarta</text>
           <rect x="115" y="408" width="110" height="24" rx="12" fill="${accent}" opacity="0.14"/>
           <text x="170" y="424" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="bold" letter-spacing="1.5" fill="${accent}">${esc(code)}</text>
         </g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgTop}"/>
        <stop offset="100%" stop-color="${bgBottom}"/>
      </linearGradient>
    </defs>
    <rect width="800" height="600" fill="url(#bg)"/>
    <circle cx="110" cy="110" r="95" fill="${accent}" opacity="0.08"/>
    <circle cx="700" cy="500" r="130" fill="${accent}" opacity="0.08"/>
    ${ornament}
  </svg>`;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

async function hashPassword(text) {
  const input = String(text || "");
  if (window.crypto && window.crypto.subtle && typeof TextEncoder !== "undefined") {
    try {
      const data = new TextEncoder().encode(input);
      const digest = await window.crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch (_) {
      // Fallback below
    }
  }
  // Deterministic fallback hash when crypto.subtle is unavailable (e.g. non-secure file:// context)
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return "fb_" + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

const DEFAULT_SETTINGS = {
  brandName: "Atelier Undangan",
  tagline: "Katalog Undangan Cetak & Digital",
  waNumber: "6281234567890",
  heroTitle: "Temukan Desain Undangan Impian untuk Hari Spesial Anda",
  heroSubtitle:
    "Jelajahi galeri mockup lengkap dengan pilihan paket harga transparan. Pilih desain favorit dan langsung pesan melalui WhatsApp dalam satu klik.",
  waTemplate:
    "Halo Admin *{brand}*, saya tertarik memesan undangan:\n\n• Desain: *{nama}* ({kode})\n• Paket: {paket}\n• Jumlah: {jumlah}\n• Estimasi: {harga}\n• Pemesan: {pemesan}\n• Catatan: {catatan}\n\nMohon info ketersediaan & langkah selanjutnya. Terima kasih!"
};

function getDefaultCatalogs() {
  const now = Date.now();
  return [
    {
      id: "item_1",
      code: "UND-001",
      name: "Royal Ivory Foil",
      category: "Pernikahan Elegan",
      badge: "Terlaris",
      price: 2800,
      oldPrice: 3500,
      unit: "pcs",
      minOrder: 100,
      material: "Art Carton 260gsm + Laminasi Doff",
      size: "15 x 21 cm (Lipat 2)",
      finishing: "Hotprint Foil Emas, Plastik OPP, Label Nama",
      leadTime: "5 - 7 hari kerja",
      demoUrl: "",
      waOverride: "",
      description:
        "Desain klasik bernuansa gading dengan aksen bingkai emas elegan. Cocok untuk resepsi gedung maupun intimate wedding. Sudah termasuk denah lokasi, QR Barcode Google Maps, dan kartu ucapan terima kasih.",
      active: true,
      images: [
        makeInvitationMockupSvg({
          bgTop: "#F5EFE6",
          bgBottom: "#E6DAC8",
          cardBg: "#FFFDF9",
          accent: "#A67B43",
          title: "The Wedding Celebration",
          names: "Rania & Dimas",
          subtitle: "THE WEDDING OF",
          code: "UND-001"
        }),
        makeInvitationMockupSvg({
          bgTop: "#EFE8DD",
          bgBottom: "#DFD3C2",
          cardBg: "#FAF6F0",
          accent: "#8A6232",
          title: "Detail Tampak Dalam & Denah",
          names: "R & D",
          subtitle: "TURUT MENGUNDANG",
          code: "UND-001 • HAL 2"
        })
      ],
      packages: [
        { label: "Paket Hemat (100 - 299 pcs)", price: 3200, minQty: 100 },
        { label: "Paket Reguler (300 - 499 pcs)", price: 2800, minQty: 300 },
        { label: "Paket Besar (500+ pcs)", price: 2400, minQty: 500 }
      ],
      createdAt: now - 50000
    },
    {
      id: "item_2",
      code: "UND-002",
      name: "Sage Botanical Arch",
      category: "Floral & Rustic",
      badge: "Baru",
      price: 2200,
      oldPrice: 0,
      unit: "pcs",
      minOrder: 100,
      material: "Kertas Linen / BC Tik 230gsm",
      size: "14 x 20 cm (Single Board + Amplop)",
      finishing: "Potong Arch Lengkung, Tali Rami, Free Plastik",
      leadTime: "4 - 6 hari kerja",
      demoUrl: "",
      waOverride: "",
      description:
        "Sentuhan dedaunan sage green yang segar dengan potongan lengkung modern. Memberikan kesan hangat, natural, dan estetik untuk acara outdoor maupun garden party.",
      active: true,
      images: [
        makeInvitationMockupSvg({
          bgTop: "#EBF0EA",
          bgBottom: "#D4DFD2",
          cardBg: "#FCFDFB",
          accent: "#5D7A5E",
          title: "Together Forever",
          names: "Nadia & Farhan",
          subtitle: "SAVE THE DATE",
          code: "UND-002"
        })
      ],
      packages: [
        { label: "Tanpa Tali Rami", price: 1950, minQty: 100 },
        { label: "Lengkap + Tali Rami & Tag", price: 2200, minQty: 100 }
      ],
      createdAt: now - 40000
    },
    {
      id: "item_3",
      code: "UND-003",
      name: "Kraton Gunungan Hitam",
      category: "Adat & Tradisional",
      badge: "Eksklusif",
      price: 3400,
      oldPrice: 4000,
      unit: "pcs",
      minOrder: 100,
      material: "Jasmine Paper Glitter 250gsm",
      size: "16 x 22 cm (Lipat 3)",
      finishing: "Foil Emas Gunungan, Emboss Timbul, Amplop Eksklusif",
      leadTime: "7 - 10 hari kerja",
      demoUrl: "",
      waOverride: "",
      description:
        "Undangan bernuansa adat Jawa yang berwibawa dengan ornamen gunungan dan batik parang emas di atas kertas bertekstur glitter halus.",
      active: true,
      images: [
        makeInvitationMockupSvg({
          bgTop: "#2E2620",
          bgBottom: "#1A1512",
          cardBg: "#FAF4EA",
          accent: "#B8893E",
          title: "Pawiwahan Agung",
          names: "Sekar & Bagus",
          subtitle: "PAWIWAHAN",
          code: "UND-003"
        })
      ],
      packages: [
        { label: "Cetak Fullcolor Standar", price: 2900, minQty: 100 },
        { label: "Plus Foil Emas Gunungan", price: 3400, minQty: 100 }
      ],
      createdAt: now - 30000
    },
    {
      id: "item_4",
      code: "UND-004",
      name: "Nordic Clean Minimalis",
      category: "Minimalis Modern",
      badge: "",
      price: 1500,
      oldPrice: 1850,
      unit: "pcs",
      minOrder: 100,
      material: "BC Brief Card 200gsm",
      size: "13 x 19 cm (Lipat 2)",
      finishing: "Cetak Tajam High-Res, Free Plastik & Label",
      leadTime: "3 - 4 hari kerja",
      demoUrl: "",
      waOverride: "",
      description:
        "Pilihan ekonomis namun tetap berkelas dengan tipografi bersih dan tata letak lapang. Pengerjaan super cepat dan bisa custom foto prewedding.",
      active: true,
      images: [
        makeInvitationMockupSvg({
          bgTop: "#F1F3F5",
          bgBottom: "#DEE2E6",
          cardBg: "#FFFFFF",
          accent: "#3F4E4F",
          title: "A Celebration of Love",
          names: "Tania & Kevin",
          subtitle: "INVITATION",
          code: "UND-004"
        })
      ],
      packages: [
        { label: "Paket Ekonomis (100+ pcs)", price: 1500, minQty: 100 },
        { label: "Paket Kilat 2 Hari Jadi", price: 1850, minQty: 100 }
      ],
      createdAt: now - 20000
    },
    {
      id: "item_5",
      code: "DIG-001",
      name: "Website Undangan Luxury Gold",
      category: "Undangan Digital",
      badge: "Promo",
      price: 99000,
      oldPrice: 150000,
      unit: "paket",
      minOrder: 1,
      material: "Website Interaktif + Musik Latar",
      size: "Akses Aktif 1 Tahun + Unlimited Tamu",
      finishing: "RSVP WhatsApp, Amplop Digital, Galeri Foto & Maps",
      leadTime: "1 - 2 hari jadi",
      demoUrl: "https://wa.me/6281234567890",
      waOverride: "",
      description:
        "Undangan website responsif untuk dibagikan via WhatsApp. Lengkap dengan nama tamu otomatis, hitung mundur acara, galeri foto prewedding, Google Maps, dan ucapan doa.",
      active: true,
      images: [
        makeInvitationMockupSvg({
          bgTop: "#F7EFE5",
          bgBottom: "#EADBC8",
          cardBg: "#FFFDF8",
          accent: "#A67B43",
          title: "Digital Invitation",
          names: "Alya & Reza",
          subtitle: "UNDANGAN DIGITAL",
          code: "DIG-001",
          style: "digital"
        })
      ],
      packages: [
        { label: "Paket Silver (Tanpa Video)", price: 99000, minQty: 1 },
        { label: "Paket Gold (+ Video Motion 15 dtk)", price: 149000, minQty: 1 }
      ],
      createdAt: now - 10000
    },
    {
      id: "item_6",
      code: "KHT-001",
      name: "Walimatul Khitan Cerah",
      category: "Khitanan & Ulang Tahun",
      badge: "",
      price: 1700,
      oldPrice: 0,
      unit: "pcs",
      minOrder: 100,
      material: "Art Paper 230gsm Glossy",
      size: "14 x 20 cm",
      finishing: "Full Color, Free Foto Anak, Plastik OPP",
      leadTime: "3 - 5 hari kerja",
      demoUrl: "",
      waOverride: "",
      description:
        "Undangan syukuran khitanan atau ulang tahun anak dengan desain ceria, islami/modern, dan bisa menampilkan foto buah hati.",
      active: true,
      images: [
        makeInvitationMockupSvg({
          bgTop: "#E8F1FA",
          bgBottom: "#D1E3F6",
          cardBg: "#FFFFFF",
          accent: "#2563EB",
          title: "Walimatul Khitan",
          names: "Ananda Rayyan",
          subtitle: "SYUKURAN KHITANAN",
          code: "KHT-001"
        })
      ],
      packages: [],
      createdAt: now - 5000
    }
  ];
}

class CatalogDB {
  constructor() {
    this.db = null;
    this.useFallback = false;
  }

  async init() {
    if (!("indexedDB" in window)) {
      this.useFallback = true;
      await this.seedIfNeeded();
      return;
    }

    try {
      this.db = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("IndexedDB timeout")), 700);
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_CATALOGS)) {
            db.createObjectStore(STORE_CATALOGS, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: "key" });
          }
        };
        req.onsuccess = () => {
          clearTimeout(timer);
          resolve(req.result);
        };
        req.onerror = () => {
          clearTimeout(timer);
          reject(req.error);
        };
        req.onblocked = () => {
          clearTimeout(timer);
          reject(new Error("IndexedDB blocked"));
        };
      });
    } catch (err) {
      console.warn("IndexedDB unavailable, using fallback storage:", err);
      this.useFallback = true;
    }

    await this.seedIfNeeded();
  }

  _readFallback() {
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (!raw) return this._memoryData || { catalogs: [], meta: {} };
      return JSON.parse(raw);
    } catch (_) {
      return this._memoryData || { catalogs: [], meta: {} };
    }
  }

  _writeFallback(data) {
    this._memoryData = data;
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(data));
    } catch (_) {
      // Memory fallback already updated
    }
  }

  async getMeta(key) {
    if (this.useFallback) {
      const data = this._readFallback();
      return data.meta[key] ?? null;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_META, "readonly");
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => reject(req.error);
    });
  }

  async setMeta(key, value) {
    if (this.useFallback) {
      const data = this._readFallback();
      data.meta[key] = value;
      this._writeFallback(data);
      return;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_META, "readwrite");
      tx.objectStore(STORE_META).put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getAllCatalogs() {
    if (this.useFallback) {
      const data = this._readFallback();
      return (data.catalogs || []).slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_CATALOGS, "readonly");
      const req = tx.objectStore(STORE_CATALOGS).getAll();
      req.onsuccess = () => {
        const list = (req.result || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async saveCatalog(item) {
    if (this.useFallback) {
      const data = this._readFallback();
      const idx = data.catalogs.findIndex((c) => c.id === item.id);
      if (idx >= 0) data.catalogs[idx] = item;
      else data.catalogs.push(item);
      this._writeFallback(data);
      return item;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_CATALOGS, "readwrite");
      tx.objectStore(STORE_CATALOGS).put(item);
      tx.oncomplete = () => resolve(item);
      tx.onerror = () => reject(tx.error);
    });
  }

  async deleteCatalog(id) {
    if (this.useFallback) {
      const data = this._readFallback();
      data.catalogs = data.catalogs.filter((c) => c.id !== id);
      this._writeFallback(data);
      return;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_CATALOGS, "readwrite");
      tx.objectStore(STORE_CATALOGS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async replaceAllCatalogs(items) {
    if (this.useFallback) {
      const data = this._readFallback();
      data.catalogs = items;
      this._writeFallback(data);
      return;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_CATALOGS, "readwrite");
      const store = tx.objectStore(STORE_CATALOGS);
      store.clear();
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async seedIfNeeded() {
    const initialized = await this.getMeta("initialized");
    if (!initialized) {
      await this.replaceAllCatalogs(getDefaultCatalogs());
      await this.setMeta("settings", DEFAULT_SETTINGS);
      const defaultHash = await hashPassword("admin123");
      await this.setMeta("adminAuth", {
        username: "admin",
        passwordHash: defaultHash,
        isDefault: true
      });
      await this.setMeta("initialized", true);
    }
  }

  async resetToSamples() {
    await this.replaceAllCatalogs(getDefaultCatalogs());
  }
}

/**
 * Compresses an uploaded image File into a crisp JPEG/WebP Data URL
 * so multiple mockups can be stored smoothly in IndexedDB.
 */
function compressImageFile(file, maxWidth = 1200, quality = 0.84) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Format gambar tidak didukung."));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        const output = canvas.toDataURL("image/jpeg", quality);
        resolve(output);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

window.CatalogStorage = {
  db: new CatalogDB(),
  hashPassword,
  compressImageFile,
  DEFAULT_SETTINGS
};
