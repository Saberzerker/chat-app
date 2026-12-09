import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { dbContainer } from '../support/realtime'

// Runs supabase/tests/realtime_rules.sql (each refusal has an allowed control beside it) in the local database.
test('the Realtime policies on chat:{id} and presence:{id} allow members and refuse everyone else', () => {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase', 'tests', 'realtime_rules.sql')
  const out = execFileSync('docker', ['exec', '-i', dbContainer(), 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'], { input: readFileSync(file), encoding: 'utf8' })
  expect(out).toContain('realtime rules: all passed')
})
