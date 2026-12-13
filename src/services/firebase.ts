import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { sanitizeFirestoreDatabaseId } from '../utils/pdfChunkUtils';

const env = (typeof import.meta !== 'undefined' ? (import.meta as any).env : {}) || {};
const hasCustomFirebaseEnv = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID);

export const ACTIVE_FIREBASE_CONFIG = hasCustomFirebaseEnv
  ? {
      apiKey: String(env.VITE_FIREBASE_API_KEY).trim(),
      authDomain: String(env.VITE_FIREBASE_AUTH_DOMAIN || `${env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`).trim(),
      projectId: String(env.VITE_FIREBASE_PROJECT_ID).trim(),
      storageBucket: String(env.VITE_FIREBASE_STORAGE_BUCKET || `${env.VITE_FIREBASE_PROJECT_ID}.firebasestorage.app`).trim(),
      messagingSenderId: String(env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
      appId: String(env.VITE_FIREBASE_APP_ID || '').trim(),
      firestoreDatabaseId: sanitizeFirestoreDatabaseId(env.VITE_FIREBASE_DATABASE_ID),
    }
  : {
      ...firebaseConfig,
      firestoreDatabaseId: sanitizeFirestoreDatabaseId((firebaseConfig as any).firestoreDatabaseId),
    };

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
