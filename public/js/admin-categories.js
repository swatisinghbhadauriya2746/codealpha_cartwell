import { confirmDialog, escapeHtml, showToast } from './api.js';
import { initAdminPage } from './admin-layout.js';
import { adminCreateCategory, adminDeleteCategory, adminUpdateCategory, loadCatalog } from './store.js';

let categoriesCache = [];

async function loadCategories() {
  const wrap = document.getElementById('admin-categories-table');
  try {
    const data = await loadCatalog({ includeInactive: true });
    categoriesCache = data.categories || [];
    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr><th>Name</th><th class="num">Products</th><th class="num">Actions</th></tr>
        </thead>
        <tbody>
          ${categoriesCache
            .map(
              (c) => `
            <tr>
              <td>
                <strong>${escapeHtml(c.name)}</strong>
                <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(c.description || '')}</div>
              </td>
              <td class="num">${c.product_count}</td>
              <td class="num">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-cat="${c.id}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" data-del-cat="${c.id}" data-cat-name="${escapeHtml(c.name)}">Delete</button>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('[data-edit-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = categoriesCache.find((c) => String(c.id) === btn.dataset.editCat);
        if (!cat) return;
        document.getElementById('cat-edit-id').value = String(cat.id);
        document.getElementById('cat-name').value = cat.name;
        document.getElementById('cat-desc').value = cat.description || '';
        document.getElementById('cat-form-title').textContent = `Edit Category: ${cat.name}`;
        document.getElementById('cat-submit-btn').textContent = 'Update Category';
        document.getElementById('cat-cancel-edit').style.display = 'inline-flex';
      });
    });

    wrap.querySelectorAll('[data-del-cat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Delete "${btn.dataset.catName}"?`,
          message: 'Categories without assigned products can be deleted.',
          confirmText: 'Delete',
          danger: true,
        });
        if (!ok) return;
        try {
          await adminDeleteCategory(Number(btn.dataset.delCat));
          showToast('Category deleted.');
          await loadCategories();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    wrap.innerHTML = `<div class="alert alert-error" style="margin:20px;">${escapeHtml(err.message)}</div>`;
  }
}

function resetForm() {
  document.getElementById('cat-edit-id').value = '';
  document.getElementById('cat-name').value = '';
  document.getElementById('cat-desc').value = '';
  document.getElementById('cat-form-title').textContent = 'Add New Category';
  document.getElementById('cat-submit-btn').textContent = 'Save Category';
  document.getElementById('cat-cancel-edit').style.display = 'none';
}

async function boot() {
  const admin = await initAdminPage('Category Management');
  if (!admin) return;

  await loadCategories();

  document.getElementById('cat-cancel-edit').addEventListener('click', resetForm);

  document.getElementById('category-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('cat-feedback');
    fb.innerHTML = '';
    const editId = document.getElementById('cat-edit-id').value;
    const payload = {
      name: document.getElementById('cat-name').value.trim(),
      description: document.getElementById('cat-desc').value.trim(),
    };

    try {
      if (editId) {
        await adminUpdateCategory(Number(editId), payload);
        showToast('Category updated.');
      } else {
        await adminCreateCategory(payload);
        showToast('Category created.');
      }
      resetForm();
      await loadCategories();
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    }
  });
}

boot();
