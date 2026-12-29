type NativeDetector = new (init: { formats: string[] }) => {
  detect(image: HTMLCanvasElement): Promise<{ rawValue: string }[]>;
};
export type ScanRegion = "whole" | "top" | "middle" | "bottom";
export type ScannerDecoder = "native and zxing" | "zxing" | "image loader";
const ticket = /^(?:EG:[A-Za-z0-9_-]{43}|[a-f0-9]{64}|ESC-[A-Z0-9-]{4,60})$/;

export async function decodeTicketImage(
  url: string,
  angle: number,
  crop: ScanRegion,
) {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    return { decoder: "image loader" as const };
  }
  const {
    BarcodeFormat,
    DecodeHintType,
    RGBLuminanceSource,
    BinaryBitmap,
    HybridBinarizer,
    QRCodeReader,
    Code128Reader,
    BitArray,
  } = await import("@zxing/library");
  const Native = (
    globalThis as typeof globalThis & { BarcodeDetector?: NativeDetector }
  ).BarcodeDetector;
  let native: InstanceType<NativeDetector> | undefined;
  try {
    native = Native && new Native({ formats: ["code_128", "qr_code"] });
  } catch {}
  const decoder: ScannerDecoder = native ? "native and zxing" : "zxing";
  const nativeFirst = native;
  const hints = new Map<import("@zxing/library").DecodeHintType, unknown>([
    [DecodeHintType.TRY_HARDER, true],
    [
      DecodeHintType.POSSIBLE_FORMATS,
      [BarcodeFormat.QR_CODE, BarcodeFormat.CODE_128],
    ],
  ]);

  const maxDimension = 2200;
  const padding = 32;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !image.naturalWidth || !image.naturalHeight)
    return { decoder: "image loader" as const };
  const qr = new QRCodeReader();
  const linear = new Code128Reader();
  const regions: [number, number][] =
    crop === "whole"
      ? [
          [0, 1],
          [0.3, 0.72],
          [0.53, 1],
        ]
      : crop === "top"
        ? [[0, 0.48]]
        : crop === "middle"
          ? [[0.22, 0.78]]
          : [[0.52, 1]];

  function render(rotation: number, bounds: [number, number], factor: number) {
    const fullWidth = rotation % 180 ? image.naturalHeight : image.naturalWidth;
    const fullHeight =
      rotation % 180 ? image.naturalWidth : image.naturalHeight;
    const scale = Math.min(
      factor,
      maxDimension / Math.max(fullWidth, fullHeight * (bounds[1] - bounds[0])),
    );
    const width = Math.max(1, Math.round(fullWidth * scale));
    const height = Math.max(
      1,
      Math.round(fullHeight * (bounds[1] - bounds[0]) * scale),
    );
    canvas.width = width + padding * 2;
    canvas.height = height + padding * 2;
    ctx!.fillStyle = "#fff";
    ctx!.fillRect(0, 0, canvas.width, canvas.height);
    ctx!.save();
    ctx!.beginPath();
    ctx!.rect(padding, padding, width, height);
    ctx!.clip();
    ctx!.translate(
      padding + width / 2,
      padding + fullHeight * scale * (0.5 - bounds[0]),
    );
    ctx!.rotate((rotation * Math.PI) / 180);
    ctx!.drawImage(
      image,
      (-image.naturalWidth * scale) / 2,
      (-image.naturalHeight * scale) / 2,
      image.naturalWidth * scale,
      image.naturalHeight * scale,
    );
    ctx!.restore();
  }

  for (const rotation of [angle, angle + 90, angle + 180, angle + 270]) {
    for (const bounds of regions) {
      for (const factor of [1, 1.65]) {
        render(rotation, bounds, factor);
        if (nativeFirst && rotation === angle && factor === 1) {
          try {
            const matches = await nativeFirst.detect(canvas);
            const match = matches.find(({ rawValue }) => ticket.test(rawValue));
            if (match) return { token: match.rawValue, decoder };
          } catch {}
        }

        const { width, height } = canvas;
        const pixels = ctx.getImageData(0, 0, width, height).data;
        const luminance = new Uint8ClampedArray(width * height);
        for (let i = 0; i < luminance.length; i++) {
          const offset = i * 4;
          luminance[i] =
            (pixels[offset] * 54 +
              pixels[offset + 1] * 183 +
              pixels[offset + 2] * 19) >>
            8;
        }
        try {
          const result = qr
            .decode(
              new BinaryBitmap(
                new HybridBinarizer(
                  new RGBLuminanceSource(luminance, width, height),
                ),
              ),
              hints,
            )
            .getText();
          if (ticket.test(result)) return { token: result, decoder };
        } catch {}

        // Examine independent scanlines across the whole image. Document
        // text often owns the center of the image and would otherwise
        // overshadow a narrow barcode near the bottom.
        const row = new BitArray(width);
        const step = Math.max(1, Math.floor(height / 180));
        for (let y = padding; y < height - padding; y += step) {
          let darkest = 255;
          for (let x = padding; x < width - padding; x++)
            darkest = Math.min(darkest, luminance[y * width + x]);
          if (darkest > 190) continue;
          for (const contrast of [0.48, 0.65, 0.35]) {
            const threshold = darkest + (255 - darkest) * contrast;
            row.clear();
            let transitions = 0;
            let previous = false;
            for (let x = padding; x < width - padding; x++) {
              const black = luminance[y * width + x] < threshold;
              if (black !== previous) transitions++;
              if (black) row.set(x);
              previous = black;
            }
            if (transitions < 70) continue;
            try {
              const result = linear.decodeRow(y, row).getText();
              if (ticket.test(result)) return { token: result, decoder };
            } catch {}
          }
        }
        // Let the browser paint the preview and progress indicator between passes.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  }
  return { decoder };
}
