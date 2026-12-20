import {
  attachImageFallback,
  escapeHtml,
  formatINR,
  getEmailAppProvider,
  getSessionUser,
  lockBodyScroll,
  navigateBackOrFallback,
  readUiCountsHint,
  readUiSessionHint,
  safeImageUrl,
  setSessionUser,
  showToast,
  unlockBodyScroll,
} from './api.js';
import {
  clearRecentSearches,
  getRecentSearches,
  pushRecentSearch,
  rankSmartSuggestions,
} from './smart-search.js';
import {
  addCartItem,
  addWishlistItem,
  getCart,
  getWishlist,
  loadCatalog,
  refreshEmailVerificationStatus,
  removeWishlistItem,
  signOutAccount,
} from './store.js';

let wishlistProductIds = new Set();
let documentDropdownListenerBound = false;
let mobileDrawerKeyListenerBound = false;
let globalShortcutBound = false;
let headerScrollBound = false;
let smartCatalogPromise = null;

const SEARCH_EXCLUDED_PATHS = new Set([
  '/order-details.html',
  '/order-confirmation.html',
  '/payment-status.html',
  '/checkout.html',
  '/my-orders.html',
  '/login.html',
  '/register.html',
  '/forgot-password.html',
  '/reset-password.html',
  '/verify-email.html',
  '/404.html',
]);

const QUICK_SEARCH_PRESETS = [
  { label: 'Under ₹2,000', q: 'under 2000' },
  { label: 'Special Offers', q: 'offers' },
  { label: 'Hoodies', q: 'hoodies' },
  { label: 'Shoes', q: 'shoes' },
  { label: 'Jackets', q: 'jackets' },
  { label: 'Skin Care', q: 'skin care' },
];

const BACK_NAV_FALLBACKS = {
  '/products.html': { href: '/index.html', label: 'Back to Home' },
  '/product-details.html': { href: '/products.html', label: 'Back' },
  '/categories.html': { href: '/index.html', label: 'Back to Home' },
  '/cart.html': { href: '/products.html', label: 'Continue Shopping' },
  '/checkout.html': { href: '/cart.html', label: 'Back to Cart' },
  '/wishlist.html': { href: '/products.html', label: 'Back to Shop' },
  '/my-orders.html': { href: '/profile.html', label: 'Back' },
  '/order-details.html': { href: '/my-orders.html', label: 'Back to My Orders' },
  '/order-confirmation.html': { href: '/my-orders.html', label: 'Back to My Orders' },
  '/payment-status.html': { href: '/my-orders.html', label: 'Back to My Orders' },
  '/verify-email.html': { href: '/index.html', label: 'Back to Home' },
  '/profile.html': { href: '/index.html', label: 'Back' },
  '/edit-profile.html': { href: '/profile.html', label: 'Back to Profile' },
  '/about.html': { href: '/index.html', label: 'Back' },
  '/contact.html': { href: '/index.html', label: 'Back' },
  '/privacy.html': { href: '/index.html', label: 'Back' },
  '/terms.html': { href: '/index.html', label: 'Back' },
};

function isCurrentPath(href) {
  const path = window.location.pathname;
  if (href === '/index.html' && (path === '/' || path === '/index.html')) return true;
  return path === href;
}

export function shouldShowPersistentSearch() {
  const raw = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (raw === '/' || raw === '/index.html') return true;
  const normalized = raw.endsWith('.html') ? raw : `${raw}.html`;
  return !SEARCH_EXCLUDED_PATHS.has(normalized);
}

async function getSmartCatalog() {
  if (!smartCatalogPromise) {
    smartCatalogPromise = loadCatalog().catch((err) => {
      smartCatalogPromise = null;
      throw err;
    });
  }
  return smartCatalogPromise;
}

