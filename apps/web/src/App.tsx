import { Route, Routes } from 'react-router';
import { GuestOnly, RequireAuth } from './auth/guards';
import { SessionProvider } from './auth/session';
import { AppLayout } from './layouts/AppLayout';
import { AuthLayout } from './layouts/AuthLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { DashboardPage } from './pages/app/DashboardPage';
import { MyReportsPage } from './pages/app/MyReportsPage';
import { MessagesPage, ThreadPage } from './pages/app/MessagesPage';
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
import { AdminAnalyticsPage } from './pages/admin/AdminAnalyticsPage';
import { ExperimentPage } from './pages/admin/ExperimentPage';
import { ExperimentsPage } from './pages/admin/ExperimentsPage';
import { AdminAuditPage } from './pages/admin/AdminAuditPage';
import { AdminCategoriesPage } from './pages/admin/AdminCategoriesPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminMessagesPage } from './pages/admin/AdminMessagesPage';
import { AdminOrganizationsPage } from './pages/admin/AdminOrganizationsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { InvitePage } from './pages/auth/InvitePage';
import { OrgAreasPage } from './pages/org/OrgAreasPage';
import { OrgDashboardPage } from './pages/org/OrgDashboardPage';
import { OrgMembersPage } from './pages/org/OrgMembersPage';
import { OrgReportsPage } from './pages/org/OrgReportsPage';
import { StatsPage } from './pages/public/StatsPage';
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
          <Route path="stats" element={<StatsPage />} />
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
          <Route path="invite" element={<InvitePage />} />
        </Route>

        <Route path="app" element={<RequireAuth><AppLayout /></RequireAuth>}>
          <Route index element={<DashboardPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="reports" element={<MyReportsPage />} />
          <Route path="reports/new" element={<NewReportPage />} />
          <Route path="reports/:id" element={<ReportDetailsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="messages/:reportId" element={<ThreadPage />} />
          <Route path="review" element={<RequireAuth access="reviewer"><ReviewQueuePage /></RequireAuth>} />
          <Route path="review/duplicates" element={<RequireAuth access="reviewer"><DuplicatesPage /></RequireAuth>} />
          <Route path="review/map" element={<RequireAuth access="reviewer"><OperationsMapPage /></RequireAuth>} />
          <Route path="org/:orgId" element={<RequireAuth access="orgAdmin"><OrgDashboardPage /></RequireAuth>} />
          <Route path="org/:orgId/members" element={<RequireAuth access="orgAdmin"><OrgMembersPage /></RequireAuth>} />
          <Route path="org/:orgId/areas" element={<RequireAuth access="orgAdmin"><OrgAreasPage /></RequireAuth>} />
          <Route path="admin" element={<RequireAuth access="admin"><AdminDashboardPage /></RequireAuth>} />
          <Route path="admin/users" element={<RequireAuth access="admin"><AdminUsersPage /></RequireAuth>} />
          <Route path="admin/organizations" element={<RequireAuth access="admin"><AdminOrganizationsPage /></RequireAuth>} />
          <Route path="admin/categories" element={<RequireAuth access="admin"><AdminCategoriesPage /></RequireAuth>} />
          <Route path="admin/reports" element={<RequireAuth access="admin"><ReviewQueuePage /></RequireAuth>} />
          <Route path="org/:orgId/reports" element={<RequireAuth access="orgAdmin"><OrgReportsPage /></RequireAuth>} />
          <Route path="admin/analytics" element={<RequireAuth access="admin"><AdminAnalyticsPage /></RequireAuth>} />
          <Route path="admin/experiments" element={<RequireAuth access="admin"><ExperimentsPage /></RequireAuth>} />
          <Route path="admin/experiments/:id" element={<RequireAuth access="admin"><ExperimentPage /></RequireAuth>} />
          <Route path="admin/audit" element={<RequireAuth access="admin"><AdminAuditPage /></RequireAuth>} />
          <Route path="admin/settings" element={<RequireAuth access="admin"><AdminSettingsPage /></RequireAuth>} />
          <Route path="admin/messages" element={<RequireAuth access="admin"><AdminMessagesPage /></RequireAuth>} />
          <Route path="review/:id" element={<RequireAuth access="reviewer"><ReviewReportPage /></RequireAuth>} />
        </Route>

        <Route element={<PublicLayout />}>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </SessionProvider>
  );
}
