// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { routes } from '@/app/routes'
import type { Actor } from '@/domain/types'
import { db } from '@/mocks/mockDb'
import { devService } from '@/services/devService'
import { DEFAULT_DEV_FLAGS, useDevFlags } from '@/stores/devFlagsStore'
import { useSession } from '@/stores/sessionStore'
import { flowService } from '@/services/flowService'
import { resetAllToDefault } from '@/domain/flowSettings'
import { ADMIN, ALI, OWNER } from '@/test/factories'
import { fx } from '@/lib/ids'

const VANTAGE_OWNER: Actor = { userId: fx('USR-2026-0045'), fullName: 'Ahmad Faiz Bin Zulkifli' }

function renderAt(path: string) {
  // REQ: DEC-109 — the inner portal works on one project: the flow's.
  useSession.getState().selectProject(flow(path.split('?')[0].split('/').pop()!).projectId)
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}
const card = async (name: string) => within(await screen.findByRole('region', { name }))
const flow = (id: string) => db.state().flows.find((f) => f.flowId === id)!

beforeEach(async () => {
  useDevFlags.setState({ ...DEFAULT_DEV_FLAGS, simulateLatency: false })
  await devService.resetDemoData()
  useSession.getState().switchUser(OWNER)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Flow Detail (DEC-18, DEC-19, DEC-50, DEC-51)', () => {
  it('Given a preset is chosen, then the 0–100 band bar follows it', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    const liveness = await card('Liveness')
    expect(liveness.getByRole('img').getAttribute('aria-label')).toBe('Reject below 70 · Review 70 to 85 · Approve at 85 and above')
    fireEvent.click(liveness.getByRole('radio', { name: /High/ }))
    expect(liveness.getByRole('img').getAttribute('aria-label')).toBe('Reject below 80 · Review 80 to 92 · Approve at 92 and above')
    expect(liveness.queryByRole('radio', { name: /Advanced/ })).toBeNull() // Owner: no Advanced
  })

  it('Given the band bar, then a legend states each band and its range in text, and the General card says Description', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    const face = await card('Face match')
    fireEvent.click(face.getByRole('radio', { name: /High/ }))
    expect(face.getByText('below 90')).toBeTruthy()
    expect(face.getByText('90 to 97')).toBeTruthy()
    expect(face.getByText('97 and above')).toBeTruthy()
    expect(screen.getByLabelText('Description')).toBeTruthy()
    expect(screen.queryByText('Who this flow is for')).toBeNull()
  })

  it('Given an Active flow, then Save needs a reason; with one it creates W4-R3 for new sessions (DEC-51)', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    fireEvent.click((await card('Face match')).getByRole('radio', { name: /Low/ }))
    expect(screen.getByText(/Creates W4-R3 · applies to new sessions only/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save new revision' }))
    expect(await screen.findByText(/Reason for change is required/, { selector: '[role="alert"]' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Reason for change/), { target: { value: 'Too many good users sent to review' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save new revision' }))
    await waitFor(() => expect(flow(fx('FLW-0001')).revision).toBe(3))
    fireEvent.click(await screen.findByRole('button', { name: 'Version history' }))
    expect(within(await screen.findByRole('listitem', { name: 'W4-R3' })).getByText('Current')).toBeTruthy() // DEC-118
  })

  it('Given Retries allowed, then its own card per phase (no Selfie on W4), each stepper within 1–5 (DEC-108, OQ-03)', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    const r = await card('Retries allowed')
    expect(r.queryByLabelText('Selfie retries allowed')).toBeNull() // W4 has no selfie step
    expect(r.getByLabelText('Document (OCR) retries allowed').textContent).toBe('3')
    fireEvent.click(r.getByRole('button', { name: 'More Document (OCR) retries' }))
    fireEvent.click(r.getByRole('button', { name: 'More Document (OCR) retries' }))
    expect(r.getByLabelText('Document (OCR) retries allowed').textContent).toBe('5')
    expect((r.getByRole('button', { name: 'More Document (OCR) retries' }) as HTMLButtonElement).disabled).toBe(true)
    expect(r.getByText(/up to 6 submissions/)).toBeTruthy()
    expect(r.getByText(/Used up: Unsuccessful \(no usable ID image\)/)).toBeTruthy() // DEC-112
    expect(r.getByText(/Used up: the last result decides \(Pending Review or Rejected\)/)).toBeTruthy() // liveness never fails
    expect((await card('Face match')).queryByText(/Retries allowed/)).toBeNull() // not in the threshold card
  })

  it('Given a W1 flow, then Selfie retries too: a failed selfie or a face match below Auto-Pass uses one (DEC-108)', async () => {
    useSession.getState().switchUser(ADMIN)
    renderAt(`/flows/${fx('FLW-0005')}`)
    const r = await card('Retries allowed')
    expect(r.getByLabelText('Selfie retries allowed').textContent).toBe('3')
    expect(r.getByText(/A submitted selfie that fails its quality check, or a face match below Auto-Pass/)).toBeTruthy()
    expect(r.getByText(/Used up: Unsuccessful when no selfie was usable; otherwise the last face match decides/)).toBeTruthy() // DEC-112
  })

  it('Given the Cooldown card, then one field after Rejected and one after Unsuccessful; a change saves in a new revision (DEC-26, DEC-112)', async () => {
    renderAt(`/flows/${fx('FLW-0002')}`)
    const c = await card('Cooldown')
    expect((c.getByLabelText('Cooldown after Rejected (min)') as HTMLInputElement).value).toBe('120')
    const failed = c.getByLabelText('Cooldown after Unsuccessful (min)') as HTMLInputElement
    expect(failed.value).toBe('30')
    fireEvent.change(failed, { target: { value: '-5' } })
    fireEvent.change(screen.getByLabelText(/Reason for change/), { target: { value: 'Longer wait after unusable images' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save new revision' }))
    expect(await screen.findByText('Cooldown after Unsuccessful must be a whole number of minutes, 0 or more')).toBeTruthy()
    fireEvent.change(failed, { target: { value: '60' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save new revision' }))
    await waitFor(() => expect(flow(fx('FLW-0002')).settings.unsuccessfulCooldownMin).toBe(60))
    expect(flow(fx('FLW-0002')).settings.cooldownMin).toBe(120)
  })

  it('Given Advanced set by the platform, then the merchant sees a read-only chip; the Super admin edits the numbers (DEC-19)', async () => {
    useSession.getState().switchUser(VANTAGE_OWNER)
    renderAt(`/flows/${fx('FLW-0005')}`)
    const fm = await card('Face match')
    expect(fm.getByRole('radio', { name: /Advanced \(set by platform\)/ }).getAttribute('aria-checked')).toBe('true')
    expect(fm.queryByLabelText('Auto-Reject below')).toBeNull()
    cleanup()
    useSession.getState().switchUser(ADMIN)
    renderAt(`/flows/${fx('FLW-0005')}`)
    const admin = await card('Face match')
    fireEvent.change(admin.getByLabelText('Auto-Reject below'), { target: { value: '95' } })
    expect(admin.getByRole('img').getAttribute('aria-label')).toBe('Bands not valid yet')
    fireEvent.change(screen.getByLabelText(/Reason for change/), { target: { value: 'Testing invalid values' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save new revision' }))
    expect(await admin.findByText('Auto-Reject threshold must be lower than Auto-Pass threshold')).toBeTruthy()
  })

  it('Given the Draft "Tourist onboarding", then Activate is refused until an accepted document is chosen; then it activates as W4-R1; no session expiry field (DEC-50)', async () => {
    renderAt(`/flows/${fx('FLW-0003')}`)
    expect(await card('Accepted documents')).toBeTruthy()
    expect(screen.queryByLabelText(/Session expiry/)).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Activate' }))
    await waitFor(() => expect(flow(fx('FLW-0003')).status).toBe('DRAFT'))
    fireEvent.click(screen.getByLabelText('Passport'))
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(flow(fx('FLW-0003')).settings.acceptedDocuments).toEqual(['PASSPORT']))
    fireEvent.click(await screen.findByRole('button', { name: 'Activate' }))
    await waitFor(() => expect(flow(fx('FLW-0003'))).toMatchObject({ status: 'ACTIVE', revision: 1 }))
  })

  it('Given Developer info, then the sample request carries this flow\'s key in the header, and no flowId or redirectUrl (DEC-111, DEC-117)', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    const sample = (await screen.findByLabelText('Sample create-session request')).textContent!
    expect(sample).toContain('Authorization: Bearer <a secret key of this flow>')
    expect(sample).toContain('"referenceId"')
    expect(sample).not.toContain('flowId')
    expect(sample).not.toContain('redirectUrl')
  })

  it('Given a Retiring flow, then it is read-only', async () => {
    useSession.getState().switchUser(ADMIN)
    renderAt(`/flows/${fx('FLW-0008')}`)
    expect(await screen.findByText(/Retiring flows are read-only/)).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Save changes' })).toBeNull()
  })

  it('Given W4, then Risk shows, and no email requirement: the workflow handles it; W3 has no Risk (DEC-50, DEC-115)', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    expect(await card('Risk Assessment')).toBeTruthy()
    expect(screen.queryByText(/Email required/)).toBeNull()
    expect(screen.getByLabelText('Sample create-session request').textContent).not.toContain('email')
    cleanup()
    renderAt(`/flows/${fx('FLW-0004')}`)
    await card('Liveness')
    expect(screen.queryByRole('region', { name: 'Risk Assessment' })).toBeNull()
    expect(screen.queryByText(/Email required/)).toBeNull()
  })
})

describe('Flow Detail › Integration: the flow\'s API keys and webhook (DEC-117)', () => {
  it('Given the Owner, when a key is created, then its secret is shown once, the key is listed, and no revision is made', async () => {
    const revision = flow(fx('FLW-0001')).revision
    renderAt(`/flows/${fx('FLW-0001')}`)
    fireEvent.click((await card('API keys')).getByRole('button', { name: /Create key/ }))
    fireEvent.change(await screen.findByLabelText('Key name'), { target: { value: 'Staging' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create key' }))
    expect((await screen.findByLabelText('Secret')).textContent).toMatch(/^sk_mock_[0-9a-f]{32}$/)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect((within(screen.getByRole('region', { name: 'API keys' })).getByRole('rowheader', { name: 'Staging' }))).toBeTruthy())
    expect(db.state().apiKeys.find((k) => k.name === 'Staging')!.flowId).toBe(fx('FLW-0001'))
    expect(flow(fx('FLW-0001')).revision).toBe(revision) // REQ: DEC-51 — credentials are not a flow setting
  })

  it('Given the keys table, then Name, Key (masked secret), Created, Last used and one actions menu: no Key ID, no Status', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    const keys = await card('API keys')
    const row = (await keys.findByRole('rowheader', { name: 'Production' })).closest('tr')!
    expect(keys.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Name', 'Key', 'Created', 'Last used', 'Actions'])
    expect(row.textContent).toMatch(/sk_mock_…[0-9a-f]{4}/)
    expect(row.textContent).not.toContain('key_')
    expect(within(row).getByRole('button', { name: 'Actions for Production' })).toBeTruthy()
  })

  it('Given Revoke from the actions menu, then the key leaves the list (the Audit Log keeps it)', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderAt(`/flows/${fx('FLW-0001')}`)
    const keys = await card('API keys')
    fireEvent.click(await keys.findByRole('button', { name: 'Actions for Production' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /Revoke/ }))
    expect(await keys.findByText('No API keys yet. Create one to start sessions on this flow.')).toBeTruthy()
    expect(db.state().audit.at(-1)).toMatchObject({ action: 'API_KEY_REVOKED', details: { flowName: 'Malaysian onboarding', name: 'Production' } })
  })

  it('Given an http:// webhook, then the field error shows', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    const webhook = await card('Webhook')
    fireEvent.change(await webhook.findByLabelText('Endpoint URL (HTTPS)'), { target: { value: 'http://hooks.example' } })
    fireEvent.click(webhook.getByRole('button', { name: 'Save webhook' }))
    expect((await webhook.findByRole('alert')).textContent).toBe('Webhook URL must start with https://')
  })

  it('Given the webhook, then the sample delivery names the case and the flow, with no personal data (DEC-55)', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    const sample = JSON.parse((await (await card('Webhook')).findByLabelText('Sample webhook delivery')).textContent!)
    expect(Object.keys(sample)).toEqual(['event', 'verificationId', 'flowId', 'referenceId', 'status', 'lastUpdatedBy', 'occurredAt'])
  })

  it('Given a Draft flow, then keys can be made now and sessions start once it is activated', async () => {
    renderAt(`/flows/${fx('FLW-0003')}`)
    expect(await screen.findByText(/Draft: you can create keys and set the webhook now/)).toBeTruthy()
    expect((await card('API keys')).getByRole('button', { name: /Create key/ })).toBeTruthy()
  })

  it('Given the Super admin on another merchant\'s flow, then keys can be managed (DEC-75)', async () => {
    useSession.getState().switchUser(ADMIN)
    renderAt(`/flows/${fx('FLW-0005')}`)
    expect(await (await card('API keys')).findByRole('button', { name: /Create key/ })).toBeTruthy()
  })
})

describe('Flow Detail › Version history, view, restore (DEC-118)', () => {
  const radio = async (check: string, preset: RegExp) => (await card(check)).getByRole('radio', { name: preset })

  it('Given an Active flow, then Version history lists its revisions newest first, the newest marked Current with no View; the History card is gone', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Version history' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect([...dialog.getByRole('list', { name: 'Versions' }).querySelectorAll(':scope > li')].map((li) => li.getAttribute('aria-label'))).toEqual(['W4-R2', 'W4-R1'])
    const r2 = within(dialog.getByRole('listitem', { name: 'W4-R2' }))
    expect(r2.getByText('Current')).toBeTruthy()
    expect(r2.getByText('“Tighten face match and liveness after a fraud review”')).toBeTruthy()
    expect(r2.queryByRole('button', { name: /View/ })).toBeNull()
    expect(dialog.getByRole('button', { name: 'View W4-R1' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'History' })).toBeNull()
  })

  it('Given a Draft, then Version history is disabled with the reason (DEC-78)', async () => {
    renderAt(`/flows/${fx('FLW-0003')}`)
    expect((await screen.findByRole('button', { name: 'Version history' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('No versions yet: activating records W4-R1')).toBeTruthy()
  })

  it('Given View on W4-R1, then that revision read-only with a strip, in the URL; the save bar, Integration, Retire and Duplicate are hidden; Back to current returns', async () => {
    const router = renderAt(`/flows/${fx('FLW-0001')}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Version history' }))
    fireEvent.click(await screen.findByRole('button', { name: 'View W4-R1' }))
    const strip = within(await screen.findByRole('region', { name: 'Viewing W4-R1' }))
    expect(strip.getByText(/\(read-only\)/)).toBeTruthy()
    expect(router.state.location.search).toBe('?revision=1')
    expect((await radio('Face match', /Low/)).getAttribute('aria-checked')).toBe('true')
    expect(((await radio('Face match', /High/)).closest('fieldset') as HTMLFieldSetElement).disabled).toBe(true)
    expect(screen.queryByRole('region', { name: 'Save changes' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'API keys' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retire' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Duplicate' })).toBeNull()
    fireEvent.click(strip.getByRole('button', { name: 'Back to current' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Viewing W4-R1' })).toBeNull())
    expect((await radio('Face match', /Standard/)).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('region', { name: 'Save changes' })).toBeTruthy()
  })

  it('Given a link with ?revision=1, then view mode opens; an unknown number shows the current settings', async () => {
    renderAt(`/flows/${fx('FLW-0001')}?revision=1`)
    expect(await screen.findByRole('region', { name: 'Viewing W4-R1' })).toBeTruthy()
    cleanup()
    renderAt(`/flows/${fx('FLW-0001')}?revision=9`)
    expect((await radio('Face match', /Standard/)).getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByRole('region', { name: /Viewing/ })).toBeNull()
  })

  it('Given Restore on W4-R1, then its settings and "Restored from W4-R1: " fill the form; Save creates W4-R3 (a new revision, DEC-51)', async () => {
    renderAt(`/flows/${fx('FLW-0001')}?revision=1`)
    fireEvent.click(within(await screen.findByRole('region', { name: 'Viewing W4-R1' })).getByRole('button', { name: 'Restore this version…' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: /Viewing/ })).toBeNull())
    expect((await radio('Liveness', /Low/)).getAttribute('aria-checked')).toBe('true')
    const reason = screen.getByLabelText(/Reason for change/) as HTMLInputElement
    expect(reason.value).toBe('Restored from W4-R1: ')
    expect(flow(fx('FLW-0001')).revision).toBe(2) // nothing saved yet
    fireEvent.change(reason, { target: { value: 'Restored from W4-R1: fraud review closed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save new revision' }))
    await waitFor(() => expect(flow(fx('FLW-0001'))).toMatchObject({ revision: 3, settings: { checks: { LIVENESS: { threshold: { preset: 'LOW' } } } } }))
  })

  it('Given a revision with the current settings, then Restore is disabled with "Same as the current settings"', async () => {
    const { flow: f, revisions } = await flowService.get(fx('FLW-0001'), OWNER)
    await flowService.save(fx('FLW-0001'), { name: f.name, description: f.description, settings: revisions[0].settings }, 'Back to the R1 settings', OWNER)
    renderAt(`/flows/${fx('FLW-0001')}?revision=1`)
    const strip = within(await screen.findByRole('region', { name: 'Viewing W4-R1' }))
    expect((strip.getByRole('button', { name: 'Restore this version…' }) as HTMLButtonElement).disabled).toBe(true)
    expect(strip.getByText('Same as the current settings')).toBeTruthy()
  })

  it('Given a Reviewer (Flows View only), then they can view a revision but not restore it', async () => {
    useSession.getState().switchUser(ALI)
    renderAt(`/flows/${fx('FLW-0001')}?revision=1`)
    const strip = within(await screen.findByRole('region', { name: 'Viewing W4-R1' }))
    expect(strip.queryByRole('button', { name: /Restore/ })).toBeNull()
    expect(strip.getByRole('button', { name: 'Back to current' })).toBeTruthy()
  })

  it('Given unsaved edits, when View is chosen, then "Discard unsaved changes?" first; Cancel keeps the edits', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderAt(`/flows/${fx('FLW-0001')}`)
    fireEvent.click(await radio('Face match', /High/))
    fireEvent.click(screen.getByRole('button', { name: 'Version history' }))
    fireEvent.click(await screen.findByRole('button', { name: 'View W4-R1' }))
    expect(confirm).toHaveBeenCalledWith('Discard unsaved changes?')
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' })[0])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('region', { name: /Viewing/ })).toBeNull()
    expect((await radio('Face match', /High/)).getAttribute('aria-checked')).toBe('true')
  })

  it('Given edits, then the save bar counts them and Review lists each from → to', async () => {
    renderAt(`/flows/${fx('FLW-0001')}`)
    fireEvent.click(await radio('Face match', /High/))
    fireEvent.click(within(screen.getByRole('region', { name: 'Save changes' })).getByRole('button', { name: 'Review' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Changes to save' }))
    expect(dialog.getByText(/^Face match threshold: Standard \(reject < \d+, approve ≥ \d+\) → High \(reject < 90, approve ≥ 97\)$/)).toBeTruthy()
    expect(screen.getByText(/^1 change ·/)).toBeTruthy()
  })
})

describe('Flow Detail › defaults and Reset all to default (DEC-118)', () => {
  const resetAll = () => screen.findByRole('button', { name: 'Reset all to default' }) as Promise<HTMLButtonElement>

  it('Given the cards, then "Standard · default" and grey "Default: n" hints, with no "Changed from default" label or ⋯ menu', async () => {
    renderAt(`/flows/${fx('FLW-0002')}`) // cooldowns 120 / 30
    expect((await card('Face match')).getByRole('radio', { name: /Standard · default/ })).toBeTruthy()
    expect((await card('Retries allowed')).getAllByText('Default: 3')).toHaveLength(2) // W4: Document and Liveness
    expect((await card('Cooldown')).getAllByText(/Default: 0\./)).toHaveLength(2)
    expect(screen.queryByText('Changed from default')).toBeNull()
    expect(screen.queryByRole('button', { name: /actions$/ })).toBeNull()
  })

  it('Given a flow off its defaults, when Reset all to default, then the defaults and "Reset to defaults: " fill the form; nothing is saved until Save', async () => {
    renderAt(`/flows/${fx('FLW-0002')}`)
    fireEvent.click(await resetAll())
    const c = await card('Cooldown')
    expect((c.getByLabelText('Cooldown after Rejected (min)') as HTMLInputElement).value).toBe('0')
    expect((c.getByLabelText('Cooldown after Unsuccessful (min)') as HTMLInputElement).value).toBe('0')
    expect((screen.getByLabelText(/Reason for change/) as HTMLInputElement).value).toBe('Reset to defaults: ')
    expect(flow(fx('FLW-0002')).settings.cooldownMin).toBe(120) // saved only with Save
    expect((await resetAll()).disabled).toBe(true)
    expect(screen.getByText('Already at the defaults')).toBeTruthy()
  })

  it('Given a W5 flow with its own risk minimums, then Reset all puts 50 back in each category', async () => {
    renderAt(`/flows/${fx('FLW-0014')}`)
    const risk = await card('Risk Assessment')
    expect(risk.getAllByText('Default: 50')).toHaveLength(4)
    fireEvent.click(await resetAll())
    for (const c of ['EXIF Score', 'Noise Score', 'Email Validity Score', 'OSINT Score']) expect((risk.getByLabelText(`${c} minimum`) as HTMLInputElement).value).toBe('50')
  })

  it('Given a flow already at its defaults, then Reset all is disabled with "Already at the defaults"', async () => {
    const { flow: f, entry } = await flowService.get(fx('FLW-0002'), OWNER)
    await flowService.save(fx('FLW-0002'), { name: f.name, description: f.description, settings: resetAllToDefault(f.settings, entry) }, 'Back to the defaults', OWNER)
    renderAt(`/flows/${fx('FLW-0002')}`)
    expect((await resetAll()).disabled).toBe(true)
  })

  it('Given a Reviewer (Flows View only) or view mode, then no Reset all to default', async () => {
    useSession.getState().switchUser(ALI)
    renderAt(`/flows/${fx('FLW-0002')}`)
    await card('Cooldown')
    expect(screen.queryByRole('button', { name: 'Reset all to default' })).toBeNull()
    cleanup()
    useSession.getState().switchUser(OWNER)
    renderAt(`/flows/${fx('FLW-0001')}?revision=1`)
    expect(await screen.findByRole('region', { name: 'Viewing W4-R1' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Reset all to default' })).toBeNull()
  })
})
