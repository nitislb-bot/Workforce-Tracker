/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext';
import Login from './Login';
import WorkerDashboard from './WorkerDashboard';
import SupervisorDashboard from './SupervisorDashboard';

import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './ToastContext';
import LanguageSwitcher from './components/LanguageSwitcher';
import MobilePreviewPopup from './components/MobilePreviewPopup';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, appUser, loading } = useAuth();

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500">Loading...</div>;
  }

  if (!user || !appUser) {
    return <Navigate to="/login" />;
  }

  // Use URL-based routing to allow toggle if user has right permissions
  const path = window.location.pathname;
  
  if (path === '/worker') {
    return <WorkerDashboard />;
  }
  
  if (path === '/supervisor') {
    if (appUser.role === 'supervisor' || appUser.role === 'admin' || appUser.role === 'hse-officer' || appUser.role === 'supplier-admin') {
      return <SupervisorDashboard />;
    } else {
      return <Navigate to="/worker" />;
    }
  }

  // Default routes
  if (appUser.role === 'supervisor' || appUser.role === 'admin' || appUser.role === 'hse-officer' || appUser.role === 'supplier-admin') {
    return <SupervisorDashboard />;
  }

  return <WorkerDashboard />;
}

function AppContent() {
  const { user, appUser, loading } = useAuth();

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500">Loading...</div>;
  }

  return (
    <Router>
      <LanguageSwitcher />
      <MobilePreviewPopup />
      <Routes>
        <Route path="/login" element={user && appUser ? <Navigate to="/" /> : <Login />} />
        <Route path="/worker" element={<ProtectedRoute><WorkerDashboard /></ProtectedRoute>} />
        <Route path="/supervisor" element={<ProtectedRoute><SupervisorDashboard /></ProtectedRoute>} />
        <Route path="/" element={<ProtectedRoute><div /></ProtectedRoute>} />
      </Routes>
    </Router>
  );
}

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = React.useState(false);

  React.useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  return (
    <ErrorBoundary>
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm flex items-center justify-center gap-3">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
          <button
            type="button"
            onClick={() => setMapsQuotaExceeded(false)}
            className="text-amber-800 hover:text-amber-950 font-semibold text-xs underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      <ToastProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

