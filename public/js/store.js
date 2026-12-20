import {
  BOOTSTRAP_ADMIN_EMAIL,
  OperationType,
  addDoc,
  applyActionCode,
  collection,
  createUserWithEmailAndPassword,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirebaseContext,
  handleFirestoreError,
  increment,
  limit,
  onAuthStateChanged,
  query,
  sendEmailVerification,
  sendPasswordResetEmail,
  serverTimestamp,
  setDoc,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateDoc,
  updateProfile,
  where,
  writeBatch,
} from './firebase-client.js';
import { SEED_CATEGORIES, SEED_PRODUCTS } from './catalog-seed.js';
import { parseSmartQuery, scoreProductSmart } from './smart-search.js';

const GUEST_CART_KEY = 'shopease_guest_cart';

const VALID_PAYMENT_METHODS = ['COD', 'PAY_ON_DELIVERY'];

const PAYMENT_METHOD_LABELS = {
  COD: 'Cash on Delivery / Pay on Delivery',
  PAY_ON_DELIVERY: 'Cash on Delivery / Pay on Delivery',
};

let authReadyPromise = null;
let currentProfile = null;
let profileInFlightPromise = null;
let catalogSeedPromise = null;
let catalogCacheEntry = null;
let catalogInFlightPromise = null;

let cartCacheEntry = null;
let cartInFlightPromise = null;
let wishlistCacheEntry = null;
let wishlistInFlightPromise = null;
let myOrdersCacheEntry = null;
let myOrdersInFlightPromise = null;
const orderDetailCache = new Map();
const orderDetailInFlight = new Map();

const CATALOG_CACHE_KEY = 'cartwell_catalog_v3';
const CATALOG_SEEDED_KEY = 'cartwell_catalog_seeded_v3';
const LEGACY_COMBINED_CAT_SLUGS = new Set([
  'womens-fashion',
  'mens-clothing',
  'mens-outerwear-footwear',
  'mens-jackets',
  'mens-footwear',
  'accessories',
]);
const PROFILE_CACHE_KEY = 'cartwell_profile_cache_v1';
const CART_CACHE_KEY = 'cartwell_cart_cache_v1';
const WISHLIST_CACHE_KEY = 'cartwell_wishlist_cache_v1';
const ORDERS_CACHE_KEY = 'cartwell_orders_cache_v1';
const UI_SESSION_HINT_KEY = 'cartwell_ui_session_v1';
const UI_COUNTS_HINT_KEY = 'cartwell_ui_counts_v1';
const CATALOG_MEM_TTL_MS = 60 * 1000;
const CATALOG_SESSION_TTL_MS = 180 * 1000;
const USER_DATA_TTL_MS = 90 * 1000;

