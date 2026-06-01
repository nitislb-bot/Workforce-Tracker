import React, { useState, useEffect } from 'react';
import { useAuth, UserRole } from './AuthContext';
import { useToast } from './ToastContext';
import { LogIn, UserPlus, Users, Clock, CheckCircle, LogOut, Map, Eye, EyeOff } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from './firebase';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { format } from 'date-fns';

interface WorkSession {
  id: string;
  userId: string;
  userName?: string;
  date: string;
  startTime: string;
  endTime?: string;
  status: 'active' | 'completed';
}

export default function Login() {
  const { user, appUser, login, loginWithEmail, signupWithEmail, logout } = useAuth();
  const { showToast } = useToast();
  const [sessions, setSessions] = useState<WorkSession[]>([]);
  
  const [isEmailLogin, setIsEmailLogin] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [isOperationNotAllowed, setIsOperationNotAllowed] = useState(false);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAuthenticating) return;
    setAuthError('');
    setIsOperationNotAllowed(false);
    const trimmedEmail = email.trim();
    
    if (password.length < 6) {
      setAuthError('Password must be at least 6 characters long.');
      return;
    }

    setIsAuthenticating(true);
    try {
      if (isSignUp) {
        if (trimmedEmail.toLowerCase() !== 'nitislb@slb.com') {
          setAuthError('Only the authorized administrator can create an account here.');
          setIsAuthenticating(false);
          return;
        }
        await signupWithEmail(trimmedEmail, password);
      } else {
        await loginWithEmail(trimmedEmail, password);
      }
    } catch (err: any) {
      console.error("Auth error code:", err.code);
      let msg = err.message || 'Authentication failed. Please try again.';
      if (err.code === 'auth/operation-not-allowed') {
        setIsOperationNotAllowed(true);
      } else if (err.code === 'auth/invalid-credential') {
        msg = 'Invalid credentials. If you haven\'t created your account yet, please use the "Admin Setup" button below.';
      } else if (err.code === 'auth/email-already-in-use') {
        msg = 'This email is already registered. Please sign in instead.';
      } else if (err.code === 'auth/user-disabled') {
        msg = 'This account has been disabled.';
      } else if (err.code === 'auth/too-many-requests') {
        msg = 'Too many failed attempts. Please try again later.';
      }
      setAuthError(msg);
      showToast(msg, 'error');
    } finally {
      setIsAuthenticating(false);
    }
  };

  useEffect(() => {
    if (user) return; // Only fetch if not logged in

    const today = format(new Date(), 'yyyy-MM-dd');
    const q = query(
      collection(db, 'workSessions'),
      where('date', '==', today)
    );

    const unsub = onSnapshot(q, (snapshot) => {
      const fetchedSessions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as WorkSession));
      // Sort by start time descending
      fetchedSessions.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
      setSessions(fetchedSessions);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'workSessions');
    });

    return () => unsub();
  }, [user]);

  if (!user) {
    const activeWorkers = sessions.filter(s => s.status === 'active');
    const completedWorkers = sessions.filter(s => s.status === 'completed');

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        {/* Login Card */}
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl overflow-hidden flex flex-col">
          <div className="p-8 border-b border-slate-100 bg-indigo-600 text-white text-center">
            <div className="flex items-center justify-center gap-3 mb-2">
              <Map className="w-10 h-10" />
              <h1 className="text-3xl font-black tracking-tight uppercase">Workforce Tracker</h1>
            </div>
            <p className="text-indigo-100 text-sm font-medium">
              {isSignUp ? 'Admin Setup Mode' : 'Third party workforce tracking & safety monitoring'}
            </p>
          </div>
          
          <div className="p-8">
            {!isEmailLogin ? (
              <div className="space-y-4">
                <button
                  onClick={login}
                  className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white py-3 px-4 rounded-xl font-bold transition-all shadow-md active:scale-95"
                >
                  <LogIn className="w-5 h-5" />
                  Sign in with Google
                </button>
                <button
                  onClick={() => setIsEmailLogin(true)}
                  className="w-full flex items-center justify-center gap-2 bg-white border-2 border-slate-200 hover:bg-slate-50 text-slate-700 py-3 px-4 rounded-xl font-bold transition-all active:scale-95"
                >
                  Sign in with Email
                </button>
                <p className="mt-6 text-center text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  Secure Access Required
                </p>
              </div>
            ) : (
              <form onSubmit={handleEmailAuth} className="space-y-4 text-left">
                {isOperationNotAllowed && (
                  <div className="p-4 bg-amber-50 text-amber-800 rounded-xl border border-amber-200 text-xs shadow-sm">
                    <p className="font-bold mb-2 text-amber-900 uppercase">Action Required: Enable Email Login</p>
                    <p className="mb-3">Firebase email login is disabled by default. Please enable it in your console.</p>
                  </div>
                )}
                {authError && (
                  <div className="p-3 bg-red-50 text-red-600 rounded-lg text-sm border border-red-100 font-medium">
                    {authError}
                  </div>
                )}
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setAuthError('');
                    }}
                    className="w-full border-2 border-slate-100 rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                    placeholder="you@example.com"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setAuthError('');
                      }}
                      className="w-full border-2 border-slate-100 rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all pr-12"
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={isAuthenticating}
                  className={`w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white py-3 px-4 rounded-xl font-bold transition-all shadow-md active:scale-95 mt-2 ${isAuthenticating ? 'opacity-70 cursor-not-allowed' : ''}`}
                >
                  {isAuthenticating ? (
                    <div className="flex items-center gap-2">
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Processing...
                    </div>
                  ) : (
                    isSignUp ? 'Create Admin Account' : 'Sign In'
                  )}
                </button>
                
                <div className="flex flex-col items-center gap-4 mt-6 pt-6 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSignUp(!isSignUp);
                      setAuthError('');
                    }}
                    className="text-indigo-600 hover:text-indigo-700 font-bold uppercase tracking-wider text-xs flex items-center gap-2"
                  >
                    {isSignUp ? (
                      <>
                        <LogIn className="w-4 h-4" /> Already have an account? Sign In
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-4 h-4" /> Admin Setup
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEmailLogin(false)}
                    className="text-slate-400 hover:text-slate-600 font-bold uppercase tracking-wider text-[10px]"
                  >
                    Back to Google Sign In
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  return null;
}
