import { useState } from "react";
import { ArrowLeft, FileArchive, FileCode, FilePlus, FolderOpen, Info, Save, SaveAll, type LucideIcon } from "lucide-react";
import { exportHtml, exportSite, newDocument, openDocument, saveDocument, saveDocumentAs } from "../../editor/file.ts";
import { useEditor } from "../../editor/store.ts";
import type { RibbonTabDef } from "../registry.ts";

type Page = "info" | "export";

/** 파일 (백스테이지): 새로 만들기 / 열기 / 저장 / 다른 이름으로 저장 / 내보내기 / 정보 */
function FileTab({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState<Page>("info");
  const [exported, setExported] = useState<string | null>(null);
  const [siteExported, setSiteExported] = useState<string | null>(null);
  const [quality, setQuality] = useState("85");
  const doc = useEditor((s) => s.doc);
  const fileInfo = useEditor((s) => s.fileInfo);
  const dirty = useEditor((s) => s.status.dirty);

  const run = (fn: () => Promise<unknown>) => async () => {
    const ok = await fn();
    if (ok !== false && ok !== null) onClose();
  };

  const item = (icon: LucideIcon, label: string, onClick: () => void, active = false) => (
    <button type="button" className={`bs-item${active ? " is-active" : ""}`} onClick={onClick}>
      {(() => {
        const I = icon;
        return <I size={18} strokeWidth={1.6} />;
      })()}
      <span>{label}</span>
    </button>
  );

  return (
    <div className="backstage-body">
      <nav className="bs-nav">
        <button type="button" className="bs-back" title="돌아가기 (Esc)" onClick={onClose}>
          <ArrowLeft size={20} />
        </button>
        {item(FilePlus, "새로 만들기", run(newDocument))}
        {item(FolderOpen, "열기", run(openDocument))}
        <div className="bs-sep" />
        {item(Info, "정보", () => setPage("info"), page === "info")}
        {item(Save, "저장", run(saveDocument))}
        {item(SaveAll, "다른 이름으로 저장", run(saveDocumentAs))}
        {item(FileCode, "내보내기", () => setPage("export"), page === "export")}
      </nav>
      <section className="bs-content" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        {page === "info" && (
          <>
            <h1>정보</h1>
            <dl className="bs-info">
              <dt>제목</dt>
              <dd>{doc?.meta.title ?? "-"}</dd>
              <dt>위치</dt>
              <dd>{fileInfo.path ?? "아직 저장되지 않음"}</dd>
              <dt>슬라이드</dt>
              <dd>{doc?.slides.length ?? 0}장</dd>
              <dt>크기</dt>
              <dd>
                {doc?.meta.size.width} × {doc?.meta.size.height}
              </dd>
              <dt>상태</dt>
              <dd>{dirty ? "저장되지 않은 변경 사항 있음" : "저장됨"}</dd>
            </dl>
            {fileInfo.fromHtml && <p className="bs-note">HTML에서 연 문서입니다. 이미지가 압축본일 수 있으니 .sflow로 저장하세요.</p>}
          </>
        )}
        {page === "export" && (
          <>
            <h1>내보내기</h1>
            <div className="bs-card">
              <FileCode size={32} strokeWidth={1.4} />
              <div>
                <h2>단일 HTML 파일</h2>
                <p>브라우저에서 바로 발표할 수 있는 파일 하나로 내보냅니다. 이미지·런타임이 포함되고, 나중에 SlideFlow에서 다시 열어 편집할 수 있습니다.</p>
                <label className="bs-field">
                  이미지
                  <select value={quality} onChange={(e) => setQuality(e.target.value)}>
                    <option value="85">최적화 (WebP, 표시 크기 2배까지 축소)</option>
                    <option value="95">고화질 (WebP 95)</option>
                    <option value="original">원본 그대로</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="bs-primary"
                  onClick={async () => {
                    const p = await exportHtml(quality === "original" ? null : Number(quality));
                    if (p) setExported(p);
                  }}
                >
                  HTML로 내보내기
                </button>
                {exported && <p className="bs-note">내보냄: {exported}</p>}
              </div>
            </div>
            <div className="bs-card">
              <FileArchive size={32} strokeWidth={1.4} />
              <div>
                <h2>웹사이트 (.zip)</h2>
                <p>
                  index.html, CSS, JS, 에셋 파일을 나눠 담은 zip 으로 내보냅니다. 개체의 위치와 서식은 css/style.css 의 규칙으로 들어가서 코드를 직접 고치거나 GitHub Pages 같은 정적 호스팅에 그대로 올릴 수 있습니다.
                </p>
                <button
                  type="button"
                  className="bs-primary"
                  onClick={async () => {
                    const p = await exportSite();
                    if (p) setSiteExported(p);
                  }}
                >
                  zip으로 내보내기
                </button>
                {siteExported && <p className="bs-note">내보냄: {siteExported}</p>}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

const tab: RibbonTabDef = { id: "file", label: "파일", order: 0, backstage: true, Component: FileTab as RibbonTabDef["Component"] };
export default tab;
