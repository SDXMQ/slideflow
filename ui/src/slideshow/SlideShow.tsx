import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { editor, useEditor } from "../editor/store.ts";
import { fitStage } from "../stage/fit.ts";
import { SlideThumb } from "../shell/SlideThumb.tsx";

/**
 * 슬라이드 쇼 (기본 구현): 전체 화면으로 슬라이드를 넘긴다.
 * 전환/애니메이션 재생은 슬라이드 쇼 탭 작업에서 런타임과 연결해 교체한다.
 * 진입: editor().startShow("start" | "current"), 종료: Esc
 */
export function SlideShow() {
  const show = useEditor((s) => s.show);
  const doc = useEditor((s) => s.doc);
  const html = useEditor((s) => s.slideHtml);
  const [index, setIndex] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: window.innerWidth, h: window.innerHeight });

  useEffect(() => {
    if (show) setIndex(show.startIndex);
  }, [show]);

  useLayoutEffect(() => {
    if (!show) return;
    const el = ref.current;
    el?.focus();
    el?.requestFullscreen?.().catch(() => {});
    const onResize = () => setBox({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [show]);

  useEffect(() => {
    const onFs = () => !document.fullscreenElement && show && editor().endShow();
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, [show]);

  if (!show || !doc) return null;
  const slides = doc.slides;
  const { width, height } = doc.meta.size;
  const fit = fitStage(box.w, box.h, width, height, 0);
  const go = (d: number) => {
    const n = index + d;
    if (n >= slides.length) return editor().endShow();
    setIndex(Math.max(0, n));
  };
  const slide = slides[index];

  return (
    <div
      ref={ref}
      className="slideshow"
      tabIndex={0}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n"].includes(e.key)) go(1);
        else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p"].includes(e.key)) go(-1);
        else if (e.key === "Home") setIndex(0);
        else if (e.key === "End") setIndex(slides.length - 1);
        else if (e.key === "Escape") editor().endShow();
      }}
      onClick={() => go(1)}
      onContextMenu={(e) => {
        e.preventDefault();
        go(-1);
      }}
    >
      {slide && <SlideThumb html={html[slide.id] ?? ""} width={width * fit.scale} stageW={width} stageH={height} />}
    </div>
  );
}
