import { describe, expect, it } from 'vitest'
import { NOW, minutes, verification } from '@/test/factories'
import { fx } from '@/lib/ids'
import { decideSessionStart, latestVerification } from './caseSessions'

const ACTIVE = { status: 'ACTIVE' } as const
const RULES = { cooldownMin: 120, unsuccessfulCooldownMin: 30 }
const endedAt = (minAgo: number) => new Date(NOW.getTime() - minutes(minAgo)).toISOString()

describe('decideSessionStart: a create-session request with a Reference ID (DEC-113, DEC-26)', () => {
  it('Given no verification with that Reference ID in the project, then a new verification', () => {
    expect(decideSessionStart(undefined, ACTIVE, undefined, NOW)).toEqual({ kind: 'NEW_VERIFICATION' })
  })

  it('Given a flow that is not Active, then refused whatever the verification (DEC-95)', () => {
    expect(decideSessionStart(undefined, { status: 'RETIRING' }, undefined, NOW)).toMatchObject({ kind: 'REFUSED', code: 'FLOW_NOT_ACTIVE' })
  })

  it('Given the latest verification is Processing, Pending Review or Approved, then refused (OQ-38)', () => {
    expect(decideSessionStart({ status: 'PROCESSING', lastUpdatedAt: endedAt(1) }, ACTIVE, RULES, NOW)).toMatchObject({ kind: 'REFUSED', code: 'IN_PROGRESS' })
    expect(decideSessionStart({ status: 'PENDING_REVIEW', lastUpdatedAt: endedAt(1) }, ACTIVE, RULES, NOW)).toMatchObject({ kind: 'REFUSED', code: 'IN_REVIEW' })
    expect(decideSessionStart({ status: 'APPROVED', lastUpdatedAt: endedAt(1) }, ACTIVE, RULES, NOW)).toMatchObject({ kind: 'REFUSED', code: 'APPROVED' })
  })

  it('Given Rejected 60 min ago with a 120-min Rejected cooldown, then refused until the end + 120 min', () => {
    expect(decideSessionStart({ status: 'REJECTED', lastUpdatedAt: endedAt(60) }, ACTIVE, RULES, NOW)).toEqual({
      kind: 'REFUSED',
      code: 'COOLDOWN',
      message: 'Cooldown running.',
      allowedFrom: new Date(NOW.getTime() + minutes(60)).toISOString(),
    })
  })

  it('Given Unsuccessful 60 min ago, then the 30-min Unsuccessful cooldown applies (the status picks it), so a new verification starts', () => {
    expect(decideSessionStart({ status: 'UNSUCCESSFUL', lastUpdatedAt: endedAt(60) }, ACTIVE, RULES, NOW)).toEqual({ kind: 'NEW_VERIFICATION' })
    expect(decideSessionStart({ status: 'UNSUCCESSFUL', lastUpdatedAt: endedAt(10) }, ACTIVE, RULES, NOW)).toMatchObject({ kind: 'REFUSED', code: 'COOLDOWN' })
  })

  it('Given cooldown 0 (the default), then a Rejected or Unsuccessful Reference ID starts a new verification at once', () => {
    const none = { cooldownMin: 0, unsuccessfulCooldownMin: 0 }
    expect(decideSessionStart({ status: 'REJECTED', lastUpdatedAt: endedAt(0) }, ACTIVE, none, NOW).kind).toBe('NEW_VERIFICATION')
    expect(decideSessionStart({ status: 'UNSUCCESSFUL', lastUpdatedAt: endedAt(0) }, ACTIVE, none, NOW).kind).toBe('NEW_VERIFICATION')
  })
})

describe('latestVerification: the verification a create-session request is checked against (DEC-113, OQ-37)', () => {
  const ref = 'KYC-1'
  const first = verification({ verificationId: 'vrf_z', referenceId: ref, status: 'REJECTED', createdAt: endedAt(300) })
  const second = verification({ verificationId: 'vrf_a', referenceId: ref, status: 'PROCESSING', createdAt: endedAt(30) })
  const otherProject = verification({ verificationId: 'vrf_m', referenceId: ref, projectId: fx('PRJ-0002'), status: 'APPROVED', createdAt: endedAt(5) })

  it('Given two verifications of a Reference ID in the project, then the one created last, never by ID (DEC-97)', () => {
    expect(latestVerification([second, first, otherProject], fx('PRJ-0001'), ref)).toBe(second)
  })

  it('Given the Reference ID only in another project, then none: projects are isolated', () => {
    expect(latestVerification([otherProject], fx('PRJ-0001'), ref)).toBeUndefined()
    expect(latestVerification([first], fx('PRJ-0001'), 'KYC-2')).toBeUndefined()
  })
})
