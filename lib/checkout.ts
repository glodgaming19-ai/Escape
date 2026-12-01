import QRCode from "qrcode";
import { famGatewayAcceptingPayments } from "./famgateway";
import { localMode } from "./db";

export function checkoutMode() {
  if (localMode()) return "test" as const;
  return famGatewayAcceptingPayments()
    ? ("gateway" as const)
    : ("none" as const);
}

export function testPaymentInstructions() {
  return localMode() ? { mode: "test" as const, uri: null, qr: null } : null;
}

export async function gatewayInstructions(intent: string) {
  const qr = await QRCode.toDataURL(intent, { width: 240, margin: 2 });
  return { mode: "gateway" as const, uri: intent, qr };
}
