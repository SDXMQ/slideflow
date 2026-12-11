import { useEffect, useState, type InputHTMLAttributes } from "react";
import { registerFont } from "../design/fonts.ts";
import { useEditor } from "../editor/store.ts";
import { freshTokenName, saveTokens, TOKEN_KIND_LABEL, tokensOf } from "../editor/tokens.ts";
import type { DesignToken, TokenKind } from "../model.ts";
import type { PaneDef } from "./registry.ts";

/**
 * 디자인 토큰 창 (프론트엔드 모드): 색·글꼴·간격 변수를 만든다.
 * 색·글꼴은 색 팔레트와 글꼴 목록의 "토큰"에서 고르고, 간격은 오토 레이아웃 창에서 연결한다.
 * 토큰 값을 바꾸면 쓰는 곳이 모두 바뀌고, 내보낸 웹에서는 CSS 변수(--이름)가 된다.
 */

const DEFAULTS: Record<TokenKind, [string, string]> = {
  color: ["brand", "#2563eb"],
  font: ["heading", "Pretendard"],
  spacing: ["space", "16"],
};

/** 입력하는 동안은 그대로 두고, 칸을 벗어나거나 Enter 일 때 저장 */
function Draft({ value, onCommit, ...rest }: { value: string; onCommit: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => text.trim() !== value && onCommit(text.trim());
  return (
    <input
      {...rest}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setText(value);
        e.stopPropagation();
      }}
    />
  );
}

function TokenRow({ token, onChange, onRename, onDelete }: { token: DesignToken; onChange: (value: string) => void; onRename: (name: string) => void; onDelete: () => void }) {
  return (
    <div className="tok-row">
      {token.kind === "color" && (
        <input type="color" className="tok-swatch" value={/^#[0-9a-f]{6}$/i.test(token.value) ? token.value : "#000000"} onChange={(e) => onChange(e.target.value)} title="색 고르기" />
      )}
      <Draft className="tok-name" value={token.name} onCommit={onRename} aria-label="토큰 이름" title="CSS 변수 이름 (--이름)" />
      <Draft
        className="tok-value"
        value={token.value}
        onCommit={onChange}
        inputMode={token.kind === "spacing" ? "decimal" : undefined}
        aria-label="값"
        title={token.kind === "spacing" ? "px" : token.kind === "font" ? "글꼴 이름" : "CSS 색 (#rrggbb, rgb(), 이름)"}
        style={token.kind === "font" ? { fontFamily: `'${token.value}'` } : undefined}
      />
      {token.kind === "spacing" && <span className="bg-muted">px</span>}
      <button type="button" className="fmt-btn" onClick={onDelete} title="토큰을 지웁니다. 쓰던 곳은 지금 값으로 남아요">
        지우기
      </button>
    </div>
  );
}

function TokensPane() {
  const doc = useEditor((s) => s.doc);
  const [error, setError] = useState<string | null>(null);
  const tokens = tokensOf(doc);

  const save = async (next: DesignToken[], renames: [string, string][] = []) => {
    setError(null);
    if (!(await saveTokens(next, renames))) setError(useEditor.getState().error ?? "저장하지 못했어요");
  };
  const update = (i: number, patch: Partial<DesignToken>) => {
    const next = tokens.map((t, j) => (j === i ? { ...t, ...patch } : t));
    if (patch.kind === undefined && next[i].kind === "font" && patch.value) void registerFont(patch.value);
    void save(next, patch.name ? [[tokens[i].name, patch.name]] : []);
  };
  const add = (kind: TokenKind) => {
    const [base, value] = DEFAULTS[kind];
    void save([...tokens, { name: freshTokenName(doc, base), kind, value }]);
  };

  return (
    <div className="bg-pane web-pane">
      <p className="bg-muted">
        색·글꼴은 색 팔레트와 글꼴 목록 맨 위 "토큰"에서 고르고, 간격은 오토 레이아웃 창에서 연결해요. 값을 바꾸면 쓰는 곳이 모두 바뀌고, 웹으로 내보내면 CSS 변수 <code>--이름</code> 이 됩니다.
      </p>
      {(Object.keys(TOKEN_KIND_LABEL) as TokenKind[]).map((kind) => (
        <fieldset key={kind} className="bg-kinds">
          <legend>{TOKEN_KIND_LABEL[kind]}</legend>
          {tokens.map((t, i) =>
            t.kind === kind ? (
              <TokenRow
                key={t.name}
                token={t}
                onChange={(value) => update(i, { value })}
                onRename={(name) => update(i, { name })}
                onDelete={() => void save(tokens.filter((_, j) => j !== i))}
              />
            ) : null,
          )}
          <div className="bg-row">
            <button type="button" className="fmt-btn" onClick={() => add(kind)}>
              {TOKEN_KIND_LABEL[kind]} 토큰 추가
            </button>
          </div>
        </fieldset>
      ))}
      {error && (
        <span className="web-err" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

const pane: PaneDef = { id: "tokens", title: "디자인 토큰", Component: TokensPane, width: 340, level: "frontend" };
export default pane;
