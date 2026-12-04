#!/usr/bin/env node
// audit-signatures.mjs
// The CI's dependency signatures check: `npm audit signatures`, run again on a
// network or registry error, never on a signature that does not verify.
// TEMPORARY: until npm's registry stops answering 200 `OK` for an attestation
// (#199); the workflows then run `npm audit signatures` again.
import { setTimeout as sleep } from 'node:timers/promises'

import { auditSignatures, npmAuditSignatures } from './lib/audit-signatures.mjs'

// No main-module guard: one that misses (a symlinked path) would leave the step green unchecked.
process.exitCode = await auditSignatures(npmAuditSignatures, sleep)
