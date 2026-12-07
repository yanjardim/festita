// The QR encoder core is pure JS (no canvas / node APIs), so it runs in Expo Go.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const QRCodeCore = require("qrcode/lib/core/qrcode") as {
  create: (text: string, options?: { errorCorrectionLevel?: "L" | "M" | "Q" | "H" }) => {
    modules: { size: number; data: Uint8Array | boolean[] };
  };
};

/** Returns the QR module matrix for `text` (true = dark module). */
export function qrMatrix(text: string): boolean[][] {
  const { modules } = QRCodeCore.create(text, { errorCorrectionLevel: "M" });
  const rows: boolean[][] = [];
  for (let y = 0; y < modules.size; y++) {
    const row: boolean[] = [];
    for (let x = 0; x < modules.size; x++) row.push(Boolean(modules.data[y * modules.size + x]));
    rows.push(row);
  }
  return rows;
}
