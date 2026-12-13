import type { MediaBookmark, MediaOptions } from "../model.ts";

/** 밀리초를 mm:ss 또는 mm:ss.s 문자열로 포맷 */
export function formatTimeMs(ms: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0));
  const totalSec = Math.floor(safe / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  const tenths = Math.floor((safe % 1000) / 100);
  const base = `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return tenths > 0 ? `${base}.${tenths}` : base;
}

/** mm:ss(.s) 또는 초 단위 문자열을 밀리초로 파싱 (잘못된 값이면 null) */
export function parseTimeMs(text: string): number | null {
  const raw = text.trim();
  if (!raw) return null;
  const parts = raw.split(":");
  if (parts.length > 2) return null;
  let totalSec = 0;
  if (parts.length === 2) {
    if (!/^\d+$/.test(parts[0]) || !/^\d+(\.\d+)?$/.test(parts[1])) return null;
    const min = Number(parts[0]);
    const sec = Number(parts[1]);
    if (sec >= 60) return null;
    totalSec = min * 60 + sec;
  } else {
    if (!/^\d+(\.\d+)?$/.test(parts[0])) return null;
    totalSec = Number(parts[0]);
  }
  if (!Number.isFinite(totalSec) || totalSec < 0) return null;
  return Math.round(totalSec * 1000);
}

const cleanMs = (v: number | undefined): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined;

function cleanBookmarks(list: MediaBookmark[] | undefined): MediaBookmark[] | undefined {
  if (!list || list.length === 0) return undefined;
  const seen = new Set<string>();
  const out: MediaBookmark[] = [];
  for (const b of list) {
    const id = b.id.trim().slice(0, 64);
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    const label = b.label?.trim().slice(0, 80);
    out.push({
      id,
      ...(label ? { label } : {}),
      timeMs: Math.max(0, Math.round(Number.isFinite(b.timeMs) ? b.timeMs : 0)),
    });
    if (out.length >= 100) break;
  }
  if (out.length === 0) return undefined;
  out.sort((a, b) => a.timeMs - b.timeMs);
  return out;
}

/** MediaOptions 패치를 코어 검증 규칙에 맞게 정규화 */
export function normalizeMediaPatch(cur: MediaOptions, patch: Partial<MediaOptions>): MediaOptions {
  const next: MediaOptions = { ...cur, ...patch };
  if (patch.start !== undefined) {
    next.autoplay = patch.start === "auto";
  } else if (patch.autoplay !== undefined) {
    next.start = patch.autoplay ? "auto" : cur.start === "auto" ? "on-click" : cur.start;
  }

  if (next.volume !== undefined) {
    next.volume = Number.isFinite(next.volume) ? Math.max(0, Math.min(1, Math.round(next.volume * 100) / 100)) : undefined;
  }
  const trimStart = cleanMs(next.trimStartMs);
  next.trimStartMs = trimStart && trimStart > 0 ? trimStart : undefined;
  let trimEnd = cleanMs(next.trimEndMs);
  if (trimEnd !== undefined && trimEnd <= (next.trimStartMs ?? 0)) {
    if (patch.trimStartMs !== undefined && patch.trimEndMs === undefined) {
      next.trimStartMs = Math.max(0, trimEnd - 100) || undefined;
    } else {
      trimEnd = undefined;
    }
  }
  next.trimEndMs = trimEnd;

  const fi = cleanMs(next.fadeInMs);
  const fo = cleanMs(next.fadeOutMs);
  next.fadeInMs = fi && fi > 0 ? fi : undefined;
  next.fadeOutMs = fo && fo > 0 ? fo : undefined;
  next.bookmarks = cleanBookmarks(next.bookmarks);

  if (!next.muted) delete next.muted;
  if (!next.playAcrossSlides) delete next.playAcrossSlides;
  if (!next.hideWhileNotPlaying) delete next.hideWhileNotPlaying;
  if (!next.rewindAfterPlay) delete next.rewindAfterPlay;
  if (next.start === undefined) delete next.start;
  if (next.volume === undefined) delete next.volume;
  if (next.trimStartMs === undefined) delete next.trimStartMs;
  if (next.trimEndMs === undefined) delete next.trimEndMs;
  if (next.fadeInMs === undefined) delete next.fadeInMs;
  if (next.fadeOutMs === undefined) delete next.fadeOutMs;
  if (next.bookmarks === undefined) delete next.bookmarks;
  return next;
}

/** 현재 재생 시각에 책갈피를 추가하고 시간 순으로 정렬 */
export function addMediaBookmark(cur: MediaOptions, timeMs: number, label?: string): MediaOptions {
  const existing = cur.bookmarks ?? [];
  const used = new Set(existing.map((b) => b.id));
  let seq = existing.length + 1;
  while (used.has(`bm-${seq}`)) seq++;
  const nextLabel = label?.trim() || `책갈피 ${seq}`;
  return normalizeMediaPatch(cur, {
    bookmarks: [...existing, { id: `bm-${seq}`, label: nextLabel, timeMs: Math.max(0, Math.round(timeMs)) }],
  });
}

/** 지정 id 책갈피 제거 */
export function removeMediaBookmark(cur: MediaOptions, bookmarkId: string): MediaOptions {
  const nextList = (cur.bookmarks ?? []).filter((b) => b.id !== bookmarkId);
  return normalizeMediaPatch(cur, { bookmarks: nextList });
}
