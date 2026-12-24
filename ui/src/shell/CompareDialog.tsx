import { useState } from "react";
import { createPortal } from "react-dom";
import { Check, FolderOpen, GitCompareArrows, X } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { diffPresentations, type SlideDiff } from "../editor/docTools.ts";
import { editor, useEditor } from "../editor/store.ts";
import { hasBackend } from "../ipc.ts";
import { clone, type Presentation } from "../model.ts";

interface CompareDoc {
  name: string;
  doc: Presentation;
}

const STATUS_LABEL: Record<SlideDiff["status"], string> = {
  same: "동일",
  modified: "변경됨",
  added: "추가됨",
  removed: "현재만 있음",
};

/** 두 프레젠테이션을 비교하여 슬라이드별 차이를 보고 받아들이기(적용) */
export function CompareDialog({ onClose }: { onClose: () => void }) {
  const doc = useEditor((s) => s.doc);
  const [otherName, setOtherName] = useState<string | null>(null);
  const [otherDoc, setOtherDoc] = useState<Presentation | null>(null);
  const [applied, setApplied] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState<string | null>(null);

  if (!doc) return null;

  const pickFile = async () => {
    if (!hasBackend) return setErr("데스크톱 앱에서만 파일 비교를 열 수 있습니다.");
    setErr(null);
    try {
      const res = await invoke<CompareDoc | null>("pick_compare_document");
      if (!res) return;
      setOtherName(res.name);
      setOtherDoc(res.doc);
      setApplied({});
    } catch (e) {
      setErr(String(e));
    }
  };

  const diffs = otherDoc ? diffPresentations(doc, otherDoc) : [];

  const acceptDiff = async (d: SlideDiff) => {
    if (!d.otherSlide) return;
    if (d.status === "added") {
      const copy = clone(d.otherSlide);
      copy.id = "";
      copy.elements.forEach((e) => (e.id = ""));
      if (await editor().apply({ type: "insertSlide", index: null, slide: copy })) {
        setApplied((a) => ({ ...a, [d.slideId]: true }));
      }
    } else if (d.status === "modified") {
      const copy = clone(d.otherSlide);
      copy.id = d.slideId;
      if (await editor().apply({ type: "restoreSlide", slide: copy })) {
        setApplied((a) => ({ ...a, [d.slideId]: true }));
      }
    }
  };

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ins-modal cmp-dialog" role="dialog" aria-label="프레젠테이션 비교">
        <div className="ins-modal-title">
          <span>
            <GitCompareArrows size={16} /> 프레젠테이션 비교
          </span>
          <button type="button" className="icon-btn" onClick={onClose} title="닫기">
            <X size={16} />
          </button>
        </div>
        <div className="ins-modal-body cmp-body">
          <div className="cmp-top">
            <button type="button" className="fmt-btn" onClick={() => void pickFile()}>
              <FolderOpen size={14} /> {otherName ? `비교 파일 변경 (${otherName})` : "비교할 파일 선택…"}
            </button>
            {otherDoc && (
              <span className="bg-muted">
                현재 {doc.slides.length}장 vs 비교 {otherDoc.slides.length}장
              </span>
            )}
          </div>
          {err && <p className="ins-error">{err}</p>}
          {!otherDoc ? (
            <div className="placeholder">비교할 .sflow, .html 또는 .pptx 파일을 선택하세요.</div>
          ) : (
            <ul className="cmp-list">
              {diffs.map((d) => (
                <li key={`${d.status}-${d.slideId}`} className={`cmp-row is-${d.status}`}>
                  <span className={`cmp-badge is-${d.status}`}>{STATUS_LABEL[d.status]}</span>
                  <div className="cmp-meta">
                    <b>
                      {d.currentIndex !== null ? `#${d.currentIndex + 1} ` : ""}
                      {d.title}
                    </b>
                    <small>{d.summary.join(" · ")}</small>
                  </div>
                  {(d.status === "modified" || d.status === "added") && (
                    <button
                      type="button"
                      className="fmt-btn"
                      disabled={!!applied[d.slideId]}
                      onClick={() => void acceptDiff(d)}
                    >
                      {applied[d.slideId] ? (
                        <>
                          <Check size={13} /> 적용됨
                        </>
                      ) : (
                        "받아들이기"
                      )}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
