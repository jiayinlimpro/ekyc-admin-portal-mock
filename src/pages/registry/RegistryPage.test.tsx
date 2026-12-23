// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { routes } from '@/app/routes'
import { ballerine } from '@/mocks/ballerine'
import { db } from '@/mocks/mockDb'
import { devService } from '@/services/devService'
import { DEFAULT_DEV_FLAGS, useDevFlags } from '@/stores/devFlagsStore'
import { useSession } from '@/stores/sessionStore'
import { ADMIN, OWNER } from '@/test/factories'
import { fx } from '@/lib/ids'

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}
const row = async (code: string) => (await screen.findByRole('button', { name: new RegExp(`^${code} ·`) })).closest('tr')!
const entry = (code: string) => db.state().registry.find((e) => e.code === code)!
/** Opens the row's actions menu and picks an item (DEC-78: one menu per row). */
const action = async (code: string, item: RegExp | string) => {
  fireEvent.click(within(await row(code)).getByRole('button', { name: `Actions for ${code}` }))
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}

beforeEach(async () => {
  useDevFlags.setState({ ...DEFAULT_DEV_FLAGS, simulateLatency: false })
  await devService.resetDemoData()
  useSession.getState().switchUser(ADMIN)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Workflow Registry (DEC-56 … DEC-58, DEC-119)', () => {
  it('Given W5 in Limited release, then Merchant access… lists the merchants; ticking Vantage gives it access (DEC-56, DEC-119)', async () => {
    renderAt('/registry')
    await action('W5', /Merchant access/)
    const access = within(await screen.findByRole('group', { name: 'Merchant access' }))
    expect((await access.findByLabelText('Atoz Software Tech') as HTMLInputElement).checked).toBe(true)
    fireEvent.click(access.getByLabelText(/Vantage/))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(entry('W5').accessMerchantIds).toHaveLength(2))
  })

  it('Given Ballerine, then no Register version and no Edit; a new definition shows on the next load as Draft, by SYSTEM (DEC-119)', async () => {
    vi.spyOn(ballerine, 'definitions').mockReturnValue([...ballerine.definitions(), JSON.stringify({ workflowCode: 'W7', name: 'Next gen', steps: ['DOCUMENT', 'LIVENESS'], tunable: ['FACE_MATCH', 'LIVENESS'] })])
    renderAt('/registry')
    const w7 = await row('W7')
    expect(screen.queryByRole('button', { name: /Register version/ })).toBeNull()
    expect(screen.getByText(/Read from Ballerine/)).toBeTruthy()
    expect(w7.textContent).toContain('Next gen')
    expect(w7.textContent).toContain('Draft')
    expect(w7.textContent).toContain('Document → Liveness')
    expect(w7.textContent).toContain('SYSTEM')
  })

  it('Given Change status, then every other status is offered, with what it means (DEC-56)', async () => {
    renderAt('/registry')
    await action('W6', /Change status/)
    const select = (await screen.findByLabelText('New status')) as HTMLSelectElement
    expect([...select.options].map((o) => o.textContent)).toEqual(['Draft', 'Limited release', 'Active', 'Deprecated'])
    fireEvent.change(select, { target: { value: 'LIMITED_RELEASE' } })
    expect(screen.getByText(/the merchants ticked under Merchant access/)).toBeTruthy()
  })

  it('Given the list, then each version with status, default, its steps and tunables (read from its JSON) and the flows using it; expanding shows them and the JSON (DEC-115)', async () => {
    renderAt('/registry')
    const v1 = await row('W1')
    expect(v1.textContent).toContain('Default for new merchants')
    expect(v1.textContent).toContain('Document → Selfie → Liveness')
    expect((await row('W5')).textContent).toContain('Face match, Liveness, Risk minimums')
    fireEvent.click(within(v1).getByRole('button', { name: /^W1 ·/ }))
    expect((await screen.findByLabelText('Definition (JSON) of W1')).textContent).toContain('"SELFIE"')
    expect(screen.getByRole('button', { name: 'Copy Definition (JSON)' })).toBeTruthy()
    expect((await row('W5')).textContent).toContain('Limited release1 merchant(s)') // DEC-56: Atoz only
    expect((await row('W6')).textContent).toContain('Internal testing')
    fireEvent.click(within(await row('W3')).getByRole('button', { name: /^W3 ·/ }))
    const list = within(await screen.findByRole('list', { name: 'Flows using W3' }))
    expect(list.getByText(/Atoz Software Tech › SME app ›/)).toBeTruthy()
  })

  it('Given a flow under a version, when its link is clicked, then the flow opens inside its project (DEC-109)', async () => {
    const router = renderAt('/registry')
    fireEvent.click(within(await row('W3')).getByRole('button', { name: /^W3 ·/ }))
    fireEvent.click(within(await screen.findByRole('list', { name: 'Flows using W3' })).getByRole('link', { name: 'SME director check' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/flows/${fx('FLW-0004')}`))
    expect(useSession.getState().projectId).toBe(fx('PRJ-0002'))
    expect(await screen.findByRole('button', { name: 'Switch project. Current: SME app' })).toBeTruthy()
  })

  it('Given the default W1, then deprecating it is refused until another version is the default', async () => {
    renderAt('/registry')
    await action('W1', /Change status/)
    fireEvent.change(await screen.findByLabelText('Reason for change'), { target: { value: 'Replaced' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change status' }))
    expect(await screen.findByText('Set another version as default first: the default for new merchants must stay Active.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await action('W3', /Make default for new merchants/)
    await waitFor(() => expect(entry('W3').isDefault).toBe(true))
  })

  it('Given the actions menu, then Change status, Merchant access and Make default; each is disabled with the reason when the state blocks it (DEC-57, DEC-78, DEC-119)', async () => {
    renderAt('/registry')
    fireEvent.click(within(await row('W1')).getByRole('button', { name: 'Actions for W1' }))
    expect((await screen.findAllByRole('menuitem')).map((m) => m.textContent!.trim())).toEqual([
      'Change status…',
      'Merchant access…Merchant access applies only while the version is in Limited release.',
      'Make default for new merchantsThis version is already the default.',
    ])
    expect(screen.getByRole('menuitem', { name: /Merchant access/ }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('menuitem', { name: /Make default/ }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    fireEvent.click(within(await row('W5')).getByRole('button', { name: 'Actions for W5' }))
    expect((await screen.findByRole('menuitem', { name: /Make default/ })).textContent).toContain('Only an Active version can be the default.')
  })

  it('Given a merchant user, then the registry is "No access"', async () => {
    useSession.getState().switchUser(OWNER)
    renderAt('/registry')
    await screen.findByRole('heading', { name: 'No access' })
  })
})
