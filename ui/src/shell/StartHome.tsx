import { useEffect, useMemo, useState } from "react";
import { FileCode, FileText, Search, Star, X } from "lucide-react";
import { buildLayout } from "../editor/layouts.ts";
import { openRecent, recentFiles, removeRecent, setRecentPinned, type RecentFile } from "../editor/file.ts";
import { backgroundCss, ensureFontLinks, fontStack, THEMES } from "../design/themes.ts";
import type { Theme } from "../model.ts";
import { newPresentation } from "./ModePickDialog.tsx";

/** 새로 만들기 서식: 빈 문서 + SlideFlow 테마. 모두 제목 슬라이드로 시작한다 */
const TEMPLATES: { name: string; theme?: Theme }[] = [{ name: "새 프레젠테이션" }, ...THEMES.map((t) => ({ name: t.name ?? "테마", theme: t }))];

async function createFrom(theme: Theme | undefined): Promise<boolean> {
  return newPresentation({ theme: theme && structuredClone(theme), elements: buildLayout("title").elements });
}

function TemplateThumb({ theme }: { theme?: Theme }) {
  return (
    <span className={`sh-thumb${theme ? "" : " is-blank"}`} style={theme ? { background: backgroundCss(theme.background), color: theme.colors[0] } : undefined}>
      {theme && (
        <>
          <span className="sh-thumb-title" style={{ fontFamily: fontStack(theme.fonts.heading) }}>
            제목
          </span>
          <span className="sh-thumb-sub" style={{ fontFamily: fontStack(theme.fonts.body) }}>
            부제목
          </span>
          <span className="sh-thumb-bar" style={{ background: theme.colors[1] }} />
        </>
      )}
    </span>
  );
}

/** 서식 카드 줄 (limit 이 있으면 앞에서부터 그만큼) */
export function TemplateRow({ limit, onDone }: { limit?: number; onDone: () => void }) {
  useEffect(() => ensureFontLinks(THEMES.flatMap((t) => [t.fonts.heading, t.fonts.body])), []);
  const list = limit ? TEMPLATES.slice(0, limit) : TEMPLATES;
  return (
    <div className={`sh-templates${limit ? "" : " is-wrap"}`}>
      {list.map((t) => (
        <button key={t.name} type="button" className="sh-template" onClick={async () => (await createFrom(t.theme)) && onDone()}>
          <TemplateThumb theme={t.theme} />
          <span className="sh-template-name">{t.name}</span>
        </button>
      ))}
    </div>
  );
}

/** 수정한 날짜: 오늘은 시각만, 어제, 이번 주는 요일, 올해는 월 일, 그 전은 연도까지 */
export function fmtDate(ms: number | null, now = new Date()): string {
  if (ms === null) return "";
  const d = new Date(ms);
  const time = d.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
  const day0 = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day0(now) - day0(d)) / 86_400_000);
  if (days === 0) return time;
  if (days === 1) return `어제 ${time}`;
  if (days > 1 && days < 7) return `${d.toLocaleDateString("ko-KR", { weekday: "short" })} ${time}`;
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}월 ${d.getDate()}일`;
  return d.toLocaleDateString("ko-KR");
}

/** 폴더 경로를 "C: » 문서 » 발표" 처럼 */
const crumbs = (folder: string) =>
  folder
    .split(/[\\/]+/)
    .filter(Boolean)
    .join(" » ");

/** 최근 항목·즐겨찾기 목록과 검색 */
export function RecentPanel({ onDone }: { onDone: () => void }) {
  const [list, setList] = useState<RecentFile[] | null>(null);
  const [tab, setTab] = useState<"recent" | "pinned">("recent");
  const [query, setQuery] = useState("");

  const reload = () =>
    recentFiles()
      .then(setList)
      .catch(() => setList([]));
  useEffect(() => {
    void reload();
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (list ?? []).filter((f) => (tab === "recent" || f.pinned) && (!q || f.name.toLowerCase().includes(q) || f.folder.toLowerCase().includes(q)));
  }, [list, tab, query]);

  return (
    <section className="sh-recent">
      <div className="sh-recent-bar">
        <div className="sh-chips" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "recent"}
            className={`sh-chip${tab === "recent" ? " is-active" : ""}`}
            onClick={() => setTab("recent")}
          >
            최근 항목
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "pinned"}
            className={`sh-chip${tab === "pinned" ? " is-active" : ""}`}
            onClick={() => setTab("pinned")}
          >
            즐겨찾기
          </button>
        </div>
        <label className="sh-search">
          <Search size={16} />
          <input type="search" placeholder="파일 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      <div className="sh-head">
        <span>이름</span>
        <span>수정한 날짜</span>
      </div>
      {list && shown.length === 0 && (
        <p className="sh-empty">
          {query
            ? "검색과 맞는 파일이 없습니다."
            : tab === "pinned"
              ? "즐겨찾기한 파일이 없습니다. 목록에서 별표를 누르면 여기에 모입니다."
              : "최근에 연 파일이 없습니다."}
        </p>
      )}
      <ul className="sh-list">
        {shown.map((f) => {
          const Icon = /\.html?$/i.test(f.name) ? FileCode : FileText;
          return (
            <li key={f.path} className={`sh-row${f.exists ? "" : " is-missing"}`}>
              <button
                type="button"
                className="sh-open"
                title={f.exists ? f.path : `파일을 찾을 수 없음: ${f.path}`}
                disabled={!f.exists}
                onClick={async () => (await openRecent(f.path)) && onDone()}
              >
                <Icon size={28} strokeWidth={1.4} className="sh-icon" />
                <span className="sh-names">
                  <span className="sh-name">{f.name}</span>
                  <span className="sh-folder">{f.exists ? crumbs(f.folder) : "찾을 수 없음"}</span>
                </span>
                <span className="sh-date">{fmtDate(f.modified)}</span>
              </button>
              <button
                type="button"
                className={`sh-act${f.pinned ? " is-pinned" : ""}`}
                title={f.pinned ? "즐겨찾기에서 빼기" : "즐겨찾기에 추가"}
                aria-pressed={f.pinned}
                onClick={async () => {
                  await setRecentPinned(f.path, !f.pinned);
                  await reload();
                }}
              >
                <Star size={16} fill={f.pinned ? "currentColor" : "none"} />
              </button>
              <button
                type="button"
                className="sh-act sh-remove"
                title="목록에서 제거 (파일은 그대로)"
                onClick={async () => {
                  await removeRecent(f.path);
                  await reload();
                }}
              >
                <X size={16} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