function getIcons() {
  return {
    search: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`,
    cart: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>`,
    sun: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
    moon: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`,
    user: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
    heart: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`,
    menu: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="18" y2="18"/></svg>`,
    close: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
    back: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>`,
    arrowRight: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>`,
  };
}

function setBackgroundInert(isInert) {
  const targets = [
    document.getElementById('site-header'),
    document.querySelector('main'),
    document.getElementById('site-footer'),
  ];
  for (const el of targets) {
    if (!el) continue;
    if (isInert) {
      el.setAttribute('inert', '');
      el.setAttribute('aria-hidden', 'true');
    } else {
      el.removeAttribute('inert');
      el.removeAttribute('aria-hidden');
    }
  }
}

export function openMobileDrawer() {
  const drawer = document.getElementById('mobile-drawer');
  const backdrop = document.getElementById('mobile-drawer-backdrop');
  const toggleBtn = document.getElementById('mobile-menu-btn');
  if (!drawer || !backdrop) return;

  lockBodyScroll('mobile-drawer');
  setBackgroundInert(true);
  backdrop.classList.add('open');
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  toggleBtn?.setAttribute('aria-expanded', 'true');

  const closeBtn = document.getElementById('mobile-drawer-close');
  requestAnimationFrame(() => closeBtn?.focus());
}

export function closeMobileDrawer(restoreFocus = false) {
  const drawer = document.getElementById('mobile-drawer');
  const backdrop = document.getElementById('mobile-drawer-backdrop');
  const toggleBtn = document.getElementById('mobile-menu-btn');
  if (!drawer || !backdrop) return;
  if (!drawer.classList.contains('open')) return;

  drawer.classList.remove('open');
  backdrop.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
  toggleBtn?.setAttribute('aria-expanded', 'false');
  setBackgroundInert(false);
  unlockBodyScroll('mobile-drawer');

  if (restoreFocus && toggleBtn) {
    toggleBtn.focus();
  }
}

function renderMobileDrawerBody(user) {
  const drawer = document.getElementById('mobile-drawer');
  if (!drawer) return;

  const icons = getIcons();
  const navLink = (href, label) =>
    `<a href="${href}" class="${isCurrentPath(href) ? 'active' : ''}">${label}</a>`;

  const accountSectionHtml = user
    ? `
      <div class="mobile-drawer-user">
        <strong>${escapeHtml(user.full_name)}</strong>
        <span>${escapeHtml(user.email)}</span>
      </div>
      <div class="mobile-nav-section-label">My Account</div>
      <div class="mobile-nav-list">
        ${navLink('/profile.html', 'My Profile')}
        ${navLink('/my-orders.html', 'My Orders')}
        ${navLink('/wishlist.html', 'Wishlist')}
        ${navLink('/cart.html', 'Shopping Cart')}
        ${user.role === 'admin' ? navLink('/admin/dashboard.html', 'Admin Dashboard') : ''}
        <button type="button" id="mobile-logout-btn" style="color:var(--danger);">Sign Out</button>
      </div>
    `
    : `
      <div class="mobile-nav-section-label">Account</div>
      <div class="mobile-nav-list">
        ${navLink('/login.html', 'Customer Sign In')}
        ${navLink('/register.html', 'Create Account')}
        ${navLink('/cart.html', 'Shopping Cart')}
      </div>
    `;

  drawer.innerHTML = `
    <div class="mobile-drawer-head">
      <a href="/index.html" class="brand-wordmark">Cart<span>well</span></a>
      <button type="button" class="icon-btn" id="mobile-drawer-close" aria-label="Close navigation menu">
        ${icons.close}
      </button>
    </div>

    <div class="mobile-nav-section-label">Storefront</div>
    <div class="mobile-nav-list">
      ${navLink('/index.html', 'Home')}
      ${navLink('/products.html', 'Shop All Products')}
      ${navLink('/categories.html', 'Categories')}
      ${navLink('/products.html?offers=true', 'Special Offers')}
    </div>

    <div class="mobile-nav-divider"></div>

    ${accountSectionHtml}

    <div class="mobile-nav-divider"></div>

    <div class="mobile-nav-section-label">Information</div>
    <div class="mobile-nav-list">
      ${navLink('/about.html', 'About Us')}
      ${navLink('/contact.html', 'Contact Us')}
    </div>
  `;

  document.getElementById('mobile-drawer-close')?.addEventListener('click', () => closeMobileDrawer(true));

  drawer.querySelectorAll('.mobile-nav-list a').forEach((link) => {
    link.addEventListener('click', () => closeMobileDrawer(false));
  });

  const mobileLogoutBtn = document.getElementById('mobile-logout-btn');
  mobileLogoutBtn?.addEventListener('click', async () => {
    mobileLogoutBtn.disabled = true;
    try {
      await signOutAccount();
      setSessionUser(null);
      closeMobileDrawer(false);
      showToast('Signed out successfully.');
      window.location.href = '/index.html';
    } catch (err) {
      mobileLogoutBtn.disabled = false;
      showToast(err.message, 'error');
    }
  });
}

function renderFooterAccountLinks(user) {
  const list = document.getElementById('footer-account-links');
  if (!list) return;
  if (user) {
    list.innerHTML = `
      <li><a href="/profile.html">My Profile</a></li>
      <li><a href="/my-orders.html">My Orders</a></li>
      <li><a href="/wishlist.html">Wishlist</a></li>
      <li><a href="/cart.html">Shopping Cart</a></li>
      ${user.role === 'admin' ? '<li><a href="/admin/dashboard.html">Admin Console</a></li>' : ''}
    `;
  } else {
    list.innerHTML = `
      <li><a href="/login.html">Customer Sign In</a></li>
      <li><a href="/register.html">Create Account</a></li>
      <li><a href="/cart.html">Shopping Cart</a></li>
      <li><a href="/admin/login.html">Admin Console</a></li>
    `;
  }
}

export function initBackNavigation() {
  const path = window.location.pathname;
  const config = BACK_NAV_FALLBACKS[path];
  if (!config) return;

  const main = document.querySelector('main');
  if (!main) return;

  const container = main.querySelector('.container') || main;
  if (!container || container.querySelector('.page-back-bar')) return;

  const icons = getIcons();
  const bar = document.createElement('div');
  bar.className = 'page-back-bar';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'page-back-btn';
  btn.innerHTML = `${icons.back}<span>${escapeHtml(config.label)}</span>`;
  btn.addEventListener('click', () => navigateBackOrFallback(config.href));

  bar.appendChild(btn);
  container.prepend(bar);
}

function ensureMobileDrawerScaffold() {
  let backdrop = document.getElementById('mobile-drawer-backdrop');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'mobile-drawer-backdrop';
    backdrop.className = 'drawer-backdrop';
    backdrop.addEventListener('click', () => closeMobileDrawer(true));
    document.body.appendChild(backdrop);
  }

  let drawer = document.getElementById('mobile-drawer');
  if (!drawer) {
    drawer = document.createElement('aside');
    drawer.id = 'mobile-drawer';
    drawer.className = 'mobile-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('aria-label', 'Mobile Navigation');
    drawer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(drawer);
  }

  if (!mobileDrawerKeyListenerBound) {
    mobileDrawerKeyListenerBound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const currentDrawer = document.getElementById('mobile-drawer');
        if (currentDrawer?.classList.contains('open')) {
          closeMobileDrawer(true);
        }
      }
    });
  }
}

function highlightMatch(text, tokens) {
  const raw = String(text || '');
  if (!tokens || tokens.length === 0) return escapeHtml(raw);
  const validTokens = tokens.filter((t) => t.length >= 2).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (validTokens.length === 0) return escapeHtml(raw);
  const regex = new RegExp(`(${validTokens.join('|')})`, 'gi');
  return raw
    .split(regex)
    .map((part, i) => (i % 2 === 1 ? `<mark class="smart-mark">${escapeHtml(part)}</mark>` : escapeHtml(part)))
    .join('');
}

function setupSmartPersistentSearch() {
  const shell = document.getElementById('persistent-search-shell');
  const form = document.getElementById('desktop-search-form');
  const input = document.getElementById('persistent-search-input');
  const clearBtn = document.getElementById('persistent-search-clear');
  const shortcutBadge = document.getElementById('persistent-search-kbd');
  const dropdown = document.getElementById('smart-search-dropdown');

  if (!shell || !form || !input || !dropdown) return;

  const icons = getIcons();
  let debounceTimer = null;
  let activeIndex = -1;
  let isOpen = false;

  const syncInputDecor = () => {
    const hasVal = input.value.trim().length > 0;
    if (clearBtn) clearBtn.style.display = hasVal ? 'inline-flex' : 'none';
    if (shortcutBadge) shortcutBadge.style.display = hasVal ? 'none' : '';
  };

  const navigateSearch = (queryStr) => {
    const q = String(queryStr || '').trim();
    if (q) pushRecentSearch(q);
    closeDropdown();
    window.location.href = q ? `/products.html?q=${encodeURIComponent(q)}` : '/products.html';
  };

  const openDropdown = () => {
    if (isOpen) return;
    isOpen = true;
    shell.classList.add('dropdown-open');
    dropdown.classList.add('open');
    input.setAttribute('aria-expanded', 'true');
  };

  const closeDropdown = () => {
    if (!isOpen) return;
    isOpen = false;
    activeIndex = -1;
    shell.classList.remove('dropdown-open');
    dropdown.classList.remove('open');
    input.setAttribute('aria-expanded', 'false');
  };

  const updateActiveOption = () => {
    const items = [...dropdown.querySelectorAll('[data-smart-item]')];
    items.forEach((el, idx) => {
      el.classList.toggle('is-active', idx === activeIndex);
      el.setAttribute('aria-selected', idx === activeIndex ? 'true' : 'false');
    });
    if (activeIndex >= 0 && items[activeIndex]) {
      items[activeIndex].scrollIntoView({ block: 'nearest' });
    }
  };

  const renderEmptyStateSuggestions = async () => {
    let categories = [];
    try {
      const catData = await getSmartCatalog();
      categories = catData.categories || [];
    } catch {
      categories = [];
    }
    const recent = getRecentSearches();

    dropdown.innerHTML = `
      ${
        recent.length > 0
          ? `
        <div class="smart-section">
          <div class="smart-section-head">
            <span>Recent Searches</span>
            <button type="button" class="smart-link-btn" id="smart-clear-recent">Clear</button>
          </div>
          <div class="smart-chip-row">
            ${recent
              .map(
                (term) =>
                  `<button type="button" class="smart-chip" data-smart-item data-smart-action="query" data-query="${escapeHtml(term)}">${escapeHtml(term)}</button>`
              )
              .join('')}
          </div>
        </div>
      `
          : ''
      }
      <div class="smart-section">
        <div class="smart-section-head"><span>Try Smart Search</span></div>
        <div class="smart-chip-row">
          ${QUICK_SEARCH_PRESETS.map(
            (p) =>
              `<button type="button" class="smart-chip" data-smart-item data-smart-action="query" data-query="${escapeHtml(p.q)}">${escapeHtml(p.label)}</button>`
          ).join('')}
        </div>
      </div>
      ${
        categories.length > 0
          ? `
        <div class="smart-section">
          <div class="smart-section-head"><span>Browse Departments</span></div>
          <div class="smart-chip-row">
            ${categories
              .slice(0, 13)
              .map(
                (c) =>
                  `<a href="/products.html?category=${encodeURIComponent(c.slug)}" class="smart-chip smart-chip-cat" data-smart-item>${escapeHtml(c.name)}</a>`
              )
              .join('')}
          </div>
        </div>
      `
          : ''
      }
    `;

    dropdown.querySelector('#smart-clear-recent')?.addEventListener('click', (e) => {
      e.stopPropagation();
      clearRecentSearches();
      renderEmptyStateSuggestions();
    });

    bindSuggestionClicks();
  };

  const renderQueryResults = async (rawVal) => {
    const trimmed = rawVal.trim();
    if (!trimmed) {
      await renderEmptyStateSuggestions();
      return;
    }

    let catalog;
    try {
      catalog = await getSmartCatalog();
    } catch {
      dropdown.innerHTML = `<div class="smart-empty">Press Enter to search "${escapeHtml(trimmed)}" across the catalog.</div>`;
      return;
    }

    const res = rankSmartSuggestions({
      query: trimmed,
      products: catalog.products,
      categories: catalog.categories,
      brands: catalog.brands,
    });
    activeIndex = -1;

    const badgesHtml =
      res.parsed.intentBadges.length > 0 || res.didYouMean
        ? `
      <div class="smart-intent-bar">
        ${res.parsed.intentBadges.map((b) => `<span class="smart-intent-badge">${escapeHtml(b)}</span>`).join('')}
        ${res.didYouMean ? `<span class="smart-intent-note">Smart match including <strong>${escapeHtml(res.didYouMean)}</strong></span>` : ''}
      </div>
    `
        : '';

    const quickJumps = [
      ...res.matchingCategories.map((c) => ({
        href: `/products.html?category=${encodeURIComponent(c.slug)}`,
        label: `Category: ${c.name}`,
      })),
      ...res.matchingBrands.map((b) => ({
        href: `/products.html?brand=${encodeURIComponent(b.name)}`,
        label: `Brand: ${b.name}`,
      })),
    ];

    const jumpsHtml =
      quickJumps.length > 0
        ? `
      <div class="smart-section" style="padding-bottom:8px;">
        <div class="smart-chip-row">
          ${quickJumps
            .map(
              (j) =>
                `<a href="${j.href}" class="smart-chip smart-chip-cat" data-smart-item>${escapeHtml(j.label)}</a>`
            )
            .join('')}
        </div>
      </div>
    `
        : '';

    const productsHtml =
      res.products.length > 0
        ? `
      <div class="smart-results-list" role="listbox" aria-label="Search suggestions">
        ${res.products
          .map((p) => {
            const outOfStock = p.stock_quantity <= 0;
            return `
          <a href="/product-details.html?id=${p.id}" class="smart-result-row" role="option" aria-selected="false" data-smart-item data-smart-href="/product-details.html?id=${p.id}">
            <div class="smart-result-thumb">
              <img src="${escapeHtml(safeImageUrl(p.image_url))}" alt="${escapeHtml(p.name)}" data-fallback="1" decoding="async" />
            </div>
            <div class="smart-result-info">
              <div class="smart-result-title">${highlightMatch(p.name, res.parsed.rawTokens)}</div>
              <div class="smart-result-meta">
                <span>${highlightMatch(p.brand, res.parsed.rawTokens)}</span>
                <span>&middot;</span>
                <span>${escapeHtml(p.category_name)}</span>
                ${outOfStock ? '<span style="color:var(--danger);font-weight:600;">&middot; Out of Stock</span>' : ''}
              </div>
            </div>
            <div class="smart-result-price">
              <span class="mono">${formatINR(p.effective_price)}</span>
              ${p.discount_percent > 0 ? `<small>${p.discount_percent}% off</small>` : ''}
            </div>
          </a>
        `;
          })
          .join('')}
      </div>
      <div class="smart-footer-bar">
        <button type="button" class="smart-view-all-btn" data-smart-item data-smart-action="query" data-query="${escapeHtml(trimmed)}">
          <span>View all ${res.totalMatches} result${res.totalMatches === 1 ? '' : 's'} for &ldquo;${escapeHtml(trimmed)}&rdquo;</span>
          ${icons.arrowRight}
        </button>
      </div>
    `
        : `
      <div class="smart-empty">
        <p style="margin:0 0 10px;">No exact product match for &ldquo;${escapeHtml(trimmed)}&rdquo;.</p>
        <div class="smart-chip-row" style="justify-content:center;">
          ${QUICK_SEARCH_PRESETS.slice(0, 4)
            .map(
              (p) =>
                `<button type="button" class="smart-chip" data-smart-item data-smart-action="query" data-query="${escapeHtml(p.q)}">${escapeHtml(p.label)}</button>`
            )
            .join('')}
        </div>
      </div>
    `;

    dropdown.innerHTML = `${badgesHtml}${jumpsHtml}${productsHtml}`;
    attachImageFallback(dropdown);
    bindSuggestionClicks();
  };

  const bindSuggestionClicks = () => {
    dropdown.querySelectorAll('[data-smart-action="query"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const q = btn.dataset.query || '';
        input.value = q;
        syncInputDecor();
        navigateSearch(q);
      });
    });

    dropdown.querySelectorAll('a[data-smart-item]').forEach((link) => {
      link.addEventListener('click', () => {
        const val = input.value.trim();
        if (val) pushRecentSearch(val);
        closeDropdown();
      });
    });
  };

  syncInputDecor();

  const warmSmartCatalog = () => {
    void getSmartCatalog().catch(() => {});
  };
  shell.addEventListener('pointerenter', warmSmartCatalog, { once: true });

  input.addEventListener('focus', () => {
    warmSmartCatalog();
    openDropdown();
    if (input.value.trim()) {
      renderQueryResults(input.value);
    } else {
      renderEmptyStateSuggestions();
    }
  });

  input.addEventListener('input', () => {
    syncInputDecor();
    openDropdown();
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      renderQueryResults(input.value);
    }, 65);
  });

  input.addEventListener('keydown', (e) => {
    const items = [...dropdown.querySelectorAll('[data-smart-item]')];
    if (e.key === 'ArrowDown') {
      if (!isOpen) openDropdown();
      if (items.length > 0) {
        e.preventDefault();
        activeIndex = (activeIndex + 1) % items.length;
        updateActiveOption();
      }
    } else if (e.key === 'ArrowUp') {
      if (items.length > 0) {
        e.preventDefault();
        activeIndex = activeIndex <= 0 ? items.length - 1 : activeIndex - 1;
        updateActiveOption();
      }
    } else if (e.key === 'Enter' && activeIndex >= 0 && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].click();
    } else if (e.key === 'Escape') {
      closeDropdown();
      input.blur();
    }
  });

  clearBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    input.value = '';
    syncInputDecor();
    input.focus();
    renderEmptyStateSuggestions();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    navigateSearch(input.value);
  });

  document.addEventListener('click', (e) => {
    if (!shell.contains(e.target)) {
      closeDropdown();
    }
  });

  if (!globalShortcutBound) {
    globalShortcutBound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) {
        return;
      }
      const targetInput = document.getElementById('persistent-search-input');
      if (targetInput) {
        e.preventDefault();
        targetInput.focus();
        targetInput.select();
      }
    });
  }
}

export function renderLayout() {
  const icons = getIcons();
  const headerMount = document.getElementById('site-header');
  const footerMount = document.getElementById('site-footer');
  const showSearch = shouldShowPersistentSearch();
  const hintUser = readUiSessionHint();
  const hintCounts = readUiCountsHint();
  if (Array.isArray(hintCounts.wishlistIds) && hintCounts.wishlistIds.length > 0) {
    wishlistProductIds = new Set(hintCounts.wishlistIds.map((id) => Number(id)));
  }

  if (headerMount) {
    const queryVal = new URLSearchParams(window.location.search).get('q') || '';
    headerMount.className = 'site-header';
    headerMount.innerHTML = `
      <div class="container header-inner ${showSearch ? 'has-persistent-search' : 'no-persistent-search'}">
        <a href="/index.html" class="brand-wordmark">Cart<span>well</span></a>

        ${
          showSearch
            ? `
          <div class="smart-search-shell" id="persistent-search-shell">
            <form class="header-search smart-search-bar" id="desktop-search-form" role="search" autocomplete="off">
              <span class="smart-search-leading" aria-hidden="true">${icons.search}</span>
              <input
                type="search"
                id="persistent-search-input"
                name="q"
                value="${escapeHtml(queryVal)}"
                placeholder="Search products, brands, or 'under 3000'..."
                aria-label="Smart product search"
                aria-autocomplete="list"
                aria-expanded="false"
                aria-controls="smart-search-dropdown"
              />
              <button type="button" class="smart-clear-btn" id="persistent-search-clear" aria-label="Clear search" style="display:none;">
                ${icons.close}
              </button>
              <kbd class="smart-kbd-hint" id="persistent-search-kbd" title="Press / to search">/</kbd>
              <button type="submit" class="smart-submit-btn" aria-label="Search">${icons.arrowRight}</button>
            </form>
            <div class="smart-search-dropdown" id="smart-search-dropdown"></div>
          </div>
        `
            : ''
        }

        <nav class="header-nav" aria-label="Primary Navigation">
          <a href="/index.html" class="nav-link ${isCurrentPath('/index.html') ? 'active' : ''}">Home</a>
          <a href="/products.html" class="nav-link ${isCurrentPath('/products.html') ? 'active' : ''}">Shop</a>
          <a href="/categories.html" class="nav-link ${isCurrentPath('/categories.html') ? 'active' : ''}">Categories</a>
          <a href="/wishlist.html" class="nav-link ${isCurrentPath('/wishlist.html') ? 'active' : ''}">Wishlist</a>
          <a href="/my-orders.html" class="nav-link ${isCurrentPath('/my-orders.html') ? 'active' : ''}">My Orders</a>
        </nav>

        <div class="header-actions">
          <button type="button" class="icon-btn" id="theme-toggle-btn" aria-label="Toggle color theme" title="Toggle light or dark mode">
            <span id="theme-icon-slot">${document.documentElement.classList.contains('dark') ? icons.sun : icons.moon}</span>
          </button>

          <a href="/cart.html" class="icon-btn" aria-label="Shopping cart">
            ${icons.cart}
            <span class="cart-count" id="header-cart-count">${Number(hintCounts.cartCount || 0)}</span>
          </a>

          <div class="account-menu" id="header-account-area">
            <a href="/login.html" class="icon-btn" id="header-login-link">${icons.user}<span>Sign In</span></a>
          </div>

          <button type="button" class="icon-btn mobile-menu-toggle" id="mobile-menu-btn" aria-label="Open navigation menu" aria-expanded="false" aria-controls="mobile-drawer">
            ${icons.menu}
          </button>
        </div>
      </div>
    `;
  }

  ensureMobileDrawerScaffold();
  renderHeaderAccountMenu(hintUser);
  renderMobileDrawerBody(hintUser);

  if (footerMount) {
    footerMount.className = 'site-footer';
    footerMount.innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div>
            <a href="/index.html" class="brand-wordmark">Cart<span>well</span></a>
            <p style="color:var(--text-muted);margin-top:12px;max-width:34ch;font-size:0.9rem;">
              Curated ethnic wear, jackets, hoodies, footwear, accessories, home decor, skincare, and haircare backed by transparent pricing and reliable delivery.
            </p>
          </div>
          <div>
            <h4 class="footer-heading">Shop</h4>
            <ul class="footer-links">
              <li><a href="/products.html">All Products</a></li>
              <li><a href="/categories.html">Categories</a></li>
              <li><a href="/products.html?offers=true">Special Offers</a></li>
              <li><a href="/cart.html">Shopping Cart</a></li>
              <li><a href="/wishlist.html">Wishlist</a></li>
            </ul>
          </div>
          <div>
            <h4 class="footer-heading">Account</h4>
            <ul class="footer-links" id="footer-account-links">
              <li><a href="/login.html">Customer Sign In</a></li>
              <li><a href="/register.html">Create Account</a></li>
              <li><a href="/cart.html">Shopping Cart</a></li>
              <li><a href="/admin/login.html">Admin Console</a></li>
            </ul>
          </div>
          <div>
            <h4 class="footer-heading">Company</h4>
            <ul class="footer-links">
              <li><a href="/about.html">About Us</a></li>
              <li><a href="/contact.html">Contact Us</a></li>
              <li><a href="/privacy.html">Privacy Policy</a></li>
              <li><a href="/terms.html">Terms &amp; Conditions</a></li>
            </ul>
          </div>
        </div>
        <div class="footer-bottom">
          <span>&copy; ${new Date().getFullYear()} Cartwell Retail. All rights reserved.</span>
          <span>Cash on Delivery / Pay on Delivery Available &middot; Secure Session Checkout</span>
        </div>
      </div>
    `;
  }

  renderFooterAccountLinks(hintUser);
  renderVerificationBanner(hintUser);
  initBackNavigation();
  bindHeaderEvents();
  bindGlobalFocusVerification();
  if (showSearch) {
    setupSmartPersistentSearch();
  }
}

