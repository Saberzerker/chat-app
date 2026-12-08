import { execFileSync } from 'node:child_process'

// Removes the demo accounts, their profiles and their chat from the LOCAL database, so other tests find it as before.
export function wipeDemoAccounts() {
  const sql = `delete from public.conversations where direct_key = 'a11ce000-0000-4000-8000-000000000001:b0b00000-0000-4000-8000-000000000002';
    delete from auth.users where id in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002');`
  execFileSync('docker', ['exec', 'supabase_db_chat-app', 'psql', '-U', 'postgres', '-c', sql], { stdio: 'ignore' })
}
