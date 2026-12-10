import { useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { ArrowRight, Building2, KeyRound, LockKeyhole, LogOut, MoonStar, ShieldCheck } from 'lucide-react'
import { api, ApiError, changePassword, clearActiveResidenceHall, getActiveResidenceHall, setActiveResidenceHall, signIn, signOut } from './api'
import type { CurrentUser, ResidenceHall } from './types'
import { AppLayout } from './components/Layout'
import { PasswordField } from './components/PasswordField'
import { ToastProvider } from './components/ui'
import { SchedulePage } from './pages/SchedulePage'
import { HomePage } from './pages/HomePage'
import wpuLogo from './assets/william-penn-university-logo.png'

const DirectoryPage = lazy(() => import('./pages/DirectoryPage').then((module) => ({ default: module.DirectoryPage })))
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((module) => ({ default: module.ProfilePage })))
const DormCheckPage = lazy(() => import('./pages/DormCheckPage').then((module) => ({ default: module.DormCheckPage })))
const DormSweepPage = lazy(() => import('./pages/DormSweepPage').then((module) => ({ default: module.DormSweepPage })))
const AdminDashboardPage = lazy(() => import('./pages/AdminPages').then((module) => ({ default: module.AdminDashboardPage })))
const AuditLogPage = lazy(() => import('./pages/AdminPages').then((module) => ({ default: module.AuditLogPage })))
const UserManagementPage = lazy(() => import('./pages/AdminPages').then((module) => ({ default: module.UserManagementPage })))
const DormRosterImportPage = lazy(() => import('./pages/DormRosterImportPage').then((module) => ({ default: module.DormRosterImportPage })))
const ResidentManagementPage = lazy(() => import('./pages/ResidentManagementPage').then((module) => ({ default: module.ResidentManagementPage })))
const IncidentReportsPage = lazy(() => import('./pages/IncidentReportsPage').then((module) => ({ default: module.IncidentReportsPage })))

export default function App() {
  const queryClient = useQueryClient()
  const [passwordRequired, setPasswordRequired] = useState(false)
  const me = useQuery({ queryKey: ['me'], queryFn: ({ signal }) => api<CurrentUser>('/api/me', {}, signal), retry: false })
  const unauthenticated = me.error instanceof ApiError && me.error.problem.status === 401
  const requiresPasswordChange = passwordRequired || me.error instanceof ApiError && me.error.problem.code === 'PASSWORD_CHANGE_REQUIRED'
  useEffect(() => {
    if (me.error instanceof ApiError && me.error.problem.code === 'INVALID_RESIDENCE_HALL') {
      clearActiveResidenceHall()
      void me.refetch()
    }
  }, [me.error, me.refetch])
  if (me.isLoading) return <AppLoading />
  if (requiresPasswordChange) return <ChangePasswordPage onChanged={async () => { setPasswordRequired(false); await queryClient.invalidateQueries({ queryKey: ['me'] }) }} />
  if (unauthenticated) return <SignInPage onSignedIn={async (mustChange) => { setPasswordRequired(mustChange); if (!mustChange) await queryClient.resetQueries({ queryKey: ['me'] }) }} />
  if (me.isError) return <AccessError error={me.error} onRetry={() => me.refetch()}
    onSignOut={async () => { await signOut(); queryClient.clear(); window.location.assign('/') }} />
  if (!me.data) return null
  const isCampusAdministrator = ['Admin', 'DeanOfStudents', 'AssistantDirectorOfResidenceLife'].includes(me.data.role)
  if (isCampusAdministrator && (!me.data.residenceHallId || getActiveResidenceHall() !== me.data.residenceHallId))
    return <HallSelectionPage user={me.data} />
  return <ToastProvider><AppLayout user={me.data}><Suspense fallback={<RouteLoading />}><Routes>
    <Route path="/" element={<HomePage user={me.data} />} />
    <Route path="/schedule" element={<SchedulePage user={me.data} />} />
    <Route path="/dorm-checks" element={<DormCheckPage user={me.data} />} />
    <Route path="/dorm-sweeps" element={<DormSweepPage user={me.data} />} />
    <Route path="/residents" element={<ResidentManagementPage user={me.data} />} />
    <Route path="/incidents" element={<IncidentReportsPage user={me.data} />} />
    <Route path="/directory" element={<DirectoryPage />} />
    <Route path="/profile" element={<ProfilePage user={me.data} />} />
    <Route path="/admin" element={<AdminDashboardPage currentUser={me.data} />} />
    <Route path="/admin/users" element={isCampusAdministrator ? <UserManagementPage currentUser={me.data} /> : <Navigate to="/admin" replace />} />
    <Route path="/admin/residents" element={isCampusAdministrator ? <DormRosterImportPage /> : <Navigate to="/admin" replace />} />
    <Route path="/admin/audit" element={isCampusAdministrator ? <AuditLogPage /> : <Navigate to="/admin" replace />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></Suspense></AppLayout></ToastProvider>
}

function HallSelectionPage({ user }: { user: CurrentUser }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const halls = useQuery({ queryKey: ['admin', 'halls'], queryFn: ({ signal }) => api<ResidenceHall[]>('/api/admin/halls', {}, signal) })
  async function choose(hallId: string) {
    setActiveResidenceHall(hallId)
    navigate('/', { replace: true })
    await queryClient.resetQueries({ queryKey: ['me'] })
  }
  async function leave() {
    await signOut()
    queryClient.clear()
    window.location.assign('/')
  }
  return <main className="hall-choice-page"><section className="hall-choice-panel">
    <div className="hall-choice-top"><div className="signin-logo-lockup"><img className="signin-university-logo" src={wpuLogo} alt="William Penn University" /><strong className="signin-portal-name">William Penn Residence Life Portal</strong></div><button className="button button--quiet" onClick={leave}><LogOut size={16} />Sign out</button></div>
    <span className="eyebrow">Welcome, {user.firstName}</span><h1>Which hall are you working with today?</h1><p>Choose a residence hall to open its schedule, residents, and reports. You can switch halls later.</p>
    {halls.isLoading && <p role="status">Loading residence halls…</p>}
    {halls.isError && <div role="alert"><p>Residence halls could not be loaded.</p><button className="button button--primary" onClick={() => halls.refetch()}>Try again</button></div>}
    {halls.data && <div className="hall-choice-grid">{halls.data.filter((hall) => hall.isActive).map((hall) => <button className="hall-choice-card" key={hall.id} onClick={() => void choose(hall.id)}><span className="hall-choice-icon"><Building2 size={24} /></span><span><strong>{hall.name}</strong><small>{hall.code}</small></span><ArrowRight size={19} /></button>)}</div>}
    {halls.data && !halls.data.some((hall) => hall.isActive) && <p>No active residence halls are available.</p>}
  </section></main>
}

export function SignInPage({ onSignedIn }: { onSignedIn: (mustChangePassword: boolean) => Promise<void> | void }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(true)
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try { const result = await signIn(email, password, rememberMe); await onSignedIn(result.mustChangePassword) }
    catch (cause) { setError(cause instanceof ApiError ? cause.problem.title : 'Sign-in could not be completed.') }
    finally { setBusy(false) }
  }
  return <main className="signin-page"><section className="signin-panel"><div className="signin-logo-lockup"><img className="signin-university-logo" src={wpuLogo} alt="William Penn University" /><strong className="signin-portal-name">William Penn Residence Life Portal</strong></div><div className="signin-copy"><h1>Welcome back</h1><p>Sign in to continue your Residence Life work.</p></div><form className="signin-form" onSubmit={submit}><label className="field"><span>School email</span><input type="email" inputMode="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@wmpenn.edu" required /></label><PasswordField label="Password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /><label className="signin-remember"><input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} /><span>Keep me signed in on this device</span></label>{error && <p className="signin-error" role="alert">{error}</p>}<button className="signin-button" type="submit" disabled={busy}><KeyRound size={19} /><span>{busy ? 'Signing in…' : 'Sign in'}</span><ArrowRight size={18} /></button><small className="signin-help">Forgot your password? Ask a campus administrator to reset it.</small></form><div className="access-statement"><ShieldCheck size={18} /><p>Only provisioned Residence Life staff with an @wmpenn.edu email can sign in.</p></div></section><aside className="signin-context"><MoonStar /><div><strong>WPU Res Life Portal</strong><span>Secure tools for the residence-life team</span></div></aside></main>
}

