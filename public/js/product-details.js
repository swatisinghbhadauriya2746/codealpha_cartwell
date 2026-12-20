import { attachImageFallback, escapeHtml, formatINR, safeImageUrl } from './api.js';
import {
  initStorefrontPageNonBlocking,
  addToCartAction,
  toggleWishlistAction,
  isWishlisted,
  renderProductCard,
} from './layout.js';
import { getProductById } from './store.js';

async function boot() {
  const sessionPromise = initStorefrontPageNonBlocking();

  const id = new URLSearchParams(window.location.search).get('id');
  const container = document.getElementById('pdp-container');
  const breadcrumb = document.getElementById('pdp-breadcrumb');

  if (!id) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Product not specified</h3>
        <p>Browse our catalog to select a product.</p>
        <a href="/products.html" class="btn btn-primary btn-sm">Go to Shop</a>
      </div>
    `;
    return;
  }

  try {
    const data = await getProductById(id);
    const p = data.product;
    const related = data.related || [];

    document.title = `${p.name} — Cartwell`;
    breadcrumb.innerHTML = `
      <a href="/index.html">Home</a> &middot;
      <a href="/products.html?category=${encodeURIComponent(p.category_slug)}">${escapeHtml(p.category_name)}</a> &middot;
      <span>${escapeHtml(p.name)}</span>
    `;

    const hasDiscount = p.discount_price !== null && p.discount_price !== undefined;
    const displayPrice = hasDiscount ? p.discount_price : p.price;
    const outOfStock = p.stock_quantity <= 0;
    const gallery = p.gallery_images && p.gallery_images.length ? p.gallery_images : [p.image_url];
    const specsEntries = Object.entries(p.specifications || {});
    let selectedQty = 1;

    container.innerHTML = `
      <div class="pdp-grid">
        <div class="pdp-gallery">
          <div class="pdp-main-img">
            <img id="pdp-active-img" src="${escapeHtml(safeImageUrl(gallery[0]))}" alt="${escapeHtml(p.name)}" referrerpolicy="no-referrer" data-fallback="1" decoding="async" fetchpriority="high" />
          </div>
          ${
            gallery.length > 1
              ? `<div class="pdp-thumbs">${gallery
                  .map(
                    (img, idx) => `
                  <button type="button" class="pdp-thumb-btn ${idx === 0 ? 'active' : ''}" data-thumb-src="${escapeHtml(safeImageUrl(img))}">
                    <img src="${escapeHtml(safeImageUrl(img))}" alt="${escapeHtml(p.name)} view ${idx + 1}" referrerpolicy="no-referrer" data-fallback="1" loading="lazy" decoding="async" />
                  </button>`
                  )
                  .join('')}</div>`
              : ''
          }
        </div>

        <div class="panel">
          <div class="product-meta" style="font-size:0.84rem;margin-bottom:8px;">
            <span>${escapeHtml(p.brand)}</span>
            <span aria-hidden="true">&middot;</span>
            <span>${escapeHtml(p.category_name)}</span>
            <span aria-hidden="true">&middot;</span>
            <span class="mono">SKU ${escapeHtml(p.sku)}</span>
          </div>

          <h1 style="font-family:var(--font-display);font-size:clamp(1.5rem,2.4vw,2rem);line-height:1.2;margin:0 0 12px;">
            ${escapeHtml(p.name)}
          </h1>

          <div class="product-rating-row" style="font-size:0.9rem;margin-bottom:18px;">
            <span class="tabular-nums"><strong>${Number(p.rating).toFixed(1)}</strong> / 5 Rating</span>
            <span aria-hidden="true">&middot;</span>
            <span style="color:${outOfStock ? 'var(--danger)' : 'var(--success)'};font-weight:600;">
              ${outOfStock ? 'Out of Stock' : `In Stock (${p.stock_quantity} available)`}
            </span>
          </div>

          <div class="product-price-row" style="margin-bottom:20px;">
            <span class="price-current" style="font-size:1.65rem;">${formatINR(displayPrice)}</span>
            ${hasDiscount ? `<span class="price-original" style="font-size:1.05rem;">${formatINR(p.price)}</span>` : ''}
            ${p.discount_percent > 0 ? `<span class="price-discount" style="font-size:0.95rem;">Save ${p.discount_percent}%</span>` : ''}
          </div>

          <p style="color:var(--text-secondary);margin:0 0 24px;">${escapeHtml(p.description)}</p>

          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-bottom:24px;">
            <div class="qty-stepper" aria-label="Quantity selector">
              <button type="button" id="pdp-qty-minus" aria-label="Decrease quantity">-</button>
              <span id="pdp-qty-val">1</span>
              <button type="button" id="pdp-qty-plus" aria-label="Increase quantity">+</button>
            </div>

            <button type="button" class="btn btn-primary" id="pdp-add-cart" ${outOfStock ? 'disabled' : ''}>
              ${outOfStock ? 'Out of Stock' : 'Add to Cart'}
            </button>

            <button type="button" class="btn btn-secondary" id="pdp-wish-btn">
              ${isWishlisted(p.id) ? 'Saved in Wishlist' : 'Add to Wishlist'}
            </button>
          </div>

          ${
            specsEntries.length > 0
              ? `
            <div style="border-top:1px solid var(--border-color);padding-top:20px;">
              <h2 style="font-family:var(--font-display);font-size:1rem;margin:0 0 12px;">Specifications</h2>
              <table class="data-table">
                <tbody>
                  ${specsEntries
                    .map(
                      ([k, v]) => `
                    <tr>
                      <th style="width:42%;">${escapeHtml(k)}</th>
                      <td>${escapeHtml(String(v))}</td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
              : ''
          }
        </div>
      </div>
    `;

    attachImageFallback(container);

    const activeImg = document.getElementById('pdp-active-img');
    container.querySelectorAll('.pdp-thumb-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('.pdp-thumb-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        activeImg.src = btn.dataset.thumbSrc;
      });
    });

    const qtyVal = document.getElementById('pdp-qty-val');
    document.getElementById('pdp-qty-minus')?.addEventListener('click', () => {
      if (selectedQty > 1) {
        selectedQty--;
        qtyVal.textContent = String(selectedQty);
      }
    });
    document.getElementById('pdp-qty-plus')?.addEventListener('click', () => {
      if (selectedQty < p.stock_quantity) {
        selectedQty++;
        qtyVal.textContent = String(selectedQty);
      }
    });

    const pdpAddBtn = document.getElementById('pdp-add-cart');
    pdpAddBtn?.addEventListener('click', () => {
      addToCartAction(p, selectedQty, pdpAddBtn);
    });

    const wishBtn = document.getElementById('pdp-wish-btn');
    wishBtn?.addEventListener('click', async () => {
      await toggleWishlistAction(p.id, wishBtn);
      wishBtn.textContent = isWishlisted(p.id) ? 'Saved in Wishlist' : 'Add to Wishlist';
    });

    sessionPromise.then(() => {
      if (wishBtn) {
        wishBtn.textContent = isWishlisted(p.id) ? 'Saved in Wishlist' : 'Add to Wishlist';
      }
    });

    if (related.length > 0) {
      const relSection = document.getElementById('related-section');
      const relGrid = document.getElementById('related-products-grid');
      relSection.style.display = 'block';
      for (const item of related) {
        relGrid.appendChild(renderProductCard(item));
      }
    }
  } catch (err) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Product Unavailable</h3>
        <p>${escapeHtml(err.message)}</p>
        <a href="/products.html" class="btn btn-primary btn-sm">Back to Catalog</a>
      </div>
    `;
  }
}

boot();
