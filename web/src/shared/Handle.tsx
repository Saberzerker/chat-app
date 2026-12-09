/** A person's @username, or nothing for a demo account: its internal name (sb-<sandbox>-a) means nothing to people. The server sends `demo` only on /me, so the name pattern covers the rest. */
const DEMO_NAME = /^sb-[0-9a-f]{32}-[ab]$/

export function Handle({ user, className }: { user: { username: string; demo?: boolean }; className: string }) {
  if (user.demo || DEMO_NAME.test(user.username)) return null
  return <bdi className={className}>{user.username}</bdi>
}
