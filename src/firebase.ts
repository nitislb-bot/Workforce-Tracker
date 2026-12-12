import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, initializeFirestore, doc, getDocFromServer, setLogLevel } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// Suppress Firestore non-critical verbose logs/warnings for network retries
setLogLevel('silent');

export { firebaseConfig };
const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(app, { experimentalForceLongPolling: true }, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === 'object' && error !== null) {
    const e = error as Record<string, any>;
    if (typeof e.message === 'string' && e.message) return e.message;
    if (typeof e.code === 'number' || typeof e.code === 'string') return `Error code: ${e.code}`;
    if (typeof e.type === 'string') return `Event: ${e.type}`;
  }
  return String(error ?? 'Unknown error');
}

export function isFirestoreQuotaError(error: unknown): boolean {
  const msg = formatErrorMessage(error).toLowerCase();
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as any).code).toLowerCase() : '';
  return (
    code.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily read units')
  );
}

export function saveLocalCache<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors (e.g. large photo payloads)
  }
}

export function loadLocalCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

// Validate connection to Firestore as per guidelines
async function testConnection() {
  try {
    await getDocFromServer(doc(db, '_connection_test_', 'check'));
    console.log("Firestore connection verified.");
  } catch (error) {
    const errorMsg = formatErrorMessage(error);
    if (isFirestoreQuotaError(error)) {
      console.warn("Firestore daily free-tier read quota reached; running with cached data fallback.");
    } else if (errorMsg.includes('the client is offline') || errorMsg.includes('unavailable') || errorMsg.includes('Could not reach Cloud Firestore')) {
      console.error("Firestore is offline or unavailable. The client will operate in offline mode or retry in the background. Please check your internet connection and Firebase configuration.");
    } else if (errorMsg.includes('permission-denied') || errorMsg.includes('insufficient permissions')) {
      console.log("Firestore connection verified (received expected permission denial).");
    } else {
      console.error("Firestore connection initial check failed:", errorMsg);
    }
  }
}
testConnection();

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
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    tenantId?: string | null;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  // Ignore errors that happen during logout when auth.currentUser becomes null
  if (!auth.currentUser) {
    console.warn('Firestore Error ignored because user is not authenticated:', error);
    return;
  }

  // Do not crash the UI if Firestore daily free-tier quota is temporarily exceeded
  if (isFirestoreQuotaError(error)) {
    console.warn(`Firestore quota limit reached during ${operationType} on ${path || 'database'}. Using cached data.`);
    return;
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser.uid,
      email: auth.currentUser.email,
      emailVerified: auth.currentUser.emailVerified,
      isAnonymous: auth.currentUser.isAnonymous,
      tenantId: auth.currentUser.tenantId,
      providerInfo: auth.currentUser.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
