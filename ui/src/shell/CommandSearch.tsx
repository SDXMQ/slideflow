import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { isVisibleIn } from "../editor/mode.ts";
import { editor, useEditor } from "../editor/store.ts";
import { newPresentation } from "./ModePickDialog.tsx";
import { exportHtml, exportSite, openDocument, saveDocument, saveDocumentAs } from "../editor/file.ts";
import { ribbonTabs } from "../ribbon/registry.ts";
import "./commandSearch.css";

/**
 * 명령 검색 (제목 줄, Alt+Q). 리본의 모든 버튼을 이름으로 찾아 실행한다.
 *
 * 따로 명령 목록을 관리하지 않는다: 검색 칸을 여는 동안 보이는 리본 탭을 화면 밖에 그려
 * 버튼 이름(title)과 그룹 이름을 모으고, 고르면 그 탭으로 가서 같은 자리의 버튼을 누른다.
 * 그래서 탭에 버튼을 더하면 따로 등록하지 않아도 검색된다.
 */

interface Entry {
  key: string;
  label: string;
  /** 어디 있는지 (탭 › 그룹) */
  where: string;
  disabled?: boolean;
  run: () => void;
  /** 검색용 정규화 문자열 */
  hay: string;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/** 이름 끝의 단축키 표시 "(Ctrl+B)" 는 검색 결과 오른쪽에 따로 보인다 */
function splitShortcut(title: string): [string, string | null] {
  const m = /^(.*?)\s*\(([^()]*(?:Ctrl|Shift|Alt|F\d)[^()]*)\)\s*$/.exec(title);
  return m ? [m[1], m[2]] : [title, null];
}

const FILE_COMMANDS: { label: string; run: () => unknown }[] = [
  { label: "새 프레젠테이션 (Ctrl+N)", run: () => newPresentation() },
  { label: "열기 (Ctrl+O)", run: () => openDocument() },
  { label: "저장 (Ctrl+S)", run: () => saveDocument() },
  { label: "다른 이름으로 저장", run: () => saveDocumentAs() },
  { label: "HTML로 내보내기", run: () => exportHtml() },
  { label: "웹 사이트 폴더로 내보내기", run: () => exportSite() },
  { label: "처음부터 슬라이드 쇼 (F5)", run: () => editor().startShow("start") },
  { label: "현재 슬라이드부터 쇼 (Shift+F5)", run: () => editor().startShow("current") },
];

/** 리본 탭으로 가서 같은 이름의 n번째 버튼을 누른다 */
function pressRibbonButton(tabId: string, title: string, nth: number) {
  editor().setActiveTab(tabId);
  let tries = 0;
  const attempt = () => {
    const btns = [...document.querySelectorAll<HTMLButtonElement>(".ribbon button.rb-btn")].filter((b) => b.title === title);
    const b = btns[nth] ?? btns[0];
    if (b) {
      b.focus();
      if (!b.disabled) b.click();
      return;
    }
    if (++tries < 10) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}

export function CommandSearch() {
  const mode = useEditor((s) => s.mode);
  useEditor((s) => s.selection);
  useEditor((s) => s.view);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [indexed, setIndexed] = useState<Entry[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);

  const tabs = ribbonTabs.filter((t) => !t.backstage && isVisibleIn(mode, t.level) && (!t.visible || t.visible()));

  // Alt+Q: 검색 칸으로
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "q") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 화면 밖에 그린 탭들에서 버튼을 모은다
  useLayoutEffect(() => {
    if (!open) return;
    const host = hostRef.current;
    if (!host) return;
    const out: Entry[] = [];
    host.querySelectorAll<HTMLElement>("[data-cmd-tab]").forEach((tabEl) => {
      const tabId = tabEl.dataset.cmdTab!;
      const tabLabel = tabEl.dataset.cmdLabel ?? tabId;
      const seen = new Map<string, number>();
      tabEl.querySelectorAll<HTMLButtonElement>("button.rb-btn").forEach((b) => {
        const title = b.title?.trim();
        if (!title) return;
        const nth = seen.get(title) ?? 0;
        seen.set(title, nth + 1);
        const group = b.closest(".rb-group")?.querySelector(".rb-group-label")?.textContent ?? "";
        // 색 칸(#ffffff) 같은 이름 없는 버튼은 뺀다
        if (/^#[0-9a-f]{3,8}$/i.test(title)) return;
        const where = group ? `${tabLabel} › ${group}` : tabLabel;
        out.push({
          key: `${tabId}:${title}:${nth}`,
          label: title,
          where,
          disabled: b.disabled,
          run: () => pressRibbonButton(tabId, title, nth),
          hay: norm(`${title} ${group} ${tabLabel}`),
        });
      });
      out.push({
        key: `tab:${tabId}`,
        label: `${tabLabel} 탭`,
        where: "리본",
        run: () => editor().setActiveTab(tabId),
        hay: norm(`${tabLabel} 탭`),
      });
    });
    FILE_COMMANDS.forEach((c) => out.push({ key: `file:${c.label}`, label: c.label, where: "파일", run: () => void c.run(), hay: norm(`${c.label} 파일`) }));
    setIndexed(out);
  }, [open, mode, tabs.map((t) => t.id).join(",")]);

  const results = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean).map(norm);
    if (!words.length) return [];
    const scored = indexed
      .filter((e) => words.every((w) => e.hay.includes(w)))
      .map((e) => {
        const l = norm(e.label);
        const score = (l.startsWith(words[0]) ? 0 : l.includes(words[0]) ? 1 : 2) + (e.disabled ? 3 : 0);
        return { e, score };
      });
    scored.sort((a, b) => a.score - b.score || a.e.label.length - b.e.label.length);
    // 같은 이름·같은 자리 중복(굵게가 홈 탭과 그리기 탭에 있는 경우 등)은 자리가 다르면 둘 다 둔다
    const seen = new Set<string>();
    return scored
      .map((x) => x.e)
      .filter((e) => {
        const k = `${e.label}|${e.where}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 12);
  }, [q, indexed]);

  useEffect(() => setActive(0), [q]);

  const close = () => {
    setOpen(false);
    setQ("");
    inputRef.current?.blur();
  };
  const choose = (e: Entry | undefined) => {
    if (!e || e.disabled) return;
    close();
    e.run();
  };

  return (
    <div className={`cmdsearch${open ? " is-open" : ""}`}>
      <Search size={14} className="cmdsearch-icon" />
      <input
        ref={inputRef}
        className="cmdsearch-input"
        placeholder="검색 (Alt+Q)"
        aria-label="명령 검색"
        value={q}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            choose(results[active]);
          }
        }}
      />
      {open && q.trim() && (
        <div className="cmdsearch-list" role="listbox">
          {results.length === 0 && <div className="cmdsearch-empty">찾는 명령이 없습니다</div>}
          {results.map((r, i) => {
            const [name, shortcut] = splitShortcut(r.label);
            return (
              <div
                key={r.key}
                role="option"
                aria-selected={i === active}
                aria-disabled={r.disabled}
                className={`cmdsearch-item${i === active ? " is-active" : ""}${r.disabled ? " is-disabled" : ""}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(r);
                }}
              >
                <span className="cmdsearch-name">{name}</span>
                <span className="cmdsearch-where">{r.where}</span>
                {shortcut && <kbd className="cmdsearch-kbd">{shortcut}</kbd>}
              </div>
            );
          })}
        </div>
      )}
      {open && (
        <div ref={hostRef} className="cmdsearch-index" aria-hidden="true" inert>
          {tabs.map((t) => (
            <div key={t.id} data-cmd-tab={t.id} data-cmd-label={t.label}>
              <t.Component />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
