import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const env = (typeof import.meta !== 'undefined' ? (import.meta as any).env : {}) || {};
const hasCustomFirebaseEnv = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID);

export const ACTIVE_FIREBASE_CONFIG = hasCustomFirebaseEnv
  ? {
      apiKey: String(env.VITE_FIREBASE_API_KEY),
      authDomain: String(env.VITE_FIREBASE_AUTH_DOMAIN || `${env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`),
      projectId: String(env.VITE_FIREBASE_PROJECT_ID),
      storageBucket: String(env.VITE_FIREBASE_STORAGE_BUCKET || `${env.VITE_FIREBASE_PROJECT_ID}.firebasestorage.app`),
      messagingSenderId: String(env.VITE_FIREBASE_MESSAGING_SENDER_ID || ''),
      appId: String(env.VITE_FIREBASE_APP_ID || ''),
      firestoreDatabaseId: String(env.VITE_FIREBASE_DATABASE_ID || '(default)'),
    }
  : firebaseConfig;

export const PRIMARY_ADMIN_EMAIL = 'nguyenthetai0309@gmail.com';
export const PRIMARY_RENDER_DOMAIN = 'thptqg-vact-2027-academy.onrender.com';

const app = initializeApp(ACTIVE_FIREBASE_CONFIG);
export const db =
  ACTIVE_FIREBASE_CONFIG.firestoreDatabaseId && ACTIVE_FIREBASE_CONFIG.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, ACTIVE_FIREBASE_CONFIG.firestoreDatabaseId)
    : getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
  login_hint: PRIMARY_ADMIN_EMAIL,
});

export const ADMIN_EMAILS = [PRIMARY_ADMIN_EMAIL];

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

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

let connectionTested = false;
export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
