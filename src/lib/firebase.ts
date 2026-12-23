import { getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import defaultFirebaseConfig from '../../firebase-applet-config.json';
import defaultFirebaseJson from '../../firebase.json';

interface AppletFirebaseConfig extends FirebaseOptions {
  firestoreDatabaseId?: string;
  oAuthClientId?: string;
}

const resolvedFirestoreDatabaseId = String(
  (defaultFirebaseJson as { firestore?: { database?: string } })?.firestore?.database || ''
).trim();

export interface FirebaseConfigStatus {
  valid: boolean;
  missingFields: string[];
  projectId: string;
  databaseId: string;
  appId: string;
}

function resolveFirebaseConfig(): AppletFirebaseConfig {
  const envOverride = import.meta.env.VITE_FIREBASE_CONFIG;
  if (typeof envOverride === 'string' && envOverride.trim().startsWith('{')) {
    try {
      return JSON.parse(envOverride) as AppletFirebaseConfig;
    } catch (err) {
      console.error('Invalid VITE_FIREBASE_CONFIG JSON, falling back to firebase-applet-config.json:', err);
    }
  }
  return defaultFirebaseConfig as AppletFirebaseConfig;
}

export const firebaseConfig = resolveFirebaseConfig();

export const firebaseDatabaseId = String(
  firebaseConfig.firestoreDatabaseId || resolvedFirestoreDatabaseId || '(default)'
).trim();

export const firebaseConfigStatus: FirebaseConfigStatus = (() => {
  const missingFields: string[] = [];
  if (!String(firebaseConfig.apiKey || '').trim()) missingFields.push('apiKey');
  if (!String(firebaseConfig.authDomain || '').trim()) missingFields.push('authDomain');
  if (!String(firebaseConfig.projectId || '').trim()) missingFields.push('projectId');
  if (!String(firebaseConfig.appId || '').trim()) missingFields.push('appId');
  return {
    valid: missingFields.length === 0,
    missingFields,
    projectId: String(firebaseConfig.projectId || ''),
    databaseId: firebaseDatabaseId,
    appId: String(firebaseConfig.appId || ''),
  };
})();

if (!firebaseConfigStatus.valid) {
  console.error(
    '[Firebase] Missing required configuration fields:',
    firebaseConfigStatus.missingFields.join(', ')
  );
}

export const googleWebClientId = String(
  firebaseConfig.oAuthClientId ||
    import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID ||
    '154679475947-si6k7trgrl30oqpfp2bq04pn2pso2dsf.apps.googleusercontent.com'
).trim();
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createPersistentAuth(): Auth {
  try {
    return initializeAuth(app, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}

function createPersistentFirestore(): Firestore {
  const dbId =
    firebaseDatabaseId && firebaseDatabaseId !== '(default)'
      ? firebaseDatabaseId
      : undefined;
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
        experimentalAutoDetectLongPolling: true,
      },
      dbId
    );
  } catch {
    return dbId ? getFirestore(app, dbId) : getFirestore(app);
  }
}

export const auth = createPersistentAuth();
export const db = createPersistentFirestore();
export const storage = getStorage(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface FirestoreHealthSnapshot {
  ok: boolean;
  projectId: string;
  databaseId: string;
  latencyMs: number | null;
  error: string | null;
  checkedAt: number | null;
}

let lastFirestoreHealth: FirestoreHealthSnapshot = {
  ok: false,
  projectId: String(firebaseConfig.projectId || ''),
  databaseId: firebaseDatabaseId,
  latencyMs: null,
  error: null,
  checkedAt: null,
};

export function getFirestoreHealthSnapshot(): FirestoreHealthSnapshot {
  return lastFirestoreHealth;
}

// Validate live Firestore server connection on application boot and on-demand diagnostics
export async function verifyFirestoreConnection(): Promise<FirestoreHealthSnapshot> {
  const startedAt = Date.now();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    lastFirestoreHealth = {
      ok: true,
      projectId: String(firebaseConfig.projectId || ''),
      databaseId: firebaseDatabaseId,
      latencyMs: Math.max(1, Date.now() - startedAt),
      error: null,
      checkedAt: Date.now(),
    };
    return lastFirestoreHealth;
  } catch (error) {
    const errText = error instanceof Error ? error.message : String(error);
    const isOffline = errText.toLowerCase().includes('the client is offline');
    if (isOffline) {
      console.error('Please check your Firebase configuration.');
    }
    lastFirestoreHealth = {
      ok: false,
      projectId: String(firebaseConfig.projectId || ''),
      databaseId: firebaseDatabaseId,
      latencyMs: Math.max(1, Date.now() - startedAt),
      error: isOffline ? 'Firestore client is offline or unreachable.' : errText,
      checkedAt: Date.now(),
    };
    return lastFirestoreHealth;
  }
}

void verifyFirestoreConnection();

