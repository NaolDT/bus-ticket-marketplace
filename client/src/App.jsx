import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { I18nProvider } from './i18n/I18nContext';
import { AuthProvider } from './context/AuthContext';
import Layout from './components/Layout';
import HomePage from './pages/HomePage';

const SearchResultsPage = lazy(() => import('./pages/SearchResultsPage'));
const SeatBookingPage = lazy(() => import('./pages/SeatBookingPage'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'));
const TicketPage = lazy(() => import('./pages/TicketPage'));
const OfflineTicketsPage = lazy(() => import('./pages/OfflineTicketsPage'));
const MyBookingsPage = lazy(() => import('./pages/MyBookingsPage'));
const BookingLookupPage = lazy(() => import('./pages/BookingLookupPage'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const OperatorRegisterPage = lazy(() => import('./pages/OperatorRegisterPage'));
const OperatorPortalPage = lazy(() => import('./pages/OperatorPortalPage'));
const SuperAdminPage = lazy(() => import('./pages/SuperAdminPage'));

export default function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <BrowserRouter>
          <Layout>
            <Suspense fallback={<div className="card">Loading...</div>}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/search" element={<SearchResultsPage />} />
                <Route path="/schedules/:scheduleId/book" element={<SeatBookingPage />} />
                <Route path="/checkout/:bookingId" element={<CheckoutPage />} />
                <Route path="/tickets/:bookingId" element={<TicketPage />} />
                <Route path="/offline-tickets" element={<OfflineTicketsPage />} />
                <Route path="/my-bookings" element={<MyBookingsPage />} />
                <Route path="/lookup" element={<BookingLookupPage />} />
                <Route path="/login" element={<AuthPage mode="login" />} />
                <Route path="/register" element={<AuthPage mode="register" />} />
                <Route path="/operator/register" element={<OperatorRegisterPage />} />
                <Route path="/operator" element={<OperatorPortalPage />} />
                <Route path="/admin" element={<SuperAdminPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </Layout>
        </BrowserRouter>
      </AuthProvider>
    </I18nProvider>
  );
}
