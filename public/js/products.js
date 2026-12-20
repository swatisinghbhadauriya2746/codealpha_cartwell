import {
  escapeHtml,
  getCatalogMetadata,
  lockBodyScroll,
  unlockBodyScroll,
} from './api.js';
import { initStorefrontPageNonBlocking, renderProductCard } from './layout.js';
import { queryProducts } from './store.js';

let currentPage = 1;
const PAGE_LIMIT = 100;
let activeRequestSeq = 0;
let searchDebounceTimer = null;

function readQueryIntoControls() {
  const params = new URLSearchParams(window.location.search);
  const qVal = params.get('q') || '';
  document.getElementById('filter-q').value = qVal;
  document.getElementById('filter-min-price').value = params.get('minPrice') || '';
  document.getElementById('filter-max-price').value = params.get('maxPrice') || '';
  document.getElementById('filter-min-discount').value = params.get('minDiscount') || '';
  document.getElementById('filter-instock').checked = params.get('inStock') === 'true';
  document.getElementById('filter-offers').checked = params.get('offers') === 'true';
  document.getElementById('sort-select').value = params.get('sort') || 'newest';
  currentPage = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);
  syncSearchClearVisibility();
  return {
    category: params.get('category') || '',
    brand: params.get('brand') || '',
  };
}

function syncSearchClearVisibility() {
  const qInput = document.getElementById('filter-q');
  const clearBtn = document.getElementById('clear-q-btn');
  if (qInput && clearBtn) {
    clearBtn.style.display = qInput.value.trim() ? 'inline-flex' : 'none';
  }
}

function buildSearchParams() {
  const params = new URLSearchParams();
  const q = document.getElementById('filter-q').value.trim();
  const category = document.getElementById('filter-category').value;
  const brand = document.getElementById('filter-brand').value;
  const minPrice = document.getElementById('filter-min-price').value.trim();
  const maxPrice = document.getElementById('filter-max-price').value.trim();
  const minDiscount = document.getElementById('filter-min-discount').value;
  const inStock = document.getElementById('filter-instock').checked;
  const offers = document.getElementById('filter-offers').checked;
  const sort = document.getElementById('sort-select').value;

  if (q) params.set('q', q);
  if (category) params.set('category', category);
  if (brand) params.set('brand', brand);
  if (minPrice) params.set('minPrice', minPrice);
  if (maxPrice) params.set('maxPrice', maxPrice);
  if (minDiscount) params.set('minDiscount', minDiscount);
  if (inStock) params.set('inStock', 'true');
  if (offers) params.set('offers', 'true');
  if (sort && sort !== 'newest') params.set('sort', sort);
  if (currentPage > 1) params.set('page', String(currentPage));
  return params;
}

function updateActiveFilterIndicators() {
  const categorySelect = document.getElementById('filter-category');
  const brandSelect = document.getElementById('filter-brand');
  const minPrice = document.getElementById('filter-min-price').value.trim();
  const maxPrice = document.getElementById('filter-max-price').value.trim();
  const minDiscount = document.getElementById('filter-min-discount').value;
  const inStock = document.getElementById('filter-instock').checked;
  const offers = document.getElementById('filter-offers').checked;

  const chips = [];
  if (categorySelect.value) {
    const label = categorySelect.options[categorySelect.selectedIndex]?.textContent.replace(/\s*\(\d+\)$/, '') || categorySelect.value;
    chips.push({ key: 'category', label: `Category: ${label}` });
  }
  if (brandSelect.value) {
    chips.push({ key: 'brand', label: `Brand: ${brandSelect.value}` });
  }
  if (minPrice || maxPrice) {
    const range = minPrice && maxPrice ? `₹${minPrice} – ₹${maxPrice}` : minPrice ? `Min ₹${minPrice}` : `Max ₹${maxPrice}`;
    chips.push({ key: 'price', label: `Price: ${range}` });
  }
  if (minDiscount) {
    chips.push({ key: 'minDiscount', label: `${minDiscount}%+ Off` });
  }
  if (inStock) {
    chips.push({ key: 'inStock', label: 'In Stock Only' });
  }
  if (offers) {
    chips.push({ key: 'offers', label: 'Discounted Offers' });
  }

  const badge = document.getElementById('active-filter-badge');
  if (badge) {
    badge.textContent = String(chips.length);
    badge.style.display = chips.length > 0 ? 'inline-flex' : 'none';
  }

  const strip = document.getElementById('active-filters-strip');
  if (!strip) return;

  if (chips.length === 0) {
    strip.style.display = 'none';
    strip.innerHTML = '';
    return;
  }

  strip.style.display = 'flex';
  strip.innerHTML = `
    ${chips
      .map(
        (c) => `
      <span class="active-filter-chip">
        <span>${escapeHtml(c.label)}</span>
        <button type="button" data-remove-filter="${escapeHtml(c.key)}" aria-label="Remove ${escapeHtml(c.label)}">&times;</button>
      </span>
    `
      )
      .join('')}
    <button type="button" id="strip-reset-btn" class="btn btn-ghost btn-sm" style="min-height:32px;padding:4px 10px;">Clear all</button>
  `;

  strip.querySelectorAll('[data-remove-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.removeFilter;
      if (key === 'category') document.getElementById('filter-category').value = '';
      else if (key === 'brand') document.getElementById('filter-brand').value = '';
      else if (key === 'price') {
        document.getElementById('filter-min-price').value = '';
        document.getElementById('filter-max-price').value = '';
      } else if (key === 'minDiscount') document.getElementById('filter-min-discount').value = '';
      else if (key === 'inStock') document.getElementById('filter-instock').checked = false;
      else if (key === 'offers') document.getElementById('filter-offers').checked = false;
      currentPage = 1;
      fetchProducts(true);
    });
  });

  document.getElementById('strip-reset-btn')?.addEventListener('click', clearAllFilters);
}

