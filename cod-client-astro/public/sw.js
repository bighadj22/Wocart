/**
 * Shows the store's notifications (ADR 0028) and opens the page each is about.
 * It has no fetch handler: it never serves or caches a page of the dashboard.
 */

const FALLBACK = { title: "Wocart", body: "", navigate: "/orders" };
const ANSWER_WAIT_MS = 1500;
/** Many orders given at once ring once, not once each; a test always rings. */
const BURST_MS = 4000;
let rangAt = 0;
/** Safari takes the permission back from a site that shows nothing for a message; Chrome and Firefox let a page in use show it instead. */
const PAGE_MAY_SHOW_IT = /Chrom|Firefox/.test(self.navigator.userAgent);

function readNotification(data) {
  try {
    const { notification } = data.json();
    return notification && notification.title ? notification : FALLBACK;
  } catch {
    return FALLBACK;
  }
}

/**
 * What the open pages did with it. `quiet`: one rang, or will not have it ring,
 * so it is shown without a second sound. `shown`: the page the person is using
 * shows it. A page that sleeps does not answer.
 */
function tellOpenPages(id, event) {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((pages) => {
    const done = { quiet: false, shown: false };
    if (pages.length === 0) return done;
    const inUse = pages.some((page) => page.focused);
    return new Promise((resolve) => {
      let waiting = pages.length;
      setTimeout(resolve, ANSWER_WAIT_MS, done);
      for (const page of pages) {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ({ data }) => {
          waiting -= 1;
          done.quiet ||= data.quiet;
          done.shown ||= data.shown;
          if (waiting === 0 || (done.quiet && (done.shown || !inUse))) resolve(done);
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
    tellOpenPages(tag, data && data.event)
      .catch(() => ({ quiet: false, shown: false }))
      .then(({ quiet, shown }) => {
        if (PAGE_MAY_SHOW_IT && quiet && shown) return;
        const silent = quiet || (Boolean(data && data.event) && Date.now() - rangAt < BURST_MS);
        if (!silent) rangAt = Date.now();
        return self.registration.showNotification(title, {
          body,
          lang,
          dir,
          tag,
          silent,
          icon: "/icons/icon-192.png",
          badge: "/icons/badge-96.png",
          data: { navigate },
        });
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
