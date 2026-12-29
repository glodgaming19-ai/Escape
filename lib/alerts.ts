import { sendNotification } from "web-push";
import { db } from "./db";

export function pushPublicKey() {
  return process.env.VAPID_PUBLIC_KEY &&
    process.env.VAPID_PRIVATE_KEY &&
    process.env.VAPID_SUBJECT
    ? process.env.VAPID_PUBLIC_KEY
    : null;
}

export function trustedPushEndpoint(input: string) {
  try {
    const url = new URL(input);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      ([
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "push.services.mozilla.com",
        "web.push.apple.com",
      ].includes(url.hostname) ||
        url.hostname.endsWith(".notify.windows.com"))
    );
  } catch {
    return false;
  }
}

export async function sendAlerts() {
  const publicKey = pushPublicKey();
  if (!publicKey) return 0;
  const client = db();
  const { data, error } = await client.rpc("arena_claim_alerts");
  if (error) throw Error("Could not claim browser alerts.");
  const pushes = Array.isArray(data) ? data : [];
  let delivered = 0;
  await Promise.all(
    pushes.map(async (delivery) => {
      if (!trustedPushEndpoint(delivery.subscription?.endpoint)) return;
      try {
        await sendNotification(
          delivery.subscription,
          JSON.stringify({
            message: delivery.message,
            id: delivery.notification,
          }),
          {
            TTL: 300,
            topic: "escape-" + delivery.notification,
            timeout: 6500,
            vapidDetails: {
              subject: process.env.VAPID_SUBJECT!,
              publicKey,
              privateKey: process.env.VAPID_PRIVATE_KEY!,
            },
          },
        );
        await client
          .from("push_deliveries")
          .update({ delivered_at: new Date().toISOString() })
          .eq("id", delivery.id);
        delivered++;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 410 || status === 404)
          await client
            .from("push_subscriptions")
            .delete()
            .eq("id", delivery.subscriptionId);
      }
    }),
  );
  return delivered;
}
