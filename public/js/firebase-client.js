import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  applyActionCode,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

export const BOOTSTRAP_ADMIN_EMAIL = 'dripperphant@gmail.com';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

let initPromise = null;
let firebaseCtx = null;

export function handleFirestoreError(error, operationType, path) {
  const auth = firebaseCtx?.auth || null;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  const serialized = JSON.stringify(errInfo);
  console.error('Firestore Error: ', serialized);
  throw new Error(serialized);
}

async function testConnection(db) {
  try {
    if (sessionStorage.getItem('cartwell_fb_conn_ok') === '1') return;
    await getDocFromServer(doc(db, 'test', 'connection'));
    try {
      sessionStorage.setItem('cartwell_fb_conn_ok', '1');
    } catch {
      // ignore storage quota
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

async function loadFirebaseConfig() {
  try {
    const cached = sessionStorage.getItem('cartwell_fb_cfg_v1');
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.projectId && parsed.apiKey) return parsed;
    }
  } catch {
    // ignore storage errors
  }

  const res = await fetch('/firebase-applet-config.json');
  if (!res.ok) {
    throw new Error('Unable to load Firebase configuration.');
  }
  const config = await res.json();
  try {
    sessionStorage.setItem('cartwell_fb_cfg_v1', JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
  return config;
}

function createFirestoreClient(app, databaseId) {
  const settings = {
    experimentalAutoDetectLongPolling: true,
    ignoreUndefinedProperties: true,
  };
  try {
    return databaseId
      ? initializeFirestore(app, settings, databaseId)
      : initializeFirestore(app, settings);
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

export async function getFirebaseContext() {
  if (firebaseCtx) return firebaseCtx;
  if (!initPromise) {
    initPromise = (async () => {
      const config = await loadFirebaseConfig();
      const app = initializeApp(config);
      const auth = getAuth(app);
      const db = createFirestoreClient(app, config.firestoreDatabaseId);
      const googleProvider = new GoogleAuthProvider();
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      firebaseCtx = { app, auth, db, googleProvider, config };
      void testConnection(db);
      return firebaseCtx;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export {
  addDoc,
  applyActionCode,
  collection,
  createUserWithEmailAndPassword,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onAuthStateChanged,
  orderBy,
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
};
