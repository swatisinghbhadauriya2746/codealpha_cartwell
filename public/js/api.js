import {
  clearGuestCart,
  getCurrentUser,
  getGuestCart,
  loadCatalog,
  saveGuestCart,
  syncGuestCartToUser,
} from './store.js';

export { clearGuestCart, getGuestCart, saveGuestCart };

const state = {
  user: null,
  userLoaded: false,
  catalogPromise: null,
};

const activeScrollLocks = new Set();
let savedScrollY = 0;

export function lockBodyScroll(lockKey = 'default') {
  const hadLocks = activeScrollLocks.size > 0;
  activeScrollLocks.add(lockKey);
  if (hadLocks) return;

  savedScrollY = window.scrollY || window.pageYOffset || 0;
  document.body.style.top = `-${savedScrollY}px`;
  document.body.classList.add('scroll-locked');
}

export function unlockBodyScroll(lockKey = 'default') {
  activeScrollLocks.delete(lockKey);
  if (activeScrollLocks.size > 0) return;

  const html = document.documentElement;
  const prevBehavior = html.style.scrollBehavior;
  html.style.scrollBehavior = 'auto';
  document.body.classList.remove('scroll-locked');
  document.body.style.top = '';
  window.scrollTo(0, savedScrollY);
  requestAnimationFrame(() => {
    html.style.scrollBehavior = prevBehavior;
  });
}

export function formatINR(amount) {
  const num = Number(amount || 0);
  return '\u20B9' + num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getEmailAppProvider(email) {
  const clean = String(email || '').trim().toLowerCase();
  const domain = clean.split('@')[1] || '';

  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    return {
      provider: 'gmail',
      name: 'Gmail',
      buttonLabel: 'Open Gmail',
      webUrl: 'https://mail.google.com/mail/u/0/#search/from%3Afirebase+OR+from%3Acartwell+OR+verify',
      fallbackUrl: 'https://mail.google.com',
      mobileUrl: `mailto:${clean}`,
    };
  }
  if (domain.includes('outlook') || domain.includes('hotmail') || domain.includes('live') || domain.includes('msn')) {
    return {
      provider: 'outlook',
      name: 'Outlook',
      buttonLabel: 'Open Outlook',
      webUrl: 'https://outlook.live.com/mail/0/',
      fallbackUrl: 'https://outlook.live.com',
      mobileUrl: `mailto:${clean}`,
    };
  }
  if (domain.includes('yahoo')) {
    return {
      provider: 'yahoo',
      name: 'Yahoo Mail',
      buttonLabel: 'Open Yahoo Mail',
      webUrl: 'https://mail.yahoo.com',
      fallbackUrl: 'https://mail.yahoo.com',
      mobileUrl: `mailto:${clean}`,
    };
  }
  if (domain.includes('icloud') || domain.includes('me.com') || domain.includes('mac.com')) {
    return {
      provider: 'icloud',
      name: 'iCloud Mail',
      buttonLabel: 'Open iCloud Mail',
      webUrl: 'https://www.icloud.com/mail',
      fallbackUrl: 'https://www.icloud.com/mail',
      mobileUrl: `mailto:${clean}`,
    };
  }
  if (domain.includes('proton')) {
    return {
      provider: 'proton',
      name: 'Proton Mail',
      buttonLabel: 'Open Proton Mail',
      webUrl: 'https://mail.proton.me',
      fallbackUrl: 'https://mail.proton.me',
      mobileUrl: `mailto:${clean}`,
    };
  }

  return {
    provider: 'default',
    name: 'Email App',
    buttonLabel: 'Open Email App',
    webUrl: domain ? `https://${domain}` : `mailto:${clean}`,
    fallbackUrl: `mailto:${clean}`,
    mobileUrl: `mailto:${clean}`,
  };
}

export function safeImageUrl(url) {
  const s = String(url || '').trim();
  if (!s) return '/images/products/fallback-product.jpg';
  if (/\/images\/products\/default-product\.svg$/i.test(s)) {
    return '/images/products/fallback-product.jpg';
  }
  if (/\.svg(\?.*)?$/i.test(s) && s.includes('/images/products/')) {
    return s.replace(/\.svg(\?.*)?$/i, '.jpg');
  }
  if (s.startsWith('/') || /^https?:\/\//i.test(s)) {
    return s;
  }
  return '/images/products/fallback-product.jpg';
}

