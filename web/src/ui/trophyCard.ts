/**
 * Lazy-loaded Canvas 2D Shareable Completion Trophy Card PNG generator for
 * Rogue Soul 1 & Rogue Soul 2 Web Edition.
 *
 * Strictly imported dynamically (`await import('./ui/trophyCard')`) on user
 * action so zero bytes are added to the initial entry bundle.
 *
 * Zero innerHTML usage.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import './styles/trophyPreview.css';

import type { ProfileAvatar } from '../core/profileManager';
import { RS2_COMPLETION_POINTS_MAX, RS2_STARS_MAX } from '../core/rs2Schema';
import type { GameId } from '../core/solCodec';
import { formatSpeedrunTime } from '../core/speedrunTimer';

export interface TrophyCardData {
  readonly profileName: string;
  readonly avatar: ProfileAvatar;
  readonly activeGame: GameId;
  readonly rs2CompletionPercent: number;
  readonly rs2CompletionPoints: number;
  readonly rs2Soulons: number;
  readonly rs2Stars: number;
  readonly rs2ZonesCompleted: number;
  readonly rs2ZonesPerfect: number;
  readonly rs2ArenaMedals: number;
  readonly rs2SkinsOwned: number;
  readonly rs2TotalKills: number;
  readonly rs2SpeedrunPbMs: number | null;
  readonly rs1CompletionPercent: number;
  readonly rs1AwardsUnlocked: number;
  readonly rs1MedalsTotal: number;
  readonly rs1BestScore: number;
  readonly rs1BestDistance: number;
  readonly rs1SpeedrunPbMs: number | null;
  readonly exportedAt?: string;
}

const CARD_W = 1200;
const CARD_H = 630;

const AVATAR_PALETTE: Readonly<
  Record<ProfileAvatar, { readonly letter: string; readonly ring: string; readonly fill: string; readonly text: string }>
> = {
  rogue: { letter: 'R', ring: '#ef4444', fill: '#3f1116', text: '#fecaca' },
  assassin: { letter: 'A', ring: '#22c55e', fill: '#0d2b1a', text: '#bbf7d0' },
  knight: { letter: 'K', ring: '#38bdf8', fill: '#0e2536', text: '#bae6fd' },
  mage: { letter: 'M', ring: '#a855f7', fill: '#28133a', text: '#e9d5ff' },
  gold: { letter: 'G', ring: '#e2b368', fill: '#33250e', text: '#fef0c7' },
};

function formatInt(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return safe.toLocaleString('en-US');
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCornerOrnament(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  sx: number,
  sy: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(sx, sy);
  ctx.strokeStyle = '#f2cf8e';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, 26);
  ctx.lineTo(0, 0);
  ctx.lineTo(26, 0);
  ctx.stroke();

  ctx.fillStyle = '#fef0c7';
  ctx.beginPath();
  ctx.moveTo(7, 7);
  ctx.lineTo(14, 10);
  ctx.lineTo(10, 14);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawMiniCrest(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 100;
  ctx.scale(s, s);

  // Heraldic shield body
  const shieldGrad = ctx.createLinearGradient(0, 6, 0, 94);
  shieldGrad.addColorStop(0, '#dc2626');
  shieldGrad.addColorStop(0.55, '#991b1b');
  shieldGrad.addColorStop(1, '#450a0a');

  ctx.beginPath();
  ctx.moveTo(50, 6);
  ctx.lineTo(86, 18);
  ctx.lineTo(86, 52);
  ctx.bezierCurveTo(86, 74, 70, 88, 50, 96);
  ctx.bezierCurveTo(30, 88, 14, 74, 14, 52);
  ctx.lineTo(14, 18);
  ctx.closePath();
  ctx.fillStyle = shieldGrad;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#e2b368';
  ctx.stroke();

  // Hooded rogue silhouette
  ctx.beginPath();
  ctx.moveTo(50, 20);
  ctx.bezierCurveTo(64, 28, 72, 42, 72, 62);
  ctx.lineTo(66, 78);
  ctx.quadraticCurveTo(50, 84, 34, 78);
  ctx.lineTo(28, 62);
  ctx.bezierCurveTo(28, 42, 36, 28, 50, 20);
  ctx.closePath();
  ctx.fillStyle = '#0c0f17';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#f2cf8e';
  ctx.stroke();

  // Glowing golden eyes
  ctx.fillStyle = '#fef0c7';
  ctx.beginPath();
  ctx.moveTo(39, 48);
  ctx.lineTo(47, 51);
  ctx.lineTo(41, 54);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(61, 48);
  ctx.lineTo(53, 51);
  ctx.lineTo(59, 54);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawStatTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  sub: string,
  accentColor: string,
): void {
  drawRoundedRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = 'rgba(10, 13, 21, 0.86)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(226, 179, 104, 0.22)';
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(label.toUpperCase(), x + 14, y + 22);

  ctx.fillStyle = accentColor;
  ctx.font = '800 23px "Consolas", "Courier New", monospace';
  ctx.fillText(value, x + 14, y + 50);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '500 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(sub, x + 14, y + 70);
}

function drawProgressBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  percent: number,
  startColor: string,
  endColor: string,
): void {
  drawRoundedRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fill();

  const fillW = Math.max(percent > 0 ? h : 0, (w * clampPct(percent)) / 100);
  if (fillW > 0) {
    drawRoundedRect(ctx, x, y, fillW, h, h / 2);
    const grad = ctx.createLinearGradient(x, y, x + w, y);
    grad.addColorStop(0, startColor);
    grad.addColorStop(1, endColor);
    ctx.fillStyle = grad;
    ctx.fill();
  }
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

/**
 * Renders a 1200×630 dark-medieval gold-framed shareable Completion Trophy Card
 * PNG Blob for the active dual-game player profile.
 */
