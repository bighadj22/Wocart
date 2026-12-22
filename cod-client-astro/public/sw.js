/**
 * Shows the store's notifications (ADR 0028) and opens the page each is about.
 * It has no fetch handler: it never serves or caches a page of the dashboard.
 */

const FALLBACK = { title: "Wocart", body: "", navigate: "/orders" };
const RING_WAIT_MS = 1500;

function readNotification(data) {
  try {
    const { notification } = data.json();
    return notification && notification.title ? notification : FALLBACK;
  } catch {
    return FALLBACK;
  }
}

/** Whether one open page rang for it, or will not have it ring: then it is shown without a second sound. A page that sleeps does not answer. */
function anOpenPageRang(id, event) {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((pages) => {
    if (pages.length === 0) return false;
    return new Promise((resolve) => {
      let waiting = pages.length;
      setTimeout(resolve, RING_WAIT_MS, false);
      for (const page of pages) {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ({ data }) => {
          waiting -= 1;
          if (data === true || waiting === 0) resolve(data === true);
        };
        page.postMessage({ type: "store-notification", id, event }, [port2]);
      }
    });
  });
}

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("push", (event) => {
  const { title, body, lang, dir, tag, navigate, data } = event.data ? readNotification(event.data) : FALLBACK;
  event.waitUntil(
    anOpenPageRang(tag, data && data.event)
      .catch(() => false)
      .then((silent) =>
        self.registration.showNotification(title, {
          body,
          lang,
          dir,
          tag,
          silent,
          icon: "/icons/icon-192.png",
          badge: "/icons/badge-96.png",
          data: { navigate },
        }),
      ),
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
