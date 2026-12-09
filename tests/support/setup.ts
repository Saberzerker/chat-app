import { askLocalSupabase } from './local'
import { buildServerImage, removeServer } from './server'

// Runs once before every test run: asks the local Supabase for its values once, and builds the test server's image once.
export default async function globalSetup() {
  askLocalSupabase()
  await removeServer() // one left by a killed run, maybe from another worktree, would be reused as if it were ours
  buildServerImage()
}
