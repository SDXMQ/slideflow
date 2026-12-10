import { useCallback, useEffect, useState } from "react";
import { api, hasBackend, type EditorStatus, type Presentation } from "./ipc.ts";
import { Stage } from "./stage/Stage.tsx";

/**
 * M0 셸: 코어에서 문서를 받아 첫 슬라이드를 1920x1080 스테이지에 그린다.
 * 썸네일/툴바/속성 패널은 M1a 이후에 이 레이아웃에 추가된다.
 */
export function App() {
  const [doc, setDoc] = useState<Presentation | null>(null);
  const [slideHtml, setSlideHtml] = useState("");
  const [runtimeCss, setRuntimeCss] = useState("");
  const [, setStatus] = useState<EditorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const slideId = doc?.slides[0]?.id;

  const refresh = useCallback(async () => {
    const next = await api.getDocument();
    setDoc(next);
    const id = next.slides[0]?.id;
    setSlideHtml(id ? await api.renderSlide(id) : "");
  }, []);

  useEffect(() => {
    if (!hasBackend) return;
    Promise.all([api.runtimeCss().then(setRuntimeCss), refresh()]).catch((e) => setError(String(e)));
  }, [refresh]);

  // Ctrl+Z / Ctrl+Y(Ctrl+Shift+Z) → 코어 Undo/Redo
  useEffect(() => {
    if (!hasBackend) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const action = key === "z" && !e.shiftKey ? api.undo : key === "y" || key === "z" ? api.redo : null;
      if (!action) return;
      e.preventDefault();
      action()
        .then(setStatus)
        .then(refresh)
        .catch((err) => setError(String(err)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [refresh]);

  useEffect(() => {
    document.title = doc ? `${doc.meta.title} - SlideFlow` : "SlideFlow";
  }, [doc]);

  return (
    <div className="app">
      <main className="workspace">
        <Stage slideHtml={slideHtml} runtimeCss={runtimeCss} key={slideId} />
      </main>
      {error && <div className="error-bar">{error}</div>}
    </div>
  );
}
