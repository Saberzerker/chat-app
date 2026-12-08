import { execFileSync } from 'node:child_process'

// Removes the demo accounts, their profiles and their chat from the LOCAL database, so other tests find it as before.
export function wipeDemoAccounts() {
  const sql = `delete from public.conversations where direct_key = 'a11ce000-0000-4000-8000-000000000001:b0b00000-0000-4000-8000-000000000002';
    delete from auth.users where id in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002');`
  execFileSync('docker', ['exec', 'supabase_db_chat-app', 'psql', '-U', 'postgres', '-c', sql], { stdio: 'ignore' })
}

// Removes every chat from the LOCAL database (the tests' own), so a user can be deleted afterwards.
export function wipeChats() {
  execFileSync('docker', ['exec', 'supabase_db_chat-app', 'psql', '-U', 'postgres', '-c', 'delete from public.conversations;'], { stdio: 'ignore' })
}

// Logs Bob in once, which creates his profile, so someone can find him by name. (Call wipeDemoAccounts afterwards.)
export async function ensureBob(apiPort: number) {
  const r = await fetch(`http://127.0.0.1:${apiPort}/api/v1/auth/demo`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' }, body: JSON.stringify({ username: 'bob' }) })
  if (!r.ok) throw new Error(`could not create Bob (${r.status})`)
}
