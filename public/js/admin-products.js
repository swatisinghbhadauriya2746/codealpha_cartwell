import {
  attachImageFallback,
  confirmDialog,
  escapeHtml,
  formatINR,
  safeImageUrl,
  showToast,
  uploadProductImageFile,
} from './api.js';
import { initAdminPage } from './admin-layout.js';
import { adminDeleteProduct, adminSaveProduct, getProductById, loadCatalog } from './store.js';

async function loadCategoriesIntoSelect(selectEl) {
  if (!selectEl) return;
  const data = await loadCatalog({ includeInactive: true });
  for (const cat of data.categories || []) {
    const opt = document.createElement('option');
    opt.value = String(cat.id);
    opt.textContent = cat.name;
    selectEl.appendChild(opt);
  }
}

async function initProductListPage() {
  const wrap = document.getElementById('adm-products-table-wrap');
  if (!wrap) return;

  await loadCategoriesIntoSelect(document.getElementById('adm-prod-cat'));

  async function loadTable() {
    const q = document.getElementById('adm-prod-q').value.trim().toLowerCase();
    const category = document.getElementById('adm-prod-cat').value;
    const stock = document.getElementById('adm-prod-stock').value;

    try {
      const { allProducts } = await loadCatalog({ includeInactive: true });
      let products = [...allProducts];
      if (q) {
        products = products.filter((p) =>
          `${p.name} ${p.brand} ${p.sku} ${p.category_name}`.toLowerCase().includes(q)
        );
      }
      if (category) {
        products = products.filter((p) => String(p.category_id) === String(category));
      }
      if (stock === 'low') {
        products = products.filter((p) => p.stock_quantity > 0 && p.stock_quantity <= 10);
      } else if (stock === 'out') {
        products = products.filter((p) => p.stock_quantity === 0);
      } else if (stock === 'in') {
        products = products.filter((p) => p.stock_quantity > 0);
      }

      if (products.length === 0) {
        wrap.innerHTML = '<div class="empty-state" style="border:none;"><h3>No products match your filter</h3></div>';
        return;
      }

      wrap.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>SKU</th>
              <th>Category</th>
              <th class="num">Price</th>
              <th class="num">Stock</th>
              <th>Status</th>
              <th class="num">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${products
              .map(
                (p) => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:10px;">
                    <img src="${escapeHtml(safeImageUrl(p.image_url))}" alt="${escapeHtml(p.name)}" referrerpolicy="no-referrer" data-fallback="1" style="width:48px;height:36px;object-fit:contain;border-radius:6px;background:var(--bg-subtle);padding:2px;" />
                    <div>
                      <div style="font-weight:600;">${escapeHtml(p.name)}</div>
                      <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(p.brand)}</div>
                    </div>
                  </div>
                </td>
                <td class="mono">${escapeHtml(p.sku)}</td>
                <td>${escapeHtml(p.category_name)}</td>
                <td class="num">
                  ${p.discount_price !== null ? `<strong>${formatINR(p.discount_price)}</strong><br/><span style="font-size:0.76rem;color:var(--text-muted);text-decoration:line-through;">${formatINR(p.price)}</span>` : formatINR(p.price)}
                </td>
                <td class="num" style="color:${p.stock_quantity <= 10 ? 'var(--danger)' : 'inherit'};font-weight:600;">${p.stock_quantity}</td>
                <td style="color:${p.is_active ? 'var(--success)' : 'var(--text-muted)'};font-weight:600;">${p.is_active ? 'Active' : 'Archived'}</td>
                <td class="num">
                  <a href="/admin/edit-product.html?id=${p.id}" class="btn btn-secondary btn-sm">Edit</a>
                  <button type="button" class="btn btn-danger btn-sm" data-del-prod="${p.id}" data-prod-name="${escapeHtml(p.name)}">Delete</button>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `;

      attachImageFallback(wrap);

      wrap.querySelectorAll('[data-del-prod]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: `Delete "${btn.dataset.prodName}"?`,
            message: 'This removes the product listing from your Firestore catalog.',
            confirmText: 'Delete Product',
            danger: true,
          });
          if (!ok) return;

          try {
            await adminDeleteProduct(Number(btn.dataset.delProd));
            showToast('Product deleted.');
            await loadTable();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    } catch (err) {
      wrap.innerHTML = `<div class="alert alert-error" style="margin:20px;">${escapeHtml(err.message)}</div>`;
    }
  }

  document.getElementById('adm-prod-filter').addEventListener('submit', (e) => {
    e.preventDefault();
    loadTable();
  });

  await loadTable();
}

async function initProductFormPage() {
  const form = document.getElementById('product-form');
  if (!form) return;

  const mode = form.dataset.mode;
  const catSelect = document.getElementById('p-cat');
  await loadCategoriesIntoSelect(catSelect);

  const productId = new URLSearchParams(window.location.search).get('id');
  if (mode === 'edit') {
    if (!productId) {
      window.location.href = '/admin/products.html';
      return;
    }
    try {
      const data = await getProductById(productId);
      const p = data.product;
      document.getElementById('p-name').value = p.name;
      document.getElementById('p-brand').value = p.brand;
      document.getElementById('p-sku').value = p.sku;
      document.getElementById('p-cat').value = String(p.category_id);
      document.getElementById('p-rating').value = p.rating;
      document.getElementById('p-price').value = p.price;
      document.getElementById('p-discount').value = p.discount_price !== null ? p.discount_price : '';
      document.getElementById('p-stock').value = p.stock_quantity;
      document.getElementById('p-desc').value = p.description || p.full_description || '';
      document.getElementById('p-img-url').value = p.image_url;
      document.getElementById('p-specs').value = JSON.stringify(p.specifications || {}, null, 2);
      document.getElementById('p-featured').checked = Boolean(p.featured);
      const trendingBox = document.getElementById('p-trending');
      if (trendingBox) trendingBox.checked = false;
      const bestBox = document.getElementById('p-bestseller');
      if (bestBox) bestBox.checked = false;
      const activeBox = document.getElementById('p-active');
      if (activeBox) activeBox.checked = p.is_active !== false;

      const preview = document.getElementById('edit-img-preview');
      if (preview) {
        preview.innerHTML = `<img src="${escapeHtml(safeImageUrl(p.image_url))}" alt="${escapeHtml(p.name)}" data-fallback="1" style="width:140px;height:105px;object-fit:contain;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-subtle);padding:4px;" />`;
        attachImageFallback(preview);
      }
    } catch (err) {
      document.getElementById('prod-form-feedback').innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('prod-form-feedback');
    fb.innerHTML = '';

    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;

    try {
      let imageUrl = document.getElementById('p-img-url').value.trim();
      const fileInput = document.getElementById('p-file');
      if (fileInput?.files?.[0]) {
        const up = await uploadProductImageFile(fileInput.files[0]);
        imageUrl = up.url || imageUrl;
      }

      let specifications = {};
      const specsRaw = document.getElementById('p-specs').value.trim();
      if (specsRaw) {
        try {
          specifications = JSON.parse(specsRaw);
        } catch {
          throw new Error('Specifications must be valid JSON.');
        }
      }

      const activeBox = document.getElementById('p-active');
      const desc = document.getElementById('p-desc').value.trim();

      await adminSaveProduct(
        {
          name: document.getElementById('p-name').value.trim(),
          brand: document.getElementById('p-brand').value.trim(),
          sku: document.getElementById('p-sku').value.trim(),
          category_id: Number(document.getElementById('p-cat').value),
          rating: Number(document.getElementById('p-rating').value || 4.7),
          price: Number(document.getElementById('p-price').value),
          discount_price: document.getElementById('p-discount').value,
          stock_quantity: Number(document.getElementById('p-stock').value),
          description: desc,
          image_url: imageUrl,
          specifications,
          featured: document.getElementById('p-featured').checked,
          is_active: activeBox ? activeBox.checked : true,
        },
        mode === 'edit' ? productId : null
      );

      showToast(mode === 'edit' ? 'Product updated.' : 'Product created.');
      window.location.href = '/admin/products.html';
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      btn.disabled = false;
    }
  });
}

async function boot() {
  const isAdd = window.location.pathname.includes('add-product');
  const isEdit = window.location.pathname.includes('edit-product');
  const title = isAdd ? 'Add New Product' : isEdit ? 'Edit Product' : 'Product Management';

  const admin = await initAdminPage(title);
  if (!admin) return;

  await initProductListPage();
  await initProductFormPage();
}

boot();