async function loadFilterOptions(selectedCategory, selectedBrand) {
  const catSelect = document.getElementById('filter-category');
  const brandSelect = document.getElementById('filter-brand');
  try {
    const data = await getCatalogMetadata();
    for (const cat of data.categories || []) {
      const opt = document.createElement('option');
      opt.value = cat.slug;
      opt.textContent = `${cat.name} (${cat.product_count})`;
      catSelect.appendChild(opt);
    }
    if (selectedCategory) {
      catSelect.value = selectedCategory;
    }

    for (const b of data.brands || []) {
      const opt = document.createElement('option');
      opt.value = b.name;
      opt.textContent = `${b.name} (${b.product_count})`;
      brandSelect.appendChild(opt);
    }
    if (selectedBrand) {
      const matched = Array.from(brandSelect.options).find(
        (o) => o.value.toLowerCase() === selectedBrand.toLowerCase()
      );
      if (matched) brandSelect.value = matched.value;
    }
  } catch {
    // Non-blocking
  }
}

function openFilterDrawer() {
  const drawer = document.getElementById('filter-drawer');
  const backdrop = document.getElementById('filter-drawer-backdrop');
  const openBtn = document.getElementById('open-filters-btn');
  if (!drawer || !backdrop) return;

  lockBodyScroll('filter-drawer');
  backdrop.classList.add('open');
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  openBtn?.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => document.getElementById('close-filters-btn')?.focus());
}

function closeFilterDrawer(restoreFocus = false) {
  const drawer = document.getElementById('filter-drawer');
  const backdrop = document.getElementById('filter-drawer-backdrop');
  const openBtn = document.getElementById('open-filters-btn');
  if (!drawer || !backdrop || !drawer.classList.contains('open')) return;

  drawer.classList.remove('open');
  backdrop.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
  openBtn?.setAttribute('aria-expanded', 'false');
  unlockBodyScroll('filter-drawer');
  if (restoreFocus) openBtn?.focus();
}