function ChangePasswordPage({ onChanged }: { onChanged: () => Promise<void> | void }) {
  const [currentPassword, setCurrentPassword] = useState(''); const [newPassword, setNewPassword] = useState('')
  const [confirmation, setConfirmation] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('')
    if (newPassword !== confirmation) { setError('The new passwords do not match.'); return }
    setBusy(true)
    try { await changePassword(currentPassword, newPassword); await onChanged() }
    catch (cause) { setError(cause instanceof ApiError ? cause.problem.title : 'The password could not be changed.') }
    finally { setBusy(false) }
  }
  return <main className="password-page"><section className="password-panel"><div className="access-error__icon"><KeyRound /></div><span className="eyebrow">Secure your account</span><h1>Choose your password</h1><p>The temporary password can only be used to reach this step. Create a private passphrase before continuing.</p><form className="signin-form" onSubmit={submit}><PasswordField label="Temporary password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /><PasswordField label="New password" autoComplete="new-password" minLength={15} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required hint="Use 15–128 characters. A long, unique passphrase is recommended." /><PasswordField label="Confirm new password" autoComplete="new-password" minLength={15} maxLength={128} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required />{error && <p className="signin-error" role="alert">{error}</p>}<button className="button button--primary" disabled={busy}>{busy ? 'Saving…' : 'Create new password'}</button></form></section></main>
}

function AppLoading() { return <main className="app-loading"><div className="signin-brand"><span className="brand__mark">WPU</span><strong>WPU Res Life Portal</strong></div><div className="loading-line" /><p>Preparing your hall tools…</p></main> }

function RouteLoading() { return <div className="page"><div className="skeleton skeleton--title" /><div className="skeleton skeleton--panel" aria-label="Loading page" /></div> }

export function AccessError({ error, onRetry, onSignOut }: { error: Error; onRetry: () => void; onSignOut: () => void }) {
  const forbidden = error instanceof ApiError && error.problem.status === 403
  return <main className="access-error"><div className="access-error__icon">{forbidden ? <LockKeyhole /> : <MoonStar />}</div><span className="eyebrow">WPU Res Life Portal</span><h1>{forbidden ? 'Access is not available' : 'We could not load your account'}</h1><p>{error instanceof ApiError ? error.problem.title : 'Check your connection and try again.'}</p><div className="access-actions"><button className="button button--primary" onClick={onRetry}>Try again</button><button className="button button--quiet" onClick={onSignOut}>Sign out</button></div><small>{forbidden ? 'Ask a campus administrator to confirm that your account is active for its assigned hall.' : 'If this continues, contact Residence Life support.'}</small></main>
}
