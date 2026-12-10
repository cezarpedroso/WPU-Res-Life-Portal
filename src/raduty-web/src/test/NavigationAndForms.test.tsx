import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import App, { AccessError, SignInPage } from '../App'
import { ApiError } from '../api'
import { AppLayout } from '../components/Layout'
import { ToastProvider } from '../components/ui'
import { ProfilePage } from '../pages/ProfilePage'
import { adminUser, directorUser, raUser } from './fixtures'

describe('Role-based navigation and forms', () => {
  it('can reveal and hide a typed password', () => {
    render(<SignInPage onSignedIn={vi.fn()} />)
    const password = screen.getByLabelText('Password')
    expect(password).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(password).toHaveAttribute('type', 'text')
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(password).toHaveAttribute('type', 'password')
  })

  it('shows operational management to resident assistants', () => {
    render(<MemoryRouter><AppLayout user={raUser}><div>content</div></AppLayout></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
    expect(within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('link', { name: 'Manage' })).toBeInTheDocument()
  })

  it('shows Hall Director navigation to directors', () => {
    render(<MemoryRouter><AppLayout user={directorUser}><div>content</div></AppLayout></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
    expect(within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('link', { name: 'Manage' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Primary navigation' })).queryByRole('link', { name: 'People' })).not.toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Primary navigation' })).queryByRole('link', { name: 'Activity' })).not.toBeInTheDocument()
  })

  it('shows the full desktop navigation for administrators', () => {
    render(<MemoryRouter><AppLayout user={adminUser}><div>content</div></AppLayout></MemoryRouter>)
    const desktopNav = screen.getByRole('navigation', { name: 'Primary navigation' })
    expect(screen.getAllByAltText('William Penn athletics')).toHaveLength(2)
    expect(screen.getAllByAltText('William Penn athletics')[0]).toHaveAttribute('src', expect.stringContaining('wpu-athletics-logo'))
    expect(within(desktopNav).getByRole('link', { name: 'Schedule' })).toBeInTheDocument()
    expect(within(desktopNav).getByRole('link', { name: 'Room check' })).toBeInTheDocument()
    expect(within(desktopNav).getByRole('link', { name: 'Dorm sweeps' })).toBeInTheDocument()
    expect(within(desktopNav).getByRole('link', { name: 'Incident reports' })).toBeInTheDocument()
    expect(within(desktopNav).getByRole('link', { name: 'Residents' })).toBeInTheDocument()
    expect(within(desktopNav).getByRole('link', { name: 'Manage' })).toBeInTheDocument()
    expect(within(desktopNav).queryByRole('link', { name: 'People' })).not.toBeInTheDocument()
  })

  it('asks campus staff to choose a hall before opening hall tools', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
    client.setQueryData(['me'], { ...adminUser, residenceHallId: '', residenceHallName: '' })
    const hall = { id: 'hall-1', name: 'Eltse Hall', code: 'ELTS', timeZone: 'America/Chicago', isActive: true, staffCount: 0, roomCount: 0 }
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input)
      if (path.endsWith('/api/admin/halls')) return Response.json([hall])
      if (path.endsWith('/api/me')) return Response.json(adminUser)
      throw new Error(`Unexpected request: ${path}`)
    })
    vi.stubGlobal('fetch', fetch)
    try {
      render(<QueryClientProvider client={client}><MemoryRouter><App /></MemoryRouter></QueryClientProvider>)
      expect(screen.getByRole('heading', { name: 'Which hall are you working with today?' })).toBeInTheDocument()
      expect(screen.queryByRole('navigation', { name: 'Primary navigation' })).not.toBeInTheDocument()
      fireEvent.click(await screen.findByRole('button', { name: /Eltse Hall/ }))
      expect(await screen.findByRole('heading', { name: 'Hi, Cezar.' })).toBeInTheDocument()
      expect(sessionStorage.getItem('wpu-res-life.active-hall-id')).toBe('hall-1')
    } finally {
      sessionStorage.clear()
      vi.unstubAllGlobals()
    }
  })

  it('does not open hall tools from a cached default hall without a selected hall ID', async () => {
    sessionStorage.clear()
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
    client.setQueryData(['me'], adminUser)
    const hall = { id: 'hall-1', name: 'Eltse Hall', code: 'ELTS', timeZone: 'America/Chicago', isActive: true, staffCount: 0, roomCount: 0 }
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input)
      if (path.endsWith('/api/admin/halls')) return Response.json([hall])
      if (path.endsWith('/api/me')) return Response.json(adminUser)
      if (path.endsWith('/api/dorm-checks/suites') || path.endsWith('/api/dorm-sweeps/suites')) {
        if (new Headers(init?.headers).get('X-Active-Residence-Hall') !== hall.id)
          return Response.json({ status: 409, code: 'HALL_SELECTION_REQUIRED', title: 'Choose a residence hall to continue.' }, { status: 409 })
        return Response.json([])
      }
      throw new Error(`Unexpected request: ${path}`)
    })
    vi.stubGlobal('fetch', fetch)
    try {
      render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/dorm-checks']}><App /></MemoryRouter></QueryClientProvider>)
      expect(screen.getByRole('heading', { name: 'Which hall are you working with today?' })).toBeInTheDocument()
      expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/dorm-checks/suites'), expect.anything())

      fireEvent.click(await screen.findByRole('button', { name: /Eltse Hall/ }))
      const navigation = await screen.findByRole('navigation', { name: 'Primary navigation' })
      fireEvent.click(within(navigation).getByRole('link', { name: 'Room check' }))
      await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/dorm-checks/suites'), expect.objectContaining({ headers: expect.any(Headers) })))
      const request = fetch.mock.calls.find(([input]) => String(input).endsWith('/api/dorm-checks/suites'))
      expect(new Headers(request?.[1]?.headers).get('X-Active-Residence-Hall')).toBe('hall-1')
      expect(screen.queryByText('Room checks unavailable')).not.toBeInTheDocument()
      fireEvent.click(within(navigation).getByRole('link', { name: 'Dorm sweeps' }))
      await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/dorm-sweeps/suites'), expect.objectContaining({ headers: expect.any(Headers) })))
      const sweepRequest = fetch.mock.calls.find(([input]) => String(input).endsWith('/api/dorm-sweeps/suites'))
      expect(new Headers(sweepRequest?.[1]?.headers).get('X-Active-Residence-Hall')).toBe('hall-1')
      expect(screen.queryByText('Dorm sweeps unavailable')).not.toBeInTheDocument()
    } finally {
      sessionStorage.clear()
      vi.unstubAllGlobals()
    }
  })

  it('labels trusted and editable profile fields', () => {
    const client = new QueryClient()
    render(<QueryClientProvider client={client}><ToastProvider><ProfilePage user={raUser} /></ToastProvider></QueryClientProvider>)
    expect(screen.getByLabelText('First name')).toBeDisabled()
    expect(screen.getByLabelText('Room number')).toBeDisabled()
    expect(screen.getByLabelText('Phone number')).toHaveAttribute('type', 'tel')
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
  })

  it('helps a blocked user sign out of an inactive account', () => {
    const signOut = vi.fn()
    render(<AccessError error={new ApiError({
      status: 403,
      title: 'Your residence-life account is inactive.',
      code: 'USER_INACTIVE',
    })} onRetry={vi.fn()} onSignOut={signOut} />)

    expect(screen.getByRole('heading', { name: 'Access is not available' })).toBeInTheDocument()
    expect(screen.getByText(/account is active/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(signOut).toHaveBeenCalledOnce()
  })
})
