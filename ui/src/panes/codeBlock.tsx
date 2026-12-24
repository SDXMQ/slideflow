import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { codeUrl, setCode } from "../editor/codeBlock.ts";
import { CODE_LIBRARIES, CODE_TEMPLATES, MAX_CODE_BYTES, codeBytes } from "../editor/codeTemplates.ts";
import { useSelectedObject } from "../editor/objects.ts";
import { editor } from "../editor/store.ts";
import type { PaneDef } from "./registry.ts";

type Tab = "html" | "css" | "js";
type Draft = Record<Tab, string>;

const TAB_LABEL: Record<Tab, string> = { html: "HTML", css: "CSS", js: "JS" };
const PLACEHOLDER: Record<Tab, string> = {
  html: '<canvas></canvas>\n<div class="title">안녕하세요</div>',
  css: "body { background: transparent; }",
  js: '// module 스크립트로 실행됩니다\n// three.js 를 골랐다면: import * as THREE from "three";',
};

/**
 * 코드 블록 창: 선택한 코드 블록의 HTML·CSS·JS 편집, 라이브러리 고르기, 미리 보기.
 * 코드는 쇼·내보낸 HTML 에서 sandbox iframe 으로 돌고(덱·앱에 손댈 수 없음), 편집 캔버스에는 자리 표시만 보인다.
 */
