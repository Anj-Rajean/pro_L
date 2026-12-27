import { lazy } from 'react'
import { createBrowserRouter, Navigate, Outlet } from 'react-router'

import { LandingPage } from '@/features/landing/LandingPage'

import { GuestOnly, RequireAnyPermission, RequireAuth, RequireKind, RequirePermission } from './guards'
import { RootLayout } from './RootLayout'
import { RouteErrorPage } from './RouteErrorPage'

/** L'accueil ne charge pas le code de l'application : il arrive avec la première autre page. */
const page = <K extends keyof typeof import('./pages')>(name: K) =>
  lazy(() => import('./pages').then((pages) => ({ default: pages[name] })))

const AcceptInvitationPage = page('AcceptInvitationPage')
const AccessDeniedPage = page('AccessDeniedPage')
const AccountDeletedPage = page('AccountDeletedPage')
const AccountSuspendedPage = page('AccountSuspendedPage')
const AdminIndex = page('AdminIndex')
const AdminLegalPage = page('AdminLegalPage')
const AdminLegalVersionPage = page('AdminLegalVersionPage')
const AppShell = page('AppShell')
const AppearancePage = page('AppearancePage')
const AuditPage = page('AuditPage')
const BudgetPage = page('BudgetPage')
const CompareSimulationsPage = page('CompareSimulationsPage')
const ConfirmEmailChangePage = page('ConfirmEmailChangePage')
const ContactPage = page('ContactPage')
const DataPage = page('DataPage')
const DemandDetailPage = page('DemandDetailPage')
const OpportunitiesPage = page('OpportunitiesPage')
const MatchingAdminPage = page('MatchingAdminPage')
const EngineerDirectoryPage = page('EngineerDirectoryPage')
const DemandsPage = page('DemandsPage')
const DevicesPage = page('DevicesPage')
const DocumentsPage = page('DocumentsPage')
const EditDemandPage = page('EditDemandPage')
const EngineerProfilePage = page('EngineerProfilePage')
const EngineerReviewsPage = page('EngineerReviewsPage')
const EstimationPage = page('EstimationPage')
const ForgotPasswordPage = page('ForgotPasswordPage')
const GoogleCallbackPage = page('GoogleCallbackPage')
const HistoryPage = page('HistoryPage')
const InboxPage = page('InboxPage')
const InvitationsPage = page('InvitationsPage')
const LegalPage = page('LegalPage')
const LegalSettingsPage = page('LegalSettingsPage')
const LoginPage = page('LoginPage')
const MaterialsPage = page('MaterialsPage')
const ProgressPage = page('ProgressPage')
const MfaEnrollmentPage = page('MfaEnrollmentPage')
const MfaVerifyPage = page('MfaVerifyPage')
const MySimulationsPage = page('MySimulationsPage')
const NewDemandPage = page('NewDemandPage')
const NotFoundPage = page('NotFoundPage')
const NotificationsPage = page('NotificationsPage')
const OverviewPage = page('OverviewPage')
const PermissionsPage = page('PermissionsPage')
const PersonalInfoPage = page('PersonalInfoPage')
const PhotosPage = page('PhotosPage')
const PlanningPage = page('PlanningPage')
const AiProjectPage = page('AiProjectPage')
const PolicyPage = page('PolicyPage')
const ProjectLayout = page('ProjectLayout')
const ProjectOverviewPage = page('ProjectOverviewPage')
const ProjectsPage = page('ProjectsPage')
const QuoteDetailPage = page('QuoteDetailPage')
const QuotesPage = page('QuotesPage')
const ReceptionPage = page('ReceptionPage')
const WorkersPage = page('WorkersPage')
const RecoveryLoginPage = page('RecoveryLoginPage')
const RegisterPage = page('RegisterPage')
const ResetPasswordPage = page('ResetPasswordPage')
const RolesPage = page('RolesPage')
const SecurityPage = page('SecurityPage')
const ServicesPage = page('ServicesPage')
const SessionExpiredPage = page('SessionExpiredPage')
const SettingsLayout = page('SettingsLayout')
const SimulationDetailPage = page('SimulationDetailPage')
const SimulationLayout = page('SimulationLayout')
const SimulationPage = page('SimulationPage')
const SpacePage = page('SpacePage')
const UserDetailPage = page('UserDetailPage')
const UsersPage = page('UsersPage')
const VerifyEmailPage = page('VerifyEmailPage')

