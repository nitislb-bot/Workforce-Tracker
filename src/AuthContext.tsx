import React, { createContext, useContext, useEffect, useState } from 'react';
import { auth, db, handleFirestoreError, OperationType, isFirestoreQuotaError, formatErrorMessage, saveLocalCache, loadLocalCache } from './firebase';
import { useToast } from './ToastContext';
import { 
  onAuthStateChanged, 
  User as FirebaseUser, 
  signInWithPopup, 
  GoogleAuthProvider, 
  signOut,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword
} from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';

export type UserRole = 'worker' | 'supervisor' | 'admin' | 'third-party' | 'hse-officer' | 'supplier-admin';
export type UserStatus = 'offline' | 'working' | 'break' | 'emergency';

export interface AppUser {
  uid: string;
  name: string;
  email: string;
  position?: string;
  company?: string;
  role: UserRole;
  status: UserStatus;
  location?: { lat: number; lng: number; heading?: number | null };
  steps?: number;
  lastHeartbeat?: string;
  createdAt: string;
  canViewCertificates?: boolean;
}

interface AuthContextType {
  user: FirebaseUser | null;
  appUser: AppUser | null;
  loading: boolean;
  login: () => Promise<void>;
  loginWithEmail: (email: string, pass: string) => Promise<void>;
  signupWithEmail: (email: string, pass: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function buildFallbackUser(firebaseUser: FirebaseUser): AppUser {
  const isAdminEmail =
    firebaseUser.email?.toLowerCase() === 'nitislb@slb.com' ||
    firebaseUser.email?.toLowerCase() === 'nitislb@gmail.com';
  return {
    uid: firebaseUser.uid,
    name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
    email: firebaseUser.email || '',
    role: isAdminEmail ? 'admin' : 'worker',
    status: 'offline',
    createdAt: new Date().toISOString(),
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const { showToast } = useToast();

  useEffect(() => {
    let unsubDoc: (() => void) | undefined;
    let quotaNotified = false;

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      
      if (unsubDoc) {
        unsubDoc();
        unsubDoc = undefined;
      }

      if (firebaseUser) {
        const cacheKey = `sdx_user_profile_${firebaseUser.uid}`;
        const cachedUser = loadLocalCache<AppUser>(cacheKey);
        if (cachedUser) {
          setAppUser(cachedUser);
        }

        const userRef = doc(db, 'users', firebaseUser.uid);
        const isAdminEmail = firebaseUser.email?.toLowerCase() === 'nitislb@slb.com' || firebaseUser.email?.toLowerCase() === 'nitislb@gmail.com';
        
        // Auto-register or update admin role
        try {
          const docSnap = await getDoc(userRef);
          const isTargetWorker = false;
          
          if (!docSnap.exists()) {
            const newUser: AppUser = {
              uid: firebaseUser.uid,
              name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Unknown User',
              email: firebaseUser.email || '',
              role: isAdminEmail ? 'admin' : (isTargetWorker ? 'supplier-admin' : 'worker'),
              status: 'offline',
              createdAt: new Date().toISOString(),
            };
            await setDoc(userRef, newUser);
            saveLocalCache(cacheKey, newUser);
          } else {
            const existingData = docSnap.data() as AppUser;
            saveLocalCache(cacheKey, existingData);
            if (isAdminEmail && existingData.role !== 'admin') {
              await setDoc(userRef, { ...existingData, role: 'admin' }, { merge: true });
            } else if (isTargetWorker && existingData.role !== 'supplier-admin') {
              await setDoc(userRef, { ...existingData, role: 'supplier-admin' }, { merge: true });
            }
          }
        } catch (error: any) {
          if (isFirestoreQuotaError(error)) {
            const fallback = cachedUser || buildFallbackUser(firebaseUser);
            setAppUser(fallback);
            setLoading(false);
            if (!quotaNotified) {
              quotaNotified = true;
              showToast('Firestore daily free read quota reached — opened with cached profile.', 'info');
            }
          } else {
            console.error("Error checking/updating user document:", formatErrorMessage(error));
            if (error?.message?.includes('offline')) {
              showToast('Connection issue: Operating in offline mode', 'info');
            }
          }
        }

        unsubDoc = onSnapshot(userRef, (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data() as AppUser;
            saveLocalCache(cacheKey, data);
            setAppUser(data);
          } else {
            setAppUser(cachedUser || buildFallbackUser(firebaseUser));
          }
          setLoading(false);
        }, (error) => {
          if (isFirestoreQuotaError(error)) {
            const fallback = loadLocalCache<AppUser>(cacheKey) || buildFallbackUser(firebaseUser);
            setAppUser(fallback);
            setLoading(false);
            if (!quotaNotified) {
              quotaNotified = true;
              showToast('Firestore daily free read quota reached — opened with cached profile.', 'info');
            }
            return;
          }
          // Only throw if we are still authenticated (ignore errors caused by signing out)
          if (auth.currentUser) {
            handleFirestoreError(error, OperationType.GET, `users/${firebaseUser.uid}`);
          }
          setLoading(false);
        });
      } else {
        setAppUser(null);
        setLoading(false);
      }
    });

    return () => {
      unsubscribe();
      if (unsubDoc) unsubDoc();
    };
  }, []);

  const login = async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await signInWithPopup(auth, provider);
      showToast('Successfully signed in with Google', 'success');
    } catch (error: any) {
      console.error("Error signing in with Google:", formatErrorMessage(error));
      if (error.code !== 'auth/cancelled-popup-request' && error.code !== 'auth/popup-closed-by-user') {
        showToast(error.message || 'Failed to sign in with Google', 'error');
      }
      throw error;
    }
  };

  const loginWithEmail = async (email: string, pass: string) => {
    try {
      await signInWithEmailAndPassword(auth, email, pass);
      showToast('Successfully signed in', 'success');
    } catch (error: any) {
      console.error("Error signing in with email:", formatErrorMessage(error));
      showToast(error.message || 'Failed to sign in', 'error');
      throw error;
    }
  };

  const signupWithEmail = async (email: string, pass: string) => {
    try {
      await createUserWithEmailAndPassword(auth, email, pass);
      showToast('Account created successfully', 'success');
    } catch (error: any) {
      console.error("Error signing up with email:", formatErrorMessage(error));
      showToast(error.message || 'Failed to create account', 'error');
      throw error;
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
      showToast('Successfully signed out', 'info');
    } catch (error: any) {
      console.error("Error signing out:", formatErrorMessage(error));
      showToast('Failed to sign out', 'error');
    }
  };

  return (
    <AuthContext.Provider value={{ user, appUser, loading, login, loginWithEmail, signupWithEmail, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