export async function renderTrophyCardPng(data: TrophyCardData): Promise<Blob | null> {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  // 1. Background Obsidian Canvas + Dual-Game Atmospheric Glow
  const bgGrad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  bgGrad.addColorStop(0, '#121622');
  bgGrad.addColorStop(0.5, '#0a0c12');
  bgGrad.addColorStop(1, '#07080d');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Left RS2 crimson hearth aura
  const leftGlow = ctx.createRadialGradient(290, 290, 20, 290, 290, 440);
  leftGlow.addColorStop(0, 'rgba(220, 38, 38, 0.18)');
  leftGlow.addColorStop(1, 'rgba(220, 38, 38, 0)');
  ctx.fillStyle = leftGlow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Right RS1 indigo moonlit aura
  const rightGlow = ctx.createRadialGradient(910, 290, 20, 910, 290, 440);
  rightGlow.addColorStop(0, 'rgba(79, 70, 229, 0.19)');
  rightGlow.addColorStop(1, 'rgba(79, 70, 229, 0)');
  ctx.fillStyle = rightGlow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Decorative subtle ember motes
  const embers: ReadonlyArray<[number, number, number, string]> = [
    [95, 92, 2.5, 'rgba(254, 240, 199, 0.55)'],
    [1108, 86, 2.5, 'rgba(147, 197, 253, 0.55)'],
    [590, 68, 2, 'rgba(226, 179, 104, 0.45)'],
    [130, 560, 2, 'rgba(245, 158, 11, 0.45)'],
    [1070, 558, 2, 'rgba(165, 180, 252, 0.45)'],
    [605, 555, 2.2, 'rgba(226, 179, 104, 0.4)'],
  ];
  for (const [ex, ey, er, color] of embers) {
    ctx.beginPath();
    ctx.arc(ex, ey, er, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  // 2. Outer & Inner Gold Heraldic Borders + Corner Flourishes
  drawRoundedRect(ctx, 18, 18, CARD_W - 36, CARD_H - 36, 18);
  ctx.lineWidth = 3;
  const frameGrad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  frameGrad.addColorStop(0, '#fef0c7');
  frameGrad.addColorStop(0.5, '#e2b368');
  frameGrad.addColorStop(1, '#9c7333');
  ctx.strokeStyle = frameGrad;
  ctx.stroke();

  drawRoundedRect(ctx, 28, 28, CARD_W - 56, CARD_H - 56, 13);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(226, 179, 104, 0.34)';
  ctx.stroke();

  drawCornerOrnament(ctx, 36, 36, 1, 1);
  drawCornerOrnament(ctx, CARD_W - 36, 36, -1, 1);
  drawCornerOrnament(ctx, 36, CARD_H - 36, 1, -1);
  drawCornerOrnament(ctx, CARD_W - 36, CARD_H - 36, -1, -1);

  // 3. Header Banner (Crest + Title + Player Profile Badge)
  drawMiniCrest(ctx, 54, 48, 72);

  ctx.fillStyle = '#fef0c7';
  ctx.font = '800 30px Georgia, "Times New Roman", serif';
  ctx.fillText('ROGUE SOUL COLLECTION', 142, 82);

  ctx.fillStyle = '#e2b368';
  ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('COMPLETION TROPHY CARD · WIDESCREEN WEB EDITION', 144, 106);

  // Player Profile Pill (Top Right)
  const avatarSpec = AVATAR_PALETTE[data.avatar] ?? AVATAR_PALETTE.rogue;
  const pillX = 760;
  const pillY = 52;
  const pillW = 386;
  const pillH = 66;
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 12);
  ctx.fillStyle = 'rgba(15, 19, 30, 0.92)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(226, 179, 104, 0.45)';
  ctx.stroke();

  // Avatar circle
  ctx.beginPath();
  ctx.arc(pillX + 36, pillY + 33, 21, 0, Math.PI * 2);
  ctx.fillStyle = avatarSpec.fill;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = avatarSpec.ring;
  ctx.stroke();

  ctx.fillStyle = avatarSpec.text;
  ctx.font = '800 20px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(avatarSpec.letter, pillX + 36, pillY + 40);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 20px "Segoe UI", system-ui, sans-serif';
  const safeName = truncateText(ctx, data.profileName.trim() || 'Rogue', 220);
  ctx.fillText(safeName, pillX + 70, pillY + 32);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 12px "Consolas", monospace';
  const activeBadge = data.activeGame === 'rs1' ? 'ACTIVE: ROGUE SOUL 1' : 'ACTIVE: ROGUE SOUL 2';
  ctx.fillText(activeBadge, pillX + 70, pillY + 52);

  // Header divider line
  const divGrad = ctx.createLinearGradient(54, 0, CARD_W - 54, 0);
  divGrad.addColorStop(0, 'rgba(226, 179, 104, 0.1)');
  divGrad.addColorStop(0.5, 'rgba(226, 179, 104, 0.55)');
  divGrad.addColorStop(1, 'rgba(226, 179, 104, 0.1)');
  ctx.fillStyle = divGrad;
  ctx.fillRect(54, 134, CARD_W - 108, 1.5);

  // 4. Left Showcase Card — Rogue Soul 2
  const cardY = 154;
  const cardH = 408;
  const cardW = 534;
  const leftX = 54;
  const rightX = 612;

  drawRoundedRect(ctx, leftX, cardY, cardW, cardH, 14);
  ctx.fillStyle = 'rgba(15, 19, 29, 0.88)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.5)';
  ctx.stroke();

  // Top crimson bar accent
  drawRoundedRect(ctx, leftX + 1, cardY + 1, cardW - 2, 5, 3);
  const rs2Accent = ctx.createLinearGradient(leftX, 0, leftX + cardW, 0);
  rs2Accent.addColorStop(0, '#dc2626');
  rs2Accent.addColorStop(1, '#e2b368');
  ctx.fillStyle = rs2Accent;
  ctx.fill();

  const rs2Pct = clampPct(data.rs2CompletionPercent);
  ctx.fillStyle = '#fecaca';
  ctx.font = '800 14px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('ROGUE SOUL 2', leftX + 22, cardY + 34);

  ctx.fillStyle = '#fef0c7';
  ctx.font = '800 44px "Consolas", monospace';
  ctx.fillText(`${rs2Pct}%`, leftX + 22, cardY + 86);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 14px "Consolas", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(
    `${formatInt(data.rs2CompletionPoints)} / ${RS2_COMPLETION_POINTS_MAX} PTS`,
    leftX + cardW - 22,
    cardY + 82,
  );
  ctx.textAlign = 'left';

  drawProgressBar(ctx, leftX + 22, cardY + 100, cardW - 44, 10, rs2Pct, '#dc2626', '#f2cf8e');

  const tileW = 238;
  const tileH = 82;
  drawStatTile(
    ctx,
    leftX + 22,
    cardY + 128,
    tileW,
    tileH,
    'Soulons',
    formatInt(data.rs2Soulons),
    `${formatInt(data.rs2TotalKills)} total kills`,
    '#f2cf8e',
  );
  drawStatTile(
    ctx,
    leftX + 274,
    cardY + 128,
    tileW,
    tileH,
    'Stars Earned',
    `${formatInt(data.rs2Stars)} / ${RS2_STARS_MAX}`,
    'Campaign & Challenges',
    '#fde047',
  );
  drawStatTile(
    ctx,
    leftX + 22,
    cardY + 224,
    tileW,
    tileH,
    'Campaign Zones',
    `${formatInt(data.rs2ZonesCompleted)} / 10`,
    `${formatInt(data.rs2ZonesPerfect)} Perfect Clears`,
    '#f8fafc',
  );
  drawStatTile(
    ctx,
    leftX + 274,
    cardY + 224,
    tileW,
    tileH,
    'Arena & Wardrobe',
    `${formatInt(data.rs2ArenaMedals)} / 5`,
    `${formatInt(data.rs2SkinsOwned)} / 41 Skins Owned`,
    '#4ade80',
  );

  // RS2 Speedrun PB Strip
  drawRoundedRect(ctx, leftX + 22, cardY + 324, cardW - 44, 62, 10);
  ctx.fillStyle = 'rgba(220, 38, 38, 0.14)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(226, 179, 104, 0.35)';
  ctx.stroke();

  ctx.fillStyle = '#e2b368';
  ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('RS2 SPEEDRUN PERSONAL BEST', leftX + 38, cardY + 347);

  ctx.fillStyle = '#fef0c7';
  ctx.font = '800 22px "Consolas", monospace';
  ctx.fillText(
    data.rs2SpeedrunPbMs !== null ? formatSpeedrunTime(data.rs2SpeedrunPbMs) : '--:--.--',
    leftX + 38,
    cardY + 375,
  );

  // 5. Right Showcase Card — Rogue Soul 1
  drawRoundedRect(ctx, rightX, cardY, cardW, cardH, 14);
  ctx.fillStyle = 'rgba(15, 19, 29, 0.88)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(99, 102, 241, 0.54)';
  ctx.stroke();

  drawRoundedRect(ctx, rightX + 1, cardY + 1, cardW - 2, 5, 3);
  const rs1Accent = ctx.createLinearGradient(rightX, 0, rightX + cardW, 0);
  rs1Accent.addColorStop(0, '#4f46e5');
  rs1Accent.addColorStop(1, '#60a5fa');
  ctx.fillStyle = rs1Accent;
  ctx.fill();

  const rs1Pct = clampPct(data.rs1CompletionPercent);
  ctx.fillStyle = '#c7d2fe';
  ctx.font = '800 14px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('ROGUE SOUL 1', rightX + 22, cardY + 34);

  ctx.fillStyle = '#e0e7ff';
  ctx.font = '800 44px "Consolas", monospace';
  ctx.fillText(`${rs1Pct}%`, rightX + 22, cardY + 86);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 14px "Consolas", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(
    `${formatInt(data.rs1AwardsUnlocked)}/44 AWARDS · ${formatInt(data.rs1MedalsTotal)}/28 MEDALS`,
    rightX + cardW - 22,
    cardY + 82,
  );
  ctx.textAlign = 'left';

  drawProgressBar(ctx, rightX + 22, cardY + 100, cardW - 44, 10, rs1Pct, '#4f46e5', '#93c5fd');

  drawStatTile(
    ctx,
    rightX + 22,
    cardY + 128,
    tileW,
    tileH,
    'Best Score',
    formatInt(data.rs1BestScore),
    'Single-Run High Score',
    '#93c5fd',
  );
  drawStatTile(
    ctx,
    rightX + 274,
    cardY + 128,
    tileW,
    tileH,
    'Best Distance',
    `${formatInt(data.rs1BestDistance)} m`,
    'Furthest Endless Run',
    '#c7d2fe',
  );
  drawStatTile(
    ctx,
    rightX + 22,
    cardY + 224,
    tileW,
    tileH,
    'Awards Unlocked',
    `${formatInt(data.rs1AwardsUnlocked)} / 44`,
    'In-Game Achievements',
    '#f2cf8e',
  );
  drawStatTile(
    ctx,
    rightX + 274,
    cardY + 224,
    tileW,
    tileH,
    'Medals Earned',
    `${formatInt(data.rs1MedalsTotal)} / 28`,
    'Bronze to Platinum Tiers',
    '#fde047',
  );

  // RS1 Speedrun PB Strip
  drawRoundedRect(ctx, rightX + 22, cardY + 324, cardW - 44, 62, 10);
  ctx.fillStyle = 'rgba(79, 70, 229, 0.16)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(147, 197, 253, 0.36)';
  ctx.stroke();

  ctx.fillStyle = '#93c5fd';
  ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('RS1 SPEEDRUN PERSONAL BEST', rightX + 38, cardY + 347);

  ctx.fillStyle = '#e0e7ff';
  ctx.font = '800 22px "Consolas", monospace';
  ctx.fillText(
    data.rs1SpeedrunPbMs !== null ? formatSpeedrunTime(data.rs1SpeedrunPbMs) : '--:--.--',
    rightX + 38,
    cardY + 375,
  );

  // 6. Footer Bar
  const dateObj = data.exportedAt ? new Date(data.exportedAt) : new Date();
  const dateStamp = Number.isNaN(dateObj.getTime())
    ? ''
    : dateObj.toISOString().slice(0, 10);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('Rogue Soul 1 & 2 — Widescreen Web Edition · Powered by Ruffle WASM', 54, 588);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#e2b368';
  ctx.font = '600 12px "Consolas", monospace';
  ctx.fillText(
    `${dateStamp ? `${dateStamp} · ` : ''}Duke Nguyen · Original by SoulGame Studio`,
    CARD_W - 54,
    588,
  );
  ctx.textAlign = 'left';

  return new Promise<Blob | null>((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    canvas.toBlob((blob) => {
      resolve(blob);
    }, 'image/png');
  });
}

/**
 * Triggers a clean browser PNG file download for a rendered trophy card Blob.
 */
export function downloadTrophyCardBlob(blob: Blob, profileName: string): void {
  const slug =
    profileName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28) || 'rogue';
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `rogue-soul-trophy-${slug}.png`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }
}

