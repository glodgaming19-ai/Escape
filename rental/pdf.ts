import { productionSite } from "../lib/site";
import type { Order } from "./engine";
import { balance, charge } from "./ledger";
import { stamp, money, policyNames } from "./catalog";
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";
export async function rentalPdf(o: Order, kind: string) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(
    await readFile("public/document-fonts/NotoSans-Regular.ttf"),
    { subset: true },
  );
  const logo = await pdf.embedPng(
    await readFile("public/escape-ticket-logo.png"),
  );
  let page = pdf.addPage(),
    y = 800;
  page.drawImage(logo, { x: 40, y: 742, width: 72, height: 60 });
  page.drawText("ESCAPE GAMING ARENA    /    " + kind.toUpperCase(), {
    x: 132,
    y: 767,
    size: 16,
    font,
    color: rgb(0, 0.23, 0.52),
  });
  y = 713;
  function line(str: string) {
    let text = "";
    function draw() {
      if (y < 45) {
        page = pdf.addPage();
        y = 790;
      }
      page.drawText(text, { font, x: 40, y, size: 11 });
      y -= 17;
      text = "";
    }
    for (const c of str.replace(/[\x00-\x1f]/g, " ")) {
      if (font.widthOfTextAtSize(text + c, 11) > 508) draw();
      text += c;
    }
    draw();
    y -= 5;
  }
  line(
    (kind === "Invoice"
      ? o.invoice
      : kind === "Receipt"
        ? "RCPT-" + o.id
        : "") +
      "   " +
      o.id +
      "    /    " +
      stamp(o.created),
  );
  line(
    o.customer.name +
      "   •   " +
      o.customer.email +
      "   •   " +
      o.customer.locality,
  );
  if(o.product==="PRIVATE_TEST") line("TEST PAYMENT ONLY / NO EQUIPMENT OR DELIVERY");
  line(o.title + "   /   " + o.plan + "   /   " + o.days + " days");
  line(stamp(o.start) + " to " + stamp(o.end) + " IST");
  line([...o.items, ...o.additionalTitles].join(" • "));
  line(
    "Rental " +
      money(o.base) +
      "    Add-ons " +
      money(o.extras) +
      "    Games " +
      money(o.games) +
      "    Discount " +
      money(o.discount),
  );
  line(
    "Delivery ₹0    Collection ₹0    Refundable deposit " + money(o.deposit),
  );
  line(
    "Total " +
      money(charge(o) + o.deposit) +
      "    /    " +
      o.status +
      "    /    " +
      balance(o).status,
  );
  if (kind === "Quotation")
    line(
      "A request does not guarantee a reservation. This quotation is not proof of payment.",
    );
  if (kind === "Agreement") {
    line(
      "Accepted by adult renter or guardian • Version " +
        o.agreement.version +
        " • " +
        stamp(o.agreement.at),
    );
    line(o.agreement.conditions + " " + o.agreement.refundTimeline);
    o.agreement.policies.forEach((x, i) => {
      line(policyNames[i]);
      line(x);
    });
  } else
    for (const p of o.payments.filter((p) => p.verified))
      line(
        [stamp(p.at), p.type, money(p.amount), p.method, p.reference].join(
          "  /  ",
        ),
      );
  line(new URL(productionSite).host + "   •   Pune, Maharashtra");
  const bytes = Buffer.from(await pdf.save());
  return bytes;
}
