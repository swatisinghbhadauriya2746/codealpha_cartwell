import { attachImageFallback, escapeHtml, getCatalogMetadata, safeImageUrl } from './api.js';
import { initStorefrontPageNonBlocking } from './layout.js';

async function boot() {
  void initStorefrontPageNonBlocking();
  const grid = document.getElementById('categories-list-grid');

  try {
    const data = await getCatalogMetadata();
    const categories = data.categories || [];
    if (categories.length === 0) {
      grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><h3>No categories available</h3></div>';
      return;
    }

    grid.innerHTML = categories
      .map(
        (cat) => `
      <a href="/products.html?category=${encodeURIComponent(cat.slug)}" class="category-card">
        <div class="category-thumb">
          <img src="${escapeHtml(safeImageUrl(cat.image_url))}" alt="${escapeHtml(cat.name)}" referrerpolicy="no-referrer" data-fallback="1" loading="lazy" decoding="async" />
        </div>
        <div class="category-body" style="padding:18px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:6px;">
            <h2 class="category-name" style="font-size:1.1rem;">${escapeHtml(cat.name)}</h2>
            <span class="category-count tabular-nums">${cat.product_count} items</span>
          </div>
          <p style="margin:0;font-size:0.88rem;color:var(--text-secondary);">${escapeHtml(cat.description || '')}</p>
        </div>
      </a>
    `
      )
      .join('');
    attachImageFallback(grid);
  } catch (err) {
    grid.innerHTML = `<div class="alert alert-error" style="grid-column:1/-1;">${escapeHtml(err.message)}</div>`;
  }
}

boot();