function bindHeaderEvents() {
  const themeBtn = document.getElementById('theme-toggle-btn');
  const iconSlot = document.getElementById('theme-icon-slot');
  const icons = getIcons();

  if (themeBtn && iconSlot) {
    themeBtn.addEventListener('click', () => {
      const nextDark = !document.documentElement.classList.contains('dark');
      document.documentElement.classList.toggle('dark', nextDark);
      try {
        localStorage.setItem('shopease_theme', nextDark ? 'dark' : 'light');
      } catch {
        // Ignore storage error
      }
      iconSlot.innerHTML = nextDark ? icons.sun : icons.moon;
    });
  }

  if (!headerScrollBound) {
    headerScrollBound = true;
    const onScroll = () => {
      const hdr = document.getElementById('site-header');
      if (hdr) hdr.classList.toggle('is-scrolled', window.scrollY > 10);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  const mobileBtn = document.getElementById('mobile-menu-btn');
  mobileBtn?.addEventListener('click', () => {
    const drawer = document.getElementById('mobile-drawer');
    if (drawer?.classList.contains('open')) {
      closeMobileDrawer(true);
    } else {
      openMobileDrawer();
    }
  });
}

function bumpCartBadge() {
  const countEl = document.getElementById('header-cart-count');
  if (!countEl) return;
  countEl.classList.remove('bump');
  void countEl.offsetWidth;
  countEl.classList.add('bump');
}

function renderHeaderAccountMenu(user) {
  const icons = getIcons();
  const accountArea = document.getElementById('header-account-area');
  if (!accountArea) return;

  if (user) {
    const firstName = (user.full_name || 'Account').split(' ')[0];
    accountArea.innerHTML = `
      <button type="button" class="icon-btn" id="account-menu-trigger" aria-expanded="false">
        ${icons.user}
        <span>${escapeHtml(firstName)}</span>
      </button>
      <div class="account-dropdown" id="account-dropdown">
        <div class="dropdown-header">
          <strong>${escapeHtml(user.full_name || 'Member')}</strong>
          <span>${escapeHtml(user.email || '')}</span>
        </div>
        <a href="/profile.html" class="dropdown-item">My Profile</a>
        <a href="/my-orders.html" class="dropdown-item">My Orders</a>
        <a href="/wishlist.html" class="dropdown-item">Wishlist</a>
        ${user.role === 'admin' ? '<a href="/admin/dashboard.html" class="dropdown-item">Admin Dashboard</a>' : ''}
        <button type="button" class="dropdown-item" id="header-logout-btn" style="color:var(--danger);">Sign Out</button>
      </div>
    `;

    const trigger = document.getElementById('account-menu-trigger');
    const dropdown = document.getElementById('account-dropdown');
    trigger?.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = dropdown.classList.toggle('open');
      trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    if (!documentDropdownListenerBound) {
      documentDropdownListenerBound = true;
      document.addEventListener('click', (e) => {
        const area = document.getElementById('header-account-area');
        const dd = document.getElementById('account-dropdown');
        const trg = document.getElementById('account-menu-trigger');
        if (dd && area && !area.contains(e.target)) {
          dd.classList.remove('open');
          trg?.setAttribute('aria-expanded', 'false');
        }
      });
    }

    const logoutBtn = document.getElementById('header-logout-btn');
    logoutBtn?.addEventListener('click', async () => {
      logoutBtn.disabled = true;
      try {
        await signOutAccount();
        setSessionUser(null);
        showToast('Signed out successfully.');
        window.location.href = '/index.html';
      } catch (err) {
        logoutBtn.disabled = false;
        showToast(err.message, 'error');
      }
    });
  } else {
    accountArea.innerHTML = `<a href="/login.html" class="icon-btn" id="header-login-link">${icons.user}<span>Sign In</span></a>`;
  }
}

export async function refreshHeaderSessionAndCounts({ waitForCounts = false } = {}) {
  let user = null;
  try {
    user = await getSessionUser();
  } catch {
    user = null;
  }

  renderMobileDrawerBody(user);
  renderFooterAccountLinks(user);
  renderHeaderAccountMenu(user);
  renderVerificationBanner(user);

  const countsPromise = Promise.all([refreshCartCount(user), refreshWishlistSet(user)]).then(() => {
    syncRenderedWishlistButtons();
  });

  if (waitForCounts) {
    await countsPromise;
  }
  return user;
}

export async function refreshCartCount(_knownUser = undefined) {
  const countEl = document.getElementById('header-cart-count');
  if (!countEl) return;
  try {
    const cartData = await getCart();
    countEl.textContent = String(cartData.summary?.total_items || 0);
  } catch {
    countEl.textContent = '0';
  }
}

export async function refreshWishlistSet(knownUser = undefined) {
  const user = knownUser !== undefined ? knownUser : await getSessionUser();
  if (!user) {
    wishlistProductIds = new Set();
    return wishlistProductIds;
  }
  try {
    const data = await getWishlist();
    wishlistProductIds = new Set((data.items || []).map((i) => Number(i.product_id)));
  } catch {
    wishlistProductIds = new Set();
  }
  return wishlistProductIds;
}

export function isWishlisted(productId) {
  return wishlistProductIds.has(Number(productId));
}

let globalFocusVerificationBound = false;
function bindGlobalFocusVerification() {
  if (globalFocusVerificationBound) return;
  globalFocusVerificationBound = true;

  const onWindowFocus = async () => {
    let user = null;
    try {
      user = await getSessionUser();
    } catch {
      return;
    }
    if (user && user.email_verified === false) {
      try {
        const refreshed = await refreshEmailVerificationStatus();
        if (refreshed?.email_verified) {
          setSessionUser(refreshed);
          showToast('Email verified successfully! Welcome to Cartwell.');
          await refreshHeaderSessionAndCounts();
        }
      } catch {
        // ignore
      }
    }
  };

  window.addEventListener('focus', onWindowFocus);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') onWindowFocus();
  });
}

