import { Suspense, lazy, useEffect } from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom';

import Login from './pages/login';
import ForgotPassword from './pages/forgot-password';
import ResetPassword from './pages/reset-password';
import ProtectedRoute from './components/ProtectedRoute';
import {
  applyAppearancePreferences,
  loadCachedPreferences,
} from './services/settingsService';

const Dashboard = lazy(() => import('./pages/dashboard'));
const FinancialCalendar = lazy(() => import('./pages/calendar'));
const Spendly = lazy(() => import('./pages/spendly'));
const Lendly = lazy(() => import('./pages/lendly'));
const Inflow = lazy(() => import('./pages/inflow'));
const Saveora = lazy(() => import('./pages/saveora'));
const Custody = lazy(() => import('./pages/custody'));
const AccountConvert = lazy(() => import('./pages/convert'));
const FinSight = lazy(() => import('./pages/finsight'));
const Reports = lazy(() => import('./pages/reports'));
const Settings = lazy(() => import('./pages/settings'));

function RouteLoader() {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#F4F7FB',
        color: '#101827',
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '14px',
        fontWeight: 600,
      }}
    >
      Loading MONETRA...
    </div>
  );
}

function App() {
  useEffect(() => {
    applyAppearancePreferences(loadCachedPreferences());
  }, []);

  return (
    <BrowserRouter>
      <Suspense fallback={<RouteLoader />}>
        <Routes>
          {/* Login */}
          <Route path="/" element={<Login />} />
          <Route path="/login" element={<Login />} />

          {/* Password Recovery */}
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />

          {/* Protected Application Modules */}
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/calendar"
            element={
              <ProtectedRoute>
                <FinancialCalendar />
              </ProtectedRoute>
            }
          />
          <Route
            path="/spendly"
            element={
              <ProtectedRoute>
                <Spendly />
              </ProtectedRoute>
            }
          />
          <Route
            path="/spendly/scanpay"
            element={
              <ProtectedRoute>
                <Spendly initialTab="scanpay" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/lendly"
            element={
              <ProtectedRoute>
                <Lendly />
              </ProtectedRoute>
            }
          />
          <Route
            path="/inflow"
            element={
              <ProtectedRoute>
                <Inflow />
              </ProtectedRoute>
            }
          />
          <Route
            path="/saveora"
            element={
              <ProtectedRoute>
                <Saveora />
              </ProtectedRoute>
            }
          />
          <Route
            path="/custody"
            element={
              <ProtectedRoute>
                <Custody />
              </ProtectedRoute>
            }
          />
          <Route
            path="/convert"
            element={
              <ProtectedRoute>
                <AccountConvert />
              </ProtectedRoute>
            }
          />
          <Route
            path="/finsight"
            element={
              <ProtectedRoute>
                <FinSight />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <ProtectedRoute>
                <Reports />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <Settings />
              </ProtectedRoute>
            }
          />

          {/* Invalid URL */}
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