export type TrophyPreviewToastFn = (
  message: string,
  variant?: 'info' | 'success' | 'warning' | 'error',
) => void;

/**
 * Opens an accessible dark-medieval Trophy Card preview modal with a crisp
 * rendered PNG image, one-click Download PNG, and Copy Image to Clipboard
 * (`ClipboardItem` with graceful fallback). Auto-revokes its object URL on close.
 *
 * Returns a `close()` teardown callback for parent lifecycle cleanup.
 */
export function openTrophyCardPreviewModal(
  blob: Blob,
  profileName: string,
  onToast?: TrophyPreviewToastFn,
  onClose?: () => void,
): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }

  // Remove any previously open preview modal to avoid duplicates
  const existing = document.querySelector('[data-testid="trophy-preview-modal"]');
  if (existing instanceof HTMLElement) {
    existing.remove();
  }

  const previewUrl = URL.createObjectURL(blob);
  let closed = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'trophy-preview-backdrop';
  backdrop.dataset.testid = 'trophy-preview-modal';

  const dialog = document.createElement('div');
  dialog.className = 'trophy-preview-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'trophy-preview-title');

  // Header
  const header = document.createElement('div');
  header.className = 'trophy-preview-header';

  const titleWrap = document.createElement('div');
  const titleEl = document.createElement('h2');
  titleEl.className = 'trophy-preview-title';
  titleEl.id = 'trophy-preview-title';
  titleEl.textContent = `Completion Trophy Card — ${profileName}`;

  const subEl = document.createElement('p');
  subEl.className = 'trophy-preview-sub';
  subEl.textContent = '1200×630 PNG · Ready to download or copy to clipboard';
  titleWrap.append(titleEl, subEl);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close';
  closeBtn.dataset.testid = 'trophy-preview-close';
  closeBtn.setAttribute('aria-label', 'Close trophy card preview');
  closeBtn.textContent = '×';
  header.append(titleWrap, closeBtn);

  // Preview Image Frame
  const frame = document.createElement('div');
  frame.className = 'trophy-preview-frame';
  const img = document.createElement('img');
  img.className = 'trophy-preview-img';
  img.dataset.testid = 'trophy-preview-img';
  img.src = previewUrl;
  img.alt = `${profileName} Rogue Soul Completion Trophy Card`;
  frame.appendChild(img);

  // Footer Actions
  const footer = document.createElement('div');
  footer.className = 'trophy-preview-footer';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn btn-sm btn-secondary';
  copyBtn.dataset.testid = 'trophy-preview-copy';
  copyBtn.textContent = 'Copy Image';

  const downloadBtn = document.createElement('button');
  downloadBtn.type = 'button';
  downloadBtn.className = 'btn btn-sm btn-primary';
  downloadBtn.dataset.testid = 'trophy-preview-download';
  downloadBtn.textContent = 'Download PNG';

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'btn btn-sm btn-ghost';
  dismissBtn.dataset.testid = 'trophy-preview-dismiss';
  dismissBtn.textContent = 'Close';

  footer.append(dismissBtn, copyBtn, downloadBtn);
  dialog.append(header, frame, footer);
  backdrop.appendChild(dialog);

  const focusables = [closeBtn, dismissBtn, copyBtn, downloadBtn];

  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    window.removeEventListener('keydown', handleKeyDown, true);
    backdrop.removeEventListener('click', handleBackdropClick);
    closeBtn.removeEventListener('click', close);
    dismissBtn.removeEventListener('click', close);
    downloadBtn.removeEventListener('click', handleDownload);
    copyBtn.removeEventListener('click', handleCopy);
    backdrop.remove();
    URL.revokeObjectURL(previewUrl);
    onClose?.();
  };

  const handleBackdropClick = (event: MouseEvent): void => {
    if (event.target === backdrop) {
      close();
    }
  };

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (closed) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      close();
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const idx = focusables.indexOf(document.activeElement as HTMLButtonElement);
      if (event.shiftKey) {
        const prev = idx <= 0 ? focusables[focusables.length - 1] : focusables[idx - 1];
        prev.focus();
      } else {
        const next = idx < 0 || idx >= focusables.length - 1 ? focusables[0] : focusables[idx + 1];
        next.focus();
      }
    }
  };

  const handleDownload = (): void => {
    downloadBtn.blur();
    downloadTrophyCardBlob(blob, profileName);
    onToast?.(`Downloaded Trophy Card PNG for ${profileName}.`, 'success');
  };

  const handleCopy = (): void => {
    copyBtn.blur();
    const canCopy =
      typeof navigator !== 'undefined' &&
      navigator.clipboard !== undefined &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem === 'function';

    if (!canCopy) {
      onToast?.('Clipboard image copy unavailable — use Download PNG.', 'info');
      return;
    }

    copyBtn.disabled = true;
    void navigator.clipboard
      .write([new ClipboardItem({ 'image/png': blob })])
      .then(() => {
        if (!closed) {
          onToast?.('Copied Trophy Card PNG to clipboard.', 'success');
        }
      })
      .catch(() => {
        if (!closed) {
          onToast?.('Clipboard image copy blocked — use Download PNG.', 'warning');
        }
      })
      .finally(() => {
        if (!closed) {
          copyBtn.disabled = false;
        }
      });
  };

  backdrop.addEventListener('click', handleBackdropClick);
  closeBtn.addEventListener('click', close);
  dismissBtn.addEventListener('click', close);
  downloadBtn.addEventListener('click', handleDownload);
  copyBtn.addEventListener('click', handleCopy);
  window.addEventListener('keydown', handleKeyDown, true);

  const host = document.querySelector('.app-shell') ?? document.body;
  host.appendChild(backdrop);

  window.requestAnimationFrame(() => {
    if (!closed) {
      backdrop.classList.add('is-open');
      downloadBtn.focus();
    }
  });

  return close;
}
