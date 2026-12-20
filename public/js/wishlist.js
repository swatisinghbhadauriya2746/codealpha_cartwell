import { attachImageFallback, escapeHtml, formatINR, safeImageUrl, showToast } from './api.js';
import { initStorefrontPage, refreshWishlistSet } from './layout.js';
import { addCartItem, getWishlist, removeWishlistItem } from './store.js';

async function loadWishlist() {
  const root = document.getElementById('wishlist-root');
  try {
    const data = await getWishlist();
    const items = data.items || [];

    if (items.length === 0) {
      root.innerHTML = `
        <div class="empty-state">
          <h3>Your wishlist is empty</h3>
          <p>Save products you like while browsing so you can move them to your cart anytime.</p>
          <a href="/products.html" class="btn btn-primary">Discover Products</a>
        </div>
      `;
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'product-grid';

    for (const item of items) {
      const hasDiscount = item.discount_price !== null && item.discount_price !== undefined;
      const displayPrice = hasDiscount ? item.discount_price : item.price;
      const outOfStock = item.stock_quantity <= 0;

      const card = document.createElement('article');
      card.className = 'product-card';
      card.innerHTML = `
        <div class="product-media">
          <a href="/product-details.html?id=${item.product_id}">
            <img src="${escapeHtml(safeImageUrl(item.image_url))}" alt="${escapeHtml(item.name)}" referrerpolicy="no-referrer" data-fallback="1" loading="lazy" decoding="async" />
          </a>
        </div>
        <div class="product-body">
          <div class="product-meta">
            <span>${escapeHtml(item.brand)}</span>
            <span aria-hidden="true">&middot;</span>
            <span>${escapeHtml(item.category_name)}</span>
          </div>
          <h3 class="product-title">
            <a href="/product-details.html?id=${item.product_id}">${escapeHtml(item.name)}</a>
          </h3>
          <div class="product-price-row">
            <span class="price-current">${formatINR(displayPrice)}</span>
            ${hasDiscount ? `<span class="price-original">${formatINR(item.price)}</span>` : ''}
          </div>
          <div class="product-actions">
            <button type="button" class="btn btn-primary btn-sm" data-move-id="${item.product_id}" ${outOfStock ? 'disabled' : ''}>
              ${outOfStock ? 'Out of Stock' : 'Move to Cart'}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" data-remove-wish="${item.product_id}">Remove</button>
          </div>
        </div>
      `;
      grid.appendChild(card);
    }

    root.innerHTML = '';
    root.appendChild(grid);
    attachImageFallback(grid);

    grid.querySelectorAll('[data-move-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const productId = Number(btn.dataset.moveId);
        btn.disabled = true;
        try {
          const [cartData] = await Promise.all([addCartItem(productId, 1), removeWishlistItem(productId)]);
          const countEl = document.getElementById('header-cart-count');
          if (countEl) countEl.textContent = String(cartData?.summary?.total_items || 0);
          void refreshWishlistSet();
          showToast('Moved item to shopping cart.');
          await loadWishlist();
        } catch (err) {
          btn.disabled = false;
          showToast(err.message, 'error');
        }
      });
    });

    grid.querySelectorAll('[data-remove-wish]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        btn.disabled = true;
        try {
          await removeWishlistItem(Number(btn.dataset.removeWish));
          void refreshWishlistSet();
          showToast('Removed from wishlist.');
          await loadWishlist();
        } catch (err) {
          btn.disabled = false;
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    root.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function boot() {
  const user = await initStorefrontPage();
  if (!user) {
    document.getElementById('wishlist-root').innerHTML = `
      <div class="empty-state">
        <h3>Sign in to view your wishlist</h3>
        <p>Your wishlist is saved securely to your Cartwell account across sessions.</p>
        <a href="/login.html?redirect=/wishlist.html" class="btn btn-primary">Sign In</a>
      </div>
    `;
    return;
  }
  await loadWishlist();
}

boot();
