import { z } from "zod";

export const phone = z
  .string()
  .trim()
  .max(25)
  .transform((value) =>
    value.replace(/[\s()-]/g, "").replace(/^(?:\+91|91)(?=[6-9]\d{9}$)/, ""),
  )
  .pipe(z.string().regex(/^[6-9]\d{9}$/))
  .transform((value) => "+91" + value);

export const addOns = [
  "Extra controller",
  "Group play",
  "Headset",
  "Other",
] as const;