function syncUiCountsHint({ cartCount, wishlistIds } = {}) {
  try {
    const raw = sessionStorage.getItem(UI_COUNTS_HINT_KEY);
    const prev = raw ? JSON.parse(raw) : {};
    const next = {
      cartCount: typeof cartCount === 'number' ? cartCount : prev.cartCount ?? 0,
      wishlistIds: Array.isArray(wishlistIds) ? wishlistIds : prev.wishlistIds ?? [],
    };
    sessionStorage.setItem(UI_COUNTS_HINT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function writeUiProfileHint(prof) {
  try {
    if (!prof) {
      sessionStorage.removeItem(UI_SESSION_HINT_KEY);
      sessionStorage.removeItem(PROFILE_CACHE_KEY);
    } else {
      const hint = {
        uid: prof.uid,
        id: prof.id || prof.uid,
        full_name: prof.full_name,
        email: prof.email,
        phone: prof.phone || '',
        role: prof.role,
        email_verified: prof.email_verified,
        is_active: prof.is_active,
        avatar_url: prof.avatar_url || '',
        created_at: prof.created_at,
      };
      sessionStorage.setItem(UI_SESSION_HINT_KEY, JSON.stringify(hint));
      sessionStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify({ ts: Date.now(), profile: hint }));
    }
  } catch {
    // ignore storage errors
  }
}

function readCachedProfile(uid) {
  try {
    const raw = sessionStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.profile || parsed.profile.uid !== uid) return null;
    if (Date.now() - Number(parsed.ts || 0) > 5 * 60 * 1000) return null;
    return parsed.profile;
  } catch {
    return null;
  }
}

export function invalidateUserDataCaches() {
  cartCacheEntry = null;
  cartInFlightPromise = null;
  wishlistCacheEntry = null;
  wishlistInFlightPromise = null;
  myOrdersCacheEntry = null;
  myOrdersInFlightPromise = null;
  orderDetailCache.clear();
  orderDetailInFlight.clear();
  try {
    sessionStorage.removeItem(CART_CACHE_KEY);
    sessionStorage.removeItem(WISHLIST_CACHE_KEY);
    sessionStorage.removeItem(ORDERS_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function invalidateCatalogCache() {
  catalogCacheEntry = null;
  catalogInFlightPromise = null;
  try {
    sessionStorage.removeItem(CATALOG_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

function finalizeCatalogShape(categories, allProducts, includeInactive) {
  const activeProducts = includeInactive ? allProducts : allProducts.filter((p) => p.is_active !== false);
  const catsWithCounts = categories.map((c) => ({
    ...c,
    product_count: allProducts.filter((p) => p.is_active !== false && Number(p.category_id) === Number(c.id)).length,
  }));

  const brandCounts = new Map();
  activeProducts.forEach((p) => {
    if (p.brand) brandCounts.set(p.brand, (brandCounts.get(p.brand) || 0) + 1);
  });
  const brands = [...brandCounts.entries()]
    .map(([name, product_count]) => ({ name, product_count }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { categories: catsWithCounts, products: activeProducts, allProducts, brands };
}

function readSessionCatalogCache() {
  try {
    const raw = sessionStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.ts || !Array.isArray(parsed.categories) || !Array.isArray(parsed.allProducts)) {
      return null;
    }
    if (Date.now() - parsed.ts > CATALOG_SESSION_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCatalogCaches(categories, allProducts) {
  const ts = Date.now();
  catalogCacheEntry = { ts, categories, allProducts };
  try {
    sessionStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({ ts, categories, allProducts }));
  } catch {
    // ignore storage quota errors
  }
}

function isAdminEmail(email) {
  return String(email || '').trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
}

function normalizeImagePath(url) {
  const s = String(url || '').trim();
  if (!s) return '/images/products/fallback-product.jpg';
  if (/\/images\/products\/default-product\.svg$/i.test(s)) {
    return '/images/products/fallback-product.jpg';
  }
  if (/\.svg(\?.*)?$/i.test(s) && s.includes('/images/products/')) {
    return s.replace(/\.svg(\?.*)?$/i, '.jpg');
  }
  return s;
}

function toJsTimestamp(val) {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val.toDate === 'function') return val.toDate().toISOString();
  if (val.seconds) return new Date(val.seconds * 1000).toISOString();
  return new Date().toISOString();
}

function decorateProduct(raw, catMap) {
  const catIdNum = Number(raw.category_id || 0);
  const cat = catMap.get(catIdNum) || catMap.get(String(raw.category_id || '')) || catMap.get(String(raw.category_slug || ''));
  const price = Number(raw.price || 0);
  const dp = raw.discount_price !== null && raw.discount_price !== undefined ? Number(raw.discount_price) : null;
  const discountPercent = dp !== null && price > 0 ? Math.max(0, Math.round(((price - dp) / price) * 100)) : 0;
  const img = normalizeImagePath(raw.image_url);
  const gallery = Array.isArray(raw.gallery_images) && raw.gallery_images.length > 0
    ? raw.gallery_images.map(normalizeImagePath)
    : [img];

  const resolvedId = Number(raw.id || 0);
  const isFeatured = Boolean(raw.is_featured ?? raw.featured);

  return {
    id: resolvedId,
    sku: raw.sku || `CW-${String(resolvedId).padStart(4, '0')}`,
    name: raw.name || '',
    slug: raw.slug || `product-${resolvedId}`,
    brand: raw.brand || 'Cartwell',
    category_id: Number(cat?.id || raw.category_id || 1),
    category_name: cat?.name || raw.category_name || 'Collection',
    category_slug: cat?.slug || raw.category_slug || '',
    price,
    discount_price: dp,
    effective_price: dp !== null ? dp : price,
    discount_percent: discountPercent,
    stock_quantity: Number(raw.stock_quantity ?? 0),
    rating: Number(raw.rating ?? 4.7),
    featured: isFeatured,
    is_featured: isFeatured,
    is_trending: Boolean(raw.is_trending ?? isFeatured),
    is_bestseller: Boolean(raw.is_bestseller ?? (Number(raw.rating || 0) >= 4.7)),
    is_active: raw.is_active === undefined ? true : Boolean(raw.is_active),
    color_variant: raw.color_variant || '',
    size_variant: raw.size_variant || '',
    image_url: img,
    gallery_images: gallery,
    short_description: raw.short_description || String(raw.description || '').slice(0, 140),
    full_description: raw.full_description || raw.description || '',
    description: raw.description || raw.full_description || raw.short_description || '',
    specifications: typeof raw.specifications === 'object' && raw.specifications !== null ? raw.specifications : {},
    created_at: toJsTimestamp(raw.createdAt || raw.created_at),
  };
}

function buildSeedMaps() {
  const categories = SEED_CATEGORIES.map((c) => ({ ...c, product_count: 0 }));
  const catBySlug = new Map(categories.map((c) => [c.slug, c]));
  const catById = new Map(categories.map((c) => [c.id, c]));
  const products = SEED_PRODUCTS.map((p) => {
    const cat = catBySlug.get(p.category_slug) || categories[0];
    if (cat) cat.product_count += 1;
    return decorateProduct({ ...p, category_id: cat?.id || 1 }, catById);
  });
  return { categories, products };
}

function decorateOrder(id, data) {
  return {
    id,
    ...data,
    shipping_city: data.city || data.shipping_city || '',
    shipping_state: data.state || data.shipping_state || '',
    shipping_postal_code: data.pin_code || data.shipping_postal_code || '',
    shipping_phone: data.customer_phone || data.shipping_phone || '',
    shipping_name: data.customer_name || data.shipping_name || '',
    shipping_fee: Number(data.shipping_charge ?? data.shipping_fee ?? 0),
    shipping_charge: Number(data.shipping_charge ?? data.shipping_fee ?? 0),
    created_at: toJsTimestamp(data.createdAt || data.created_at),
  };
}

function decoratePayment(id, data) {
  return {
    id,
    ...data,
    method: data.payment_method || data.method || 'COD',
    status: data.payment_status || data.status || 'COD_PENDING',
    transaction_ref: data.transaction_reference || data.transaction_ref || '',
    created_at: toJsTimestamp(data.createdAt || data.created_at),
  };
}

async function ensureVerifiedClaimIfNeeded(fbUser) {
  if (!fbUser || !fbUser.emailVerified) return;
  try {
    const tokenRes = await fbUser.getIdTokenResult();
    if (tokenRes?.claims?.email_verified !== true) {
      await fbUser.getIdToken(true);
    }
  } catch {
    // ignore transient token refresh error
  }
}

function scheduleBackgroundCatalogSeedIfNeeded(role, emailVerified) {
  if (role !== 'admin' || !emailVerified) return;
  try {
    if (sessionStorage.getItem(CATALOG_SEEDED_KEY) === '1') return;
  } catch {
    // ignore storage errors
  }
  setTimeout(() => {
    void ensureCatalogSeededInFirestore().catch(() => {});
  }, 150);
}

async function syncSignedInUserProfile(fbUser, preferredName = '', forceRefresh = false) {
  if (!fbUser) {
    currentProfile = null;
    writeUiProfileHint(null);
    return null;
  }

  const emailVerified = Boolean(fbUser.emailVerified);
  if (!emailVerified) {
    // Background check in case user verified email in another tab
    setTimeout(() => {
      fbUser.reload().catch(() => {});
    }, 50);
  } else if (!forceRefresh && !preferredName) {
    const memMatch = currentProfile && currentProfile.uid === fbUser.uid && currentProfile.email_verified;
    const sessionMatch = memMatch ? currentProfile : readCachedProfile(fbUser.uid);
    if (sessionMatch && sessionMatch.email_verified) {
      currentProfile = sessionMatch;
      void ensureVerifiedClaimIfNeeded(fbUser);
      scheduleBackgroundCatalogSeedIfNeeded(sessionMatch.role, true);
      return currentProfile;
    }
  }

  if (emailVerified) {
    await ensureVerifiedClaimIfNeeded(fbUser);
  }

  const { db } = await getFirebaseContext();
  const uid = fbUser.uid;
  const userRef = doc(db, 'users', uid);
  const privRef = doc(db, 'users', uid, 'private', 'info');
  const email = fbUser.email || '';
  const defaultRole = emailVerified && isAdminEmail(email) ? 'admin' : 'customer';
  const adminRef = doc(db, 'admins', uid);

  let userSnap = null;
  let privSnap = null;
  let adminSnap = null;
  try {
    const fetches = [getDoc(userRef), getDoc(privRef)];
    if (emailVerified && defaultRole === 'admin') {
      fetches.push(getDoc(adminRef).catch(() => null));
    }
    [userSnap, privSnap, adminSnap] = await Promise.all(fetches);
  } catch (err) {
    if (emailVerified) {
      handleFirestoreError(err, OperationType.GET, `users/${uid}`);
    }
  }

  const existingUser = userSnap?.exists() ? userSnap.data() : null;
  const existingPriv = privSnap?.exists() ? privSnap.data() : null;
  const rawName =
    existingUser?.full_name || preferredName || fbUser.displayName || email.split('@')[0] || 'Cartwell Member';
  const fullName = String(rawName).trim().slice(0, 100);
  const safeName = fullName.length >= 2 ? fullName : 'Cartwell Member';
  const role = emailVerified && isAdminEmail(email) ? 'admin' : existingUser?.role || defaultRole;
  const phone = existingPriv?.phone || '';

  if (emailVerified) {
    const writeOps = [];
    if (!existingUser) {
      writeOps.push(
        setDoc(userRef, {
          uid,
          full_name: safeName,
          role,
          is_active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
        })
      );
    } else if (role === 'admin' && existingUser.role !== 'admin') {
      writeOps.push(
        updateDoc(userRef, { role: 'admin', updatedAt: serverTimestamp() }).catch((err) => {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
        })
      );
    }

    if (!existingPriv) {
      writeOps.push(
        setDoc(privRef, {
          uid,
          email,
          phone,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          handleFirestoreError(err, OperationType.CREATE, `users/${uid}/private/info`);
        })
      );
    }

    if (role === 'admin' && adminSnap && !adminSnap.exists()) {
      writeOps.push(
        setDoc(adminRef, {
          uid,
          email,
          createdAt: serverTimestamp(),
        }).catch(() => {})
      );
    }

    if (writeOps.length > 0) {
      await Promise.all(writeOps);
    }
  }

  currentProfile = {
    uid,
    id: uid,
    full_name: safeName,
    email: existingPriv?.email || email,
    phone,
    role,
    email_verified: emailVerified,
    is_active: existingUser ? existingUser.is_active !== false : true,
    avatar_url: fbUser.photoURL || '',
    created_at: toJsTimestamp(existingUser?.createdAt || existingUser?.created_at),
  };

  if (emailVerified) {
    writeUiProfileHint(currentProfile);
  }
  scheduleBackgroundCatalogSeedIfNeeded(role, emailVerified);

  return currentProfile;
}

export async function waitForAuthUser() {
  const ctx = await getFirebaseContext();
  if (!authReadyPromise) {
    authReadyPromise = new Promise((resolve) => {
      const unsub = onAuthStateChanged(ctx.auth, async (fbUser) => {
        unsub();
        try {
          const prof = await syncSignedInUserProfile(fbUser);
          if (prof?.email_verified && getGuestCart().length > 0) {
            void syncGuestCartToUser().catch(() => {});
          }
          resolve(prof);
        } catch {
          resolve(null);
        }
      });
    });
  }
  return authReadyPromise;
}

export async function getCurrentUser(forceRefresh = false) {
  if (!forceRefresh && currentProfile !== null) return currentProfile;
  if (!forceRefresh && profileInFlightPromise) return profileInFlightPromise;

  profileInFlightPromise = (async () => {
    const ctx = await getFirebaseContext();
    if (!ctx.auth.currentUser) {
      await waitForAuthUser();
    }
    if (!ctx.auth.currentUser) {
      currentProfile = null;
      writeUiProfileHint(null);
      return null;
    }
    return syncSignedInUserProfile(ctx.auth.currentUser, '', forceRefresh);
  })().finally(() => {
    profileInFlightPromise = null;
  });

  return profileInFlightPromise;
}

function mapFirebaseAuthError(err) {
  const code = String(err?.code || '');
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email address or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in with Email or Google.';
    case 'auth/weak-password':
      return 'Password is too weak. Please choose at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing sign-in.';
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method).';
    default:
      return err?.message || 'Authentication failed. Please try again.';
  }
}

function wrapAuthError(err) {
  const wrapped = new Error(mapFirebaseAuthError(err));
  wrapped.code = err?.code || '';
  return wrapped;
}

export async function signInWithGoogleAccount() {
  const ctx = await getFirebaseContext();
  try {
    const res = await signInWithPopup(ctx.auth, ctx.googleProvider);
    const prof = await syncSignedInUserProfile(res.user);
    await syncGuestCartToUser();
    return prof;
  } catch (err) {
    throw wrapAuthError(err);
  }
}

export async function signInWithEmailAccount(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPass = String(password || '');
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (!rawPass) {
    throw new Error('Please enter your password.');
  }

  const ctx = await getFirebaseContext();
  try {
    const res = await signInWithEmailAndPassword(ctx.auth, cleanEmail, rawPass);
    const prof = await syncSignedInUserProfile(res.user);
    if (res.user.emailVerified) {
      await syncGuestCartToUser();
    }
    return prof;
  } catch (err) {
    throw wrapAuthError(err);
  }
}

export async function registerWithEmailAccount(fullName, email, password) {
  const cleanName = String(fullName || '').trim().slice(0, 100);
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPass = String(password || '');
  if (cleanName.length < 2) {
    throw new Error('Full name must be at least 2 characters.');
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (rawPass.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const ctx = await getFirebaseContext();
  try {
    const res = await createUserWithEmailAndPassword(ctx.auth, cleanEmail, rawPass);
    await updateProfile(res.user, { displayName: cleanName }).catch(() => {});
    await sendEmailVerification(res.user).catch(() => {});
    const prof = await syncSignedInUserProfile(res.user, cleanName);
    if (res.user.emailVerified) {
      await syncGuestCartToUser();
    }
    return prof;
  } catch (err) {
    throw wrapAuthError(err);
  }
}

export async function resendVerificationEmailAccount() {
  const ctx = await getFirebaseContext();
  if (!ctx.auth.currentUser) {
    throw new Error('Please sign in first.');
  }
  try {
    await sendEmailVerification(ctx.auth.currentUser);
  } catch (err) {
    throw wrapAuthError(err);
  }
}

export async function refreshEmailVerificationStatus() {
  const ctx = await getFirebaseContext();
  if (!ctx.auth.currentUser) return null;
  await ctx.auth.currentUser.reload();
  await ctx.auth.currentUser.getIdToken(true);
  const prof = await syncSignedInUserProfile(ctx.auth.currentUser);
  if (ctx.auth.currentUser.emailVerified) {
    await syncGuestCartToUser();
  }
  return prof;
}

export async function verifyEmailWithActionCode(oobCode) {
  if (!oobCode) {
    throw new Error('Missing verification code.');
  }
  const ctx = await getFirebaseContext();
  try {
    await applyActionCode(ctx.auth, oobCode);
    if (ctx.auth.currentUser) {
      await ctx.auth.currentUser.reload();
      await ctx.auth.currentUser.getIdToken(true);
      const prof = await syncSignedInUserProfile(ctx.auth.currentUser);
      await syncGuestCartToUser();
      return prof;
    }
    return { email_verified: true };
  } catch (err) {
    throw wrapAuthError(err);
  }
}

export async function sendPasswordResetAccount(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  const ctx = await getFirebaseContext();
  try {
    await sendPasswordResetEmail(ctx.auth, cleanEmail);
  } catch (err) {
    throw wrapAuthError(err);
  }
}

export async function signOutAccount() {
  const ctx = await getFirebaseContext();
  await signOut(ctx.auth);
  currentProfile = null;
  authReadyPromise = null;
  writeUiProfileHint(null);
  invalidateUserDataCaches();
  syncUiCountsHint({ cartCount: 0, wishlistIds: [] });
}

export async function ensureCatalogSeededInFirestore() {
  if (catalogSeedPromise) return catalogSeedPromise;
  catalogSeedPromise = (async () => {
    const { auth, db } = await getFirebaseContext();
    if (!auth.currentUser || !auth.currentUser.emailVerified) return;

    await ensureVerifiedClaimIfNeeded(auth.currentUser);

    const { categories, products } = buildSeedMaps();
    const catCol = collection(db, 'categories');
    const prodCol = collection(db, 'products');

    let catSnap;
    let prodSnap;
    try {
      [catSnap, prodSnap] = await Promise.all([
        getDocs(query(catCol, limit(50))),
        getDocs(query(prodCol, limit(100))),
      ]);
    } catch {
      return;
    }

    // Step 1: Seed or repair categories first
    const existingCats = new Map(catSnap.docs.map((d) => [d.id, d.data()]));
    const catBatch = writeBatch(db);
    let catOps = 0;
    for (const c of categories) {
      const idStr = String(c.id);
      const ex = existingCats.get(idStr);
      if (!ex) {
        catBatch.set(doc(db, 'categories', idStr), {
          name: c.name,
          slug: c.slug,
          description: c.description || '',
          image_url: c.image_url,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        catOps += 1;
      } else if (
        /\.svg(\?|$)/i.test(ex.image_url || '') ||
        ex.name !== c.name ||
        ex.slug !== c.slug ||
        (ex.description || '') !== (c.description || '') ||
        ex.image_url !== c.image_url
      ) {
        catBatch.update(doc(db, 'categories', idStr), {
          name: c.name,
          slug: c.slug,
          description: c.description || '',
          image_url: c.image_url,
          updatedAt: serverTimestamp(),
        });
        catOps += 1;
      }
    }

    if (catOps > 0) {
      try {
        await catBatch.commit();
        invalidateCatalogCache();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'categories/seed');
      }
    }

    // Step 2: Seed or sync products (categories already exist in Firestore)
    const existingProds = new Map(prodSnap.docs.map((d) => [d.id, d.data()]));
    const prodBatch = writeBatch(db);
    let prodOps = 0;
    for (const p of products) {
      const idStr = String(p.id);
      const ex = existingProds.get(idStr);
      const hasSvg = /\.svg(\?|$)/i.test(ex?.image_url || '');
      if (!ex) {
        const desc = String(p.description || p.full_description || p.short_description || p.name).trim();
        const prodPayload = {
          name: p.name,
          slug: p.slug,
          description: desc.length >= 5 ? desc : `${p.name} — ${p.brand}`,
          price: Number(p.price),
          discount_price: p.discount_price !== null && p.discount_price !== undefined ? Number(p.discount_price) : null,
          category_id: String(p.category_id),
          category_name: p.category_name,
          category_slug: p.category_slug,
          image_url: p.image_url,
          gallery_images: Array.isArray(p.gallery_images) && p.gallery_images.length > 0 ? p.gallery_images : [p.image_url],
          stock_quantity: Math.max(0, Math.round(Number(p.stock_quantity ?? 50))),
          rating: Number(p.rating ?? 4.7),
          brand: p.brand,
          sku: p.sku,
          specifications: p.specifications || {},
          is_featured: Boolean(p.featured),
          is_trending: Boolean(p.is_trending ?? p.featured),
          is_bestseller: Boolean(p.is_bestseller ?? (Number(p.rating || 0) >= 4.7)),
          is_active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        prodBatch.set(doc(db, 'products', idStr), prodPayload);
        prodOps += 1;
      } else if (
        hasSvg ||
        String(ex.category_id) !== String(p.category_id) ||
        ex.category_slug !== p.category_slug ||
        ex.category_name !== p.category_name
      ) {
        const patch = {
          category_id: String(p.category_id),
          category_name: p.category_name,
          category_slug: p.category_slug,
          updatedAt: serverTimestamp(),
        };
        if (hasSvg) {
          patch.image_url = p.image_url;
          patch.gallery_images = [p.image_url];
        }
        prodBatch.update(doc(db, 'products', idStr), patch);
        prodOps += 1;
      }
    }

    if (prodOps > 0) {
      try {
        await prodBatch.commit();
        invalidateCatalogCache();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'products/seed');
      }
    }

    try {
      sessionStorage.setItem(CATALOG_SEEDED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  })().finally(() => {
    catalogSeedPromise = null;
  });
  return catalogSeedPromise;
}

async function fetchCatalogFromFirestore() {
  if (catalogInFlightPromise) return catalogInFlightPromise;
  catalogInFlightPromise = (async () => {
    const seed = buildSeedMaps();
    const { db } = await getFirebaseContext();

    let catSnap = null;
    let prodSnap = null;
    try {
      [catSnap, prodSnap] = await Promise.all([
        getDocs(query(collection(db, 'categories'), limit(50))),
        getDocs(query(collection(db, 'products'), limit(150))),
      ]);
    } catch (err) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('permission') || msg.includes('insufficient')) {
        handleFirestoreError(err, OperationType.LIST, 'products');
      }
    }

    const seedCatById = new Map(seed.categories.map((c) => [String(c.id), c]));
    const seedProdById = new Map(seed.products.map((p) => [Number(p.id), p]));

    const fsCats = catSnap && !catSnap.empty
      ? catSnap.docs.map((d) => {
          const data = d.data();
          const idNum = Number(data.id || d.id);
          const seedCat = seedCatById.get(String(idNum));
          const isLegacyCat = Boolean(seedCat && LEGACY_COMBINED_CAT_SLUGS.has(String(data.slug || '').toLowerCase()));
          if (isLegacyCat) {
            return { ...seedCat, product_count: 0 };
          }
          return {
            id: idNum,
            name: data.name,
            slug: data.slug,
            description: data.description || '',
            image_url: normalizeImagePath(data.image_url),
            sort_order: Number(data.sort_order || seedCat?.sort_order || d.id || 1),
            product_count: 0,
          };
        })
      : [];

    const catByIdMerged = new Map(fsCats.map((c) => [Number(c.id), c]));
    for (const sc of seed.categories) {
      if (!catByIdMerged.has(Number(sc.id))) {
        catByIdMerged.set(Number(sc.id), { ...sc, product_count: 0 });
      }
    }
    const categories = [...catByIdMerged.values()].sort(
      (a, b) => a.sort_order - b.sort_order || a.id - b.id
    );

    const catMap = new Map();
    categories.forEach((c) => {
      catMap.set(Number(c.id), c);
      catMap.set(String(c.id), c);
      catMap.set(String(c.slug), c);
    });

    const allProducts = !prodSnap || prodSnap.empty
      ? seed.products
      : prodSnap.docs.map((d) => {
          const raw = { ...d.data(), id: Number(d.data().id || d.id) };
          const seedProd = seedProdById.get(raw.id);
          const rawCatSlug = String(raw.category_slug || '').toLowerCase();
          if (seedProd && LEGACY_COMBINED_CAT_SLUGS.has(rawCatSlug)) {
            raw.category_id = String(seedProd.category_id);
            raw.category_name = seedProd.category_name;
            raw.category_slug = seedProd.category_slug;
          }
          return decorateProduct(raw, catMap);
        });

    writeCatalogCaches(categories, allProducts);
    return { categories, allProducts };
  })().finally(() => {
    catalogInFlightPromise = null;
  });
  return catalogInFlightPromise;
}

export async function loadCatalog({ includeInactive = false, forceRefresh = false } = {}) {
  if (!forceRefresh) {
    if (catalogCacheEntry && Date.now() - catalogCacheEntry.ts < CATALOG_MEM_TTL_MS) {
      return finalizeCatalogShape(catalogCacheEntry.categories, catalogCacheEntry.allProducts, includeInactive);
    }
    const sessionCached = readSessionCatalogCache();
    if (sessionCached) {
      catalogCacheEntry = sessionCached;
      if (Date.now() - sessionCached.ts > 25 * 1000) {
        void fetchCatalogFromFirestore().catch(() => {});
      }
      return finalizeCatalogShape(sessionCached.categories, sessionCached.allProducts, includeInactive);
    }
  }

  if (forceRefresh || includeInactive) {
    const live = await fetchCatalogFromFirestore();
    return finalizeCatalogShape(live.categories, live.allProducts, includeInactive);
  }

  // On cold start, return built-in seed instantly for zero delay while fetching live data in background
  const seed = buildSeedMaps();
  void fetchCatalogFromFirestore().catch(() => {});
  return finalizeCatalogShape(seed.categories, seed.products, includeInactive);
}

export async function queryProducts(params = {}) {
  const { products, categories, brands } = await loadCatalog();
  let list = [...products];

  const qRaw = String(params.q || '').trim();
  let smartParsed = null;
  const smartScores = new Map();

  if (qRaw) {
    smartParsed = parseSmartQuery(qRaw);
    const scoredList = [];
    for (const p of list) {
      const res = scoreProductSmart(p, smartParsed, { allowFuzzy: false });
      if (res.matched) {
        scoredList.push(p);
        smartScores.set(p.id, res.score);
      }
    }
    if (scoredList.length === 0 && smartParsed.tokenGroups.length > 0) {
      for (const p of list) {
        const res = scoreProductSmart(p, smartParsed, { allowFuzzy: true });
        if (res.matched) {
          scoredList.push(p);
          smartScores.set(p.id, res.score);
        }
      }
    }
    list = scoredList;
  }

  if (params.category) {
    const catSlug = String(params.category).trim().toLowerCase();
    list = list.filter((p) => p.category_slug.toLowerCase() === catSlug || String(p.category_id) === catSlug);
  }

  if (params.brand) {
    const b = String(params.brand).trim().toLowerCase();
    list = list.filter((p) => p.brand.toLowerCase() === b);
  }

  if (params.featured === 'true' || params.featured === true) {
    list = list.filter((p) => p.featured);
  }

  if (params.offers === 'true' || params.offers === true) {
    list = list.filter((p) => p.discount_price !== null && p.discount_price < p.price);
  }

  if (params.inStock === 'true' || params.inStock === true) {
    list = list.filter((p) => p.stock_quantity > 0);
  }

  if (params.minPrice !== undefined && params.minPrice !== '') {
    const min = Number(params.minPrice);
    if (!Number.isNaN(min)) list = list.filter((p) => p.effective_price >= min);
  }

  if (params.maxPrice !== undefined && params.maxPrice !== '') {
    const max = Number(params.maxPrice);
    if (!Number.isNaN(max)) list = list.filter((p) => p.effective_price <= max);
  }

  const effectiveSort = params.sort && params.sort !== 'newest'
    ? params.sort
    : smartParsed?.sortHint || (qRaw ? 'relevance' : 'newest');

  switch (effectiveSort) {
    case 'relevance':
      list.sort((a, b) => (smartScores.get(b.id) || 0) - (smartScores.get(a.id) || 0));
      break;
    case 'price_asc':
      list.sort((a, b) => a.effective_price - b.effective_price);
      break;
    case 'price_desc':
      list.sort((a, b) => b.effective_price - a.effective_price);
      break;
    case 'rating':
      list.sort((a, b) => b.rating - a.rating || b.id - a.id);
      break;
    case 'discount':
      list.sort((a, b) => b.discount_percent - a.discount_percent);
      break;
    default:
      list.sort((a, b) => Number(b.featured) - Number(a.featured) || b.rating - a.rating || a.id - b.id);
      break;
  }

  const page = Math.max(1, Number(params.page || 1));
  const perPage = Math.max(1, Math.min(100, Number(params.limit || 12)));
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const paged = list.slice((page - 1) * perPage, page * perPage);

  return {
    products: paged,
    categories,
    brands,
    pagination: { page, totalPages, total, limit: perPage },
  };
}

export async function getProductById(productId) {
  const { products } = await loadCatalog({ includeInactive: false });
  const idNum = Number(productId);
  let product = products.find((p) => p.id === idNum);
  if (!product) {
    const all = await loadCatalog({ includeInactive: true });
    product = all.products.find((p) => p.id === idNum);
    if (!product) throw new Error('Product not found.');
    const related = all.products
      .filter((p) => p.is_active !== false && p.id !== product.id && p.category_id === product.category_id)
      .slice(0, 4);
    return { product, related };
  }
  const related = products
    .filter((p) => p.is_active !== false && p.id !== product.id && p.category_id === product.category_id)
    .slice(0, 4);
  return { product, related };
}

/* ---------------- Cart ---------------- */

export function getGuestCart() {
  try {
    const raw = localStorage.getItem(GUEST_CART_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGuestCart(items) {
  try {
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

export function clearGuestCart() {
  try {
    localStorage.removeItem(GUEST_CART_KEY);
  } catch {
    // ignore
  }
}

export function summarizeCartItems(items) {
  const total_items = items.reduce((sum, i) => sum + Number(i.quantity || 0), 0);
  const mrp_total = items.reduce((sum, i) => sum + Number(i.price || 0) * Number(i.quantity || 0), 0);
  const subtotal = items.reduce((sum, i) => sum + Number(i.item_subtotal ?? i.line_total ?? 0), 0);
  const discount_amount = Math.max(0, mrp_total - subtotal);
  const shipping_charge = items.length === 0 ? 0 : subtotal >= 999 ? 0 : 79;
  const total_amount = subtotal + shipping_charge;
  return {
    total_items,
    mrp_total,
    subtotal,
    discount_amount,
    shipping_charge,
    shipping_fee: shipping_charge,
    free_shipping_threshold: 999,
    total_amount,
  };
}

function buildCartItemEntry(p, qty) {
  const safeQty = Math.max(1, Math.min(99, Number(qty || 1)));
  const itemSub = p.effective_price * safeQty;
  return {
    id: p.id,
    product_id: p.id,
    quantity: safeQty,
    name: p.name,
    brand: p.brand,
    category_name: p.category_name,
    image_url: p.image_url,
    price: p.price,
    discount_price: p.discount_price,
    unit_price: p.effective_price,
    effective_price: p.effective_price,
    stock_quantity: p.stock_quantity,
    item_subtotal: itemSub,
    line_total: itemSub,
  };
}

function readCachedCart(uid) {
  if (cartCacheEntry && cartCacheEntry.uid === uid && Date.now() - cartCacheEntry.ts < USER_DATA_TTL_MS) {
    return cartCacheEntry.data;
  }
  try {
    const raw = sessionStorage.getItem(CART_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.uid === uid && Date.now() - Number(parsed.ts || 0) < USER_DATA_TTL_MS && parsed.data) {
      cartCacheEntry = parsed;
      return parsed.data;
    }
  } catch {
    // ignore
  }
  return null;
}

function writeCachedCart(uid, data) {
  const entry = { uid, ts: Date.now(), data };
  cartCacheEntry = entry;
  syncUiCountsHint({ cartCount: Number(data?.summary?.total_items || 0) });
  try {
    sessionStorage.setItem(CART_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // ignore
  }
  return data;
}

export async function getCart({ forceRefresh = false } = {}) {
  const user = await getCurrentUser();
  if (!user || user.email_verified === false) {
    const guest = getGuestCart();
    if (guest.length === 0) {
      const empty = { items: [], summary: summarizeCartItems([]) };
      syncUiCountsHint({ cartCount: 0 });
      return empty;
    }
    const { products } = await loadCatalog();
    const prodMap = new Map(products.map((p) => [p.id, p]));
    const items = guest
      .map((g) => {
        const p = prodMap.get(Number(g.product_id));
        if (!p) return null;
        const qty = Math.max(1, Math.min(Number(g.quantity || 1), Math.max(1, p.stock_quantity)));
        return buildCartItemEntry(p, qty);
      })
      .filter(Boolean);
    const res = { items, summary: summarizeCartItems(items) };
    syncUiCountsHint({ cartCount: res.summary.total_items });
    return res;
  }

  if (!forceRefresh) {
    const cached = readCachedCart(user.uid);
    if (cached) return cached;
    if (cartInFlightPromise) return cartInFlightPromise;
  }

  cartInFlightPromise = (async () => {
    const [{ db }, { products }] = await Promise.all([getFirebaseContext(), loadCatalog()]);
    const prodMap = new Map(products.map((p) => [p.id, p]));
    let snap;
    try {
      snap = await getDocs(query(collection(db, 'users', user.uid, 'cart'), limit(50)));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/cart`);
    }

    const items = snap.docs
      .map((d) => {
        const data = d.data();
        const p = prodMap.get(Number(data.product_id || d.id));
        if (!p) return null;
        return buildCartItemEntry(p, Number(data.quantity || 1));
      })
      .filter(Boolean);

    return writeCachedCart(user.uid, { items, summary: summarizeCartItems(items) });
  })().finally(() => {
    cartInFlightPromise = null;
  });

  return cartInFlightPromise;
}

export async function addCartItem(productId, quantity = 1) {
  const user = await getCurrentUser();
  const { product } = await getProductById(productId);
  if (product.stock_quantity <= 0) throw new Error('This product is currently out of stock.');

  const qtyToAdd = Math.max(1, Math.round(Number(quantity || 1)));
  if (!user || user.email_verified === false) {
    const guest = getGuestCart();
    const ex = guest.find((i) => Number(i.product_id) === product.id);
    const nextQty = Math.min(99, (ex ? Number(ex.quantity) : 0) + qtyToAdd);
    if (nextQty > product.stock_quantity) {
      throw new Error(`Only ${product.stock_quantity} unit(s) available in stock.`);
    }
    if (ex) ex.quantity = nextQty;
    else guest.push({ product_id: product.id, quantity: nextQty });
    saveGuestCart(guest);
    return getCart();
  }

  const { db } = await getFirebaseContext();
  const itemRef = doc(db, 'users', user.uid, 'cart', String(product.id));
  const cachedCart = readCachedCart(user.uid);
  const cachedItem = cachedCart?.items?.find((i) => Number(i.product_id) === product.id);

  let existingQty = 0;
  let existsInDb = false;
  if (cachedCart) {
    existingQty = cachedItem ? Number(cachedItem.quantity || 0) : 0;
    existsInDb = Boolean(cachedItem);
  } else {
    let snap;
    try {
      snap = await getDoc(itemRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${user.uid}/cart/${product.id}`);
    }
    existsInDb = snap.exists();
    existingQty = existsInDb ? Number(snap.data().quantity || 0) : 0;
  }

  const nextQty = Math.min(99, existingQty + qtyToAdd);
  if (nextQty > product.stock_quantity) {
    throw new Error(`Only ${product.stock_quantity} unit(s) available in stock.`);
  }

  try {
    await setDoc(itemRef, {
      user_id: user.uid,
      product_id: String(product.id),
      quantity: nextQty,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/cart/${product.id}`);
  }

  if (cachedCart) {
    const nextItems = cachedCart.items.filter((i) => Number(i.product_id) !== product.id);
    nextItems.push(buildCartItemEntry(product, nextQty));
    return writeCachedCart(user.uid, { items: nextItems, summary: summarizeCartItems(nextItems) });
  }
  return getCart({ forceRefresh: true });
}

export async function updateCartItemQty(itemId, quantity) {
  const user = await getCurrentUser();
  const qty = Math.max(1, Math.min(99, Math.round(Number(quantity || 1))));

  if (!user || user.email_verified === false) {
    const guest = getGuestCart();
    const target = guest.find((i) => Number(i.product_id) === Number(itemId));
    if (target) target.quantity = qty;
    saveGuestCart(guest);
    return getCart();
  }

  const { db } = await getFirebaseContext();
  const ref = doc(db, 'users', user.uid, 'cart', String(itemId));
  try {
    await updateDoc(ref, { quantity: qty, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/cart/${itemId}`);
  }

  const cached = readCachedCart(user.uid);
  if (cached) {
    const nextItems = cached.items.map((item) => {
      if (Number(item.product_id) !== Number(itemId)) return item;
      const itemSub = Number(item.effective_price) * qty;
      return { ...item, quantity: qty, item_subtotal: itemSub, line_total: itemSub };
    });
    return writeCachedCart(user.uid, { items: nextItems, summary: summarizeCartItems(nextItems) });
  }
  return getCart({ forceRefresh: true });
}

export async function removeCartItem(itemId) {
  const user = await getCurrentUser();
  if (!user || user.email_verified === false) {
    const guest = getGuestCart().filter((i) => Number(i.product_id) !== Number(itemId));
    saveGuestCart(guest);
    return getCart();
  }

  const { db } = await getFirebaseContext();
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'cart', String(itemId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/cart/${itemId}`);
  }

  const cached = readCachedCart(user.uid);
  if (cached) {
    const nextItems = cached.items.filter((i) => Number(i.product_id) !== Number(itemId));
    return writeCachedCart(user.uid, { items: nextItems, summary: summarizeCartItems(nextItems) });
  }
  return getCart({ forceRefresh: true });
}

export async function syncGuestCartToUser() {
  const user = await getCurrentUser();
  const guest = getGuestCart();
  if (!user || user.email_verified === false || guest.length === 0) return;

  await Promise.all(
    guest.map(async (item) => {
      try {
        await addCartItem(item.product_id, item.quantity);
      } catch {
        // skip out-of-stock items
      }
    })
  );
  clearGuestCart();
  cartCacheEntry = null;
}

/* ---------------- Wishlist ---------------- */

function readCachedWishlist(uid) {
  if (wishlistCacheEntry && wishlistCacheEntry.uid === uid && Date.now() - wishlistCacheEntry.ts < USER_DATA_TTL_MS) {
    return wishlistCacheEntry.data;
  }
  try {
    const raw = sessionStorage.getItem(WISHLIST_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.uid === uid && Date.now() - Number(parsed.ts || 0) < USER_DATA_TTL_MS && parsed.data) {
      wishlistCacheEntry = parsed;
      return parsed.data;
    }
  } catch {
    // ignore
  }
  return null;
}

function writeCachedWishlist(uid, data) {
  const entry = { uid, ts: Date.now(), data };
  wishlistCacheEntry = entry;
  syncUiCountsHint({ wishlistIds: (data?.items || []).map((i) => Number(i.product_id)) });
  try {
    sessionStorage.setItem(WISHLIST_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // ignore
  }
  return data;
}

export async function getWishlist({ forceRefresh = false } = {}) {
  const user = await getCurrentUser();
  if (!user || user.email_verified === false) {
    syncUiCountsHint({ wishlistIds: [] });
    return { items: [] };
  }

  if (!forceRefresh) {
    const cached = readCachedWishlist(user.uid);
    if (cached) return cached;
    if (wishlistInFlightPromise) return wishlistInFlightPromise;
  }

  wishlistInFlightPromise = (async () => {
    const [{ db }, { products }] = await Promise.all([getFirebaseContext(), loadCatalog()]);
    const prodMap = new Map(products.map((p) => [p.id, p]));
    let snap;
    try {
      snap = await getDocs(query(collection(db, 'users', user.uid, 'wishlist'), limit(100)));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/wishlist`);
    }

    const items = snap.docs
      .map((d) => {
        const p = prodMap.get(Number(d.data().product_id || d.id));
        if (!p) return null;
        return {
          id: d.id,
          product_id: p.id,
          name: p.name,
          brand: p.brand,
          category_name: p.category_name,
          image_url: p.image_url,
          price: p.price,
          discount_price: p.discount_price,
          effective_price: p.effective_price,
          discount_percent: p.discount_percent,
          stock_quantity: p.stock_quantity,
        };
      })
      .filter(Boolean);

    return writeCachedWishlist(user.uid, { items });
  })().finally(() => {
    wishlistInFlightPromise = null;
  });

  return wishlistInFlightPromise;
}

export async function addWishlistItem(productId) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in first.');
  if (user.email_verified === false) {
    throw new Error('Please verify your email address first (open My Profile to resend the verification link).');
  }
  const { db } = await getFirebaseContext();
  try {
    await setDoc(doc(db, 'users', user.uid, 'wishlist', String(productId)), {
      user_id: user.uid,
      product_id: String(productId),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/wishlist/${productId}`);
  }
  const cached = readCachedWishlist(user.uid);
  if (cached) {
    const { product } = await getProductById(productId).catch(() => ({ product: null }));
    const nextItems = cached.items.filter((i) => Number(i.product_id) !== Number(productId));
    if (product) {
      nextItems.push({
        id: String(product.id),
        product_id: product.id,
        name: product.name,
        brand: product.brand,
        category_name: product.category_name,
        image_url: product.image_url,
        price: product.price,
        discount_price: product.discount_price,
        effective_price: product.effective_price,
        discount_percent: product.discount_percent,
        stock_quantity: product.stock_quantity,
      });
    }
    writeCachedWishlist(user.uid, { items: nextItems });
  }
}

export async function removeWishlistItem(productId) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in first.');
  if (user.email_verified === false) {
    throw new Error('Please verify your email address first.');
  }
  const { db } = await getFirebaseContext();
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'wishlist', String(productId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/wishlist/${productId}`);
  }
  const cached = readCachedWishlist(user.uid);
  if (cached) {
    const nextItems = cached.items.filter((i) => Number(i.product_id) !== Number(productId));
    writeCachedWishlist(user.uid, { items: nextItems });
  }
}

/* ---------------- Profile & Addresses ---------------- */

export async function getUserProfileBundle() {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in to view your profile.');
  if (user.email_verified === false) {
    return { user, addresses: [] };
  }
  const { db } = await getFirebaseContext();

  let addrSnap;
  try {
    addrSnap = await getDocs(query(collection(db, 'users', user.uid, 'addresses'), limit(30)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/addresses`);
  }

  const addresses = addrSnap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      ...data,
      full_name: data.full_name || data.recipient_name || user.full_name,
      recipient_name: data.full_name || data.recipient_name || user.full_name,
      address_line: data.address_line || data.address_line1 || '',
      address_line1: data.address_line || data.address_line1 || '',
      pin_code: data.pin_code || data.postal_code || '',
      postal_code: data.pin_code || data.postal_code || '',
    };
  });
  addresses.sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)));

  return { user, addresses };
}

export async function updateUserProfile(fullName, phone) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in first.');
  if (user.email_verified === false) {
    throw new Error('Please verify your email address first before updating your profile.');
  }
  const cleanName = String(fullName || '').trim().slice(0, 100);
  if (cleanName.length < 2) throw new Error('Full name must be at least 2 characters.');

  const { db } = await getFirebaseContext();
  const privRef = doc(db, 'users', user.uid, 'private', 'info');

  try {
    const privSnap = await getDoc(privRef);
    const ops = [
      updateDoc(doc(db, 'users', user.uid), {
        full_name: cleanName,
        updatedAt: serverTimestamp(),
      }),
    ];
    if (privSnap.exists()) {
      ops.push(
        updateDoc(privRef, {
          email: user.email,
          phone: String(phone || '').trim().slice(0, 25),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      ops.push(
        setDoc(privRef, {
          uid: user.uid,
          email: user.email,
          phone: String(phone || '').trim().slice(0, 25),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    await Promise.all(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
  }

  return getCurrentUser(true);
}

export async function saveUserAddress(addrData) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in first.');
  if (user.email_verified === false) {
    throw new Error('Please verify your email address first before saving a delivery address.');
  }
  const { db } = await getFirebaseContext();

  const fullName = String(addrData.full_name || addrData.recipient_name || user.full_name).trim().slice(0, 100);
  const phone = String(addrData.phone || '').trim().slice(0, 25);
  const addressLine = String(addrData.address_line || addrData.address_line1 || '').trim().slice(0, 300);
  const city = String(addrData.city || '').trim().slice(0, 80);
  const state = String(addrData.state || '').trim().slice(0, 80);
  const pinCode = String(addrData.pin_code || addrData.postal_code || '').trim().slice(0, 12);
  const label = String(addrData.label || 'Home').trim().slice(0, 40) || 'Home';

  if (fullName.length < 2 || phone.length < 7 || addressLine.length < 5 || city.length < 2 || state.length < 2 || pinCode.length < 4) {
    throw new Error('Please fill in valid full name, phone, address, city, state, and PIN code.');
  }

  const addressesCol = collection(db, 'users', user.uid, 'addresses');
  const existing = await getDocs(query(addressesCol, limit(30)));
  const batch = writeBatch(db);

  if (addrData.is_default || existing.empty) {
    existing.docs.forEach((d) => {
      batch.update(d.ref, { is_default: false, updatedAt: serverTimestamp() });
    });
  }

  const newRef = doc(addressesCol);
  const payload = {
    user_id: user.uid,
    label,
    full_name: fullName,
    phone,
    address_line: addressLine,
    city,
    state,
    pin_code: pinCode,
    is_default: Boolean(addrData.is_default || existing.empty),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(newRef, payload);
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/addresses`);
  }
  return {
    id: newRef.id,
    ...payload,
    recipient_name: fullName,
    address_line1: addressLine,
    postal_code: pinCode,
  };
}

export async function deleteUserAddress(addressId) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in first.');
  if (user.email_verified === false) {
    throw new Error('Please verify your email address first.');
  }
  const { db } = await getFirebaseContext();
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'addresses', String(addressId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/addresses/${addressId}`);
  }
}

/* ---------------- Orders & Checkout ---------------- */

function generateOrderNumber() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `CW-${ymd}-${rand}`;
}

function cacheOrderDetailEntry(detail) {
  if (!detail?.order) return detail;
  const entry = { ts: Date.now(), data: detail };
  if (detail.order.id) orderDetailCache.set(String(detail.order.id), entry);
  if (detail.order.order_number) orderDetailCache.set(String(detail.order.order_number), entry);
  try {
    if (detail.order.order_number) {
      sessionStorage.setItem(`cartwell_ord_${detail.order.order_number}`, JSON.stringify(entry));
    }
    if (detail.order.id) {
      sessionStorage.setItem(`cartwell_ord_${detail.order.id}`, JSON.stringify(entry));
    }
  } catch {
    // ignore storage errors
  }
  return detail;
}

function readCachedOrderDetail(key) {
  const cleanKey = String(key || '').trim();
  const mem = orderDetailCache.get(cleanKey);
  if (mem && Date.now() - mem.ts < USER_DATA_TTL_MS) return mem.data;
  try {
    const raw = sessionStorage.getItem(`cartwell_ord_${cleanKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.data && Date.now() - Number(parsed.ts || 0) < USER_DATA_TTL_MS) {
      orderDetailCache.set(cleanKey, parsed);
      return parsed.data;
    }
  } catch {
    // ignore
  }
  return null;
}

function invalidateOrderCaches(orderId = '', orderNumber = '') {
  myOrdersCacheEntry = null;
  myOrdersInFlightPromise = null;
  if (orderId) orderDetailCache.delete(String(orderId));
  if (orderNumber) orderDetailCache.delete(String(orderNumber));
  try {
    sessionStorage.removeItem(ORDERS_CACHE_KEY);
    if (orderId) sessionStorage.removeItem(`cartwell_ord_${orderId}`);
    if (orderNumber) sessionStorage.removeItem(`cartwell_ord_${orderNumber}`);
  } catch {
    // ignore
  }
}

export async function placeOrder(payload) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in to complete your order.');
  if (user.email_verified === false) {
    throw new Error('Please verify your email address first before placing your order.');
  }

  const { auth, db } = await getFirebaseContext();
  await ensureVerifiedClaimIfNeeded(auth.currentUser);
  const { items, summary } = await getCart();
  if (items.length === 0) throw new Error('Your shopping cart is empty.');

  const paymentMethod = VALID_PAYMENT_METHODS.includes(payload.payment_method)
    ? payload.payment_method
    : 'COD';
  const orderNumber = generateOrderNumber();

  const customerName = String(payload.shipping_name || user.full_name).trim().slice(0, 100);
  const customerPhone = String(payload.shipping_phone || '').trim().slice(0, 25);
  const shippingAddr = String(payload.shipping_address || '').trim().slice(0, 300);
  const city = String(payload.shipping_city || '').trim().slice(0, 80);
  const state = String(payload.shipping_state || '').trim().slice(0, 80);
  const pinCode = String(payload.shipping_postal_code || '').trim().slice(0, 12);

  if (customerName.length < 2 || customerPhone.length < 7 || shippingAddr.length < 5 || city.length < 2 || state.length < 2 || pinCode.length < 4) {
    throw new Error('Please enter a complete and valid delivery name, phone, address, city, state, and PIN code.');
  }

  // Read live product stock and check bounds
  const prodDocs = await Promise.all(
    items.map((item) => getDoc(doc(db, 'products', String(item.product_id))))
  );
  for (let i = 0; i < items.length; i++) {
    const snap = prodDocs[i];
    const item = items[i];
    const liveStock = snap.exists() ? Number(snap.data().stock_quantity ?? item.stock_quantity) : item.stock_quantity;
    if (item.quantity > liveStock) {
      throw new Error(`Insufficient stock for "${item.name}". Only ${liveStock} left.`);
    }
  }

  const orderRef = doc(collection(db, 'orders'));
  const payRef = doc(collection(db, 'payments'));
  const batch = writeBatch(db);

  const initialPayStatus = 'COD_PENDING';
  const initialOrderStatus = 'Pending';

  const orderDoc = {
    order_number: orderNumber,
    user_id: user.uid,
    customer_name: customerName,
    customer_email: user.email,
    customer_phone: customerPhone,
    shipping_address: shippingAddr,
    city,
    state,
    pin_code: pinCode,
    payment_method: paymentMethod,
    payment_submethod: String(payload.payment_submethod || '').trim().slice(0, 60),
    payment_status: initialPayStatus,
    status: initialOrderStatus,
    subtotal: Number(summary.subtotal),
    discount_amount: Number(summary.discount_amount || 0),
    shipping_charge: Number(summary.shipping_charge ?? summary.shipping_fee ?? 0),
    total_amount: Number(summary.total_amount),
    item_count: Math.max(1, Math.round(Number(summary.total_items))),
    summary_text: `${PAYMENT_METHOD_LABELS[paymentMethod]} · ${items.length} item(s)`.slice(0, 500),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(orderRef, orderDoc);

  const cachedLineItems = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const lineRef = doc(collection(db, 'orders', orderRef.id, 'items'));
    const linePayload = {
      order_id: orderRef.id,
      user_id: user.uid,
      product_id: String(item.product_id),
      product_name: String(item.name).slice(0, 160),
      product_image: String(item.image_url).slice(0, 500),
      unit_price: Number(item.effective_price),
      quantity: Math.round(Number(item.quantity)),
      subtotal: Number(item.line_total),
      createdAt: serverTimestamp(),
    };
    batch.set(lineRef, linePayload);
    cachedLineItems.push({
      id: lineRef.id,
      ...linePayload,
      line_total: Number(item.line_total),
      createdAt: new Date().toISOString(),
    });
    if (prodDocs[i].exists()) {
      batch.update(doc(db, 'products', String(item.product_id)), {
        stock_quantity: increment(-item.quantity),
        updatedAt: serverTimestamp(),
      });
    }
    batch.delete(doc(db, 'users', user.uid, 'cart', String(item.product_id)));
  }

  const paymentDoc = {
    order_id: orderRef.id,
    order_number: orderNumber,
    user_id: user.uid,
    customer_name: customerName,
    customer_email: user.email,
    payment_gateway: 'OFFLINE',
    payment_method: paymentMethod,
    payment_submethod: orderDoc.payment_submethod,
    amount: Number(summary.total_amount),
    currency: 'INR',
    payment_status: initialPayStatus,
    transaction_reference: `COD-${orderNumber}`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  batch.set(payRef, paymentDoc);

  try {
    await batch.commit();
    invalidateCatalogCache();
    writeCachedCart(user.uid, { items: [], summary: summarizeCartItems([]) });
    invalidateOrderCaches(orderRef.id, orderNumber);
    const nowIso = new Date().toISOString();
    cacheOrderDetailEntry({
      order: decorateOrder(orderRef.id, { ...orderDoc, createdAt: nowIso, updatedAt: nowIso }),
      items: cachedLineItems,
      payment: decoratePayment(payRef.id, { ...paymentDoc, createdAt: nowIso, updatedAt: nowIso }),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orders/${orderRef.id}`);
  }

  return {
    id: orderRef.id,
    order_number: orderNumber,
    payment_id: payRef.id,
    status: initialOrderStatus,
    payment_status: initialPayStatus,
    total_amount: summary.total_amount,
    payment_method: paymentMethod,
    payment_submethod: orderDoc.payment_submethod,
  };
}

export async function getMyOrders({ forceRefresh = false } = {}) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in to view orders.');
  if (user.email_verified === false) {
    return { orders: [] };
  }

  if (!forceRefresh) {
    if (myOrdersCacheEntry && myOrdersCacheEntry.uid === user.uid && Date.now() - myOrdersCacheEntry.ts < USER_DATA_TTL_MS) {
      return myOrdersCacheEntry.data;
    }
    try {
      const raw = sessionStorage.getItem(ORDERS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.uid === user.uid && Date.now() - Number(parsed.ts || 0) < USER_DATA_TTL_MS && parsed.data) {
          myOrdersCacheEntry = parsed;
          return parsed.data;
        }
      }
    } catch {
      // ignore storage errors
    }
    if (myOrdersInFlightPromise) return myOrdersInFlightPromise;
  }

  myOrdersInFlightPromise = (async () => {
    const { db } = await getFirebaseContext();
    let snap;
    try {
      snap = await getDocs(
        query(collection(db, 'orders'), where('user_id', '==', user.uid), limit(100))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'orders');
    }

    const orders = snap.docs
      .map((d) => decorateOrder(d.id, d.data()))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    const result = { orders };
    myOrdersCacheEntry = { uid: user.uid, ts: Date.now(), data: result };
    try {
      sessionStorage.setItem(ORDERS_CACHE_KEY, JSON.stringify(myOrdersCacheEntry));
    } catch {
      // ignore
    }
    return result;
  })().finally(() => {
    myOrdersInFlightPromise = null;
  });

  return myOrdersInFlightPromise;
}

export async function getOrderItems(orderId) {
  const key = String(orderId || '').trim();
  if (!key) return [];
  const cached = readCachedOrderDetail(key);
  if (cached?.items) return cached.items;

  try {
    const raw = sessionStorage.getItem(`cartwell_ord_items_${key}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.items) && Date.now() - Number(parsed.ts || 0) < USER_DATA_TTL_MS) {
        return parsed.items;
      }
    }
  } catch {
    // ignore
  }

  const { auth, db } = await getFirebaseContext();
  await ensureVerifiedClaimIfNeeded(auth.currentUser);
  let snap;
  try {
    snap = await getDocs(query(collection(db, 'orders', key, 'items'), limit(50)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `orders/${key}/items`);
  }
  const items = snap.docs.map((d) => {
    const it = d.data();
    return {
      id: d.id,
      ...it,
      line_total: Number(it.subtotal ?? it.line_total ?? 0),
    };
  });
  try {
    sessionStorage.setItem(`cartwell_ord_items_${key}`, JSON.stringify({ ts: Date.now(), items }));
  } catch {
    // ignore
  }
  return items;
}

export async function getOrderDetail(orderIdOrNumber, { forceRefresh = false } = {}) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in to view order details.');

  const key = String(orderIdOrNumber || '').trim();
  if (!key) throw new Error('Order identifier is required.');

  if (!forceRefresh) {
    const cached = readCachedOrderDetail(key);
    if (cached && (user.role === 'admin' || cached.order.user_id === user.uid)) {
      return cached;
    }
    if (orderDetailInFlight.has(key)) {
      return orderDetailInFlight.get(key);
    }
  }

  const reqPromise = (async () => {
    const { auth, db } = await getFirebaseContext();
    await ensureVerifiedClaimIfNeeded(auth.currentUser);

    const queryByOrderNumber = async () => {
      const q =
        user.role === 'admin'
          ? query(collection(db, 'orders'), where('order_number', '==', key), limit(1))
          : query(collection(db, 'orders'), where('order_number', '==', key), where('user_id', '==', user.uid), limit(1));
      const snap = await getDocs(q);
      return snap.empty ? null : snap.docs[0];
    };

    let orderSnap = null;
    const isOrderNumber = /^CW-/i.test(key);

    if (isOrderNumber) {
      try {
        orderSnap = await queryByOrderNumber();
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `orders?order_number=${key}`);
      }
    } else {
      try {
        const direct = await getDoc(doc(db, 'orders', key));
        if (direct.exists()) {
          orderSnap = direct;
        }
      } catch (directErr) {
        try {
          orderSnap = await queryByOrderNumber();
        } catch {
          handleFirestoreError(directErr, OperationType.GET, `orders/${key}`);
        }
        if (!orderSnap) {
          handleFirestoreError(directErr, OperationType.GET, `orders/${key}`);
        }
      }
      if (!orderSnap) {
        try {
          orderSnap = await queryByOrderNumber();
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, `orders?order_number=${key}`);
        }
      }
    }

    if (!orderSnap || !orderSnap.exists()) {
      throw new Error('Order not found.');
    }

    const orderData = orderSnap.data();
    if (user.role !== 'admin' && orderData.user_id !== user.uid) {
      throw new Error('Access denied.');
    }

    const itemsPromise = getDocs(query(collection(db, 'orders', orderSnap.id, 'items'), limit(50))).catch((err) => {
      handleFirestoreError(err, OperationType.LIST, `orders/${orderSnap.id}/items`);
    });
    const payPromise = getDocs(
      query(
        collection(db, 'payments'),
        where('order_id', '==', orderSnap.id),
        where('user_id', '==', orderData.user_id),
        limit(5)
      )
    ).catch((err) => {
      handleFirestoreError(err, OperationType.LIST, 'payments');
    });

    const [itemsSnap, paySnap] = await Promise.all([itemsPromise, payPromise]);

    const items = itemsSnap.docs.map((d) => {
      const it = d.data();
      return {
        id: d.id,
        ...it,
        line_total: Number(it.subtotal ?? it.line_total ?? 0),
      };
    });
    const payment = paySnap.empty
      ? null
      : decoratePayment(paySnap.docs[0].id, paySnap.docs[0].data());

    return cacheOrderDetailEntry({
      order: decorateOrder(orderSnap.id, orderData),
      items,
      payment,
    });
  })().finally(() => {
    orderDetailInFlight.delete(key);
  });

  orderDetailInFlight.set(key, reqPromise);
  return reqPromise;
}

export async function cancelCustomerOrder(orderId) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in first.');
  const { auth, db } = await getFirebaseContext();
  await ensureVerifiedClaimIfNeeded(auth.currentUser);

  const { order, items, payment } = await getOrderDetail(orderId, { forceRefresh: true });
  if (!['Pending', 'Confirmed', 'Processing'].includes(order.status)) {
    throw new Error(`Orders in "${order.status}" status cannot be cancelled.`);
  }

  const prodSnaps = await Promise.all(
    items.map((item) => getDoc(doc(db, 'products', String(item.product_id))).catch(() => null))
  );

  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', order.id), {
    status: 'Cancelled',
    payment_status: 'CANCELLED',
    updatedAt: serverTimestamp(),
  });
  if (payment) {
    batch.update(doc(db, 'payments', payment.id), {
      payment_status: 'CANCELLED',
      updatedAt: serverTimestamp(),
    });
  }
  items.forEach((item, idx) => {
    const pSnap = prodSnaps[idx];
    if (pSnap && pSnap.exists()) {
      batch.update(pSnap.ref, {
        stock_quantity: increment(Number(item.quantity || 0)),
        updatedAt: serverTimestamp(),
      });
    }
  });

  try {
    await batch.commit();
    invalidateCatalogCache();
    invalidateOrderCaches(order.id, order.order_number);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
  }
  return getOrderDetail(order.id, { forceRefresh: true });
}

/* ---------------- Contact & Newsletter ---------------- */

export async function submitContactMessage(payload) {
  const { db, auth } = await getFirebaseContext();
  const data = {
    name: String(payload.name || '').trim().slice(0, 100),
    email: String(payload.email || '').trim().slice(0, 200),
    subject: String(payload.subject || '').trim().slice(0, 160),
    message: String(payload.message || '').trim().slice(0, 2000),
    createdAt: serverTimestamp(),
  };
  if (auth.currentUser?.uid) {
    data.user_id = auth.currentUser.uid;
  }
  try {
    await addDoc(collection(db, 'contact_messages'), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'contact_messages');
  }
}

export async function subscribeNewsletter(email) {
  const { db } = await getFirebaseContext();
  try {
    await addDoc(collection(db, 'newsletter_subscribers'), {
      email: String(email || '').trim().toLowerCase().slice(0, 200),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'newsletter_subscribers');
  }
}

/* ---------------- Admin Data Layer ---------------- */

async function requireAdminUser() {
  const user = await getCurrentUser();
  if (!user || user.role !== 'admin') {
    throw new Error('Admin access required. Sign in with the authorized admin Google account.');
  }
  return user;
}

export async function getAdminOrders() {
  await requireAdminUser();
  const { db } = await getFirebaseContext();
  let snap;
  try {
    snap = await getDocs(query(collection(db, 'orders'), limit(200)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }
  const orders = snap.docs
    .map((d) => decorateOrder(d.id, d.data()))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return { orders };
}

export async function getAdminPayments() {
  await requireAdminUser();
  const { db } = await getFirebaseContext();
  let snap;
  try {
    snap = await getDocs(query(collection(db, 'payments'), limit(200)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payments');
  }
  const payments = snap.docs
    .map((d) => decoratePayment(d.id, d.data()))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return { payments };
}

export async function getAdminCustomers() {
  await requireAdminUser();
  const { db } = await getFirebaseContext();
  let userSnap;
  let orderSnap;
  try {
    [userSnap, orderSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(150))),
      getDocs(query(collection(db, 'orders'), limit(200))),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }

  const orderByUid = new Map();
  orderSnap.docs.forEach((d) => {
    const o = d.data();
    const entry = orderByUid.get(o.user_id) || { count: 0, total: 0, email: o.customer_email || '' };
    entry.count += 1;
    if (o.status !== 'Cancelled') entry.total += Number(o.total_amount || 0);
    if (!entry.email && o.customer_email) entry.email = o.customer_email;
    orderByUid.set(o.user_id, entry);
  });

  const customers = await Promise.all(
    userSnap.docs.map(async (d) => {
      const data = d.data();
      let privEmail = '';
      let privPhone = '';
      try {
        const priv = await getDoc(doc(db, 'users', d.id, 'private', 'info'));
        if (priv.exists()) {
          privEmail = priv.data().email || '';
          privPhone = priv.data().phone || '';
        }
      } catch {
        // ignore if private info absent
      }
      const stats = orderByUid.get(d.id) || { count: 0, total: 0, email: '' };
      return {
        id: d.id,
        uid: d.id,
        full_name: data.full_name || 'Customer',
        email: privEmail || stats.email || '—',
        phone: privPhone || '',
        role: data.role || 'customer',
        is_active: data.is_active !== false,
        order_count: stats.count,
        total_spent: stats.total,
        created_at: toJsTimestamp(data.createdAt || data.created_at),
      };
    })
  );

  return { customers: customers.filter((c) => c.role !== 'admin') };
}

export async function toggleCustomerStatus(customerId, isActive) {
  await requireAdminUser();
  const { db } = await getFirebaseContext();
  try {
    await updateDoc(doc(db, 'users', String(customerId)), {
      is_active: Boolean(isActive),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${customerId}`);
  }
}

export async function updateAdminOrderStatus(orderId, status) {
  await requireAdminUser();
  const { db } = await getFirebaseContext();
  const orderRef = doc(db, 'orders', String(orderId));
  const [snap, paySnap] = await Promise.all([
    getDoc(orderRef),
    getDocs(query(collection(db, 'payments'), where('order_id', '==', String(orderId)), limit(5))),
  ]);
  if (!snap.exists()) throw new Error('Order not found.');
  const data = snap.data();

  const batch = writeBatch(db);
  const nextPayStatus =
    status === 'Cancelled'
      ? data.payment_status === 'PAID'
        ? 'REFUNDED'
        : 'CANCELLED'
      : status === 'Delivered' && (data.payment_method === 'COD' || data.payment_method === 'PAY_ON_DELIVERY')
      ? 'PAID'
      : data.payment_status;

  batch.update(orderRef, {
    status,
    payment_status: nextPayStatus,
    updatedAt: serverTimestamp(),
  });

  paySnap.docs.forEach((pd) => {
    batch.update(pd.ref, {
      payment_status: nextPayStatus === 'PAID' ? 'SUCCESS' : nextPayStatus,
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
    invalidateOrderCaches(snap.id, data.order_number);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function markCodOrderCollected(orderId) {
  await requireAdminUser();
  const { db } = await getFirebaseContext();
  const orderRef = doc(db, 'orders', String(orderId));
  const paySnap = await getDocs(query(collection(db, 'payments'), where('order_id', '==', String(orderId)), limit(5)));
  const batch = writeBatch(db);
  batch.update(orderRef, { payment_status: 'PAID', updatedAt: serverTimestamp() });
  paySnap.docs.forEach((pd) => {
    batch.update(pd.ref, {
      payment_status: 'SUCCESS',
      transaction_reference: `COD-${Date.now().toString().slice(-6)}`,
      updatedAt: serverTimestamp(),
    });
  });
  try {
    await batch.commit();
    invalidateOrderCaches(String(orderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}/collect-cod`);
  }
}

export async function getAdminCustomerDetail(uid) {
  await requireAdminUser();
  const [{ customers }, { orders }] = await Promise.all([getAdminCustomers(), getAdminOrders()]);
  const customer = customers.find((c) => String(c.id) === String(uid));
  if (!customer) throw new Error('Customer not found.');
  const customerOrders = orders.filter((o) => String(o.user_id) === String(uid));
  return { customer, orders: customerOrders };
}

export async function getAdminDashboardData() {
  await requireAdminUser();
  const [{ allProducts }, { orders }, { customers }, { payments }] = await Promise.all([
    loadCatalog({ includeInactive: true }),
    getAdminOrders(),
    getAdminCustomers(),
    getAdminPayments(),
  ]);

  const nonCancelled = orders.filter((o) => o.status !== 'Cancelled');
  const totalRevenue = nonCancelled.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
  const pendingOrders = orders.filter((o) => o.status === 'Pending' || o.status === 'Processing').length;
  const activeProducts = allProducts.filter((p) => p.is_active !== false);
  const lowStockProducts = activeProducts
    .filter((p) => p.stock_quantity <= 10)
    .sort((a, b) => a.stock_quantity - b.stock_quantity);

  const onlineCollected = payments
    .filter((p) => !['COD', 'PAY_ON_DELIVERY'].includes(p.method) && ['PAID', 'SUCCESS'].includes(String(p.status).toUpperCase()))
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const codPending = payments
    .filter((p) => ['COD', 'PAY_ON_DELIVERY'].includes(p.method) && ['COD_PENDING', 'UNPAID'].includes(String(p.status).toUpperCase()))
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const totalRefunded = payments
    .filter((p) => String(p.status).toUpperCase() === 'REFUNDED')
    .reduce((s, p) => s + Number(p.amount || 0), 0);

  const dayBuckets = new Map();
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    dayBuckets.set(d.toISOString().slice(0, 10), 0);
  }
  nonCancelled.forEach((o) => {
    const dayKey = String(o.created_at || '').slice(0, 10);
    if (dayBuckets.has(dayKey)) {
      dayBuckets.set(dayKey, dayBuckets.get(dayKey) + Number(o.total_amount || 0));
    }
  });
  const daily_sales = [...dayBuckets.entries()]
    .map(([day, revenue]) => ({ day, revenue }))
    .filter((d) => d.revenue > 0);

  return {
    stats: {
      total_revenue: totalRevenue,
      total_orders: orders.length,
      pending_orders: pendingOrders,
      total_customers: customers.length,
      total_products: activeProducts.length,
      low_stock_products: lowStockProducts.length,
      online_collected: onlineCollected,
      cod_pending: codPending,
      total_refunded: totalRefunded,
    },
    daily_sales,
    inventory_alerts: lowStockProducts.slice(0, 8),
    recent_orders: orders.slice(0, 8),
    popular_products: activeProducts
      .slice()
      .sort((a, b) => Number(b.featured) - Number(a.featured) || b.rating - a.rating)
      .slice(0, 6)
      .map((p) => ({ name: p.name, units_sold: Math.max(0, 50 - Math.min(45, p.stock_quantity)), stock_quantity: p.stock_quantity })),
    recent_customers: customers.slice(0, 6),
  };
}

export async function getAdminReportsData() {
  await requireAdminUser();
  const [{ allProducts, categories }, { orders }] = await Promise.all([
    loadCatalog({ includeInactive: true }),
    getAdminOrders(),
  ]);

  const nonCancelled = orders.filter((o) => o.status !== 'Cancelled');
  const totalSales = nonCancelled.reduce((s, o) => s + Number(o.total_amount || 0), 0);

  const dailyMap = new Map();
  const monthlyMap = new Map();
  nonCancelled.forEach((o) => {
    const iso = String(o.created_at || '');
    const day = iso.slice(0, 10);
    const mon = iso.slice(0, 7);
    if (day) dailyMap.set(day, (dailyMap.get(day) || 0) + Number(o.total_amount || 0));
    if (mon) {
      const m = monthlyMap.get(mon) || { month: mon, orders: 0, revenue: 0 };
      m.orders += 1;
      m.revenue += Number(o.total_amount || 0);
      monthlyMap.set(mon, m);
    }
  });

  const statusMap = new Map();
  orders.forEach((o) => {
    const cur = statusMap.get(o.status) || { status: o.status, count: 0, amount: 0 };
    cur.count += 1;
    cur.amount += Number(o.total_amount || 0);
    statusMap.set(o.status, cur);
  });

  const category_sales = categories.map((c) => {
    const prods = allProducts.filter((p) => Number(p.category_id) === Number(c.id));
    return {
      category_name: c.name,
      units_sold: prods.length,
      revenue: prods.reduce((s, p) => s + Number(p.effective_price || 0), 0),
    };
  });

  const best_sellers = allProducts
    .slice()
    .sort((a, b) => Number(b.featured) - Number(a.featured) || b.rating - a.rating)
    .slice(0, 8)
    .map((p) => ({
      product_name: p.name,
      sku: p.sku,
      category_name: p.category_name,
      units_sold: Math.max(0, 50 - Math.min(45, p.stock_quantity)),
      revenue: Math.max(0, 50 - Math.min(45, p.stock_quantity)) * p.effective_price,
    }));

  return {
    totals: {
      total_sales: totalSales,
      active_orders: nonCancelled.length,
      total_orders: orders.length,
      avg_order_value: nonCancelled.length ? Math.round(totalSales / nonCancelled.length) : 0,
    },
    daily_sales: [...dailyMap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-14)
      .map(([date, revenue]) => ({ date, revenue })),
    status_breakdown: [...statusMap.values()],
    monthly_sales: [...monthlyMap.values()].sort((a, b) => b.month.localeCompare(a.month)),
    category_sales,
    best_sellers,
  };
}

async function ensureSeededBeforeAdminWrite() {
  try {
    if (sessionStorage.getItem(CATALOG_SEEDED_KEY) === '1') return;
  } catch {
    // ignore
  }
  await ensureCatalogSeededInFirestore();
}

export async function adminSaveProduct(payload, existingId = null) {
  await requireAdminUser();
  await ensureSeededBeforeAdminWrite();
  const { db } = await getFirebaseContext();
  const { allProducts, categories } = await loadCatalog({ includeInactive: true });

  const idNum = existingId
    ? Number(existingId)
    : allProducts.reduce((max, p) => Math.max(max, Number(p.id || 0)), 42) + 1;

  const cat = categories.find((c) => Number(c.id) === Number(payload.category_id)) || categories[0];
  const slug =
    payload.slug ||
    `${String(payload.name || 'product').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${idNum}`;
  const imgUrl = normalizeImagePath(payload.image_url);
  const gallery = Array.isArray(payload.gallery_images) && payload.gallery_images.length > 0
    ? payload.gallery_images.map(normalizeImagePath)
    : [imgUrl];

  const desc = String(payload.description || payload.full_description || payload.short_description || '').trim();
  const ref = doc(db, 'products', String(idNum));
  let createdAtVal = serverTimestamp();
  if (existingId) {
    try {
      const exSnap = await getDoc(ref);
      if (exSnap.exists() && exSnap.data().createdAt) {
        createdAtVal = exSnap.data().createdAt;
      }
    } catch {
      // keep serverTimestamp
    }
  }

  const docData = {
    name: String(payload.name || '').trim().slice(0, 160),
    slug: slug.slice(0, 180),
    description: desc.length >= 5 ? desc.slice(0, 3000) : `${String(payload.name || 'Product').trim()} by ${String(payload.brand || 'Cartwell').trim()}`,
    price: Number(payload.price || 1),
    discount_price: payload.discount_price !== null && payload.discount_price !== '' && payload.discount_price !== undefined
      ? Number(payload.discount_price)
      : null,
    category_id: String(cat?.id || 1),
    category_name: cat?.name || 'Ethnic Wear',
    category_slug: cat?.slug || 'ethnic-wear',
    image_url: imgUrl,
    gallery_images: gallery.slice(0, 10),
    stock_quantity: Math.max(0, Math.round(Number(payload.stock_quantity ?? 0))),
    rating: Number(payload.rating ?? 4.7),
    brand: String(payload.brand || 'Cartwell').trim().slice(0, 100),
    sku: String(payload.sku || `CW-${String(idNum).padStart(4, '0')}`).trim().slice(0, 64),
    specifications: typeof payload.specifications === 'object' && payload.specifications !== null ? payload.specifications : {},
    is_featured: Boolean(payload.featured ?? payload.is_featured),
    is_trending: Boolean(payload.is_trending ?? payload.featured ?? payload.is_featured),
    is_bestseller: Boolean(payload.is_bestseller ?? true),
    is_active: payload.is_active === undefined ? true : Boolean(payload.is_active),
    createdAt: createdAtVal,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, docData);
    invalidateCatalogCache();
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `products/${idNum}`);
  }
  return { id: idNum, ...docData };
}

export async function adminDeleteProduct(productId) {
  await requireAdminUser();
  await ensureSeededBeforeAdminWrite();
  const { db } = await getFirebaseContext();
  try {
    await deleteDoc(doc(db, 'products', String(productId)));
    invalidateCatalogCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
  }
}

export async function adminUpdateProductStock(productId, stockQuantity) {
  await requireAdminUser();
  await ensureSeededBeforeAdminWrite();
  const { db } = await getFirebaseContext();
  try {
    await updateDoc(doc(db, 'products', String(productId)), {
      stock_quantity: Math.max(0, Math.round(Number(stockQuantity || 0))),
      updatedAt: serverTimestamp(),
    });
    invalidateCatalogCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function adminCreateCategory(payload) {
  await requireAdminUser();
  await ensureSeededBeforeAdminWrite();
  const { db } = await getFirebaseContext();
  const { categories } = await loadCatalog({ includeInactive: true });
  const idNum = categories.reduce((max, c) => Math.max(max, Number(c.id || 0)), 8) + 1;
  const slug =
    payload.slug ||
    String(payload.name || 'category').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  const data = {
    name: String(payload.name || '').trim().slice(0, 80),
    slug: slug.slice(0, 100),
    description: String(payload.description || '').trim().slice(0, 500),
    image_url: normalizeImagePath(payload.image_url || '/images/products/fallback-product.jpg'),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'categories', String(idNum)), data);
    invalidateCatalogCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `categories/${idNum}`);
  }
  return { id: idNum, ...data };
}

export async function adminUpdateCategory(categoryId, payload) {
  await requireAdminUser();
  await ensureSeededBeforeAdminWrite();
  const { db } = await getFirebaseContext();
  const name = String(payload.name || '').trim().slice(0, 80);
  const description = String(payload.description || '').trim().slice(0, 500);
  try {
    await updateDoc(doc(db, 'categories', String(categoryId)), {
      name,
      description,
      updatedAt: serverTimestamp(),
    });
    invalidateCatalogCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `categories/${categoryId}`);
  }
}

export async function adminDeleteCategory(categoryId) {
  await requireAdminUser();
  await ensureSeededBeforeAdminWrite();
  const { db } = await getFirebaseContext();
  const { allProducts } = await loadCatalog({ includeInactive: true });
  if (allProducts.some((p) => Number(p.category_id) === Number(categoryId))) {
    throw new Error('Cannot delete a category that still contains products.');
  }
  try {
    await deleteDoc(doc(db, 'categories', String(categoryId)));
    invalidateCatalogCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `categories/${categoryId}`);
  }
}
