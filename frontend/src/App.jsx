import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './pages/Home';
import Auth from './pages/Auth';

const Planning = lazy(() => import('./pages/Planning'));
const ResumePage = lazy(() => import('./pages/Resume'));
const ResumeDiagnose = lazy(() => import('./pages/ResumeDiagnose'));
const Workbench = lazy(() => import('./pages/Workbench'));
const Dashboard = lazy(() => import('./pages/Dashboard'));

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<main className="page"><div className="empty">正在载入工作台…</div></main>}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Auth mode="login" />} />
            <Route path="/register" element={<Auth mode="register" />} />
            <Route path="/planning" element={<Planning />} />
            <Route path="/resume" element={<ResumePage />} />
            <Route path="/resume/diagnose" element={<ResumeDiagnose />} />
            <Route path="/workbench" element={<Workbench />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
