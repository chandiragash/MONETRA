import { Suspense, lazy, useEffect, type ReactNode } from 'react';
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
import { dismissInitialPreloader, isInitialPreloaderVisible } from './utils/preloader';

const Dashboard = lazy(() => import('./pages/dashboard'));
const FinancialCalendar = lazy(() => import('./pages/calendar'));
const Spendly = lazy(() => import('./pages/spendly'));
const Lendly = lazy(() => import('./pages/lendly'));
const Inflow = lazy(() => import('./pages/inflow'));
const Saveora = lazy(() => import('./pages/saveora'));
const AccountConvert = lazy(() => import('./pages/convert'));
const Reports = lazy(() => import('./pages/reports'));
const Settings = lazy(() => import('./pages/settings'));

function RouteLoader() {
  if (isInitialPreloaderVisible()) {
    return <div style={{ minHeight: '100vh', background: '#080D1B' }} />;
  }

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

function ReadySignal({ children }: { children: ReactNode }) {
  useEffect(() => {
    dismissInitialPreloader();
  }, []);
  return <>{children}</>;
}

function ProtectedModule({ children }: { children: ReactNode }) {
  return (
    <ProtectedRoute>
      <Suspense fallback={<RouteLoader />}>
        <ReadySignal>{children}</ReadySignal>
      </Suspense>
    </ProtectedRoute>
  );
}

function App() {
  useEffect(() => {
    applyAppearancePreferences(loadCachedPreferences());
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        {/* Login */}
        <Route path="/" element={<ReadySignal><Login /></ReadySignal>} />
        <Route path="/login" element={<ReadySignal><Login /></ReadySignal>} />

        {/* Password Recovery */}
        <Route path="/forgot-password" element={<ReadySignal><ForgotPassword /></ReadySignal>} />
        <Route path="/reset-password" element={<ReadySignal><ResetPassword /></ReadySignal>} />

        {/* Protected Application Modules */}
        <Route path="/dashboard" element={<ProtectedModule><Dashboard /></ProtectedModule>} />
        <Route path="/calendar" element={<ProtectedModule><FinancialCalendar /></ProtectedModule>} />
        <Route path="/spendly" element={<ProtectedModule><Spendly /></ProtectedModule>} />
        <Route path="/lendly" element={<ProtectedModule><Lendly /></ProtectedModule>} />
        <Route path="/inflow" element={<ProtectedModule><Inflow /></ProtectedModule>} />
        <Route path="/saveora" element={<ProtectedModule><Saveora /></ProtectedModule>} />
        <Route path="/convert" element={<ProtectedModule><AccountConvert /></ProtectedModule>} />
        <Route path="/reports" element={<ProtectedModule><Reports /></ProtectedModule>} />
        <Route path="/settings" element={<ProtectedModule><Settings /></ProtectedModule>} />

        {/* Invalid URL */}
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
