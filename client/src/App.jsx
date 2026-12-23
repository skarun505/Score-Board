import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

const TVPage = lazy(() => import('./pages/TVPage.jsx'));
const TLPage = lazy(() => import('./pages/TLPage.jsx'));
const CounselorPage = lazy(() => import('./pages/CounselorPage.jsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));
const FinancePage = lazy(() => import('./pages/FinancePage.jsx'));

function RouteLoader() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', opacity: 0.75, fontWeight: 600 }}>
      Loading…
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<RouteLoader />}>
      <Routes>
        <Route path="/tv" element={<TVPage />} />
        <Route path="/tl" element={<TLPage />} />
        <Route path="/counselor" element={<CounselorPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/finance" element={<FinancePage />} />
        <Route path="*" element={<Navigate to="/tl" replace />} />
      </Routes>
    </Suspense>
  );
}