function renderVerificationBanner(user) {
  let banner = document.getElementById('global-verify-alert-bar');
  const currentPath = window.location.pathname;
  if (!user || user.email_verified !== false || currentPath === '/verify-email.html') {
    if (banner) banner.remove();
    return;
  }

  const provider = getEmailAppProvider(user.email);
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'global-verify-alert-bar';
    banner.className = 'verify-alert-bar';
    const header = document.getElementById('site-header');
    if (header && header.parentNode) {
      header.parentNode.insertBefore(banner, header);
    } else {
      document.body.prepend(banner);
    }
  }

  banner.innerHTML = `
    <div class="container verify-alert-inner">
      <div class="verify-alert-text">
        <span aria-hidden="true">✉️</span>
        <span>Please verify your email <strong>${escapeHtml(user.email)}</strong> to complete orders and access profile.</span>
      </div>
      <div class="verify-alert-actions">
        <a href="${escapeHtml(provider.webUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" style="min-height:30px;padding:3px 10px;font-size:0.8rem;">
          ${escapeHtml(provider.buttonLabel)}
        </a>
        <a href="/verify-email.html?email=${encodeURIComponent(user.email)}" class="btn btn-primary btn-sm" style="min-height:30px;padding:3px 10px;font-size:0.8rem;">
          Verify Now
        </a>
      </div>
    </div>
  `;
}

