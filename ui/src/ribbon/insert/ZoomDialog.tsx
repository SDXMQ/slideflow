import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { LayoutGrid, RectangleHorizontal, Rows3, X, ZoomIn } from "lucide-react";
import { MenuItem, RibbonDropdown } from "../components.tsx";
import type { Id } from "../../model.ts";
import { sectionRanges } from "../../editor/sections.ts";
import { useEditor } from "../../editor/store.ts";
import { insertSummaryZoom, insertZooms } from "../../editor/zoom.ts";
import { SlideThumb } from "../../shell/SlideThumb.tsx";
import "./zoom.css";

export type ZoomKind = "summary" | "section" | "slide";

const TEXT: Record<ZoomKind, { title: string; hint: string; ok: string }> = {
  summary: {
    title: "요약 확대/축소 삽입",
    hint: "요약에 넣을 슬라이드를 고르세요. 고른 슬라이드마다 구역이 시작되고, 앞에 요약 슬라이드가 새로 생깁니다.",
    ok: "삽입",
  },
  section: { title: "구역 확대/축소 삽입", hint: "현재 슬라이드에 넣을 구역을 고르세요. 쇼에서 누르면 구역을 끝까지 보고 돌아옵니다.", ok: "삽입" },
  slide: { title: "슬라이드 확대/축소 삽입", hint: "현재 슬라이드에 넣을 슬라이드를 고르세요. 쇼에서 누르면 그 슬라이드로 확대해 갔다 돌아옵니다.", ok: "삽입" },
};

/** 확대/축소 대화 상자: 슬라이드(또는 구역) 축소판을 골라 넣는다 */
export function ZoomDialog({ kind, onClose }: { kind: ZoomKind; onClose: () => void }) {
  const doc = useEditor((s) => s.doc);
  const html = useEditor((s) => s.slideHtml);
  const current = useEditor((s) => s.currentSlideId);
  const [picked, setPicked] = useState<Id[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** 고를 거리: 구역이면 구역의 첫 슬라이드, 아니면 슬라이드 (현재 슬라이드는 슬라이드 확대에서 뺀다) */
  const items = useMemo(() => {
    if (!doc) return [];
    if (kind === "section")
      return sectionRanges(doc).map((r) => ({
        id: r.section.first,
        label: r.section.name,
        sub: `슬라이드 ${r.start + 1}${r.end - r.start > 1 ? `~${r.end}` : ""}`,
      }));
    return doc.slides
      .map((s, i) => ({ id: s.id, label: `${i + 1}`, sub: "", hidden: !!s.hidden }))
      // 숨긴 슬라이드는 쇼에서 갈 수 없어 뺀다
      .filter((x) => !x.hidden && !(kind === "slide" && x.id === current));
  }, [doc, kind, current]);

  if (!doc) return null;
  const { width, height } = doc.meta.size;
  const toggle = (id: Id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const ok = async () => {
    // 고른 차례가 아니라 슬라이드 순서대로 넣는다
    const ordered = items.map((x) => x.id).filter((id) => picked.includes(id));
    if (kind === "summary") await insertSummaryZoom(ordered);
    else await insertZooms(ordered, kind === "section");
    onClose();
  };
  const t = TEXT[kind];

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ins-modal zoom-dlg" role="dialog" aria-label={t.title}>
        <div className="ins-modal-title">
          <span>{t.title}</span>
          <button type="button" className="icon-btn" title="닫기" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="ins-modal-body">
          <p className="zoom-dlg-hint">{t.hint}</p>
          {items.length === 0 ? (
            <p className="zoom-dlg-empty">{kind === "section" ? "구역이 없습니다. 홈 탭 → 구역에서 먼저 만드세요." : "고를 슬라이드가 없습니다."}</p>
          ) : (
            <div className="zoom-dlg-grid">
              {items.map((x) => (
                <label key={x.id} className={`zoom-dlg-item${picked.includes(x.id) ? " is-picked" : ""}`}>
                  <SlideThumb html={html[x.id] ?? ""} width={168} stageW={width} stageH={height} />
                  <span className="zoom-dlg-label">
                    <input type="checkbox" checked={picked.includes(x.id)} onChange={() => toggle(x.id)} />
                    <span>{x.label}</span>
                    {x.sub && <span className="zoom-dlg-sub">{x.sub}</span>}
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="ins-modal-actions">
          <button type="button" className="ins-btn is-primary" disabled={!picked.length} onClick={ok}>
            {t.ok}
          </button>
          <button type="button" className="ins-btn" onClick={onClose}>
            취소
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** 삽입 탭 → 링크 그룹의 "확대/축소" 단추 */
export function ZoomDropdown() {
  const doc = useEditor((s) => s.doc);
  const master = useEditor((s) => s.view === "master");
  const [open, setOpen] = useState<ZoomKind | null>(null);
  const hasSections = !!doc?.sections?.length;
  return (
    <>
      <RibbonDropdown size="large" icon={ZoomIn} label="확대/축소" disabled={!doc || master} title="다른 슬라이드·구역으로 확대해 가는 축소판 삽입">
        {(close) => (
          <>
            <MenuItem
              icon={LayoutGrid}
              label="요약 확대/축소"
              hint="새 요약 슬라이드"
              onClick={() => {
                close();
                setOpen("summary");
              }}
            />
            <MenuItem
              icon={Rows3}
              label="구역 확대/축소"
              disabled={!hasSections}
              hint={hasSections ? undefined : "구역 없음"}
              onClick={() => {
                close();
                setOpen("section");
              }}
            />
            <MenuItem
              icon={RectangleHorizontal}
              label="슬라이드 확대/축소"
              onClick={() => {
                close();
                setOpen("slide");
              }}
            />
          </>
        )}
      </RibbonDropdown>
      {open && <ZoomDialog kind={open} onClose={() => setOpen(null)} />}
    </>
  );
}
