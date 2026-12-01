self.addEventListener("push", (event) => {
  if (!event.data) return;
  const data = event.data.json();
  event.waitUntil(
    self.registration.showNotification("Escape Gaming Arena", {
      body: String(data.message),
      tag: "escape-alert-" + String(data.id),
      icon: "/escape-icon.png",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => {
        const admin = windows.find(
          (client) => new URL(client.url).pathname === "/admin",
        );
        return admin ? admin.focus() : self.clients.openWindow("/admin");
      }),
  );
});
