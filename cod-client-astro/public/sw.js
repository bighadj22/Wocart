/**
 * Shows the store's notifications (ADR 0028) and opens the page each is about.
 * It has no fetch handler: it never serves or caches a page of the dashboard.
 */

const FALLBACK = { title: "Wocart", body: "", navigate: "/orders" };

function readNotification(data) {
  try {
    const { notification } = data.json();
    return notification && notification.title ? notification : FALLBACK;
  } catch {
    return FALLBACK;
  }
}

self.addEventListener("push", (event) => {
  const { title, body, lang, dir, tag, navigate } = event.data ? readNotification(event.data) : FALLBACK;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      lang,
      dir,
      tag,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { navigate },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const asked = new URL((event.notification.data && event.notification.data.navigate) || FALLBACK.navigate, self.location.origin);
  const page = new URL(asked.pathname + asked.search, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url === page);
      return open ? open.focus() : self.clients.openWindow(page);
    }),
  );
});