export function formatCustomerPaymentMethod(orderOrMethod, submethod = '') {
  const method =
    typeof orderOrMethod === 'object' && orderOrMethod !== null
      ? orderOrMethod.payment_method
      : orderOrMethod;
  const sub =
    typeof orderOrMethod === 'object' && orderOrMethod !== null
      ? orderOrMethod.payment_submethod
      : submethod;

  const labels = {
    UPI: 'UPI',
    DEBIT_CARD: 'Debit Card',
    CREDIT_CARD: 'Credit Card',
    NET_BANKING: 'Net Banking',
    WALLET: 'Digital Wallet',
    COD: 'Cash on Delivery / Pay on Delivery',
    PAY_ON_DELIVERY: 'Cash on Delivery / Pay on Delivery',
  };
  const base =
    labels[method] ||
    (typeof orderOrMethod === 'object' ? orderOrMethod?.payment_method_label : '') ||
    method ||
    'Cash on Delivery / Pay on Delivery';
  return sub ? `${base} (${sub})` : base;
}

export function isOfflineOrderPayment(orderOrMethod) {
  const method =
    typeof orderOrMethod === 'object' && orderOrMethod !== null
      ? orderOrMethod.payment_method
      : orderOrMethod;
  return method === 'COD' || method === 'PAY_ON_DELIVERY';
}

export function formatCustomerPaymentStatus(rawStatus, _paymentMethod = '') {
  const status = String(rawStatus || '').toUpperCase();
  if (!status || status === 'COD_PENDING' || status === 'UNPAID') {
    return 'Cash on Delivery / Pay on Delivery';
  }
  const map = {
    PAID: 'Paid',
    SUCCESS: 'Paid',
    CREATED: 'Awaiting Payment',
    PENDING: 'Verification Pending',
    FAILED: 'Payment Failed',
    CANCELLED: 'Cancelled',
    REFUNDED: 'Refunded',
  };
  return map[status] || status;
}

export function getCustomerPaymentSubtitle(rawStatus, paymentMethod = '') {
  const status = String(rawStatus || '').toUpperCase();
  if (!status || status === 'COD_PENDING' || status === 'UNPAID' || isOfflineOrderPayment(paymentMethod)) {
    if (status === 'PAID' || status === 'SUCCESS') return 'Paid';
    if (status === 'CANCELLED') return 'Order cancelled';
    if (status === 'REFUNDED') return 'Refunded';
    return 'Payment due on delivery';
  }
  return '';
}

export function formatLocalDateTime(ts) {
  if (!ts) return '';
  const str = String(ts).trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str) ? `${str.replace(' ', 'T')}Z` : str;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return str;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function navigateBackOrFallback(fallbackUrl = '/index.html') {
  try {
    if (document.referrer) {
      const ref = new URL(document.referrer);
      const currPath = window.location.pathname;
      const unsafePrev = ['/login.html', '/register.html', '/forgot-password.html', '/reset-password.html'];
      if (
        ref.origin === window.location.origin &&
        ref.pathname !== currPath &&
        !unsafePrev.includes(ref.pathname) &&
        window.history.length > 1
      ) {
        window.history.back();
        return;
      }
    }
  } catch {
    // Fallback cleanly
  }
  window.location.href = fallbackUrl;
}