const DEMAND_PERMS = ['demands.read_own', 'demands.read_assigned', 'projects.read_all']
const QUOTE_PERMS = ['quotes.read_own', 'quotes.manage_assigned', 'projects.read_all']
const PROJECT_PERMS = ['projects.read_own', 'projects.read_assigned', 'projects.read_all']

export const routes = [
  {
    element: <RootLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/', element: <LandingPage /> },
      {
        element: <SimulationLayout />,
        children: [
          { path: '/simulation', element: <SimulationPage /> },
          { path: '/simulation/ia', element: <AiProjectPage /> },
        ],
      },
      { path: '/legal/:code', element: <LegalPage /> },
      { path: '/legal/:code/versions/:version', element: <LegalPage /> },
      { path: '/contact', element: <ContactPage /> },
      { path: '/conditions', element: <Navigate to="/legal/terms" replace /> },
      {
        element: <GuestOnly />,
        children: [
          { path: '/connexion', element: <LoginPage /> },
          { path: '/connexion/verification', element: <MfaVerifyPage /> },
          { path: '/connexion/recuperation', element: <RecoveryLoginPage /> },
          { path: '/connexion/configurer-mfa', element: <MfaEnrollmentPage /> },
          { path: '/connexion/google', element: <GoogleCallbackPage /> },
          { path: '/inscription', element: <RegisterPage /> },
          { path: '/mot-de-passe-oublie', element: <ForgotPasswordPage /> },
          { path: '/invitation', element: <AcceptInvitationPage /> },
        ],
      },
      { path: '/verifier-email', element: <VerifyEmailPage /> },
      { path: '/reinitialiser', element: <ResetPasswordPage /> },
      { path: '/confirmer-email', element: <ConfirmEmailChangePage /> },
      { path: '/session-expiree', element: <SessionExpiredPage /> },
      { path: '/compte-suspendu', element: <AccountSuspendedPage /> },
      { path: '/compte-supprime', element: <AccountDeletedPage /> },
      { path: '/acces-refuse', element: <AccessDeniedPage /> },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              {
                element: <RequireKind kinds={['CLIENT', 'ENGINEER']} />,
                children: [{ path: '/espace', element: <SpacePage /> }],
              },
              { path: '/notifications', element: <InboxPage /> },
              {
                path: '/outils-ia',
                element: (
                  <RequirePermission permission="tasks.create">
                    <Navigate to="/projets" replace />
                  </RequirePermission>
                ),
              },
              {
                path: '/simulations',
                element: (
                  <RequirePermission permission="simulations.run">
                    <Outlet />
                  </RequirePermission>
                ),
                children: [
                  { index: true, element: <MySimulationsPage /> },
                  { path: 'comparer', element: <CompareSimulationsPage /> },
                  { path: ':id', element: <SimulationDetailPage /> },
                ],
              },
              {
                path: '/admin/mise-en-relation',
                element: (
                  <RequirePermission permission="demands.assign">
                    <MatchingAdminPage />
                  </RequirePermission>
                ),
              },
              {
                path: '/ingenieurs',
                element: (
                  <RequirePermission permission="demands.create">
                    <EngineerDirectoryPage />
                  </RequirePermission>
                ),
              },
              {
                path: '/opportunites',
                element: (
                  <RequirePermission permission="demands.read_assigned">
                    <OpportunitiesPage />
                  </RequirePermission>
                ),
              },
              {
                path: '/demandes',
                element: (
                  <RequireAnyPermission permissions={DEMAND_PERMS}>
                    <DemandsPage />
                  </RequireAnyPermission>
                ),
              },
              {
                path: '/demandes/nouvelle',
                element: (
                  <RequirePermission permission="demands.create">
                    <NewDemandPage />
                  </RequirePermission>
                ),
              },
              {
                path: '/demandes/:id',
                element: (
                  <RequireAnyPermission permissions={DEMAND_PERMS}>
                    <DemandDetailPage />
                  </RequireAnyPermission>
                ),
              },
              {
                path: '/demandes/:id/modifier',
                element: (
                  <RequirePermission permission="demands.create">
                    <EditDemandPage />
                  </RequirePermission>
                ),
              },
              {
                path: '/devis',
                element: (
                  <RequireAnyPermission permissions={QUOTE_PERMS}>
                    <QuotesPage />
                  </RequireAnyPermission>
                ),
              },
              {
                path: '/devis/:id',
                element: (
                  <RequireAnyPermission permissions={QUOTE_PERMS}>
                    <QuoteDetailPage />
                  </RequireAnyPermission>
                ),
              },
              {
                path: '/projets',
                element: (
                  <RequireAnyPermission permissions={PROJECT_PERMS}>
                    <ProjectsPage />
                  </RequireAnyPermission>
                ),
              },
              {
                path: '/projets/:id',
                element: (
                  <RequireAnyPermission permissions={PROJECT_PERMS}>
                    <ProjectLayout />
                  </RequireAnyPermission>
                ),
                children: [
                  { index: true, element: <ProjectOverviewPage /> },
                  { path: 'planning', element: <PlanningPage /> },
                  { path: 'budget', element: <BudgetPage /> },
                  { path: 'materiaux', element: <MaterialsPage /> },
                  { path: 'ouvriers', element: <WorkersPage /> },
                  { path: 'suivi', element: <ProgressPage /> },
                  { path: 'photos', element: <PhotosPage /> },
                  { path: 'documents', element: <DocumentsPage /> },
                  { path: 'historique', element: <HistoryPage /> },
                  { path: 'reception', element: <ReceptionPage /> },
                ],
              },
              {
                element: <SettingsLayout />,
                children: [
                  { path: '/compte', element: <OverviewPage /> },
                  { path: '/compte/informations', element: <PersonalInfoPage /> },
                  { path: '/compte/profil-professionnel', element: <EngineerProfilePage /> },
                  { path: '/compte/apparence', element: <AppearancePage /> },
                  { path: '/compte/securite', element: <SecurityPage /> },
                  { path: '/compte/appareils', element: <DevicesPage /> },
                  { path: '/compte/notifications', element: <NotificationsPage /> },
                  { path: '/compte/donnees', element: <DataPage /> },
                  { path: '/compte/informations-legales', element: <LegalSettingsPage /> },
                ],
              },
              {
                path: '/admin',
                children: [
                  { index: true, element: <AdminIndex /> },
                  {
                    path: 'utilisateurs',
                    element: (
                      <RequirePermission permission="users.read">
                        <UsersPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'utilisateurs/:id',
                    element: (
                      <RequirePermission permission="users.read">
                        <UserDetailPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'invitations',
                    element: (
                      <RequirePermission permission="users.create">
                        <InvitationsPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'verifications-ingenieurs',
                    element: (
                      <RequirePermission permission="demands.assign">
                        <EngineerReviewsPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'roles',
                    element: (
                      <RequirePermission permission="roles.read">
                        <RolesPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'permissions',
                    element: (
                      <RequirePermission permission="roles.read">
                        <PermissionsPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'audit',
                    element: (
                      <RequirePermission permission="audit.read">
                        <AuditPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'estimation',
                    element: (
                      <RequirePermission permission="catalog.manage">
                        <EstimationPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'prestations',
                    element: (
                      <RequirePermission permission="catalog.manage">
                        <ServicesPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'documents-juridiques',
                    element: (
                      <RequirePermission permission="legal.documents.read">
                        <AdminLegalPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'documents-juridiques/:id',
                    element: (
                      <RequirePermission permission="legal.documents.read">
                        <AdminLegalVersionPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: 'politique',
                    element: (
                      <RequirePermission permission="policy.manage">
                        <PolicyPage />
                      </RequirePermission>
                    ),
                  },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

export function createRouter() {
  return createBrowserRouter(routes)
}
