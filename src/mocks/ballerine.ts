// REQ: DEC-119 — stands in for Ballerine, where the workflow definitions live. The portal never registers or edits a
// workflow: the registry reads every definition here (registryService syncs whenever the registry is read).
//
// To see the behaviour in the mock:
//   - add a definition below (a new `workflowCode`), then open or reload Workflow Registry: it appears as a new version in
//     Draft, audited "Workflow registered" by SYSTEM;
//   - change a definition's `name`, `steps` or `tunable`, then reload: the version follows it, audited "Workflow updated"
//     by SYSTEM with the old and new value; flows on it follow it for new sessions.
// Status, Default for new merchants and Merchant access are portal settings and never come from here (DEC-56, DEC-57).
// Not handled (the backend prevents them): a definition removed from here keeps its version as it was, and a definition
// the portal cannot read (no code, no name, unknown step…) is skipped.
// Keys follow the draft contract OQ-39 (`registryRules.readDefinition`); other keys are kept and shown, not read.

const THRESHOLDS = ['FACE_MATCH', 'LIVENESS']

// REQ: DEC-58 — the FRS initial workflows. No W2.
export const BALLERINE_DEFINITIONS: readonly Record<string, unknown>[] = [
  { workflowCode: 'W1', name: 'ID + Selfie + Liveness', steps: ['DOCUMENT', 'SELFIE', 'LIVENESS'], tunable: THRESHOLDS },
  { workflowCode: 'W3', name: 'ID + Liveness', steps: ['DOCUMENT', 'LIVENESS'], tunable: THRESHOLDS },
  { workflowCode: 'W4', name: 'ID + Liveness + Risk Assessment', steps: ['DOCUMENT', 'LIVENESS', 'RISK'], tunable: THRESHOLDS },
  // REQ: DEC-107 — W5 = W4 with the risk minimums set per flow.
  { workflowCode: 'W5', name: 'ID + Liveness + component risk', steps: ['DOCUMENT', 'LIVENESS', 'RISK'], tunable: [...THRESHOLDS, 'RISK_MINIMUMS'] },
  { workflowCode: 'W6', name: 'ID + Liveness (next engine build)', steps: ['DOCUMENT', 'LIVENESS'], tunable: THRESHOLDS },
]

/** The mock Ballerine API. Only src/services and the seed read it. */
export const ballerine = {
  /** Every workflow definition, as the JSON the backend hands over. */
  definitions(): string[] {
    return BALLERINE_DEFINITIONS.map((d) => JSON.stringify(d, null, 2))
  },
}