export async function uploadProductImageFile(file) {
  const formData = new FormData();
  formData.append('image', file);
  const res = await fetch('/api/upload', {
    method: 'POST',
    body: formData,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Image upload failed.');
  }
  return data;
}

export async function getCatalogMetadata(forceRefresh = false) {
  if (!forceRefresh && state.catalogPromise) {
    return state.catalogPromise;
  }
  state.catalogPromise = loadCatalog()
    .then(({ categories, brands }) => ({ categories, brands }))
    .catch((err) => {
      state.catalogPromise = null;
      throw err;
    });
  return state.catalogPromise;
}

const UI_SESSION_HINT_KEY = 'cartwell_ui_session_v1';
const UI_COUNTS_HINT_KEY = 'cartwell_ui_counts_v1';

export function readUiSessionHint() {
  try {
    const raw = sessionStorage.getItem(UI_SESSION_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.uid ? parsed : null;
  } catch {
    return null;
  }
}

export function writeUiSessionHint(user) {
  try {
    if (!user) {
      sessionStorage.removeItem(UI_SESSION_HINT_KEY);
    } else {
      sessionStorage.setItem(
        UI_SESSION_HINT_KEY,
        JSON.stringify({
          uid: user.uid,
          id: user.id || user.uid,
          full_name: user.full_name,
          email: user.email,
          role: user.role,
          email_verified: user.email_verified,
        })
      );
    }
  } catch {
    // ignore storage errors
  }
}

export function readUiCountsHint() {
  try {
    const raw = sessionStorage.getItem(UI_COUNTS_HINT_KEY);
    if (!raw) return { cartCount: 0, wishlistIds: [] };
    const parsed = JSON.parse(raw);
    return {
      cartCount: Number(parsed?.cartCount || 0),
      wishlistIds: Array.isArray(parsed?.wishlistIds) ? parsed.wishlistIds : [],
    };
  } catch {
    return { cartCount: 0, wishlistIds: [] };
  }
}

export async function getSessionUser(forceRefresh = false) {
  if (!forceRefresh && state.userLoaded) {
    return state.user;
  }
  state.user = await getCurrentUser(forceRefresh);
  state.userLoaded = true;
  writeUiSessionHint(state.user);
  return state.user;
}

export function setSessionUser(user) {
  state.user = user || null;
  state.userLoaded = true;
  writeUiSessionHint(state.user);
}

export async function syncGuestCartIfAny() {
  await syncGuestCartToUser();
}

export function showToast(message, type = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  toast.appendChild(msgSpan);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-sm';
  closeBtn.style.minHeight = '28px';
  closeBtn.style.padding = '2px 8px';
  closeBtn.textContent = 'Dismiss';
  closeBtn.addEventListener('click', () => toast.remove());
  toast.appendChild(closeBtn);

  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4200);
}

export function confirmDialog({ title, message, confirmText = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let backdrop = document.getElementById('confirm-modal-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'confirm-modal-backdrop';
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `
        <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title">
          <h3 id="confirm-modal-title" style="margin:0 0 8px;font-family:var(--font-display)"></h3>
          <p id="confirm-modal-message" style="margin:0;color:var(--text-secondary)"></p>
          <div class="modal-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="confirm-modal-cancel">Cancel</button>
            <button type="button" class="btn btn-sm" id="confirm-modal-ok"></button>
          </div>
        </div>
      `;
      document.body.appendChild(backdrop);
    }

    const titleEl = backdrop.querySelector('#confirm-modal-title');
    const msgEl = backdrop.querySelector('#confirm-modal-message');
    const okBtn = backdrop.querySelector('#confirm-modal-ok');
    const cancelBtn = backdrop.querySelector('#confirm-modal-cancel');

    titleEl.textContent = title;
    msgEl.textContent = message;
    okBtn.textContent = confirmText;
    okBtn.className = `btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`;

    const freshOk = okBtn.cloneNode(true);
    const freshCancel = cancelBtn.cloneNode(true);
    okBtn.replaceWith(freshOk);
    cancelBtn.replaceWith(freshCancel);

    const prevFocus = document.activeElement;
    let settled = false;

    const cleanup = (result) => {
      if (settled) return;
      settled = true;
      backdrop.classList.remove('open');
      backdrop.removeEventListener('click', onBackdropClick);
      document.removeEventListener('keydown', onKeyDown);
      unlockBodyScroll('confirm-modal');
      if (prevFocus && typeof prevFocus.focus === 'function') {
        prevFocus.focus();
      }
      resolve(result);
    };

    const onBackdropClick = (e) => {
      if (e.target === backdrop) cleanup(false);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') cleanup(false);
    };

    freshOk.addEventListener('click', () => cleanup(true));
    freshCancel.addEventListener('click', () => cleanup(false));
    backdrop.addEventListener('click', onBackdropClick);
    document.addEventListener('keydown', onKeyDown);

    lockBodyScroll('confirm-modal');
    backdrop.classList.add('open');
    requestAnimationFrame(() => freshCancel.focus());
  });
}

export function attachImageFallback(root = document) {
  root.querySelectorAll('img[data-fallback]').forEach((img) => {
    if (img.dataset.fallbackBound) return;
    img.dataset.fallbackBound = '1';
    img.addEventListener('error', () => {
      if (img.dataset.fallbackApplied) return;
      img.dataset.fallbackApplied = '1';
      img.src = '/images/products/fallback-product.jpg';
    });
  });
}