export function syncRenderedWishlistButtons() {
  document.querySelectorAll('.product-wish-btn[data-wish-id]').forEach((btn) => {
    const id = Number(btn.dataset.wishId);
    btn.classList.toggle('active', wishlistProductIds.has(id));
  });
}

export async function addToCartAction(product, quantity = 1, triggerBtn = null) {
  if (!product || product.stock_quantity <= 0) {
    showToast('This product is currently out of stock.', 'error');
    return false;
  }

  if (triggerBtn) {
    if (triggerBtn.dataset.busy === '1') return false;
    triggerBtn.dataset.busy = '1';
    triggerBtn.disabled = true;
  }

  try {
    const data = await addCartItem(product.id, quantity);
    const countEl = document.getElementById('header-cart-count');
    if (countEl) {
      countEl.textContent = String(data.summary?.total_items || 0);
      bumpCartBadge();
    }
    showToast(`Added "${product.name}" to your cart.`);
    return true;
  } catch (err) {
    showToast(err.message, 'error');
    return false;
  } finally {
    if (triggerBtn) {
      delete triggerBtn.dataset.busy;
      triggerBtn.disabled = product.stock_quantity <= 0;
    }
  }
}

export async function toggleWishlistAction(productId, btnEl = null) {
  const user = await getSessionUser();
  if (!user) {
    showToast('Please sign in to save items to your wishlist.', 'error');
    const redirect = encodeURIComponent(window.location.pathname + window.location.search);
    setTimeout(() => {
      window.location.href = `/login.html?redirect=${redirect}`;
    }, 650);
    return;
  }

  if (btnEl?.dataset.busy === '1') return;
  if (btnEl) btnEl.dataset.busy = '1';

  const idNum = Number(productId);
  const wasSaved = wishlistProductIds.has(idNum);

  if (wasSaved) {
    wishlistProductIds.delete(idNum);
    btnEl?.classList.remove('active');
  } else {
    wishlistProductIds.add(idNum);
    if (btnEl) {
      btnEl.classList.add('active');
      btnEl.classList.remove('pulse');
      void btnEl.offsetWidth;
      btnEl.classList.add('pulse');
    }
  }

  try {
    if (wasSaved) {
      await removeWishlistItem(idNum);
      showToast('Removed from wishlist.');
    } else {
      await addWishlistItem(idNum);
      showToast('Saved to wishlist.');
    }
  } catch (err) {
    if (wasSaved) {
      wishlistProductIds.add(idNum);
      btnEl?.classList.add('active');
    } else {
      wishlistProductIds.delete(idNum);
      btnEl?.classList.remove('active');
    }
    showToast(err.message, 'error');
  } finally {
    if (btnEl) delete btnEl.dataset.busy;
  }
}

