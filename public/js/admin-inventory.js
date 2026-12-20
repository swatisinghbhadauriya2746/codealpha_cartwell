import { escapeHtml, showToast } from './api.js';
import { initAdminPage } from './admin-layout.js';
import { adminUpdateProductStock, loadCatalog } from './store.js';

let currentFilter = '';

async function loadInventory() {
  const wrap = document.getElementById('adm-inventory-table-wrap');
  const threshold = 10;

  try {
    const { allProducts } = await loadCatalog({ includeInactive: true });
    let items = [...allProducts].sort((a, b) => a.stock_quantity - b.stock_quantity);
    if (currentFilter === 'low') {
      items = items.filter((p) => p.stock_quantity > 0 && p.stock_quantity <= threshold);
    } else if (currentFilter === 'out') {
      items = items.filter((p) => p.stock_quantity === 0);
    }

    if (items.length === 0) {
      wrap.innerHTML = '<div class="empty-state" style="border:none;"><h3>No products match this stock view</h3></div>';
      return;
    }

    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Product</th>
            <th>SKU</th>
            <th>Category</th>
            <th>Stock Status</th>
            <th class="num">Update Quantity</th>
          </tr>
        </thead>
        <tbody>
          ${items
            .map((p) => {
              const statusLabel = p.stock_quantity === 0 ? 'Out of Stock' : p.stock_quantity <= threshold ? 'Low Stock' : 'Healthy';
              const statusColor = p.stock_quantity === 0 ? 'var(--danger)' : p.stock_quantity <= threshold ? 'var(--warning)' : 'var(--success)';
              return `
              <tr>
                <td><strong>${escapeHtml(p.name)}</strong></td>
                <td class="mono">${escapeHtml(p.sku)}</td>
                <td>${escapeHtml(p.category_name)}</td>
                <td style="color:${statusColor};font-weight:600;">${statusLabel}</td>
                <td class="num">
                  <div style="display:inline-flex;align-items:center;gap:8px;">
                    <input type="number" min="0" value="${p.stock_quantity}" data-stock-input="${p.id}" class="form-control mono" style="width:92px;min-height:36px;text-align:right;" />
                    <button type="button" class="btn btn-primary btn-sm" data-save-stock="${p.id}">Update</button>
                  </div>
                </td>
              </tr>
            `;
            })
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('[data-save-stock]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.saveStock);
        const input = wrap.querySelector(`[data-stock-input="${id}"]`);
        const val = parseInt(input.value, 10);
        if (Number.isNaN(val) || val < 0) {
          showToast('Stock quantity cannot be negative.', 'error');
          return;
        }
        try {
          await adminUpdateProductStock(id, val);
          showToast('Stock level updated.');
          await loadInventory();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    wrap.innerHTML = `<div class="alert alert-error" style="margin:20px;">${escapeHtml(err.message)}</div>`;
  }
}

async function boot() {
  const admin = await initAdminPage('Inventory Management');
  if (!admin) return;

  const buttons = document.querySelectorAll('[data-inv-filter]');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.dataset.invFilter;
      loadInventory();
    });
  });

  await loadInventory();
}

boot();
