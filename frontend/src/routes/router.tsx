import { createBrowserRouter, Outlet } from 'react-router'

import { AppShell } from '@/components/layout/AppShell'
import { DevicesPage } from '@/features/account/DevicesPage'
import { EngineerProfilePage } from '@/features/account/EngineerProfilePage'
import { NotificationsPage } from '@/features/account/NotificationsPage'
import { OverviewPage } from '@/features/account/OverviewPage'
import { PersonalInfoPage } from '@/features/account/PersonalInfoPage'
import { SecurityPage } from '@/features/account/SecurityPage'
import { AuditPage } from '@/features/admin/AuditPage'
import { InvitationsPage } from '@/features/admin/InvitationsPage'
import { PermissionsPage } from '@/features/admin/PermissionsPage'
import { PolicyPage } from '@/features/admin/PolicyPage'
import { RolesPage } from '@/features/admin/RolesPage'
import { UserDetailPage } from '@/features/admin/UserDetailPage'
import { UsersPage } from '@/features/admin/UsersPage'
import { AcceptInvitationPage } from '@/features/auth/AcceptInvitationPage'
import { ConfirmEmailChangePage } from '@/features/auth/ConfirmEmailChangePage'
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { MfaEnrollmentPage } from '@/features/auth/MfaEnrollmentPage'
import { MfaVerifyPage } from '@/features/auth/MfaVerifyPage'
import { RecoveryLoginPage } from '@/features/auth/RecoveryLoginPage'
import { RegisterPage } from '@/features/auth/RegisterPage'
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage'
import {
  AccessDeniedPage,
  AccountSuspendedPage,
  NotFoundPage,
  SessionExpiredPage,
} from '@/features/auth/StatusPages'
import { VerifyEmailPage } from '@/features/auth/VerifyEmailPage'
import { HomePage } from '@/features/home/HomePage'
import { SpacePage } from '@/features/home/SpacePage'
import { TermsPage } from '@/features/home/TermsPage'

import { AdminIndex } from './AdminIndex'
import { GuestOnly, RequireAuth, RequireKind, RequirePermission } from './guards'
import { RouteErrorPage } from './RouteErrorPage'

export const routes = [
  {
    element: <Outlet />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/conditions', element: <TermsPage /> },
      {
        element: <GuestOnly />,
        children: [
          { path: '/connexion', element: <LoginPage /> },
          { path: '/connexion/verification', element: <MfaVerifyPage /> },
          { path: '/connexion/recuperation', element: <RecoveryLoginPage /> },
          { path: '/connexion/configurer-mfa', element: <MfaEnrollmentPage /> },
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
              { path: '/compte', element: <OverviewPage /> },
              { path: '/compte/informations', element: <PersonalInfoPage /> },
              { path: '/compte/profil-professionnel', element: <EngineerProfilePage /> },
              { path: '/compte/securite', element: <SecurityPage /> },
              { path: '/compte/appareils', element: <DevicesPage /> },
              { path: '/compte/notifications', element: <NotificationsPage /> },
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