export function renderProductCard(product) {
  const icons = getIcons();
  const hasDiscount = product.discount_price !== null && product.discount_price !== undefined;
  const displayPrice = hasDiscount ? product.discount_price : product.price;
  const wishActive = isWishlisted(product.id);
  const outOfStock = product.stock_quantity <= 0;

  const card = document.createElement('article');
  card.className = 'product-card';
  card.innerHTML = `
    <div class="product-media">
      <a href="/product-details.html?id=${product.id}">
        <img src="${escapeHtml(safeImageUrl(product.image_url))}" alt="${escapeHtml(product.name)}" referrerpolicy="no-referrer" data-fallback="1" loading="lazy" decoding="async" />
      </a>
      <button type="button" class="product-wish-btn ${wishActive ? 'active' : ''}" data-wish-id="${product.id}" aria-label="Toggle wishlist for ${escapeHtml(product.name)}">
        ${icons.heart}
      </button>
    </div>
    <div class="product-body">
      <div class="product-meta">
        <span>${escapeHtml(product.brand)}</span>
        <span aria-hidden="true">&middot;</span>
        <span>${escapeHtml(product.category_name || '')}</span>
      </div>
      <h3 class="product-title">
        <a href="/product-details.html?id=${product.id}">${escapeHtml(product.name)}</a>
      </h3>
      <div class="product-rating-row">
        <span class="tabular-nums">${Number(product.rating).toFixed(1)} / 5</span>
        <span aria-hidden="true">&middot;</span>
        <span style="color:${outOfStock ? 'var(--danger)' : 'var(--success)'};font-weight:600;">
          ${outOfStock ? 'Out of Stock' : 'In Stock'}
        </span>
      </div>
      <div class="product-price-row">
        <span class="price-current">${formatINR(displayPrice)}</span>
        ${hasDiscount ? `<span class="price-original">${formatINR(product.price)}</span>` : ''}
        ${product.discount_percent > 0 ? `<span class="price-discount">${product.discount_percent}% off</span>` : ''}
      </div>
      <div class="product-actions">
        <button type="button" class="btn btn-primary btn-sm" data-add-cart="${product.id}" ${outOfStock ? 'disabled' : ''}>
          ${outOfStock ? 'Unavailable' : 'Add to Cart'}
        </button>
        <a href="/product-details.html?id=${product.id}" class="btn btn-secondary btn-sm">Details</a>
      </div>
    </div>
  `;

  attachImageFallback(card);

  const addBtn = card.querySelector('[data-add-cart]');
  addBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    addToCartAction(product, 1, addBtn);
  });

  const wishBtn = card.querySelector('[data-wish-id]');
  wishBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    toggleWishlistAction(product.id, wishBtn);
  });

  return card;
}

export async function initStorefrontPage() {
  renderLayout();
  return refreshHeaderSessionAndCounts({ waitForCounts: false });
}

export function initStorefrontPageNonBlocking() {
  renderLayout();
  return refreshHeaderSessionAndCounts({ waitForCounts: false }).catch(() => null);
}
