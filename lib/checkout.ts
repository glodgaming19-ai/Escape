import QRCode from "qrcode";
import { famGatewayEnabled } from "./famgateway";
import { localMode } from "./db";

export const checkoutMode = () => {
  if (localMode()) return "test" as const;
  if (famGatewayEnabled()) return "gateway" as const;
  if (process.env.FAMGATEWAY_API_KEY) return "none" as const;
  return /^[a-z0-9][a-z0-9._-]{1,100}@[a-z0-9][a-z0-9.-]{1,40}$/i.test(
    process.env.ESCAPE_UPI_ID ?? "",
  )
    ? ("upi" as const)
    : ("none" as const);
};

export async function paymentInstructions(total: number, reference: string) {
  const mode = checkoutMode();
  if (mode === "none" || mode === "gateway") return null;
  if (mode === "test") return { mode, uri: null, qr: null };
  const uri =
    "upi://pay?" +
    new URLSearchParams({
      pa: process.env.ESCAPE_UPI_ID!,
      pn: "Escape Gaming Arena",
      am: (total / 100).toFixed(2),
      cu: "INR",
      tr: reference,
      tn: reference,
    })
      .toString()
      .replaceAll("+", "%20");
  try {
    return {
      mode,
      uri,
      qr: await QRCode.toDataURL(uri, { width: 240, margin: 2 }),
    };
  } catch {
    return { mode, uri, qr: null };
  }
}

export async function gatewayInstructions(intent: string) {
  const qr = await QRCode.toDataURL(intent, { width: 240, margin: 2 });
  return { mode: "gateway" as const, uri: intent, qr };
}
