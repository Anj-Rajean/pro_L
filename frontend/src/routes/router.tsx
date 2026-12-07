import { createBrowserRouter, Navigate, Outlet, ScrollRestoration } from 'react-router'

import { AppShell } from '@/components/layout/AppShell'
import { AppearancePage } from '@/features/account/AppearancePage'
import { DataPage } from '@/features/account/DataPage'
import { DevicesPage } from '@/features/account/DevicesPage'
import { EngineerProfilePage } from '@/features/account/EngineerProfilePage'
import { NotificationsPage } from '@/features/account/NotificationsPage'
import { OverviewPage } from '@/features/account/OverviewPage'
import { PersonalInfoPage } from '@/features/account/PersonalInfoPage'
import { SecurityPage } from '@/features/account/SecurityPage'
import { SettingsLayout } from '@/features/account/SettingsLayout'
import { AuditPage } from '@/features/admin/AuditPage'
import { EstimationPage } from '@/features/admin/EstimationPage'
import { ServicesPage } from '@/features/admin/ServicesPage'
import { InvitationsPage } from '@/features/admin/InvitationsPage'
import { PermissionsPage } from '@/features/admin/PermissionsPage'
import { PolicyPage } from '@/features/admin/PolicyPage'
import { RolesPage } from '@/features/admin/RolesPage'
import { UserDetailPage } from '@/features/admin/UserDetailPage'
import { UsersPage } from '@/features/admin/UsersPage'
import { AcceptInvitationPage } from '@/features/auth/AcceptInvitationPage'
import { ConfirmEmailChangePage } from '@/features/auth/ConfirmEmailChangePage'
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage'
import { GoogleCallbackPage } from '@/features/auth/GoogleSignIn'
import { LoginPage } from '@/features/auth/LoginPage'
import { MfaEnrollmentPage } from '@/features/auth/MfaEnrollmentPage'
import { MfaVerifyPage } from '@/features/auth/MfaVerifyPage'
import { RecoveryLoginPage } from '@/features/auth/RecoveryLoginPage'
import { RegisterPage } from '@/features/auth/RegisterPage'
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage'
import {
  AccessDeniedPage,
  AccountDeletedPage,
  AccountSuspendedPage,
  NotFoundPage,
  SessionExpiredPage,
} from '@/features/auth/StatusPages'
import { VerifyEmailPage } from '@/features/auth/VerifyEmailPage'
import { DemandDetailPage } from '@/features/demands/DemandDetailPage'
import { DemandsPage } from '@/features/demands/DemandsPage'
import { EditDemandPage } from '@/features/demands/EditDemandPage'
import { NewDemandPage } from '@/features/demands/NewDemandPage'
import { HomePage } from '@/features/home/HomePage'
import { SpacePage } from '@/features/home/SpacePage'
import { AdminLegalPage } from '@/features/legal/AdminLegalPage'
import { AdminLegalVersionPage } from '@/features/legal/AdminLegalVersionPage'
import { ContactPage } from '@/features/legal/ContactPage'
import { LegalPage } from '@/features/legal/LegalPage'
import { LegalSettingsPage } from '@/features/legal/LegalSettingsPage'
import { InboxPage } from '@/features/notifications/InboxPage'
import { PlanningPage } from '@/features/planning/PlanningPage'
import { ProjectDetailPage } from '@/features/projects/ProjectDetailPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { QuoteDetailPage } from '@/features/quotes/QuoteDetailPage'
import { QuotesPage } from '@/features/quotes/QuotesPage'
import { MySimulationsPage } from '@/features/simulation/MySimulationsPage'
import { SimulationPage } from '@/features/simulation/SimulationPage'

import { AdminIndex } from './AdminIndex'
import { GuestOnly, RequireAnyPermission, RequireAuth, RequireKind, RequirePermission } from './guards'
import { RouteErrorPage } from './RouteErrorPage'

const DEMAND_PERMS = ['demands.read_own', 'demands.read_assigned', 'projects.read_all']
const QUOTE_PERMS = ['quotes.read_own', 'quotes.manage_assigned', 'projects.read_all']
const PROJECT_PERMS = ['projects.read_own', 'projects.read_assigned', 'projects.read_all']

export const routes = [
  {
    element: (
      <>
        <Outlet />
        {/* Haut de page à chaque navigation, position retrouvée avec « Précédent ». */}
        <ScrollRestoration />
      </>
    ),
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/simulation', element: <SimulationPage /> },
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
                path: '/simulations',
                element: (
                  <RequirePermission permission="simulations.run">
                    <MySimulationsPage />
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
                path: '/projets/:id/planning',
                element: (
                  <RequireAnyPermission permissions={PROJECT_PERMS}>
                    <PlanningPage />
                  </RequireAnyPermission>
                ),
              },
              {
                path: '/projets/:id',
                element: (
                  <RequireAnyPermission permissions={PROJECT_PERMS}>
                    <ProjectDetailPage />
                  </RequireAnyPermission>
                ),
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
