import type { Id, Memo, MemoReply, Presentation } from "../model.ts";

export interface MemoRef {
  slideId: Id;
  slideIndex: number;
  memoId: Id;
  resolved: boolean;
}

/** 문서 전체 슬라이드의 메모를 순서대로 수집한다 */
export function collectMemos(doc: Presentation | null | undefined, includeResolved = true): MemoRef[] {
  if (!doc) return [];
  const out: MemoRef[] = [];
  doc.slides.forEach((s, slideIndex) => {
    for (const m of s.memos ?? []) {
      const resolved = !!m.resolved;
      if (!includeResolved && resolved) continue;
      out.push({ slideId: s.id, slideIndex, memoId: m.id, resolved });
    }
  });
  return out;
}

/** 현재 슬라이드/메모 기준으로 다음(+1) 또는 이전(-1) 메모를 순환 탐색한다 */
export function stepMemo(
  refs: MemoRef[],
  currentSlideId: Id | null | undefined,
  currentMemoId: Id | null | undefined,
  dir: 1 | -1,
): MemoRef | null {
  if (refs.length === 0) return null;
  let idx = -1;
  if (currentMemoId) {
    idx = refs.findIndex((r) => r.memoId === currentMemoId);
  }
  if (idx < 0 && currentSlideId) {
    if (dir > 0) {
      idx = refs.findIndex((r) => r.slideId === currentSlideId);
    } else {
      for (let i = refs.length - 1; i >= 0; i--) {
        if (refs[i].slideId === currentSlideId) {
          idx = i;
          break;
        }
      }
    }
    // 현재 슬라이드에 메모가 있으면 첫/끝 다음으로 넘기지 않고, 없는 경우 현재 슬라이드 앞뒤 기준으로 찾는다
    if (idx < 0) {
      if (dir > 0) return refs[0];
      return refs[refs.length - 1];
    }
  }
  if (idx < 0) return dir > 0 ? refs[0] : refs[refs.length - 1];
  const nextIdx = (idx + dir + refs.length) % refs.length;
  return refs[nextIdx];
}

/** 새 답글 객체를 만든다 (id는 안전한 영숫자 조합) */
export function makeReply(text: string, author?: string, nowIso = new Date().toISOString()): MemoReply {
  const rand = Math.floor(Math.random() * 46656).toString(36).padStart(3, "0");
  const id = `r${Date.now().toString(36)}${rand}`;
  const cleanAuthor = author?.trim();
  return {
    id,
    text: text.trim(),
    ...(cleanAuthor ? { author: cleanAuthor } : {}),
    createdAt: nowIso,
  };
}

/** 메모에서 특정 답글을 제거한 사본을 만든다 */
export function removeReply(memo: Memo, replyId: Id): Memo {
  return {
    ...memo,
    replies: (memo.replies ?? []).filter((r) => r.id !== replyId),
  };
}
