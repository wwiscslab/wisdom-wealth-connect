import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import { ProtectedRoute, PublicOnlyRoute, RoleGate } from './components/RouteGuards.jsx';

const LoginPage = lazy(() => import('./pages/Login.jsx'));
const DashboardPage = lazy(() => import('./pages/Dashboard.jsx'));
const StudentsPage = lazy(() => import('./pages/Students.jsx'));
const HomeworkPage = lazy(() => import('./pages/Homework.jsx'));
const ObservationsPage = lazy(() => import('./pages/Observations.jsx'));
const MarksPage = lazy(() => import('./pages/Marks.jsx'));
const AttendancePage = lazy(() => import('./pages/Attendance.jsx'));
const TransportPage = lazy(() => import('./pages/Transport.jsx'));
const AnalyticsPage = lazy(() => import('./pages/Analytics.jsx'));
const ReportsPage = lazy(() => import('./pages/Reports.jsx'));
const AdminPage = lazy(() => import('./pages/Admin.jsx'));
const ProfilePage = lazy(() => import('./pages/Profile.jsx'));
const NotFoundPage = lazy(() => import('./pages/NotFound.jsx'));

function PageFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600" role="status" aria-label="Loading" />
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route element={<PublicOnlyRoute />}>
          <Route path="/login" element={<LoginPage />} />
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route element={<Layout />}>
            <Route index element={<DashboardPage />} />
            <Route
              path="students"
              element={
                <RoleGate roles={['admin', 'teacher']}>
                  <StudentsPage />
                </RoleGate>
              }
            />
            <Route path="homework" element={<HomeworkPage />} />
            <Route
              path="observations"
              element={
                <RoleGate roles={['admin', 'teacher']}>
                  <ObservationsPage />
                </RoleGate>
              }
            />
            <Route path="marks" element={<MarksPage />} />
            <Route path="attendance" element={<AttendancePage />} />
            <Route
              path="transport"
              element={
                <RoleGate roles={['admin', 'student', 'parent']}>
                  <TransportPage />
                </RoleGate>
              }
            />
            <Route path="analytics" element={<AnalyticsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route
              path="admin"
              element={
                <RoleGate roles={['admin']}>
                  <AdminPage />
                </RoleGate>
              }
            />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="404" element={<NotFoundPage />} />
            <Route path="*" element={<Navigate to="/404" replace />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
