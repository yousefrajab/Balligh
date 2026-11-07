import { Route, Routes } from 'react-router';
import { GuestOnly, RequireAuth } from './auth/guards';
import { SessionProvider } from './auth/session';
import { AppLayout } from './layouts/AppLayout';
import { AuthLayout } from './layouts/AuthLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { DashboardPage } from './pages/app/DashboardPage';
import { MyReportsPage } from './pages/app/MyReportsPage';
import { NotificationsPage } from './pages/app/NotificationsPage';
import { NewReportPage } from './pages/app/NewReportPage';
import { ProfilePage } from './pages/app/ProfilePage';
import { ReportDetailsPage } from './pages/app/ReportDetailsPage';
import {
  ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage, VerifyEmailPage,
} from './pages/auth/AuthPages';
import { DuplicatesPage } from './pages/review/DuplicatesPage';
import { OperationsMapPage } from './pages/review/OperationsMapPage';
import { ReviewQueuePage } from './pages/review/ReviewQueuePage';
import { ReviewReportPage } from './pages/review/ReviewReportPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ContactPage } from './pages/public/ContactPage';
import { AboutPage, FaqPage, HowItWorksPage, PrivacyPage, TermsPage } from './pages/public/ContentPages';
import { HomePage } from './pages/public/HomePage';
import { OrganizationsPage } from './pages/public/OrganizationsPage';
import { PublicMapPage } from './pages/public/PublicMapPage';
import { PublicReportPage } from './pages/public/PublicReportPage';

export default function App() {
  return (
    <SessionProvider>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<HomePage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="how-it-works" element={<HowItWorksPage />} />
          <Route path="map" element={<PublicMapPage />} />
          <Route path="reports/:reference" element={<PublicReportPage />} />
          <Route path="organizations" element={<OrganizationsPage />} />
          <Route path="faq" element={<FaqPage />} />
          <Route path="contact" element={<ContactPage />} />
          <Route path="privacy" element={<PrivacyPage />} />
          <Route path="terms" element={<TermsPage />} />
        </Route>

        <Route element={<AuthLayout />}>
          <Route path="login" element={<GuestOnly><LoginPage /></GuestOnly>} />
          <Route path="register" element={<GuestOnly><RegisterPage /></GuestOnly>} />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          <Route path="verify-email" element={<VerifyEmailPage />} />
        </Route>

        <Route path="app" element={<RequireAuth><AppLayout /></RequireAuth>}>
          <Route index element={<DashboardPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="reports" element={<MyReportsPage />} />
          <Route path="reports/new" element={<NewReportPage />} />
          <Route path="reports/:id" element={<ReportDetailsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="review" element={<RequireAuth role="reviewer"><ReviewQueuePage /></RequireAuth>} />
          <Route path="review/duplicates" element={<RequireAuth role="reviewer"><DuplicatesPage /></RequireAuth>} />
          <Route path="review/map" element={<RequireAuth role="reviewer"><OperationsMapPage /></RequireAuth>} />
          <Route path="review/:id" element={<RequireAuth role="reviewer"><ReviewReportPage /></RequireAuth>} />
        </Route>

        <Route element={<PublicLayout />}>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </SessionProvider>
  );
}