function renderPagination(pagination) {
  const el = document.getElementById('catalog-pagination');
  if (!el) return;
  el.innerHTML = '';
  if (!pagination || pagination.totalPages <= 1) return;

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'btn btn-secondary btn-sm';
  prev.textContent = 'Previous';
  prev.disabled = pagination.page <= 1;
  prev.addEventListener('click', () => {
    currentPage = pagination.page - 1;
    fetchProducts(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  el.appendChild(prev);

  for (let i = 1; i <= pagination.totalPages; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn btn-sm ${i === pagination.page ? 'btn-primary' : 'btn-secondary'}`;
    btn.textContent = String(i);
    btn.addEventListener('click', () => {
      currentPage = i;
      fetchProducts(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    el.appendChild(btn);
  }

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'btn btn-secondary btn-sm';
  next.textContent = 'Next';
  next.disabled = pagination.page >= pagination.totalPages;
  next.addEventListener('click', () => {
    currentPage = pagination.page + 1;
    fetchProducts(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  el.appendChild(next);
}

async function fetchProducts(pushUrl = false) {
  const grid = document.getElementById('catalog-products-grid');
  const countEl = document.getElementById('catalog-result-count');
  const params = buildSearchParams();

  updateActiveFilterIndicators();

  if (pushUrl) {
    const qs = params.toString();
    window.history.replaceState({}, '', qs ? `/products.html?${qs}` : '/products.html');
    const persistentInput = document.getElementById('persistent-search-input');
    if (persistentInput) {
      persistentInput.value = document.getElementById('filter-q').value;
    }
  }

  params.set('limit', String(PAGE_LIMIT));
  params.set('page', String(currentPage));

  const seq = ++activeRequestSeq;

  if (grid.children.length === 0) {
    grid.innerHTML = `
      <div class="skeleton" style="height:360px;"></div>
      <div class="skeleton" style="height:360px;"></div>
      <div class="skeleton" style="height:360px;"></div>
      <div class="skeleton" style="height:360px;"></div>
    `;
  }

  try {
    const queryObj = Object.fromEntries(params.entries());
    const minDiscount = Number(queryObj.minDiscount || 0);
    const data = await queryProducts(queryObj);
    if (seq !== activeRequestSeq) return;
    let products = data.products || [];
    if (minDiscount > 0) {
      products = products.filter((p) => Number(p.discount_percent || 0) >= minDiscount);
    }
    const pg = { ...data.pagination, total: products.length };

    countEl.textContent = `Showing ${products.length} of ${pg.total} product${pg.total === 1 ? '' : 's'}`;
    grid.innerHTML = '';

    if (products.length === 0) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          <h3>No matching products found</h3>
          <p>Try adjusting your search keywords, brand, discount, or price filters.</p>
          <button type="button" class="btn btn-primary btn-sm" id="empty-clear-btn">Reset All Filters</button>
        </div>
      `;
      document.getElementById('empty-clear-btn')?.addEventListener('click', clearAllFilters);
      document.getElementById('catalog-pagination').innerHTML = '';
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const product of products) {
      fragment.appendChild(renderProductCard(product));
    }
    grid.appendChild(fragment);
    renderPagination(pg);
  } catch (err) {
    if (seq !== activeRequestSeq) return;
    countEl.textContent = 'Unable to load catalog';
    grid.innerHTML = `<div class="alert alert-error" style="grid-column:1/-1;">${escapeHtml(err.message)}</div>`;
  }
}

function clearAllFilters() {
  document.getElementById('filter-q').value = '';
  document.getElementById('filter-category').value = '';
  document.getElementById('filter-brand').value = '';
  document.getElementById('filter-min-price').value = '';
  document.getElementById('filter-max-price').value = '';
  document.getElementById('filter-min-discount').value = '';
  document.getElementById('filter-instock').checked = false;
  document.getElementById('filter-offers').checked = false;
  document.getElementById('sort-select').value = 'newest';
  syncSearchClearVisibility();
  currentPage = 1;
  closeFilterDrawer(false);
  fetchProducts(true);
}

async function boot() {
  void initStorefrontPageNonBlocking();
  const initial = readQueryIntoControls();
  const filterPromise = loadFilterOptions(initial.category, initial.brand);

  const qInput = document.getElementById('filter-q');
  const clearQBtn = document.getElementById('clear-q-btn');

  qInput.addEventListener('input', () => {
    syncSearchClearVisibility();
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      currentPage = 1;
      fetchProducts(true);
    }, 280);
  });

  clearQBtn.addEventListener('click', () => {
    qInput.value = '';
    syncSearchClearVisibility();
    currentPage = 1;
    fetchProducts(true);
    qInput.focus();
  });

  document.getElementById('catalog-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(searchDebounceTimer);
    currentPage = 1;
    fetchProducts(true);
  });

  document.getElementById('sort-select').addEventListener('change', () => {
    currentPage = 1;
    fetchProducts(true);
  });

  document.getElementById('open-filters-btn').addEventListener('click', openFilterDrawer);
  document.getElementById('close-filters-btn').addEventListener('click', () => closeFilterDrawer(true));
  document.getElementById('filter-drawer-backdrop').addEventListener('click', () => closeFilterDrawer(true));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const drawer = document.getElementById('filter-drawer');
      if (drawer?.classList.contains('open')) {
        closeFilterDrawer(true);
      }
    }
  });

  document.getElementById('filter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    currentPage = 1;
    closeFilterDrawer(false);
    fetchProducts(true);
  });

  document.getElementById('clear-filters-btn').addEventListener('click', clearAllFilters);

  await Promise.all([filterPromise, fetchProducts(false)]);
}

boot();
