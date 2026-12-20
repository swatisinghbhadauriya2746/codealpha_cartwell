import { attachImageFallback, escapeHtml, getCatalogMetadata, safeImageUrl, showToast } from './api.js';
import { initStorefrontPageNonBlocking, renderProductCard } from './layout.js';
import { queryProducts, subscribeNewsletter } from './store.js';

const COLLECTION_TITLES = {
  all: 'All Products',
  featured: 'Featured Products',
  trending: 'Trending Now',
  bestseller: 'Best Sellers',
  newest: 'New Arrivals',
  offers: 'Special Offers',
};

let collectionRequestSeq = 0;

async function loadCategories() {
  const grid = document.getElementById('home-categories-grid');
  if (!grid) return;

  try {
    const data = await getCatalogMetadata();
    const categories = data.categories || [];
    if (categories.length === 0) {
      grid.innerHTML = '<p style="color:var(--text-muted);">No categories available yet.</p>';
      return;
    }

    grid.innerHTML = categories
      .map(
        (cat) => `
      <a href="/products.html?category=${encodeURIComponent(cat.slug)}" class="category-card">
        <div class="category-thumb">
          <img src="${escapeHtml(safeImageUrl(cat.image_url))}" alt="${escapeHtml(cat.name)}" referrerpolicy="no-referrer" data-fallback="1" loading="lazy" decoding="async" />
        </div>
        <div class="category-body">
          <h3 class="category-name">${escapeHtml(cat.name)}</h3>
          <span class="category-count tabular-nums">${cat.product_count} product${cat.product_count === 1 ? '' : 's'}</span>
        </div>
      </a>
    `
      )
      .join('');
    attachImageFallback(grid);
  } catch (err) {
    grid.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function loadCollection(key = 'all') {
  const grid = document.getElementById('home-products-grid');
  const heading = document.getElementById('collection-heading');
  if (!grid) return;

  const seq = ++collectionRequestSeq;
  const countEl = document.getElementById('home-collection-count');
  if (heading) heading.textContent = COLLECTION_TITLES[key] || 'All Products';
  if (grid.children.length === 0) {
    if (countEl) countEl.textContent = 'Loading products from store inventory...';
    grid.innerHTML = `
      <div class="skeleton" style="height:360px;"></div>
      <div class="skeleton" style="height:360px;"></div>
      <div class="skeleton" style="height:360px;"></div>
    `;
  }

  const params = { limit: 100 };
  if (key === 'featured') params.featured = true;
  else if (key === 'trending' || key === 'bestseller') params.sort = 'rating';
  else if (key === 'offers') params.offers = true;
  else if (key === 'newest') params.sort = 'newest';

  try {
    const data = await queryProducts(params);
    if (seq !== collectionRequestSeq) return;
    const products = data.products || [];
    const total = data.pagination?.total ?? products.length;
    if (countEl) {
      countEl.textContent = `Showing ${products.length} of ${total} product${total === 1 ? '' : 's'} from live store inventory.`;
    }
    grid.innerHTML = '';
    if (products.length === 0) {
      grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><h3>No products in this collection</h3><p>Explore our complete catalog to view all available items.</p></div>';
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const product of products) {
      fragment.appendChild(renderProductCard(product));
    }
    grid.appendChild(fragment);
  } catch (err) {
    if (seq !== collectionRequestSeq) return;
    grid.innerHTML = `<div class="alert alert-error" style="grid-column:1/-1;">${escapeHtml(err.message)}</div>`;
  }
}

function bindTabs() {
  const buttons = document.querySelectorAll('.tab-btn[data-collection]');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loadCollection(btn.dataset.collection);
    });
  });
}

function bindNewsletter() {
  const form = document.getElementById('newsletter-form');
  const emailInput = document.getElementById('newsletter-email');
  if (!form || !emailInput) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = emailInput.value.trim();
    if (!email) return;

    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await subscribeNewsletter(email);
      showToast('Subscribed to Cartwell.');
      emailInput.value = '';
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

async function boot() {
  void initStorefrontPageNonBlocking();
  bindTabs();
  bindNewsletter();
  await Promise.all([loadCategories(), loadCollection('all')]);
}

boot();
