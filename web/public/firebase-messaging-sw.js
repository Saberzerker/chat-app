// Shows a push when the app is closed. Plain service worker: the CSP allows no script from outside, so no Firebase code here.
// The server sends a Firebase message with a title and body (never message text) and data {conversation_id}.
self.addEventListener('push', (event) => {
  let p = {}
  try {
    p = event.data ? event.data.json() : {}
  } catch {
    return
  }
  const n = p.notification || {}
  const data = p.data || {}
  if (!n.title) return
  event.waitUntil(self.registration.showNotification(n.title, { body: n.body || '', data, tag: data.conversation_id }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const id = event.notification.data && event.notification.data.conversation_id
  const url = id ? '/chats/' + encodeURIComponent(id) : '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
      const open = all.find((c) => new URL(c.url).origin === self.location.origin)
      return open ? open.focus().then((c) => c.navigate(url)) : self.clients.openWindow(url)
    }),
  )
})
