import { askLocalSupabase } from './local'
import { buildServerImage } from './server'

// Runs once before every test run: asks the local Supabase for its values once, and builds the test server's image once.
export default async function globalSetup() {
  askLocalSupabase()
  buildServerImage()
}
