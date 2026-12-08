import { removeServer, stopServer } from './server'

// Runs after every test run, even a failed one, so the test server is always left down.
export default async function globalTeardown() {
  await stopServer()
  await removeServer()
}
