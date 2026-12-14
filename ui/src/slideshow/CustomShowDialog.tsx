import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, Copy, Play, Plus, Trash2, X } from "lucide-react";
import { editor } from "../editor/store.ts";
import type { CustomShow, Id } from "../model.ts";
import { deleteCustomShow, duplicateCustomShow, normalizeShowSettings, upsertCustomShow } from "./showConfig.ts";

/** 사용자 지정 쇼 관리·편집 대화상자 */
export function CustomShowDialog({ onClose }: { onClose: () => void }) {
  const doc = editor().doc;
  const deckSlides = doc?.slides ?? [];
  const [shows, setShows] = useState<CustomShow[]>(() => doc?.show.customShows ?? []);
  const [editing, setEditing] = useState<CustomShow | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (editing) setEditing(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, onClose]);

  const commitShows = async (next: CustomShow[]): Promise<boolean> => {
    const curDoc = editor().doc;
    if (!curDoc) return false;
    const active = curDoc.show.activeCustomShow && next.some((s) => s.id === curDoc.show.activeCustomShow)
      ? curDoc.show.activeCustomShow
      : undefined;
    const show = normalizeShowSettings(curDoc.show, { customShows: next, activeCustomShow: active }, curDoc.slides.length);
    const ok = await editor().apply({ type: "setShowSettings", show });
    if (ok) setShows(next);
    return ok;
  };

  const startNew = () => {
    setEditing({
      id: "",
      name: `사용자 지정 쇼 ${shows.length + 1}`,
      slideIds: deckSlides.slice(0, 1).map((s) => s.id),
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    const next = upsertCustomShow(shows, editing);
    if (await commitShows(next)) setEditing(null);
  };

  const slideLabel = (id: Id) => {
    const i = deckSlides.findIndex((s) => s.id === id);
    return i >= 0 ? `슬라이드 ${i + 1}` : `삭제된 슬라이드 (${id})`;
  };

  const moveChosen = (idx: number, delta: -1 | 1) => {
    if (!editing) return;
    const target = idx + delta;
    if (target < 0 || target >= editing.slideIds.length) return;
    const list = editing.slideIds.slice();
    const [picked] = list.splice(idx, 1);
    list.splice(target, 0, picked);
    setEditing({ ...editing, slideIds: list });
  };

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ins-modal cshow-modal" role="dialog" aria-label="사용자 지정 쇼">
        <div className="ins-modal-title">
          <span>{editing ? "사용자 지정 쇼 정의" : "사용자 지정 쇼"}</span>
          <button type="button" className="icon-btn" title="닫기" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {!editing ? (
          <>
            <div className="ins-modal-body cshow-body">
              <div className="cshow-list-head">
                <span>등록된 사용자 지정 쇼 ({shows.length})</span>
                <button type="button" className="ins-btn" onClick={startNew}>
                  <Plus size={14} /> 새로 만들기
                </button>
              </div>
              <div className="cshow-list">
                {shows.length === 0 ? (
                  <div className="album-empty">만든 사용자 지정 쇼가 없습니다. 발표에 쓸 슬라이드 순서 조합을 추가하세요.</div>
                ) : (
                  shows.map((cs) => (
                    <div key={cs.id} className="cshow-row">
                      <span className="cshow-name">
                        <b>{cs.name}</b>
                        <small>{cs.slideIds.length}장</small>
                      </span>
                      <button type="button" className="ins-btn" onClick={() => setEditing({ ...cs, slideIds: [...cs.slideIds] })}>
                        편집
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title="복사"
                        onClick={() => void commitShows(duplicateCustomShow(shows, cs.id))}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title="삭제"
                        onClick={() => void commitShows(deleteCustomShow(shows, cs.id))}
                      >
                        <Trash2 size={13} />
                      </button>
                      <button
                        type="button"
                        className="ins-btn is-primary"
                        disabled={cs.slideIds.length === 0}
                        onClick={() => {
                          onClose();
                          editor().startShow("start", cs.id);
                        }}
                      >
                        <Play size={13} /> 쇼 보기
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="ins-modal-actions">
              <button type="button" className="ins-btn" onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="ins-modal-body cshow-body">
              <label className="cshow-field">
                <span>쇼 이름</span>
                <input
                  className="ins-text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="사용자 지정 쇼 이름"
                />
              </label>
              <div className="cshow-picker">
                <div className="cshow-col">
                  <div className="ins-field-head">프레젠테이션 슬라이드</div>
                  <div className="cshow-scroll">
                    {deckSlides.map((s, i) => (
                      <div key={s.id} className="cshow-pick-item">
                        <span>슬라이드 {i + 1}</span>
                        <button
                          type="button"
                          className="ins-btn"
                          onClick={() => setEditing({ ...editing, slideIds: [...editing.slideIds, s.id] })}
                        >
                          추가
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="cshow-col">
                  <div className="ins-field-head">선택된 슬라이드 ({editing.slideIds.length}장)</div>
                  <div className="cshow-scroll">
                    {editing.slideIds.map((id, i) => (
                      <div key={`${id}-${i}`} className="cshow-pick-item">
                        <span>{slideLabel(id)}</span>
                        <span className="cshow-acts">
                          <button type="button" className="icon-btn" title="위로" disabled={i === 0} onClick={() => moveChosen(i, -1)}>
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title="아래로"
                            disabled={i === editing.slideIds.length - 1}
                            onClick={() => moveChosen(i, 1)}
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title="제거"
                            onClick={() => setEditing({ ...editing, slideIds: editing.slideIds.filter((_, j) => j !== i) })}
                          >
                            <X size={13} />
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <div className="ins-modal-actions">
              <button type="button" className="ins-btn is-primary" disabled={!editing.name.trim() || editing.slideIds.length === 0} onClick={() => void saveEdit()}>
                저장
              </button>
              <button type="button" className="ins-btn" onClick={() => setEditing(null)}>
                뒤로
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
