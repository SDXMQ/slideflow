import { useEffect, useState } from "react";
import { Accessibility, Check, Eraser, History, Lock, ShieldCheck, ShieldOff } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { batch } from "../editor/actions.ts";
import { buildCleanCommands, hashPassword, inspectDocument, type CleanTargets } from "../editor/docTools.ts";
import { applyLoaded, type FileInfo } from "../editor/file.ts";
import { editor, useEditor } from "../editor/store.ts";
import { hasBackend } from "../ipc.ts";
import type { MetaProperties } from "../model.ts";

interface VersionEntry {
  id: string;
  savedAt: number;
  label: string;
  slideCount: number;
}

/** 파일 › 정보 백스테이지: 문서 속성, 프레젠테이션 보호, 문제 확인(접근성·문서 검사), 버전 기록 */
export function BackstageInfo({ onClose }: { onClose: () => void }) {
  const doc = useEditor((s) => s.doc);
  const fileInfo = useEditor((s) => s.fileInfo);
  const dirty = useEditor((s) => s.status.dirty);
  const meta = doc?.meta;

  const [title, setTitle] = useState(meta?.title ?? "");
  const [author, setAuthor] = useState(meta?.author ?? "");
  const [subject, setSubject] = useState(meta?.subject ?? "");
  const [category, setCategory] = useState(meta?.category ?? "");
  const [keywordsText, setKeywordsText] = useState((meta?.keywords ?? []).join(", "));
  const [pwInput, setPwInput] = useState("");
  const [inspectOpen, setInspectOpen] = useState(false);
  const [cleanOpts, setCleanOpts] = useState<CleanTargets>({
    memos: true,
    notes: false,
    hiddenSlides: false,
    personalInfo: true,
    properties: false,
  });
  const [versions, setVersions] = useState<VersionEntry[]>([]);
  const [snapLabel, setSnapLabel] = useState("");
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    setTitle(meta?.title ?? "");
    setAuthor(meta?.author ?? "");
    setSubject(meta?.subject ?? "");
    setCategory(meta?.category ?? "");
    setKeywordsText((meta?.keywords ?? []).join(", "));
  }, [meta?.title, meta?.author, meta?.subject, meta?.category, meta?.keywords]);

  const reloadVersions = async () => {
    if (!hasBackend) return;
    try {
      setVersions(await invoke<VersionEntry[]>("list_versions"));
    } catch {
      setVersions([]);
    }
  };
  useEffect(() => {
    void reloadVersions();
  }, [fileInfo.path, meta?.title]);

  if (!doc || !meta) return null;

  const buildProps = (patch: Partial<MetaProperties> = {}): MetaProperties => ({
    title: (patch.title ?? title).trim() || meta.title,
    author: (patch.author !== undefined ? patch.author : author).trim() || undefined,
    subject: (patch.subject !== undefined ? patch.subject : subject).trim() || undefined,
    category: (patch.category !== undefined ? patch.category : category).trim() || undefined,
    keywords:
      patch.keywords ??
      keywordsText
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean),
    finalized: patch.finalized ?? !!meta.finalized,
    readOnly: patch.readOnly ?? !!meta.readOnly,
    passwordHash: patch.passwordHash !== undefined ? patch.passwordHash : meta.passwordHash,
  });

  const commitMeta = async (props: MetaProperties, msg: string) => {
    if (await editor().apply({ type: "setMetaProperties", props })) setNote(msg);
  };

  const inspection = inspectDocument(doc);

  return (
    <div className="bs-info-layout">
      <div className="bs-info-main">
        <h1>정보</h1>

        <div className="bs-card">
          <ShieldCheck size={30} strokeWidth={1.4} />
          <div className="bs-card-body">
            <h2>프레젠테이션 보호</h2>
            <p>편집을 마치기 전에 최종본으로 표시하거나, 읽기 전용·편집 암호를 걸어 의도치 않은 수정을 막습니다.</p>
            <div className="bs-act-row">
              <button
                type="button"
                className={`fmt-btn${meta.finalized ? " is-active" : ""}`}
                onClick={() => void commitMeta(buildProps({ finalized: !meta.finalized }), meta.finalized ? "최종본 표시를 해제했습니다." : "최종본으로 표시했습니다.")}
              >
                {meta.finalized ? <Check size={14} /> : <Lock size={14} />} {meta.finalized ? "최종본 표시됨" : "최종본으로 표시"}
              </button>
              <button
                type="button"
                className={`fmt-btn${meta.readOnly ? " is-active" : ""}`}
                onClick={() => void commitMeta(buildProps({ readOnly: !meta.readOnly }), meta.readOnly ? "읽기 전용 권장을 해제했습니다." : "항상 읽기 전용으로 열도록 설정했습니다.")}
              >
                {meta.readOnly ? "읽기 전용 권장 켜짐" : "항상 읽기 전용으로 열기"}
              </button>
            </div>
            <div className="bs-pw-row">
              <input
                type="password"
                value={pwInput}
                placeholder={meta.passwordHash ? "새 암호 입력 (변경)" : "편집 보호 암호 입력"}
                onChange={(e) => setPwInput(e.target.value)}
              />
              <button
                type="button"
                className="fmt-btn"
                disabled={!pwInput}
                onClick={async () => {
                  const h = await hashPassword(pwInput);
                  setPwInput("");
                  await commitMeta(buildProps({ passwordHash: h, finalized: true }), "편집 보호 암호를 설정했습니다.");
                }}
              >
                암호로 보호
              </button>
              {meta.passwordHash && (
                <button
                  type="button"
                  className="fmt-btn"
                  onClick={() => void commitMeta(buildProps({ passwordHash: "" }), "편집 보호 암호를 해제했습니다.")}
                >
                  <ShieldOff size={14} /> 암호 해제
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="bs-card">
          <Eraser size={30} strokeWidth={1.4} />
          <div className="bs-card-body">
            <h2>프레젠테이션 준비 · 문제 확인</h2>
            <p>접근성 문제를 점검하거나, 배포 전 숨겨진 메모·발표자 노트·숨긴 슬라이드·개인 정보를 찾아 지웁니다.</p>
            <div className="bs-act-row">
              <button
                type="button"
                className="fmt-btn"
                onClick={() => {
                  if (editor().rightPane !== "accessibility") editor().toggleRightPane("accessibility");
                  onClose();
                }}
              >
                <Accessibility size={14} /> 접근성 검사
              </button>
              <button type="button" className="fmt-btn" onClick={() => setInspectOpen((v) => !v)}>
                <Eraser size={14} /> 문서 검사 {inspectOpen ? "접기" : "열기"}
              </button>
            </div>
            {inspectOpen && (
              <div className="bs-inspect-box">
                <label className="sh-check">
                  <input type="checkbox" checked={!!cleanOpts.memos} onChange={(e) => setCleanOpts({ ...cleanOpts, memos: e.target.checked })} />
                  슬라이드 메모 ({inspection.memoCount}개)
                </label>
                <label className="sh-check">
                  <input type="checkbox" checked={!!cleanOpts.notes} onChange={(e) => setCleanOpts({ ...cleanOpts, notes: e.target.checked })} />
                  발표자 노트 ({inspection.notesSlides.length}장)
                </label>
                <label className="sh-check">
                  <input type="checkbox" checked={!!cleanOpts.hiddenSlides} onChange={(e) => setCleanOpts({ ...cleanOpts, hiddenSlides: e.target.checked })} />
                  숨긴 슬라이드 ({inspection.hiddenSlides.length}장)
                </label>
                <label className="sh-check">
                  <input type="checkbox" checked={!!cleanOpts.personalInfo} onChange={(e) => setCleanOpts({ ...cleanOpts, personalInfo: e.target.checked })} />
                  개인 정보 ({inspection.personalInfoFields.join(", ") || "없음"})
                </label>
                <label className="sh-check">
                  <input type="checkbox" checked={!!cleanOpts.properties} onChange={(e) => setCleanOpts({ ...cleanOpts, properties: e.target.checked })} />
                  문서 속성 ({inspection.metadataFields.join(", ") || "없음"})
                </label>
                <button
                  type="button"
                  className="bs-primary"
                  onClick={async () => {
                    const cmds = buildCleanCommands(doc, cleanOpts);
                    if (!cmds.length) return setNote("제거할 항목이 없습니다.");
                    if (await editor().apply(cmds.length === 1 ? cmds[0] : batch(cmds))) {
                      setNote(`선택한 숨은 데이터 ${cmds.length}건 정리 완료 (Ctrl+Z로 복구 가능)`);
                    }
                  }}
                >
                  선택 항목 모두 제거
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="bs-card">
          <History size={30} strokeWidth={1.4} />
          <div className="bs-card-body">
            <h2>버전 기록</h2>
            <p>저장할 때 자동으로 남거나 직접 남긴 스냅샷 목록입니다. 이전 상태를 선택해 복원할 수 있습니다.</p>
            <div className="bs-pw-row">
              <input
                type="text"
                value={snapLabel}
                placeholder="스냅샷 메모 (예: 초안 검토)"
                onChange={(e) => setSnapLabel(e.target.value)}
              />
              <button
                type="button"
                className="bs-primary"
                disabled={!hasBackend}
                onClick={async () => {
                  try {
                    await invoke("save_version_snapshot", { label: snapLabel.trim() || null });
                    setSnapLabel("");
                    await reloadVersions();
                    setNote("현재 상태를 버전 기록에 저장했습니다.");
                  } catch (e) {
                    editor().setError(String(e));
                  }
                }}
              >
                현재 버전 저장
              </button>
            </div>
            {versions.length === 0 ? (
              <p className="bs-note">기록된 버전 스냅샷이 없습니다.</p>
            ) : (
              <ul className="bs-ver-list">
                {versions.map((v) => (
                  <li key={v.id} className="bs-ver-row">
                    <span>
                      <b>{v.label || "자동 스냅샷"}</b>
                      <small>
                        {new Date(v.savedAt).toLocaleString("ko-KR")} · {v.slideCount}장
                      </small>
                    </span>
                    <button
                      type="button"
                      className="fmt-btn"
                      onClick={async () => {
                        try {
                          const info = await invoke<FileInfo>("restore_version", { id: v.id });
                          await applyLoaded(info);
                          setNote("선택한 버전을 복원했습니다.");
                        } catch (e) {
                          editor().setError(String(e));
                        }
                      }}
                    >
                      복원
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {note && <p className="bs-note">{note}</p>}
      </div>

      <aside className="bs-info-side">
        <h2>속성</h2>
        <dl className="bs-info">
          <dt>위치</dt>
          <dd>{fileInfo.path ?? "아직 저장되지 않음"}</dd>
          <dt>슬라이드</dt>
          <dd>{doc.slides.length}장</dd>
          <dt>크기</dt>
          <dd>
            {meta.size.width} × {meta.size.height}
          </dd>
          <dt>상태</dt>
          <dd>{dirty ? "저장되지 않은 변경 사항 있음" : "저장됨"}</dd>
        </dl>
        {fileInfo.fromHtml && <p className="bs-note">HTML에서 연 문서입니다. 이미지가 압축본일 수 있으니 .sflow로 저장하세요.</p>}

        <div className="bs-props-form">
          <label>
            제목
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            작성자
            <input value={author} placeholder="이름" onChange={(e) => setAuthor(e.target.value)} />
          </label>
          <label>
            주제
            <input value={subject} placeholder="문서 설명" onChange={(e) => setSubject(e.target.value)} />
          </label>
          <label>
            범주
            <input value={category} placeholder="예: 기획, 보고" onChange={(e) => setCategory(e.target.value)} />
          </label>
          <label>
            태그 (쉼표 구분)
            <input value={keywordsText} placeholder="태그1, 태그2" onChange={(e) => setKeywordsText(e.target.value)} />
          </label>
          <button type="button" className="bs-primary" onClick={() => void commitMeta(buildProps(), "문서 속성을 저장했습니다.")}>
            속성 적용
          </button>
        </div>
      </aside>
    </div>
  );
}
