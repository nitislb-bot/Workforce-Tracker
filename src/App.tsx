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
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

