/**
 * Pure save-telemetry and rolling-backup diff formatting helpers shared by
 * the Play tab HUD and ProfilesPanel restore confirmation modal.
 *
 * Zero DOM, zero Ruffle, and zero JSON imports.
 *
 * Author: Duke Nguyen <duc.nguyen@onethesis.com>
 */

import type { ProfileAvatar, RollingBackupSnapshot } from './profileManager';
import type { RogueSoul1SaveSummary } from './rs1SaveInspector';
import type { RogueSoul2SaveSummary } from './saveInspector';
import type { GameId } from './solCodec';

export interface PlayTelemetryPayload {
  profileName: string;
  avatar: ProfileAvatar;
  game: GameId;
  progressPercent: number;
  primaryStat: string;
  secondaryStat: string;
}

export interface FormatPlayTelemetryParams {
  profileName: string;
  avatar: ProfileAvatar;
  game: GameId;
  rs1Summary?: RogueSoul1SaveSummary | null;
  rs2Summary?: RogueSoul2SaveSummary | null;
}

export interface FormatBackupDiffPreviewParams {
  game: GameId;
  snapshot?: Pick<RollingBackupSnapshot, 'reason'> | null;
  currentRs1?: RogueSoul1SaveSummary | null;
  backupRs1?: RogueSoul1SaveSummary | null;
  currentRs2?: RogueSoul2SaveSummary | null;
  backupRs2?: RogueSoul2SaveSummary | null;
}

function formatInt(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return safe.toLocaleString('en-US');
}

function getGameTitle(game: GameId): string {
  return game === 'rs1' ? 'Rogue Soul 1' : 'Rogue Soul 2';
}

/**
 * Formats live RS1 or RS2 save summaries into the Active-Profile Telemetry Card payload.
 */
export function formatPlayTelemetry(params: FormatPlayTelemetryParams): PlayTelemetryPayload {
  if (params.game === 'rs1') {
    const rs1 = params.rs1Summary ?? null;
    if (rs1 === null) {
      return {
        profileName: params.profileName,
        avatar: params.avatar,
        game: 'rs1',
        progressPercent: 0,
        primaryStat: 'New Run',
        secondaryStat: '0/44 Awards · 0 Medals',
      };
    }
    return {
      profileName: params.profileName,
      avatar: params.avatar,
      game: 'rs1',
      progressPercent: rs1.completionPercent,
      primaryStat: rs1.hasSaveData ? `${formatInt(rs1.bestScore)} Best` : 'New Run',
      secondaryStat: `${rs1.awardsUnlocked}/${rs1.awardsTotal} Awards · ${rs1.medalsTotal} Medals`,
    };
  }

  const rs2 = params.rs2Summary ?? null;
  if (rs2 === null) {
    return {
      profileName: params.profileName,
      avatar: params.avatar,
      game: 'rs2',
      progressPercent: 0,
      primaryStat: '0 Soulons',
      secondaryStat: 'Zones 0/10 · 0/174 pts',
    };
  }

  return {
    profileName: params.profileName,
    avatar: params.avatar,
    game: 'rs2',
    progressPercent: rs2.overallProgressPercent,
    primaryStat: `${formatInt(rs2.soulons)} Soulons`,
    secondaryStat: `Zones ${rs2.zonesCompleted}/10 · ${rs2.overallProgressPoints}/174 pts`,
  };
}

/**
 * Formats a concise human-readable diff preview for rolling-backup restore confirmation modals.
 */
export function formatBackupDiffPreview(params: FormatBackupDiffPreviewParams): string {
  const title = getGameTitle(params.game);
  const reason = params.snapshot?.reason?.trim();
  const baseLine =
    reason && reason.length > 0
      ? `Restore "${reason}" snapshot? Your current live ${title} save will be replaced and reloaded.`
      : `Restoring this snapshot will replace your current live ${title} save and reload the runtime.`;

  if (params.game === 'rs2') {
    if (!params.currentRs2 || !params.backupRs2) {
      return baseLine;
    }
    const cur = params.currentRs2;
    const bak = params.backupRs2;
    return (
      `${baseLine}\n` +
      `Completion: ${cur.overallProgressPercent}% → ${bak.overallProgressPercent}% · ` +
      `Soulons: ${formatInt(cur.soulons)} → ${formatInt(bak.soulons)} · ` +
      `Zones: ${cur.zonesCompleted}/10 → ${bak.zonesCompleted}/10`
    );
  }

  if (!params.currentRs1 || !params.backupRs1) {
    return baseLine;
  }
  const cur = params.currentRs1;
  const bak = params.backupRs1;
  return (
    `${baseLine}\n` +
    `Completion: ${cur.completionPercent}% → ${bak.completionPercent}% · ` +
    `Best Score: ${formatInt(cur.bestScore)} → ${formatInt(bak.bestScore)} · ` +
    `Distance: ${formatInt(cur.bestDistance)}m → ${formatInt(bak.bestDistance)}m`
  );
}
