// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ballerine } from '@/mocks/ballerine'
import { db } from '@/mocks/mockDb'
import { ADMIN, ALI, NOW, OWNER } from '@/test/factories'
import { auditService } from './auditService'
import { devService } from './devService'
import { isServiceError } from './errors'
import { flowService } from './flowService'
import { registryService } from './registryService'
import { fx } from '@/lib/ids'
import { DEFAULT_RISK_MINIMUMS } from '@/domain/openQuestions'

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  await devService.resetDemoData()
})
afterEach(() => {
  vi.restoreAllMocks()
})

async function expectError(p: Promise<unknown>, code: string, message?: string | RegExp) {
  const e = await p.then(
    () => undefined,
    (err: unknown) => err,
  )
  expect(isServiceError(e), 'expected a ServiceError').toBe(true)
  expect(e).toMatchObject({ code })
  if (message) expect((e as Error).message).toMatch(message)
}

const entry = (code: string) => db.state().registry.find((e) => e.code === code)!
// REQ: DEC-119 — a workflow definition as Ballerine hands it over.
const def = (code: string, name: string, steps: string[], tunable = ['FACE_MATCH', 'LIVENESS']) => JSON.stringify({ workflowCode: code, name, steps, tunable })
/** Ballerine now holds these definitions besides (or instead of) the seeded ones with the same code. */
function inBallerine(...defs: string[]) {
  const codes = defs.map((d) => JSON.parse(d).workflowCode)
  const seeded = ballerine.definitions().filter((d) => !codes.includes(JSON.parse(d).workflowCode))
  vi.spyOn(ballerine, 'definitions').mockReturnValue([...seeded, ...defs])
}

describe('registryService access (DEC-70)', () => {
  it('Given the Super admin, then every version with the number of flows using it; anyone else is refused', async () => {
    const rows = await registryService.list(ADMIN)
    expect(rows.map((r) => r.code)).toEqual(['W1', 'W3', 'W4', 'W5', 'W6'])
    expect(rows.find((r) => r.code === 'W4')!.flowsUsing).toBe(db.state().flows.filter((f) => f.workflowVersion === 'W4').length)
    await expectError(registryService.list(OWNER), 'FORBIDDEN')
  })

  it('Given a flow creator, then only Active versions are offered, with what the portal read but not the JSON itself (DEC-56, DEC-115)', async () => {
    const versions = await registryService.listSelectable(OWNER)
    expect(versions.map((v) => v.code)).toEqual(['W1', 'W3', 'W4', 'W5'])
    expect(versions[0]).toEqual({ code: 'W1', name: 'ID + Selfie + Liveness', phases: ['ID_CAPTURE', 'SELFIE_CAPTURE', 'LIVENESS_CHECK'], faceMatchMethod: 'ID_VS_SELFIE', configurableChecks: ['FACE_MATCH', 'LIVENESS'], riskMinimumsPerFlow: false, isDefault: true })
    expect(JSON.stringify(versions)).not.toContain('workflowCode')
    await expectError(registryService.listSelectable(ALI), 'FORBIDDEN') // Reviewer and Viewer only
  })
})

describe('registryService flows using a version (DEC-85)', () => {
  it('Given W3, then the flows on it with their project and merchant', async () => {
    const flows = await registryService.flowsUsing('W3', ADMIN)
    expect(flows.map((f) => f.flowId).sort()).toEqual(db.state().flows.filter((f) => f.workflowVersion === 'W3').map((f) => f.flowId).sort())
    expect(flows.find((f) => f.flowId === fx('FLW-0004'))).toMatchObject({ projectName: 'SME app', merchantName: 'Atoz Software Tech' })
  })
})

