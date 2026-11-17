import { Route, Routes } from 'react-router';
import { GuestOnly, RequireAuth } from './auth/guards';
import { SessionProvider } from './auth/session';
import { AppLayout } from './layouts/AppLayout';
import { AuthLayout } from './layouts/AuthLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { page } from './lib/lazyPage';

// Each page is its own chunk, loaded on first visit: the first screen downloads only what it shows.
const DashboardPage = page(() => import('./pages/app/DashboardPage'), 'DashboardPage');
const MyReportsPage = page(() => import('./pages/app/MyReportsPage'), 'MyReportsPage');
const MessagesPage = page(() => import('./pages/app/MessagesPage'), 'MessagesPage');
const ThreadPage = page(() => import('./pages/app/MessagesPage'), 'ThreadPage');
const NotificationsPage = page(() => import('./pages/app/NotificationsPage'), 'NotificationsPage');
const NewReportPage = page(() => import('./pages/app/NewReportPage'), 'NewReportPage');
const ProfilePage = page(() => import('./pages/app/ProfilePage'), 'ProfilePage');
const ReportDetailsPage = page(() => import('./pages/app/ReportDetailsPage'), 'ReportDetailsPage');
const ForgotPasswordPage = page(() => import('./pages/auth/AuthPages'), 'ForgotPasswordPage');
const LoginPage = page(() => import('./pages/auth/AuthPages'), 'LoginPage');
const RegisterPage = page(() => import('./pages/auth/AuthPages'), 'RegisterPage');
const ResetPasswordPage = page(() => import('./pages/auth/AuthPages'), 'ResetPasswordPage');
const VerifyEmailPage = page(() => import('./pages/auth/AuthPages'), 'VerifyEmailPage');
const ConfirmEmailPage = page(() => import('./pages/auth/AuthPages'), 'ConfirmEmailPage');
const DuplicatesPage = page(() => import('./pages/review/DuplicatesPage'), 'DuplicatesPage');
const OperationsMapPage = page(() => import('./pages/review/OperationsMapPage'), 'OperationsMapPage');
const HealthWarningPage = page(() => import('./pages/review/HealthWarningPage'), 'HealthWarningPage');
const ReviewQueuePage = page(() => import('./pages/review/ReviewQueuePage'), 'ReviewQueuePage');
const ReviewReportPage = page(() => import('./pages/review/ReviewReportPage'), 'ReviewReportPage');
const AdminAnalyticsPage = page(() => import('./pages/admin/AdminAnalyticsPage'), 'AdminAnalyticsPage');
const ExperimentPage = page(() => import('./pages/admin/ExperimentPage'), 'ExperimentPage');
const ExperimentsPage = page(() => import('./pages/admin/ExperimentsPage'), 'ExperimentsPage');
const AdminTrashPage = page(() => import('./pages/admin/AdminTrashPage'), 'AdminTrashPage');
const AdminAuditPage = page(() => import('./pages/admin/AdminAuditPage'), 'AdminAuditPage');
const AdminCategoriesPage = page(() => import('./pages/admin/AdminCategoriesPage'), 'AdminCategoriesPage');
const AdminDashboardPage = page(() => import('./pages/admin/AdminDashboardPage'), 'AdminDashboardPage');
const AdminMessagesPage = page(() => import('./pages/admin/AdminMessagesPage'), 'AdminMessagesPage');
const AdminOrganizationsPage = page(() => import('./pages/admin/AdminOrganizationsPage'), 'AdminOrganizationsPage');
const AdminSettingsPage = page(() => import('./pages/admin/AdminSettingsPage'), 'AdminSettingsPage');
const AdminUsersPage = page(() => import('./pages/admin/AdminUsersPage'), 'AdminUsersPage');
const InvitePage = page(() => import('./pages/auth/InvitePage'), 'InvitePage');
const OrgAreasPage = page(() => import('./pages/org/OrgAreasPage'), 'OrgAreasPage');
const OrgDashboardPage = page(() => import('./pages/org/OrgDashboardPage'), 'OrgDashboardPage');
const OrgMembersPage = page(() => import('./pages/org/OrgMembersPage'), 'OrgMembersPage');
const OrgReportsPage = page(() => import('./pages/org/OrgReportsPage'), 'OrgReportsPage');
const StatsPage = page(() => import('./pages/public/StatsPage'), 'StatsPage');
const OpenDataPage = page(() => import('./pages/public/OpenDataPage'), 'OpenDataPage');
const OrgPrintReport = page(() => import('./pages/report/PrintReportPage'), 'OrgPrintReport');
const AdminPrintReport = page(() => import('./pages/report/PrintReportPage'), 'AdminPrintReport');
const StatsPrintReport = page(() => import('./pages/report/PrintReportPage'), 'StatsPrintReport');
const NotFoundPage = page(() => import('./pages/NotFoundPage'), 'NotFoundPage');
const ContactPage = page(() => import('./pages/public/ContactPage'), 'ContactPage');
const AboutPage = page(() => import('./pages/public/ContentPages'), 'AboutPage');
const FaqPage = page(() => import('./pages/public/ContentPages'), 'FaqPage');
const HowItWorksPage = page(() => import('./pages/public/ContentPages'), 'HowItWorksPage');
const PrivacyPage = page(() => import('./pages/public/ContentPages'), 'PrivacyPage');
const TermsPage = page(() => import('./pages/public/ContentPages'), 'TermsPage');
const HomePage = page(() => import('./pages/public/HomePage'), 'HomePage');
const OrganizationsPage = page(() => import('./pages/public/OrganizationsPage'), 'OrganizationsPage');
const PublicMapPage = page(() => import('./pages/public/PublicMapPage'), 'PublicMapPage');
const GuestReportPage = page(() => import('./pages/public/GuestReportPage'), 'GuestReportPage');
const TrackPage = page(() => import('./pages/public/TrackPage'), 'TrackPage');
const PublicReportPage = page(() => import('./pages/public/PublicReportPage'), 'PublicReportPage');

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
          <Route path="report" element={<GuestReportPage />} />
          <Route path="track/:reference" element={<TrackPage />} />
          <Route path="organizations" element={<OrganizationsPage />} />
          <Route path="stats" element={<StatsPage />} />
          <Route path="open-data" element={<OpenDataPage />} />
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
          <Route path="confirm-email" element={<ConfirmEmailPage />} />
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
          <Route path="review/health" element={<RequireAuth access="reviewer"><HealthWarningPage /></RequireAuth>} />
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
          <Route path="admin/trash" element={<RequireAuth access="admin"><AdminTrashPage /></RequireAuth>} />
          <Route path="admin/audit" element={<RequireAuth access="admin"><AdminAuditPage /></RequireAuth>} />
          <Route path="admin/settings" element={<RequireAuth access="admin"><AdminSettingsPage /></RequireAuth>} />
          <Route path="admin/messages" element={<RequireAuth access="admin"><AdminMessagesPage /></RequireAuth>} />
          <Route path="review/:id" element={<RequireAuth access="reviewer"><ReviewReportPage /></RequireAuth>} />
        </Route>

        {/* Printable A4 reports: their own page, without the site's header and menus. */}
        <Route path="print/org/:orgId" element={<RequireAuth access="orgAdmin"><OrgPrintReport /></RequireAuth>} />
        <Route path="print/admin" element={<RequireAuth access="admin"><AdminPrintReport /></RequireAuth>} />
        <Route path="print/stats" element={<StatsPrintReport />} />

        <Route element={<PublicLayout />}>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </SessionProvider>
  );
}
