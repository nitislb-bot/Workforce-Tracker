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

// Validate connection to Firestore as per guidelines
async function testConnection() {
  try {
    // Attempting to get a document from the server to verify connectivity
    // Using a path that might not exist but if we get "permission denied" or "not found", we are online
    await getDocFromServer(doc(db, '_connection_test_', 'check'));
    console.log("Firestore connection verified.");
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    if (errorMsg.includes('the client is offline') || errorMsg.includes('unavailable') || errorMsg.includes('Could not reach Cloud Firestore')) {
      console.error("Firestore is offline or unavailable. The client will operate in offline mode or retry in the background. Please check your internet connection and Firebase configuration.");
    } else if (errorMsg.includes('permission-denied') || errorMsg.includes('insufficient permissions')) {
      // Permission denied still means we reached the server!
      console.log("Firestore connection verified (received expected permission denial).");
    } else {
      console.error("Firestore connection initial check failed:", error);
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