function CodeBlockPane() {
  const el = useSelectedObject("code");
  const c = el?.content;
  const saved: Draft = { html: c?.html ?? "", css: c?.css ?? "", js: c?.js ?? "" };
  const [tab, setTab] = useState<Tab>("js");
  const [draft, setDraft] = useState<Draft>(saved);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const dirty = draft.html !== saved.html || draft.css !== saved.css || draft.js !== saved.js;

  // 다른 블록을 고르거나 밖에서 바뀌면(Undo 등) 편집 중인 글을 맞춘다
  useEffect(() => {
    setDraft(saved);
    setError(null);
    setRun(Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el?.id, c?.html, c?.css, c?.js]);

  if (!el || !c) {
    return (
      <div className="bg-pane bg-muted">
        <span>
          코드 블록을 선택하면 HTML·CSS·JS 를 고칠 수 있습니다. 삽입 탭의 <b>코드 블록</b>에서 three.js·p5.js·물리 같은 템플릿으로 넣을 수 있어요.
        </span>
      </div>
    );
  }

  const size = codeBytes(draft);
  const tooBig = size > MAX_CODE_BYTES;
  const libs = c.libraries ?? [];

  const apply = async () => {
    if (!dirty || tooBig) return;
    setError(null);
    const ok = await setCode(el.id, draft);
    if (!ok || editor().error) setError(editor().error ?? "적용하지 못했어요");
  };

  const toggleLib = (id: string, on: boolean) => {
    const next = on ? CODE_LIBRARIES.map((l) => l.id).filter((x) => x === id || libs.includes(x)) : libs.filter((x) => x !== id);
    void setCode(el.id, { libraries: next });
  };

  const loadTemplate = (id: string) => {
    const t = CODE_TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setDraft({ html: t.body.html, css: t.body.css, js: t.body.js });
    const need = t.body.libraries ?? [];
    if (need.some((x) => !libs.includes(x))) {
      void setCode(el.id, { libraries: CODE_LIBRARIES.map((l) => l.id).filter((x) => need.includes(x) || libs.includes(x)) });
    }
  };

  return (
    <div className="bg-pane web-pane code-block-pane">
      <label className="bg-row">
        <span>이름</span>
        <input
          key={`${el.id}-${c.name ?? ""}`}
          type="text"
          maxLength={80}
          defaultValue={c.name ?? ""}
          placeholder="코드 블록"
          onBlur={(e) => e.target.value !== (c.name ?? "") && void setCode(el.id, { name: e.target.value.trim() })}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            e.stopPropagation();
          }}
        />
      </label>

      <div className="code-tabs" role="tablist">
        {(["html", "css", "js"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`code-tab${tab === t ? " active" : ""}`} onClick={() => setTab(t)}>
            {TAB_LABEL[t]}
            {draft[t] !== saved[t] ? " •" : ""}
          </button>
        ))}
        <span className="code-scope" />
        <select className="code-template" value="" aria-label="템플릿 불러오기" onChange={(e) => loadTemplate(e.target.value)}>
          <option value="">템플릿…</option>
          {CODE_TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <textarea
        className="code-input code-input-tall"
        value={draft[tab]}
        spellCheck={false}
        placeholder={PLACEHOLDER[tab]}
        aria-label={`${TAB_LABEL[tab]} 코드`}
        onChange={(e) => setDraft({ ...draft, [tab]: e.target.value })}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === "s") && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void apply();
          }
          if (e.key === "Tab" && !e.shiftKey) {
            e.preventDefault();
            const t = e.currentTarget;
            const { selectionStart: a, selectionEnd: b } = t;
            setDraft({ ...draft, [tab]: draft[tab].slice(0, a) + "  " + draft[tab].slice(b) });
            requestAnimationFrame(() => t.setSelectionRange(a + 2, a + 2));
          }
          e.stopPropagation();
        }}
      />
      <div className="bg-row">
        <button type="button" className="fmt-btn" disabled={!dirty || tooBig} onClick={() => void apply()}>
          적용 (Ctrl+Enter)
        </button>
        <button type="button" className="fmt-btn" disabled={!dirty} onClick={() => setDraft(saved)}>
          되돌리기
        </button>
        <span className={`bg-muted code-size${tooBig ? " web-err" : ""}`}>{fmtBytes(size)} / 1MB</span>
      </div>
      {error && (
        <p className="web-err" role="alert">
          {error}
        </p>
      )}

      <CodePreview id={el.id} w={el.frame.w} h={el.frame.h} run={run} onRerun={() => setRun(Date.now())} stale={dirty} />

      <fieldset className="bg-kinds">
        <legend>라이브러리</legend>
        <p className="bg-muted chart-hint">고른 라이브러리는 발표할 때 jsDelivr 에서 버전을 고정하고 무결성을 검사해 불러옵니다. 인터넷이 필요해요.</p>
        <div className="code-libs">
          {CODE_LIBRARIES.map((l) => (
            <label key={l.id} className="code-lib" title={`${l.label} ${l.version} · ${l.license}`}>
              <input type="checkbox" checked={libs.includes(l.id)} onChange={(e) => toggleLib(l.id, e.target.checked)} />
              <span className="code-lib-text">
                <b>{l.label}</b> <span className="bg-muted">{l.about}</span>
                <br />
                <code>{l.usage}</code> <span className="bg-muted">{l.license}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="bg-kinds">
        <legend>슬라이드 쇼</legend>
        <label>
          <input type="checkbox" checked={c.interactive} onChange={(e) => void setCode(el.id, { interactive: e.target.checked })} /> 마우스·키 입력을 코드가 받기
        </label>
        <p className="bg-muted chart-hint">
          끄면 블록을 눌러도 다음 슬라이드로 넘어갑니다. 켜 두어도 화살표·PageDown 같은 넘김 키는 코드가 막지 않으면 덱으로 전달돼요. 코드는 이 슬라이드가 보일 때 시작하고 떠나면 멈춥니다.
        </p>
      </fieldset>
    </div>
  );
}

/** 적용된 코드를 블록의 실제 크기로 돌려 창 폭에 맞게 줄여 보여 준다 (앱에서만) */
function CodePreview({ id, w, h, run, onRerun, stale }: { id: string; w: number; h: number; run: number; onRerun: () => void; stale: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [on, setOn] = useState(true);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const ro = new ResizeObserver(() => setWidth(host.clientWidth));
    ro.observe(host);
    setWidth(host.clientWidth);
    return () => ro.disconnect();
  }, []);
  const src = codeUrl(id, run);
  const scale = width > 0 && w > 0 ? width / w : 0;
  return (
    <fieldset className="bg-kinds">
      <legend>미리 보기</legend>
      <div ref={hostRef} className="code-preview" style={{ height: scale ? Math.round(h * scale) : 160 }}>
        {src && on && scale > 0 ? (
          <iframe
            key={src}
            title="코드 블록 미리 보기"
            src={src}
            sandbox="allow-scripts allow-pointer-lock"
            allow="autoplay; fullscreen"
            style={{ width: w, height: h, transform: `scale(${scale})` }}
          />
        ) : (
          <span className="bg-muted chart-hint">{src ? "미리 보기를 멈췄습니다." : "미리 보기는 앱에서만 볼 수 있어요."}</span>
        )}
      </div>
      <div className="bg-row">
        <button type="button" className="fmt-btn" disabled={!src} onClick={() => (on ? onRerun() : setOn(true))}>
          {on ? "다시 실행" : "실행"}
        </button>
        <button type="button" className="fmt-btn" disabled={!src || !on} onClick={() => setOn(false)}>
          멈추기
        </button>
        {stale && <span className="bg-muted">적용하면 미리 보기에 반영됩니다</span>}
      </div>
    </fieldset>
  );
}

function fmtBytes(n: number): string {
  return n < 1024 ? `${n}B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)}KB` : `${(n / 1024 / 1024).toFixed(2)}MB`;
}

const pane: PaneDef = { id: "codeBlock", title: "코드 블록", Component: CodeBlockPane, width: 380 };
export default pane;
