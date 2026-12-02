import { Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import CustomerLayout from './layouts/CustomerLayout.jsx';
import AdminLayout from './layouts/AdminLayout.jsx';
import { BoothSessionProvider } from './features/booth/BoothSessionContext.jsx';
import { CameraProvider } from './features/camera/CameraContext.jsx';
import { ProtectedAdminRoute } from './components/auth/ProtectedAdminRoute.jsx';

// Customer Photobooth Pages
import WelcomePage from './pages/customer/WelcomePage.jsx';
import TemplateSelectPage from './pages/customer/TemplateSelectPage.jsx';
import CameraBoothPage from './pages/customer/CameraBoothPage.jsx';
import PhotoEditorPage from './pages/customer/PhotoEditorPage.jsx';
import PrintPreviewPage from './pages/customer/PrintPreviewPage.jsx';

// Admin Pages
import AdminLoginPage from './pages/admin/AdminLoginPage.jsx';
import DashboardPage from './pages/admin/DashboardPage.jsx';
import EventsPage from './pages/admin/EventsPage.jsx';
import TemplatesPage from './pages/admin/TemplatesPage.jsx';
import GalleryPage from './pages/admin/GalleryPage.jsx';
import CustomersPage from './pages/admin/CustomersPage.jsx';
import PrintHistoryPage from './pages/admin/PrintHistoryPage.jsx';
import SessionsPage from './pages/admin/SessionsPage.jsx';
import ReportsPage from './pages/admin/ReportsPage.jsx';
import SettingsPage from './pages/admin/SettingsPage.jsx';

export default function App() {
  return (
    <CameraProvider>
      <Toaster
        position="top-right"
        richColors
        closeButton
        toastOptions={{ duration: 3500 }}
      />

      <Routes>
        {/* Default redirect */}
        <Route path="/" element={<Navigate to="/booth" replace />} />

        {/* Customer Photobooth Interface */}
        <Route
          path="/booth"
          element={
            <BoothSessionProvider>
              <CustomerLayout />
            </BoothSessionProvider>
          }
        >
          <Route index element={<WelcomePage />} />
          <Route path="templates" element={<TemplateSelectPage />} />
          <Route path="camera" element={<CameraBoothPage />} />
          <Route path="editor" element={<PhotoEditorPage />} />
          <Route path="print" element={<PrintPreviewPage />} />
        </Route>

        {/* Admin Login (standalone, no layout) */}
        <Route path="/admin/login" element={<AdminLoginPage />} />

        {/* Admin Dashboard (Protected) */}
        <Route
          path="/admin"
          element={
            <ProtectedAdminRoute>
              <AdminLayout />
            </ProtectedAdminRoute>
          }
        >
          <Route index element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="templates" element={<TemplatesPage />} />
          <Route path="gallery" element={<GalleryPage />} />
          <Route path="sessions" element={<SessionsPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="print-history" element={<PrintHistoryPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/booth" replace />} />
      </Routes>
    </CameraProvider>
  );
}
