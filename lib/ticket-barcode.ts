import { toBuffer } from "bwip-js/node";

export function ticketScanCode(value: string) {
  const code = /^EG:([A-Za-z0-9_-]{43})$/.exec(value)?.[1];
  if (!code) return value;
  const decoded = Buffer.from(code, "base64url");
  return decoded.length === 32 && decoded.toString("base64url") === code
    ? decoded.toString("hex")
    : "";
}

export function barcodePng(code: string) {
  if (!/^[a-f0-9]{64}$/.test(code)) throw Error("Invalid gaming ticket code");
  return toBuffer({
    bcid: "code128",
    text: "EG:" + Buffer.from(code, "hex").toString("base64url"),
    scale: 3,
    height: 17,
    paddingwidth: 12,
    paddingheight: 4,
    backgroundcolor: "FFFFFF",
  });
}
