(function () {
  "use strict";

  const { db, hashPassword, compressImageFile, DEFAULT_SETTINGS } = window.CatalogStorage;
  const SESSION_KEY = "atelier_admin_logged_in";

  function safeSessionGet(key) {
    try {
      return sessionStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function safeSessionSet(key, val) {
    try {
      sessionStorage.setItem(key, val);
    } catch (_) {
      // Ignore in sandboxed contexts
    }
  }

  function safeSessionRemove(key) {
    try {
      sessionStorage.removeItem(key);
    } catch (_) {
      // Ignore in sandboxed contexts
    }
  }

  const state = {
    catalogs: [],
    settings: { ...DEFAULT_SETTINGS },
    isAdmin: safeSessionGet(SESSION_KEY) === "1",
    adminUsername: "admin",
    activeCategory: "all",
    searchQuery: "",
    sortBy: "newest",
    adminViewOpen: false,
    pendingActionAfterLogin: null,
    currentDetailItem: null,
    formImages: []
  };

  const $ = (id) => document.getElementById(id);

  // Formatting & Sanitization Helpers
  function escHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatRupiah(num) {
    const val = Number(num) || 0;
    return "Rp " + val.toLocaleString("id-ID");
  }

  function sanitizeWaNumber(raw) {
    let digits = String(raw || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("0")) {
      digits = "62" + digits.slice(1);
    } else if (digits.startsWith("8")) {
      digits = "62" + digits;
    }
    return digits;
  }

  function buildWhatsAppUrl(phone, text) {
    const cleanPhone = sanitizeWaNumber(phone || state.settings.waNumber);
    const encoded = encodeURIComponent(text);
    return `https://wa.me/${cleanPhone}?text=${encoded}`;
  }

  function buildOrderMessage(item, { packageLabel, unitPrice, qty, customer, notes }) {
    const total = (Number(unitPrice) || 0) * (Number(qty) || 1);
    const tpl = state.settings.waTemplate || DEFAULT_SETTINGS.waTemplate;
    return tpl
      .replace(/\{brand\}/g, state.settings.brandName || "Toko Undangan")
      .replace(/\{nama\}/g, item.name || "-")
      .replace(/\{kode\}/g, item.code || "-")
      .replace(/\{paket\}/g, packageLabel || "Standar")
      .replace(/\{jumlah\}/g, `${qty} ${item.unit || "pcs"}`)
      .replace(/\{harga\}/g, `${formatRupiah(total)} (${formatRupiah(unitPrice)}/${item.unit || "pcs"})`)
      .replace(/\{pemesan\}/g, customer || "-")
      .replace(/\{catatan\}/g, notes || "-");
  }

  function showToast(message, type = "default") {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3200);
  }

  // Modal Controls
  function openModal(id) {
    $(id).classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
    const anyOpen = document.querySelectorAll(".modal-backdrop:not(.hidden)").length > 0;
    if (!anyOpen) {
      document.body.style.overflow = "";
    }
  }

  // Render Brand & Hero Settings
  function renderBrandAndSettings() {
    const s = state.settings;
    const brandName = s.brandName || DEFAULT_SETTINGS.brandName;
    const initials = brandName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join("") || "AU";

    $("brandMark").textContent = initials;
    $("brandNameDisplay").textContent = brandName;
    $("brandTaglineDisplay").textContent = s.tagline || DEFAULT_SETTINGS.tagline;
    $("heroTitleDisplay").textContent = s.heroTitle || DEFAULT_SETTINGS.heroTitle;
    $("heroSubtitleDisplay").textContent = s.heroSubtitle || DEFAULT_SETTINGS.heroSubtitle;
    $("footerBrandName").textContent = brandName;
    document.title = `${brandName} — Katalog Undangan & Order WhatsApp`;

    // Consult WA button
    const consultMsg = `Halo Admin ${brandName}, saya ingin konsultasi mengenai desain dan harga undangan.`;
    $("heroConsultWaBtn").onclick = () => {
      window.open(buildWhatsAppUrl(s.waNumber, consultMsg), "_blank", "noopener,noreferrer");
    };

    // Populate Settings Form
    $("settingBrandName").value = s.brandName || "";
    $("settingTagline").value = s.tagline || "";
    $("settingWaNumber").value = s.waNumber || "";
    $("settingHeroTitle").value = s.heroTitle || "";
    $("settingHeroSubtitle").value = s.heroSubtitle || "";
    $("settingWaTemplate").value = s.waTemplate || DEFAULT_SETTINGS.waTemplate;
  }

  // Render Admin Status UI
  function renderAuthState() {
    const bar = $("adminBar");
    const navAdminText = $("navAdminText");
    $("adminUserLabel").textContent = state.adminUsername;

    if (state.isAdmin) {
      bar.classList.remove("hidden");
      navAdminText.textContent = state.adminViewOpen ? "Katalog Publik" : "Panel Admin";
    } else {
      bar.classList.add("hidden");
      navAdminText.textContent = "Login Admin";
      state.adminViewOpen = false;
    }

    $("publicCatalogView").classList.toggle("hidden", state.adminViewOpen);
    $("adminDashboardView").classList.toggle("hidden", !state.adminViewOpen);
    $("navCatalogBtn").classList.toggle("active", !state.adminViewOpen);

    if (state.adminViewOpen) {
      renderAdminTable();
    }
  }

  // Categories & Stats
  function getUniqueCategories(onlyActive = true) {
    const set = new Set();
    for (const item of state.catalogs) {
      if (onlyActive && !item.active) continue;
      if (item.category) set.add(item.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }

  function renderStats() {
    const activeItems = state.catalogs.filter((c) => c.active);
    $("statTotalDesigns").textContent = activeItems.length;
    $("adminTotalCount").textContent = `${state.catalogs.length} Katalog`;

    if (activeItems.length > 0) {
      const minPrice = Math.min(...activeItems.map((i) => Number(i.price) || 0));
      $("statStartPrice").textContent = formatRupiah(minPrice);
    } else {
      $("statStartPrice").textContent = "Rp 0";
    }
  }

  function renderCategoryChips() {
    const categories = getUniqueCategories(true);
    if (state.activeCategory !== "all" && !categories.includes(state.activeCategory)) {
      state.activeCategory = "all";
    }

    const chipsEl = $("categoryChips");
    const allChip = `<button type="button" class="chip ${state.activeCategory === "all" ? "active" : ""}" data-cat="all">Semua Desain</button>`;
    const catChips = categories
      .map(
        (cat) =>
          `<button type="button" class="chip ${state.activeCategory === cat ? "active" : ""}" data-cat="${escHtml(cat)}">${escHtml(cat)}</button>`
      )
      .join("");

    chipsEl.innerHTML = allChip + catChips;

    // Also update Admin category filter
    const adminCatSelect = $("adminCategoryFilter");
    const prevVal = adminCatSelect.value;
    adminCatSelect.innerHTML =
      `<option value="all">Semua Kategori</option>` +
      getUniqueCategories(false)
        .map((c) => `<option value="${escHtml(c)}">${escHtml(c)}</option>`)
        .join("");
    adminCatSelect.value = prevVal || "all";
  }

  // Filtered Public Catalog
  function getFilteredPublicCatalogs() {
    const q = state.searchQuery.trim().toLowerCase();
    let list = state.catalogs.filter((item) => {
      if (!item.active) return false;
      if (state.activeCategory !== "all" && item.category !== state.activeCategory) return false;
      if (!q) return true;
      const haystack = [
        item.name,
        item.code,
        item.category,
        item.material,
        item.finishing,
        item.description
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    if (state.sortBy === "price-asc") {
      list = list.slice().sort((a, b) => (a.price || 0) - (b.price || 0));
    } else if (state.sortBy === "price-desc") {
      list = list.slice().sort((a, b) => (b.price || 0) - (a.price || 0));
    } else if (state.sortBy === "name-asc") {
      list = list.slice().sort((a, b) => (a.name || "").localeCompare(b.name || "", "id"));
    } else {
      list = list.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    return list;
  }

  function renderCatalogGrid() {
    renderStats();
    renderCategoryChips();

    const list = getFilteredPublicCatalogs();
    const grid = $("catalogGrid");
    const empty = $("catalogEmptyState");

    $("resultsCountText").textContent =
      list.length === 0
        ? "Tidak ada desain yang ditemukan"
        : `Menampilkan ${list.length} desain undangan`;

    if (list.length === 0) {
      grid.innerHTML = "";
      empty.classList.remove("hidden");
      return;
    }

    empty.classList.add("hidden");

    grid.innerHTML = list
      .map((item) => {
        const thumb = (item.images && item.images[0]) || "";
        const badgeClass =
          item.badge && item.badge.toLowerCase() === "promo"
            ? "promo"
            : item.badge && item.badge.toLowerCase() === "terlaris"
            ? "terlaris"
            : "";

        const quickWaMsg = buildOrderMessage(item, {
          packageLabel:
            item.packages && item.packages.length > 0 ? item.packages[0].label : "Paket Standar",
          unitPrice: item.price,
          qty: item.minOrder || 100,
          customer: "-",
          notes: "Ingin tanya info & order desain ini"
        });
        const waHref = buildWhatsAppUrl(item.waOverride || state.settings.waNumber, quickWaMsg);

        const specsLine = [item.material, item.size].filter(Boolean).join(" • ") || item.description || "";

        return `
        <article class="catalog-card" data-id="${escHtml(item.id)}">
          <div class="card-media" data-action="detail" data-id="${escHtml(item.id)}">
            ${thumb ? `<img src="${escHtml(thumb)}" alt="${escHtml(item.name)}" loading="lazy" />` : ""}
            ${item.badge ? `<span class="card-badge ${badgeClass}">${escHtml(item.badge)}</span>` : ""}
            ${
              item.images && item.images.length > 1
                ? `<span class="card-photo-count">${item.images.length} Mockup</span>`
                : ""
            }
          </div>
          <div class="card-body">
            <div class="card-top-meta">
              <span class="card-code">${escHtml(item.code)}</span>
              <span class="card-category">${escHtml(item.category)}</span>
            </div>
            <h3 class="card-title" data-action="detail" data-id="${escHtml(item.id)}">${escHtml(item.name)}</h3>
            <p class="card-specs-line">${escHtml(specsLine)}</p>
            <div class="card-price-row">
              <span class="card-price">${formatRupiah(item.price)}</span>
              ${
                item.oldPrice && Number(item.oldPrice) > Number(item.price)
                  ? `<span class="card-old-price">${formatRupiah(item.oldPrice)}</span>`
                  : ""
              }
              <span class="card-unit">/ ${escHtml(item.unit || "pcs")}</span>
            </div>
            <div class="card-actions">
              <button type="button" class="btn btn-outline btn-sm" data-action="detail" data-id="${escHtml(item.id)}">Detail & Paket</button>
              <a href="${escHtml(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp btn-sm">Order WA</a>
            </div>
            ${
              state.isAdmin
                ? `<div class="card-admin-strip">
                    <button type="button" class="btn btn-xs btn-outline" data-action="edit" data-id="${escHtml(item.id)}">✎ Edit</button>
                    <button type="button" class="btn btn-xs btn-danger-outline" data-action="delete" data-id="${escHtml(item.id)}">Hapus</button>
                  </div>`
                : ""
            }
          </div>
        </article>`;
      })
      .join("");
  }

  // Detail Modal & Live WA Order Builder
  function openDetailModal(itemId) {
    const item = state.catalogs.find((c) => c.id === itemId);
    if (!item) return;
    state.currentDetailItem = item;

    const images = item.images && item.images.length ? item.images : [];
    const mainImg = $("detailMainImg");
    mainImg.src = images[0] || "";
    mainImg.alt = item.name;

    // Thumbnails
    const thumbsEl = $("detailThumbs");
    if (images.length > 1) {
      thumbsEl.innerHTML = images
        .map(
          (src, idx) => `
          <button type="button" class="detail-thumb-btn ${idx === 0 ? "active" : ""}" data-idx="${idx}">
            <img src="${escHtml(src)}" alt="Mockup ${idx + 1}" />
          </button>`
        )
        .join("");
      thumbsEl.classList.remove("hidden");
    } else {
      thumbsEl.innerHTML = "";
      thumbsEl.classList.add("hidden");
    }

    // Badges & Text
    const badgesEl = $("detailBadges");
    badgesEl.innerHTML = [
      item.category ? `<span class="badge badge-gold">${escHtml(item.category)}</span>` : "",
      item.badge ? `<span class="badge badge-muted">${escHtml(item.badge)}</span>` : ""
    ].join("");

    $("detailCode").textContent = item.code || "";
    $("detailModalTitle").textContent = item.name || "";
    $("detailPrice").textContent = formatRupiah(item.price);
    $("detailUnit").textContent = `/ ${item.unit || "pcs"}`;

    const oldPriceEl = $("detailOldPrice");
    if (item.oldPrice && Number(item.oldPrice) > Number(item.price)) {
      oldPriceEl.textContent = formatRupiah(item.oldPrice);
      oldPriceEl.classList.remove("hidden");
    } else {
      oldPriceEl.classList.add("hidden");
    }

    $("detailDesc").textContent = item.description || "Desain undangan custom siap cetak/kirim.";

    const specs = [
      { label: "Minimal Order", val: `${item.minOrder || 1} ${item.unit || "pcs"}` },
      { label: "Bahan / Jenis", val: item.material },
      { label: "Ukuran / Paket", val: item.size },
      { label: "Finishing / Fitur", val: item.finishing },
      { label: "Estimasi Jadi", val: item.leadTime }
    ].filter((s) => s.val);

    $("detailSpecs").innerHTML = specs
      .map(
        (s) => `
        <div class="spec-item">
          <span>${escHtml(s.label)}</span>
          <strong>${escHtml(s.val)}</strong>
        </div>`
      )
      .join("");

    // Demo link
    if (item.demoUrl) {
      $("detailDemoWrap").classList.remove("hidden");
      $("detailDemoLink").href = item.demoUrl;
    } else {
      $("detailDemoWrap").classList.add("hidden");
    }

    // Packages dropdown
    const pkgSelect = $("orderPackageSelect");
    const pkgGroup = $("detailPackagesGroup");
    if (item.packages && item.packages.length > 0) {
      pkgSelect.innerHTML = item.packages
        .map(
          (p, idx) =>
            `<option value="${idx}" data-price="${p.price}" data-min="${p.minQty || item.minOrder || 1}">${escHtml(
              p.label
            )} — ${formatRupiah(p.price)}</option>`
        )
        .join("");
      pkgGroup.classList.remove("hidden");
    } else {
      pkgSelect.innerHTML = `<option value="default" data-price="${item.price}" data-min="${
        item.minOrder || 1
      }">Paket Standar — ${formatRupiah(item.price)}</option>`;
      pkgGroup.classList.add("hidden");
    }

    $("orderQtyInput").value = item.minOrder || 100;
    $("orderQtyInput").min = 1;
    $("orderCustomerInput").value = "";
    $("orderNotesInput").value = "";

    $("detailAdminQuick").classList.toggle("hidden", !state.isAdmin);
    $("detailEditBtn").onclick = () => {
      closeModal("detailModal");
      openCatalogFormModal(item.id);
    };

    updateDetailOrderSummary();
    openModal("detailModal");
  }

  function updateDetailOrderSummary() {
    const item = state.currentDetailItem;
    if (!item) return;

    const pkgSelect = $("orderPackageSelect");
    const selectedOpt = pkgSelect.options[pkgSelect.selectedIndex];
    const unitPrice = Number(selectedOpt?.dataset.price ?? item.price) || 0;
    const packageLabel = selectedOpt ? selectedOpt.textContent.split(" — ")[0] : "Standar";
    const qty = Math.max(1, Number($("orderQtyInput").value) || 1);
    const total = unitPrice * qty;

    $("orderEstimateTotal").textContent = formatRupiah(total);

    const msg = buildOrderMessage(item, {
      packageLabel,
      unitPrice,
      qty,
      customer: $("orderCustomerInput").value.trim() || "-",
      notes: $("orderNotesInput").value.trim() || "-"
    });

    $("detailOrderWaBtn").href = buildWhatsAppUrl(item.waOverride || state.settings.waNumber, msg);
  }

  // Admin Table
  function renderAdminTable() {
    const q = $("adminSearchInput").value.trim().toLowerCase();
    const cat = $("adminCategoryFilter").value;

    const rows = state.catalogs.filter((item) => {
      if (cat !== "all" && item.category !== cat) return false;
      if (!q) return true;
      return `${item.code} ${item.name} ${item.category}`.toLowerCase().includes(q);
    });

    const tbody = $("adminTableBody");
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-muted);">Belum ada katalog yang cocok.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((item) => {
        const thumb = (item.images && item.images[0]) || "";
        return `
        <tr>
          <td>
            ${thumb ? `<img class="admin-thumb" src="${escHtml(thumb)}" alt="" />` : "-"}
          </td>
          <td>
            <strong>${escHtml(item.name)}</strong><br/>
            <small style="color:var(--text-muted)">${escHtml(item.code)} • ${item.images ? item.images.length : 0} foto</small>
          </td>
          <td>${escHtml(item.category)}</td>
          <td>
            <strong>${formatRupiah(item.price)}</strong> / ${escHtml(item.unit || "pcs")}
            ${
              item.oldPrice && Number(item.oldPrice) > Number(item.price)
                ? `<br/><small style="text-decoration:line-through; color:var(--text-muted)">${formatRupiah(item.oldPrice)}</small>`
                : ""
            }
          </td>
          <td>
            <button type="button" class="badge ${item.active ? "badge-success" : "badge-muted"}" style="border:none; cursor:pointer;" data-admin-action="toggle" data-id="${escHtml(item.id)}">
              ${item.active ? "Aktif" : "Disembunyikan"}
            </button>
          </td>
          <td class="text-right">
            <div class="table-actions">
              <button type="button" class="btn btn-xs btn-outline" data-admin-action="edit" data-id="${escHtml(item.id)}">Edit</button>
              <button type="button" class="btn btn-xs btn-outline" data-admin-action="duplicate" data-id="${escHtml(item.id)}">Duplikat</button>
              <button type="button" class="btn btn-xs btn-danger-outline" data-admin-action="delete" data-id="${escHtml(item.id)}">Hapus</button>
            </div>
          </td>
        </tr>`;
      })
      .join("");
  }

  // Add / Edit Catalog Form Modal
  function renderFormMockupPreviews() {
    const listEl = $("mockupPreviewList");
    if (state.formImages.length === 0) {
      listEl.innerHTML = `<p style="grid-column:1/-1; margin:0; font-size:0.82rem; color:var(--text-muted);">Belum ada gambar mockup ditambahkan.</p>`;
      return;
    }
    listEl.innerHTML = state.formImages
      .map(
        (src, idx) => `
        <div class="mockup-preview-item">
          <img src="${escHtml(src)}" alt="Preview ${idx + 1}" />
          ${idx === 0 ? `<span class="mockup-cover-tag">Utama</span>` : ""}
          <button type="button" class="mockup-remove-btn" data-remove-img="${idx}" title="Hapus gambar">✕</button>
        </div>`
      )
      .join("");
  }

  function addPackageRow(pkg = { label: "", price: "", minQty: 100 }) {
    const container = $("packageRowsContainer");
    const row = document.createElement("div");
    row.className = "package-row";
    row.innerHTML = `
      <input type="text" class="form-input pkg-label" placeholder="Nama paket (mis. 300 pcs)" value="${escHtml(pkg.label)}" />
      <input type="number" class="form-input pkg-price" placeholder="Harga satuan (Rp)" min="0" value="${escHtml(pkg.price)}" />
      <input type="number" class="form-input pkg-min" placeholder="Min order" min="1" value="${escHtml(pkg.minQty || 1)}" />
      <button type="button" class="btn btn-xs btn-danger-outline pkg-remove">✕</button>
    `;
    row.querySelector(".pkg-remove").onclick = () => row.remove();
    container.appendChild(row);
  }

  function openCatalogFormModal(editId = null) {
    const form = $("catalogItemForm");
    form.reset();
    $("packageRowsContainer").innerHTML = "";
    $("editItemId").value = editId || "";

    if (editId) {
      const item = state.catalogs.find((c) => c.id === editId);
      if (!item) return;
      $("catalogFormTitle").textContent = `Edit Katalog — ${item.code}`;
      $("itemCode").value = item.code || "";
      $("itemName").value = item.name || "";
      $("itemCategory").value = item.category || "";
      $("itemBadge").value = item.badge || "";
      $("itemPrice").value = item.price || 0;
      $("itemOldPrice").value = item.oldPrice || "";
      $("itemUnit").value = item.unit || "pcs";
      $("itemMinOrder").value = item.minOrder || 100;
      $("itemMaterial").value = item.material || "";
      $("itemSize").value = item.size || "";
      $("itemFinishing").value = item.finishing || "";
      $("itemLeadTime").value = item.leadTime || "";
      $("itemDemoUrl").value = item.demoUrl || "";
      $("itemWaOverride").value = item.waOverride || "";
      $("itemDesc").value = item.description || "";
      $("itemActive").checked = item.active !== false;
      state.formImages = (item.images || []).slice();

      if (item.packages && item.packages.length > 0) {
        item.packages.forEach((p) => addPackageRow(p));
      }
    } else {
      $("catalogFormTitle").textContent = "Tambah Katalog Undangan Baru";
      const nextNum = String(state.catalogs.length + 1).padStart(3, "0");
      $("itemCode").value = `UND-${nextNum}`;
      $("itemUnit").value = "pcs";
      $("itemMinOrder").value = 100;
      $("itemActive").checked = true;
      state.formImages = [];
    }

    renderFormMockupPreviews();
    openModal("catalogFormModal");
  }

  async function handleFilesUpload(files) {
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (imageFiles.length === 0) {
      showToast("Pilih file gambar (JPG, PNG, WebP).", "error");
      return;
    }
    for (const file of imageFiles) {
      try {
        const compressed = await compressImageFile(file);
        state.formImages.push(compressed);
      } catch (err) {
        showToast(err.message || "Gagal memproses gambar.", "error");
      }
    }
    renderFormMockupPreviews();
    showToast(`${imageFiles.length} gambar mockup ditambahkan.`, "success");
  }

  // Auth Helpers
  function requireAdminThen(callback) {
    if (state.isAdmin) {
      callback();
      return;
    }
    state.pendingActionAfterLogin = callback;
    $("loginErrorMsg").classList.add("hidden");
    $("loginForm").reset();
    openModal("loginModal");
    setTimeout(() => $("loginUsername").focus(), 60);
  }

  async function refreshAllData() {
    state.catalogs = await db.getAllCatalogs();
    const savedSettings = await db.getMeta("settings");
    state.settings = { ...DEFAULT_SETTINGS, ...(savedSettings || {}) };
    const auth = await db.getMeta("adminAuth");
    if (auth) {
      state.adminUsername = auth.username || "admin";
      $("newAdminUsername").value = state.adminUsername;
      $("defaultCredsHint").classList.toggle("hidden", !auth.isDefault);
    }
    renderBrandAndSettings();
    renderAuthState();
    renderCatalogGrid();
  }

  // CRUD Actions
  async function deleteCatalogItem(id) {
    const item = state.catalogs.find((c) => c.id === id);
    if (!item) return;
    if (!confirm(`Hapus katalog "${item.name}" (${item.code})?`)) return;
    await db.deleteCatalog(id);
    await refreshAllData();
    if (state.adminViewOpen) renderAdminTable();
    showToast("Katalog berhasil dihapus.", "success");
  }

  async function duplicateCatalogItem(id) {
    const item = state.catalogs.find((c) => c.id === id);
    if (!item) return;
    const copy = {
      ...JSON.parse(JSON.stringify(item)),
      id: "item_" + Date.now(),
      code: `${item.code}-COPY`,
      name: `${item.name} (Salinan)`,
      createdAt: Date.now()
    };
    await db.saveCatalog(copy);
    await refreshAllData();
    renderAdminTable();
    showToast("Katalog berhasil diduplikasi.", "success");
  }

  async function toggleCatalogActive(id) {
    const item = state.catalogs.find((c) => c.id === id);
    if (!item) return;
    item.active = !item.active;
    await db.saveCatalog(item);
    await refreshAllData();
    renderAdminTable();
    showToast(item.active ? "Katalog ditampilkan ke publik." : "Katalog disembunyikan.", "success");
  }

  // Bind Event Listeners
  function bindEvents() {
    // Modal close buttons & backdrop click
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });

    // Navbar actions
    $("navCatalogBtn").addEventListener("click", () => {
      state.adminViewOpen = false;
      renderAuthState();
    });

    $("navAddBtn").addEventListener("click", () => {
      requireAdminThen(() => openCatalogFormModal(null));
    });

    $("navAdminBtn").addEventListener("click", () => {
      if (!state.isAdmin) {
        requireAdminThen(() => {
          state.adminViewOpen = true;
          renderAuthState();
        });
      } else {
        state.adminViewOpen = !state.adminViewOpen;
        renderAuthState();
      }
    });

    $("footerAdminLink").addEventListener("click", () => $("navAdminBtn").click());

    // Admin bar actions
    $("barManageBtn").addEventListener("click", () => {
      state.adminViewOpen = true;
      renderAuthState();
      switchAdminTab("items");
    });

    $("barSettingsBtn").addEventListener("click", () => {
      state.adminViewOpen = true;
      renderAuthState();
      switchAdminTab("settings");
    });

    $("barLogoutBtn").addEventListener("click", () => {
      state.isAdmin = false;
      state.adminViewOpen = false;
      safeSessionRemove(SESSION_KEY);
      renderAuthState();
      renderCatalogGrid();
      showToast("Anda telah keluar dari mode Admin.");
    });

    $("backToCatalogBtn").addEventListener("click", () => {
      state.adminViewOpen = false;
      renderAuthState();
    });

    $("adminAddNewBtn").addEventListener("click", () => openCatalogFormModal(null));

    // Admin Tabs
    function switchAdminTab(tabName) {
      document.querySelectorAll(".admin-tab").forEach((t) => {
        t.classList.toggle("active", t.dataset.tab === tabName);
      });
      $("tabPanelItems").classList.toggle("hidden", tabName !== "items");
      $("tabPanelSettings").classList.toggle("hidden", tabName !== "settings");
      $("tabPanelBackup").classList.toggle("hidden", tabName !== "backup");
    }

    document.querySelectorAll(".admin-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchAdminTab(tab.dataset.tab));
    });

    // Search, Filter & Sort
    $("searchInput").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderCatalogGrid();
    });

    $("sortSelect").addEventListener("change", (e) => {
      state.sortBy = e.target.value;
      renderCatalogGrid();
    });

    $("categoryChips").addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      state.activeCategory = chip.dataset.cat;
      renderCatalogGrid();
    });

    $("resetFilterBtn").addEventListener("click", () => {
      state.activeCategory = "all";
      state.searchQuery = "";
      $("searchInput").value = "";
      renderCatalogGrid();
    });

    // Public Grid Delegation
    $("catalogGrid").addEventListener("click", (e) => {
      const target = e.target.closest("[data-action]");
      if (!target) return;
      const { action, id } = target.dataset;
      if (action === "detail") openDetailModal(id);
      if (action === "edit") requireAdminThen(() => openCatalogFormModal(id));
      if (action === "delete") requireAdminThen(() => deleteCatalogItem(id));
    });

    // Detail Modal Interactions
    $("detailThumbs").addEventListener("click", (e) => {
      const btn = e.target.closest(".detail-thumb-btn");
      if (!btn || !state.currentDetailItem) return;
      const idx = Number(btn.dataset.idx);
      const src = state.currentDetailItem.images[idx];
      if (src) $("detailMainImg").src = src;
      $("detailThumbs")
        .querySelectorAll(".detail-thumb-btn")
        .forEach((b, i) => b.classList.toggle("active", i === idx));
    });

    $("detailZoomBtn").addEventListener("click", () => {
      $("lightboxImg").src = $("detailMainImg").src;
      openModal("lightboxModal");
    });

    $("orderPackageSelect").addEventListener("change", () => {
      const opt = $("orderPackageSelect").options[$("orderPackageSelect").selectedIndex];
      const minQty = Number(opt?.dataset.min || 1);
      if (Number($("orderQtyInput").value) < minQty) {
        $("orderQtyInput").value = minQty;
      }
      updateDetailOrderSummary();
    });

    ["orderQtyInput", "orderCustomerInput", "orderNotesInput"].forEach((id) => {
      $(id).addEventListener("input", updateDetailOrderSummary);
    });

    $("copyCatalogLinkBtn").addEventListener("click", async () => {
      const item = state.currentDetailItem;
      if (!item) return;
      const summary = `${item.name} (${item.code}) — ${formatRupiah(item.price)}/${item.unit || "pcs"}\n${
        item.material ? `Bahan: ${item.material}\n` : ""
      }Order via WhatsApp: ${$("detailOrderWaBtn").href}`;
      try {
        await navigator.clipboard.writeText(summary);
        showToast("Info katalog disalin ke clipboard!", "success");
      } catch (_) {
        showToast("Tidak dapat mengakses clipboard browser.", "error");
      }
    });

    // Login Form
    $("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = $("loginUsername").value.trim();
      const password = $("loginPassword").value;
      const auth = await db.getMeta("adminAuth");
      const hashed = await hashPassword(password);

      if (auth && username === auth.username && hashed === auth.passwordHash) {
        state.isAdmin = true;
        state.adminUsername = auth.username;
        safeSessionSet(SESSION_KEY, "1");
        closeModal("loginModal");
        renderAuthState();
        renderCatalogGrid();
        showToast("Login Admin berhasil!", "success");

        if (typeof state.pendingActionAfterLogin === "function") {
          const fn = state.pendingActionAfterLogin;
          state.pendingActionAfterLogin = null;
          fn();
        }
      } else {
        $("loginErrorMsg").classList.remove("hidden");
      }
    });

    // Dropzone & Mockup Upload
    const dropzone = $("mockupDropzone");
    const fileInput = $("mockupFileInput");
    dropzone.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", (e) => {
      if (e.target.files.length) handleFilesUpload(e.target.files);
      fileInput.value = "";
    });
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      if (e.dataTransfer.files.length) handleFilesUpload(e.dataTransfer.files);
    });

    $("addMockupUrlBtn").addEventListener("click", () => {
      const url = $("mockupUrlInput").value.trim();
      if (!url) return;
      state.formImages.push(url);
      $("mockupUrlInput").value = "";
      renderFormMockupPreviews();
    });

    $("mockupPreviewList").addEventListener("click", (e) => {
      const rm = e.target.closest("[data-remove-img]");
      if (!rm) return;
      const idx = Number(rm.dataset.removeImg);
      state.formImages.splice(idx, 1);
      renderFormMockupPreviews();
    });

    $("addPackageRowBtn").addEventListener("click", () => addPackageRow());

    // Save Catalog Item Form
    $("catalogItemForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (state.formImages.length === 0) {
        showToast("Harap upload atau tambahkan minimal 1 gambar mockup.", "error");
        return;
      }

      const editId = $("editItemId").value;
      const existing = editId ? state.catalogs.find((c) => c.id === editId) : null;

      const packages = [];
      $("packageRowsContainer")
        .querySelectorAll(".package-row")
        .forEach((row) => {
          const label = row.querySelector(".pkg-label").value.trim();
          const price = Number(row.querySelector(".pkg-price").value);
          const minQty = Number(row.querySelector(".pkg-min").value) || 1;
          if (label && !Number.isNaN(price) && price >= 0) {
            packages.push({ label, price, minQty });
          }
        });

      const itemData = {
        id: existing ? existing.id : "item_" + Date.now(),
        code: $("itemCode").value.trim().toUpperCase(),
        name: $("itemName").value.trim(),
        category: $("itemCategory").value.trim() || "Umum",
        badge: $("itemBadge").value,
        price: Number($("itemPrice").value) || 0,
        oldPrice: Number($("itemOldPrice").value) || 0,
        unit: $("itemUnit").value.trim() || "pcs",
        minOrder: Math.max(1, Number($("itemMinOrder").value) || 1),
        material: $("itemMaterial").value.trim(),
        size: $("itemSize").value.trim(),
        finishing: $("itemFinishing").value.trim(),
        leadTime: $("itemLeadTime").value.trim(),
        demoUrl: $("itemDemoUrl").value.trim(),
        waOverride: sanitizeWaNumber($("itemWaOverride").value.trim()),
        description: $("itemDesc").value.trim(),
        active: $("itemActive").checked,
        images: state.formImages.slice(),
        packages,
        createdAt: existing ? existing.createdAt : Date.now()
      };

      await db.saveCatalog(itemData);
      closeModal("catalogFormModal");
      await refreshAllData();
      if (state.adminViewOpen) renderAdminTable();
      showToast(existing ? "Perubahan katalog disimpan!" : "Katalog baru berhasil ditambahkan!", "success");
    });

    // Admin Table Actions
    $("adminSearchInput").addEventListener("input", renderAdminTable);
    $("adminCategoryFilter").addEventListener("change", renderAdminTable);

    $("adminTableBody").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-admin-action]");
      if (!btn) return;
      const { adminAction, id } = btn.dataset;
      if (adminAction === "edit") openCatalogFormModal(id);
      if (adminAction === "delete") deleteCatalogItem(id);
      if (adminAction === "duplicate") duplicateCatalogItem(id);
      if (adminAction === "toggle") toggleCatalogActive(id);
    });

    // Store & WA Settings Form
    $("storeSettingsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const waClean = sanitizeWaNumber($("settingWaNumber").value);
      if (!waClean) {
        showToast("Nomor WhatsApp tidak valid.", "error");
        return;
      }
      const nextSettings = {
        brandName: $("settingBrandName").value.trim() || DEFAULT_SETTINGS.brandName,
        tagline: $("settingTagline").value.trim(),
        waNumber: waClean,
        heroTitle: $("settingHeroTitle").value.trim() || DEFAULT_SETTINGS.heroTitle,
        heroSubtitle: $("settingHeroSubtitle").value.trim() || DEFAULT_SETTINGS.heroSubtitle,
        waTemplate: $("settingWaTemplate").value.trim() || DEFAULT_SETTINGS.waTemplate
      };
      await db.setMeta("settings", nextSettings);
      await refreshAllData();
      showToast("Pengaturan toko & WhatsApp berhasil disimpan!", "success");
    });

    // Change Password Form
    $("changePasswordForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const currentPass = $("currentAdminPassword").value;
      const newPass = $("newAdminPassword").value;
      const newUser = $("newAdminUsername").value.trim();
      const auth = await db.getMeta("adminAuth");
      const curHash = await hashPassword(currentPass);

      if (!auth || curHash !== auth.passwordHash) {
        showToast("Password saat ini salah.", "error");
        return;
      }

      const newHash = await hashPassword(newPass);
      await db.setMeta("adminAuth", {
        username: newUser || "admin",
        passwordHash: newHash,
        isDefault: false
      });

      $("currentAdminPassword").value = "";
      $("newAdminPassword").value = "";
      await refreshAllData();
      showToast("Username & password admin berhasil diperbarui!", "success");
    });

    // Backup Export & Import
    $("exportDataBtn").addEventListener("click", async () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        version: 1,
        settings: state.settings,
        catalogs: state.catalogs
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `backup-katalog-undangan-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("File backup JSON berhasil diunduh.", "success");
    });

    $("importDataInput").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!Array.isArray(data.catalogs)) {
          throw new Error("Format file backup tidak valid.");
        }
        await db.replaceAllCatalogs(data.catalogs);
        if (data.settings) {
          await db.setMeta("settings", { ...DEFAULT_SETTINGS, ...data.settings });
        }
        await refreshAllData();
        renderAdminTable();
        showToast(`Berhasil memulihkan ${data.catalogs.length} katalog!`, "success");
      } catch (err) {
        showToast(err.message || "Gagal membaca file backup.", "error");
      } finally {
        e.target.value = "";
      }
    });

    $("resetSampleBtn").addEventListener("click", async () => {
      if (!confirm("Kembalikan daftar katalog ke 6 contoh bawaan? Data katalog saat ini akan diganti.")) return;
      await db.resetToSamples();
      await refreshAllData();
      renderAdminTable();
      showToast("Katalog dikembalikan ke data contoh.", "success");
    });
  }

  // Bootstrap App
  async function start() {
    await db.init();
    bindEvents();
    await refreshAllData();
  }

  start().catch((err) => {
    console.error("Failed to initialize app:", err);
  });
})();