describe('registryService read from Ballerine (DEC-119)', () => {
  it('Given the seeded registry, then it matches Ballerine and reading it writes nothing', async () => {
    const before = db.state().audit.length
    await registryService.list(ADMIN)
    expect(db.state().audit.length).toBe(before)
    expect('register' in registryService || 'update' in registryService).toBe(false) // no Register version, no Edit
  })

  it('Given a new definition in Ballerine, when the registry is read, then W7 appears in Draft, audited by SYSTEM (Super admin only), and nobody can build on it', async () => {
    inBallerine(def('W7', 'W4 + document liveness', ['DOCUMENT', 'LIVENESS', 'RISK']))
    const w7 = (await registryService.list(ADMIN)).find((r) => r.code === 'W7')
    expect(w7).toMatchObject({ name: 'W4 + document liveness', status: 'DRAFT', isDefault: false, flowsUsing: 0, phases: ['ID_CAPTURE', 'LIVENESS_CHECK', 'RISK_ASSESSMENT'], registeredBy: 'SYSTEM', updatedBy: 'SYSTEM' })
    const registered = (await auditService.list({ actions: ['WORKFLOW_REGISTERED'] }, ADMIN)).items
    expect(registered).toHaveLength(1)
    expect(registered[0]).toMatchObject({ actor: { kind: 'SYSTEM' }, details: { code: 'W7', status: 'DRAFT' } })
    expect((await auditService.list({ actions: ['WORKFLOW_REGISTERED'] }, OWNER)).total).toBe(0)
    await registryService.list(ADMIN)
    expect((await auditService.list({ actions: ['WORKFLOW_REGISTERED'] }, ADMIN)).total).toBe(1) // found once
    expect((await registryService.listSelectable(ADMIN, fx('MER-0002'))).map((v) => v.code)).not.toContain('W7')
  })

  it('Given W4 changed in Ballerine, then W4 follows it as it is (no reason), stays Active, audited by SYSTEM with the old and new JSON; flows on W3 get the risk default when W3 gains RISK (DEC-115)', async () => {
    const before = entry('W4').definition
    inBallerine(def('W4', 'ID + Selfie + Liveness + Risk', ['DOCUMENT', 'SELFIE', 'LIVENESS', 'RISK']), def('W3', 'ID + Liveness', ['DOCUMENT', 'LIVENESS', 'RISK']))
    await registryService.list(ADMIN)
    expect(entry('W4')).toMatchObject({ name: 'ID + Selfie + Liveness + Risk', status: 'ACTIVE', phases: ['ID_CAPTURE', 'SELFIE_CAPTURE', 'LIVENESS_CHECK', 'RISK_ASSESSMENT'], faceMatchMethod: 'ID_VS_SELFIE', updatedBy: 'SYSTEM' })
    const updated = (await auditService.list({ actions: ['WORKFLOW_UPDATED'] }, ADMIN)).items.find((e) => e.details.code === 'W4')!
    expect(updated.actor).toEqual({ kind: 'SYSTEM' })
    expect(updated.details.changes).toEqual([
      { field: 'name', from: 'ID + Liveness + Risk Assessment', to: 'ID + Selfie + Liveness + Risk' },
      { field: 'definition', from: JSON.stringify(JSON.parse(before)), to: def('W4', 'ID + Selfie + Liveness + Risk', ['DOCUMENT', 'SELFIE', 'LIVENESS', 'RISK']) },
    ])
    expect((await flowService.get(fx('FLW-0004'), ADMIN)).flow.settings.risk).toEqual({ enabled: true, minimums: DEFAULT_RISK_MINIMUMS })
  })

  it('Given a Draft W7 from Ballerine, then any status with a reason; Internal testing for internal users only, then Active for everyone (DEC-56)', async () => {
    inBallerine(def('W7', 'Next', ['DOCUMENT', 'LIVENESS']))
    await registryService.list(ADMIN)
    expect(await registryService.changeStatus('W7', 'INTERNAL_TESTING', 'Engine build ready', ADMIN)).toMatchObject({ status: 'INTERNAL_TESTING', updatedBy: ADMIN.fullName })
    expect(entry('W7').activatedAt).toBeUndefined()
    expect((await registryService.listSelectable(OWNER)).map((v) => v.code)).not.toContain('W7') // merchants never see Internal testing
    expect((await registryService.listSelectable(ADMIN, fx('MER-0002'))).map((v) => v.code)).toContain('W7')
    expect(await registryService.changeStatus('W7', 'ACTIVE', 'Ready for everyone', ADMIN)).toMatchObject({ status: 'ACTIVE', activatedAt: NOW.toISOString() })
    expect((await registryService.listSelectable(OWNER)).map((v) => v.code)).toContain('W7')
    expect(await registryService.changeStatus('W7', 'DRAFT', 'Pulled back', ADMIN)).toMatchObject({ status: 'DRAFT' })
  })
})

describe('registryService portal settings (DEC-56, DEC-57)', () => {
  it('Given W5 in Limited release for Atoz, then Atoz users may choose it, internal users too, and ticking Vantage gives Vantage access, audited; other statuses have no Merchant access (DEC-56, DEC-119)', async () => {
    expect(entry('W5')).toMatchObject({ status: 'LIMITED_RELEASE', accessMerchantIds: [fx('MER-0001')] })
    expect((await registryService.listSelectable(OWNER)).map((v) => v.code)).toContain('W5')
    expect((await registryService.listSelectable(ADMIN, fx('MER-0002'))).map((v) => v.code)).toContain('W5')
    await registryService.setMerchantAccess('W5', [fx('MER-0001'), fx('MER-0002')], ADMIN)
    expect(entry('W5')).toMatchObject({ accessMerchantIds: [fx('MER-0001'), fx('MER-0002')], updatedBy: ADMIN.fullName })
    expect((await auditService.list({ actions: ['WORKFLOW_UPDATED'] }, ADMIN)).items[0]).toMatchObject({ actor: { kind: 'USER' }, details: { code: 'W5', changes: [{ field: 'accessMerchantIds', from: 'Atoz Software Tech' }] } })
    await expectError(registryService.setMerchantAccess('W5', [fx('MER-0002'), fx('MER-0001')], ADMIN), 'VALIDATION', 'There are no changes to save.')
    await expectError(registryService.setMerchantAccess('W4', [fx('MER-0001')], ADMIN), 'VALIDATION', 'Merchant access applies only while the version is in Limited release.')
    await expectError(registryService.setMerchantAccess('W5', [], OWNER), 'FORBIDDEN')
  })

  it('Given the default moves to W3, then W1 can be deprecated and is no longer offered for new flows; W3 cannot be deprecated', async () => {
    await registryService.setDefault('W3', ADMIN)
    expect(db.state().registry.filter((e) => e.isDefault).map((e) => e.code)).toEqual(['W3'])
    await expectError(registryService.changeStatus('W3', 'DEPRECATED', 'Replaced', ADMIN), 'VALIDATION', 'Set another version as default first: the default for new merchants must stay Active.')
    await registryService.changeStatus('W1', 'DEPRECATED', 'Replaced by W3', ADMIN)
    await expectError(flowService.create(fx('PRJ-0001'), { name: 'Old style', description: '', workflowVersion: 'W1' }, OWNER), 'VALIDATION', 'Choose a workflow version available to this merchant.')
    expect((await auditService.list({ actions: ['WORKFLOW_DEFAULT_CHANGED'] }, ADMIN)).items[0].details.changes).toEqual([{ field: 'Default for new merchants', from: 'W1', to: 'W3' }])
  })
})
