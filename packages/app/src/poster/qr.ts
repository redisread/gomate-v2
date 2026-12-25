/**
 * QR matrix encoding and pixel plan for the share poster (task #63).
 *
 * Pure functions only: no canvas, no DOM, no network. Uses qrcode-generator's
 * matrix API (`getModuleCount` / `isDark`) and never its image helpers.
 *
 * Pixel plan (confirmed option D): the QR card is 260×260 with 7px padding on
 * every side, i.e. a 246×246 code area; 4-module quiet zone on every side; an
 * integer pixel `box` per module with `box = floor(246 / (moduleCount + 8))`.
 * Levels are tried in order Q → M; a level is accepted only when box ≥ 5 and
 * every module is drawn at an integer size (never a blurry partial module).
 * Real workers.dev share URLs (91–104 bytes) land on level M, version 6
 * (41×41 modules): box 5, 245px drawn, offset 7 → origin (79, 1007).
 */

import qrcode from "qrcode-generator";

export type QrLevel = "Q" | "M";

export interface QrMatrix {
  /** Module count per side (without the quiet zone). */
  size: number;
  isDark(row: number, col: number): boolean;
}

export interface QrRenderPlan {
  level: QrLevel;
  matrix: QrMatrix;
  /** Pixel size of one module (integer ≥ QR_MIN_BOX). */
  box: number;
  /** Quiet zone in modules on every side. */
  quiet: number;
  /** Drawn block size in px including the quiet zone. */
  drawnSize: number;
  /** Integer offset of the drawn block inside the card (centered). */
  offset: number;
  /** Top-left px of the first dark-capable module (after the quiet zone). */
  darkX: number;
  darkY: number;
}

export type QrPlanResult =
  { ok: true; plan: QrRenderPlan } | { ok: false; reason: "qr_too_long" | "qr_too_dense" };

export const QR_CARD = {
  x: 72,
  y: 1000,
  size: 260,
  radius: 22,
  padding: 7,
  codeArea: 246,
} as const;

export const QR_QUIET_MODULES = 4;
export const QR_MIN_BOX = 5;
export const QR_LEVELS: readonly QrLevel[] = ["Q", "M"];

/** Encodes `text` at `level`; null when the data exceeds that level's capacity. */
export function encodeQrMatrix(text: string, level: QrLevel): QrMatrix | null {
  try {
    const qr = qrcode(0, level);
    qr.addData(text);
    qr.make();
    const size = qr.getModuleCount();
    return { size, isDark: (row: number, col: number) => qr.isDark(row, col) };
  } catch {
    return null;
  }
}

/** Pixel plan for a matrix inside the 260×260 card, or null when box < 5. */
export function planQrMatrix(matrix: QrMatrix, level: QrLevel): QrRenderPlan | null {
  const cells = matrix.size + QR_QUIET_MODULES * 2;
  const box = Math.floor(QR_CARD.codeArea / cells);
  if (box < QR_MIN_BOX) return null;
  const drawnSize = box * cells;
  const offset = Math.floor((QR_CARD.size - drawnSize) / 2);
  return {
    level,
    matrix,
    box,
    quiet: QR_QUIET_MODULES,
    drawnSize,
    offset,
    darkX: QR_CARD.x + offset + QR_QUIET_MODULES * box,
    darkY: QR_CARD.y + offset + QR_QUIET_MODULES * box,
  };
}

/**
 * Picks the first level (Q, then M) whose matrix fits the code area at
 * box ≥ 5. Fails with `qr_too_long` when the data itself cannot be encoded and
 * with `qr_too_dense` when it encodes but no level fits box ≥ 5.
 */
export function planQr(text: string): QrPlanResult {
  let encodedAny = false;
  for (const level of QR_LEVELS) {
    const matrix = encodeQrMatrix(text, level);
    if (matrix === null) continue;
    encodedAny = true;
    const plan = planQrMatrix(matrix, level);
    if (plan !== null) return { ok: true, plan };
  }
  return { ok: false, reason: encodedAny ? "qr_too_dense" : "qr_too_long" };
}
