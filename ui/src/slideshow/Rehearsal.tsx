import { ask } from "@tauri-apps/plugin-dialog";
import { ChevronRight, Eraser, Pause, Play, RotateCcw, Timer, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { editor, useCurrentSlide, useEditor } from "../editor/store.ts";
import type { Command, Id } from "../model.ts";
import { MenuItem, RibbonButton, RibbonDropdown, RibbonGroup, RibbonStack } from "../ribbon/components.tsx";
import "./rehearsal.css";

/**
 * 예행 연습: 처음부터 쇼를 하면서 슬라이드마다 머문 시간을 재고, 끝나면 그 시간을
 * 슬라이드 전환의 "다음 시간 후"(advanceAfterMs)로 저장할지 묻는다. 연습 중에는 자동 넘김을 끈다.
 */

interface RehearseState {
  active: boolean;
  setActive: (v: boolean) => void;
}

export const useRehearse = create<RehearseState>()((set) => ({
  active: false,
  setActive: (active) => set({ active }),
}));

export function startRehearsal() {
  if (!editor().doc) return;
  useRehearse.getState().setActive(true);
  editor().startShow("start");
}

/** 1:05 / 1:02:03 */
export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** 연습 결과 저장 (Undo 1단계). 100ms 단위로 반올림, 최소 1초 */
export async function saveTimings(times: Record<Id, number>) {
  const doc = editor().doc;
  if (!doc) return;
  const commands: Command[] = doc.slides
    .filter((s) => times[s.id] !== undefined)
    .map((s) => ({
      type: "setSlideTransition",
      slideId: s.id,
      transition: { ...s.transition, advanceAfterMs: Math.max(1000, Math.round(times[s.id] / 100) * 100) },
    }));
  if (commands.length) await editor().apply(commands.length === 1 ? commands[0] : { type: "batch", commands });
}

/** 슬라이드 시간 지우기 (현재 슬라이드 또는 전체) */
export async function clearTimings(slideIds: Id[]) {
  const doc = editor().doc;
  if (!doc) return;
  const commands: Command[] = doc.slides
    .filter((s) => slideIds.includes(s.id) && s.transition.advanceAfterMs != null)
    .map((s) => ({ type: "setSlideTransition", slideId: s.id, transition: { ...s.transition, advanceAfterMs: null } }));
  if (commands.length) await editor().apply(commands.length === 1 ? commands[0] : { type: "batch", commands });
}

async function offerSave(times: Record<Id, number>) {
  const total = Object.values(times).reduce((a, b) => a + b, 0);
  if (!Object.keys(times).length || total < 500) return;
  const ok = await ask(`슬라이드 쇼 총 시간은 ${formatDuration(total)}입니다. 새 슬라이드 시간을 저장할까요?\n저장하면 쇼에서 슬라이드가 이 시간 뒤에 자동으로 넘어갑니다.`, {
    title: "예행 연습",
    kind: "info",
    okLabel: "저장",
    cancelLabel: "저장 안 함",
  }).catch(() => false);
  if (ok) await saveTimings(times);
}

/**
 * 쇼 화면 왼쪽 위의 녹화 막대: 다음, 일시 중지, 현재 슬라이드 시간, 반복, 총 시간.
 * slideId 가 바뀔 때마다 앞 슬라이드 시간을 쌓고, 쇼가 끝나 사라질 때 저장을 묻는다.
 */
export function RehearsalBar({ slideId, ended, onNext }: { slideId: Id | undefined; ended: boolean; onNext: () => void }) {
  const times = useRef<Record<Id, number>>({});
  const since = useRef(performance.now());
  const current = useRef(slideId);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [, tick] = useState(0);

  /** 현재 슬라이드에 지금까지 시간을 쌓는다 */
  const flush = () => {
    const now = performance.now();
    const id = current.current;
    if (id && !pausedRef.current) times.current[id] = (times.current[id] ?? 0) + (now - since.current);
    since.current = now;
  };

  useEffect(() => {
    flush();
    current.current = ended ? undefined : slideId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slideId, ended]);

  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => {
      clearInterval(t);
      flush();
      useRehearse.getState().setActive(false);
      void offerSave({ ...times.current });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const live = !pausedRef.current && current.current ? performance.now() - since.current : 0;
  const slideMs = (current.current ? (times.current[current.current] ?? 0) : 0) + live;
  const totalMs = Object.values(times.current).reduce((a, b) => a + b, 0) + live;

  const togglePause = () => {
    flush();
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  };
  const repeat = () => {
    if (!current.current) return;
    since.current = performance.now();
    times.current[current.current] = 0;
    tick((n) => n + 1);
  };

  return (
    <div className="rh-bar" role="toolbar" aria-label="예행 연습" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" onClick={onNext} title="다음 (→)">
        <ChevronRight size={16} />
      </button>
      <button type="button" onClick={togglePause} title={paused ? "녹화 계속" : "녹화 일시 중지"}>
        {paused ? <Play size={16} /> : <Pause size={16} />}
      </button>
      <span className="rh-slide" title="이 슬라이드 시간">
        {formatDuration(slideMs)}
      </span>
      <button type="button" onClick={repeat} title="이 슬라이드 시간 다시 재기">
        <RotateCcw size={16} />
      </button>
      <span className="rh-total" title="총 시간">
        {formatDuration(totalMs)}
      </span>
      <button type="button" onClick={() => editor().endShow()} title="연습 마치기 (Esc)">
        <X size={16} />
      </button>
      {paused && <div className="rh-paused">녹화가 일시 중지되었습니다. ▶ 를 누르면 계속합니다.</div>}
    </div>
  );
}

/** 슬라이드 쇼 탭 "예행 연습" 그룹 */
export function RehearseGroup() {
  const doc = useEditor((s) => s.doc);
  const slide = useCurrentSlide();
  const timed = doc?.slides.filter((s) => s.transition.advanceAfterMs != null).length ?? 0;
  return (
    <RibbonGroup label="예행 연습">
      <RibbonButton
        size="large"
        icon={Timer}
        label="예행 연습"
        disabled={!doc}
        title="처음부터 쇼를 하며 슬라이드마다 걸린 시간을 재고, 끝나면 자동 넘김 시간으로 저장할지 묻습니다"
        onClick={startRehearsal}
      />
      <RibbonStack>
        <RibbonDropdown icon={Eraser} label="시간 지우기" disabled={!timed}>
          {(close) => (
            <>
              <MenuItem
                label="현재 슬라이드의 시간 지우기"
                disabled={slide?.transition.advanceAfterMs == null}
                onClick={() => {
                  close();
                  if (slide) void clearTimings([slide.id]);
                }}
              />
              <MenuItem
                label={`모든 슬라이드의 시간 지우기 (${timed}장)`}
                onClick={() => {
                  close();
                  void clearTimings(doc?.slides.map((s) => s.id) ?? []);
                }}
              />
            </>
          )}
        </RibbonDropdown>
        <span className="rb-hint">{timed ? `시간이 저장된 슬라이드 ${timed}장` : "저장된 시간 없음"}</span>
      </RibbonStack>
    </RibbonGroup>
  );
}
