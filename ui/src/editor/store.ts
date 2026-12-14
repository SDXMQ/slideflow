import { create } from "zustand";
import { api, hasBackend, type EditorStatus } from "../ipc.ts";
import { findSlide, type Command, type Element, type Id, type Presentation, type Slide } from "../model.ts";
import { CONTEXT_TABS, resolveTabOnSelection } from "./contextTab.ts";
import { loadMode, saveMode, type UiMode } from "./modePrefs.ts";
import { flushPendingEdits } from "./pending.ts";
import { slidesToRender } from "./renderCache.ts";

/**
 * 에디터 상태 (프런트 전용). 문서의 단일 원본은 Rust 코어이고(DESIGN §3),
 * 여기의 `doc`은 마지막으로 받아 온 사본이다. 문서를 바꾸려면 반드시 `apply(cmd)`.
 *
 * 리본 탭/패널/캔버스 레이어는 `useEditor`(React 훅) 또는 `editor()`(비 React)로 쓴다.
 * 자세한 사용법: docs/UI-API.md
 */

export type ViewMode = "normal" | "sorter" | "reading" | "master" | "notesPage" | "notesMaster" | "handoutMaster";

export interface EditorState {
  doc: Presentation | null;
  status: EditorStatus;
  /** slideId → render_slide 결과 HTML (캔버스·썸네일 공용) */
  slideHtml: Record<Id, string>;
  runtimeCss: string;
  error: string | null;

  currentSlideId: Id | null;
  /** 마스터 보기에 들어가기 전 슬라이드 (나올 때 돌아간다) */
  lastSlideId: Id | null;
  /** 선택된 요소 id (현재 슬라이드 기준) */
  selection: Id[];
  /** 텍스트 편집 중인 요소 id */
  editingTextId: Id | null;

  activeTab: string;
  /** 캔버스 도구. "select" 외 값은 해당 도구를 등록한 레이어가 해석한다 (예: "pen") */
  tool: string;
  /** 오른쪽 작업 창 id (panes/ 에 등록된 것) 또는 null */
  rightPane: string | null;

  view: ViewMode;
  /** 화면 모드: 프레젠테이션 모드 / 프론트엔드 모드 (editor/mode.ts) */
  mode: UiMode;
  /** "fit" 또는 배율 (1 = 100%) */
  zoom: number | "fit";
  /** 실제 적용 중인 캔버스 배율 (fit 계산 결과 포함, 상태 표시줄용) */
  effectiveScale: number;
  showNotes: boolean;
  showRuler: boolean;
  showGrid: boolean;
  showGuides: boolean;

  /** 슬라이드 쇼 실행 중이면 시작 슬라이드 정보 */
  show: { startIndex: number; customShowId?: Id } | null;

  /** 내부 클립보드 (요소 복사/붙여넣기) */
  clipboard: Element[];

  /** 현재 문서 파일 정보 (editor/file.ts) */
  fileInfo: { path: string | null; fromHtml: boolean };
}

export interface EditorActions {
  /** 문서와 렌더 결과를 코어에서 다시 받아 온다 (`force` 면 전체 슬라이드 재렌더) */
  refresh: (force?: boolean) => Promise<void>;
  /** 앞서 보낸 명령·refresh 가 모두 끝나면 풀린다 (저장처럼 백엔드를 직접 부르기 전에) */
  whenIdle: () => Promise<void>;
  /** 커맨드 1회 커밋(= Undo 1단계) 후 refresh. 실패 시 error 표시 후 false */
  apply: (cmd: Command) => Promise<boolean>;
  /** 직전 Undo 단계에 덧붙여 적용 (자동 맞춤처럼 따라오는 조정) */
  amend: (cmd: Command) => Promise<boolean>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;

  selectSlide: (id: Id) => void;
  setSelection: (ids: Id[]) => void;
  setEditingText: (id: Id | null) => void;
  setActiveTab: (id: string) => void;
  setTool: (tool: string) => void;
  /** 같은 id면 닫는다 */
  toggleRightPane: (id: string) => void;
  setView: (v: ViewMode) => void;
  /** 프레젠테이션 모드 / 프론트엔드 모드 전환 (localStorage 에 기억) */
  setMode: (m: UiMode) => void;
  setZoom: (z: number | "fit") => void;
  setEffectiveScale: (s: number) => void;
  toggle: (key: "showNotes" | "showRuler" | "showGrid" | "showGuides") => void;
  startShow: (from: "start" | "current", customShowId?: Id) => void;
  endShow: () => void;
  setClipboard: (els: Element[]) => void;
  setError: (msg: string | null) => void;
}

const initialStatus: EditorStatus = { canUndo: false, canRedo: false, dirty: false };

export const useEditor = create<EditorState & EditorActions>()((set, get) => ({
  doc: null,
  status: initialStatus,
  slideHtml: {},
  runtimeCss: "",
  error: null,
  currentSlideId: null,
  lastSlideId: null,
  selection: [],
  editingTextId: null,
  activeTab: "home",
  tool: "select",
  rightPane: null,
  view: "normal",
  mode: loadMode(),
  zoom: "fit",
  effectiveScale: 1,
  showNotes: true,
  showRuler: false,
  showGrid: false,
  showGuides: true,
  show: null,
  clipboard: [],
  fileInfo: { path: null, fromHtml: false },

  refresh: (force = false) => (hasBackend ? enqueue(() => loadState(force)) : Promise.resolve()),

  whenIdle: () => enqueue(async () => {}),

  // 백엔드를 바꾸는 호출은 한 줄로 보낸다: 겹친 요청에서 먼저 보낸 명령의 refresh 가
  // 나중에 끝나 새 문서를 옛 문서로 덮어쓰지 않게 (docs/ROADMAP.md §1-9).
  apply: (cmd) =>
    hasBackend
      ? enqueue(async () => {
          let ok = true;
          try {
            await api.applyCommand(cmd);
          } catch (e) {
            set({ error: String(e) });
            ok = false;
          }
          await loadState();
          return ok;
        })
      : Promise.resolve(false),

  amend: (cmd) =>
    hasBackend
      ? enqueue(async () => {
          let ok = true;
          try {
            await api.amendCommand(cmd);
          } catch (e) {
            set({ error: String(e) });
            ok = false;
          }
          await loadState();
          return ok;
        })
      : Promise.resolve(false),

  undo: async () => {
    if (!hasBackend) return;
    await endTextEditing();
    await enqueue(async () => {
      await api.undo().catch((e) => set({ error: String(e) }));
      await loadState();
    });
  },

  redo: async () => {
    if (!hasBackend) return;
    await endTextEditing();
    await enqueue(async () => {
      await api.redo().catch((e) => set({ error: String(e) }));
      await loadState();
    });
  },

  selectSlide: (id) =>
    set((s) => ({
      currentSlideId: id,
      selection: [],
      editingTextId: null,
      activeTab: s.view !== "master" && CONTEXT_TABS.has(s.activeTab) ? "home" : s.activeTab,
    })),
  setSelection: (ids) =>
    set((s) => {
      const slide = findSlide(s.doc, s.currentSlideId);
      const idSet = new Set(ids);
      const selEls = slide ? slide.elements.filter((e) => idSet.has(e.id)) : [];
      return { selection: ids, activeTab: resolveTabOnSelection(s.activeTab, s.view, selEls) };
    }),
  setEditingText: (id) =>
    set((s) => ({
      editingTextId: id,
      activeTab: id && s.view !== "master" ? "home" : s.activeTab,
    })),
  setActiveTab: (id) => set({ activeTab: id }),
  setTool: (tool) => set({ tool, editingTextId: null }),
  toggleRightPane: (id) => set((s) => ({ rightPane: s.rightPane === id ? null : id })),
  setView: (view) =>
    set((s) => {
      if (view === s.view) return {};
      const reset = { selection: [], editingTextId: null };
      if (view === "master") {
        const layouts = s.doc?.layouts ?? [];
        if (!layouts.length) return {};
        // 현재 슬라이드의 레이아웃을 연다
        const own = findSlide(s.doc, s.currentSlideId)?.layout;
        const cur = layouts.find((l) => l.id === own)?.id ?? layouts[0].id;
        return { view, lastSlideId: s.currentSlideId, currentSlideId: cur, activeTab: "master", ...reset };
      }
      if (s.view === "master") {
        const back = s.doc?.slides.find((x) => x.id === s.lastSlideId)?.id ?? s.doc?.slides[0]?.id ?? null;
        return { view, currentSlideId: back, activeTab: s.activeTab === "master" ? "home" : s.activeTab, ...reset };
      }
      return { view };
    }),
  setMode: (mode) => {
    saveMode(mode);
    // 도구(펜·지우개·이동 경로 등)는 모두 두 모드에 있으므로 그대로 둔다
    set({ mode });
  },
  setZoom: (zoom) => set({ zoom }),
  setEffectiveScale: (effectiveScale) => set({ effectiveScale }),
  toggle: (key) => set((s) => ({ [key]: !s[key] }) as Partial<EditorState>),
  startShow: (from, customShowId) => {
    // 편집 중인 글이 쇼에 빠지지 않게 먼저 커밋한다 (쇼는 그 사이 바로 열고, 커밋되면 다시 그린다)
    void flushPendingEdits();
    const { doc, currentSlideId } = get();
    const idx = from === "current" ? Math.max(0, doc?.slides.findIndex((s) => s.id === currentSlideId) ?? 0) : 0;
    set({ show: { startIndex: idx, customShowId } });
  },
  endShow: () => set({ show: null }),
  setClipboard: (clipboard) => set({ clipboard }),
  setError: (error) => set({ error }),
}));

/** React 밖(이벤트 핸들러 등)에서 상태와 액션에 접근 */
export const editor = () => useEditor.getState();

/** 현재 슬라이드 */
export function currentSlide(s: EditorState = editor()): Slide | undefined {
  return findSlide(s.doc, s.currentSlideId);
}

/** 선택된 요소 객체들 (현재 슬라이드의 z-order 순) */
export function selectedElements(s: EditorState = editor()): Element[] {
  const slide = currentSlide(s);
  if (!slide) return [];
  const set = new Set(s.selection);
  return slide.elements.filter((e) => set.has(e.id));
}

/** 훅: 현재 슬라이드 */
export const useCurrentSlide = () => useEditor((s) => currentSlide(s));

/** 훅: 선택된 요소들. 배열 동일성 때문에 selection/doc가 바뀔 때만 다시 계산된다 */
export function useSelectedElements(): Element[] {
  const doc = useEditor((s) => s.doc);
  const sel = useEditor((s) => s.selection);
  const cur = useEditor((s) => s.currentSlideId);
  const slide = findSlide(doc, cur);
  if (!slide) return [];
  const set = new Set(sel);
  return slide.elements.filter((e) => set.has(e.id));
}

/* ---------- 백엔드 호출 줄 세우기 ---------- */

let queue: Promise<unknown> = Promise.resolve();

/** 앞선 작업이 끝난 뒤 실행한다 (앞선 작업이 실패해도). */
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

/** 백엔드에서 문서·상태·슬라이드 HTML 을 다시 읽어 store 에 넣는다. 줄 안에서만 부른다. */
async function loadState(force = false): Promise<void> {
  try {
    const [doc, status] = await Promise.all([api.getDocument(), api.status()]);
    const prev = useEditor.getState();
    const prevCache = force ? {} : prev.slideHtml;
    const prevDoc = force ? null : prev.doc;
    const all = [...doc.slides, ...(doc.layouts ?? [])];
    const allIdSet = new Set(all.map((s) => s.id));
    const cachedIds = new Set(Object.keys(prevCache).filter((id) => allIdSet.has(id)));
    const toRender = slidesToRender(prevDoc, doc, cachedIds);
    const rendered = await Promise.all(toRender.map((id) => api.renderSlide(id)));
    const slideHtml: Record<Id, string> = {};
    for (const id of allIdSet) {
      if (id in prevCache) slideHtml[id] = prevCache[id];
    }
    toRender.forEach((id, i) => {
      slideHtml[id] = rendered[i];
    });

    const { currentSlideId, selection, view } = useEditor.getState();
    let cur = currentSlideId;
    if (view === "master") {
      // 마스터 보기: 지워진 레이아웃이면 마스터로
      if (!cur || !doc.layouts?.some((s) => s.id === cur)) cur = doc.layouts?.[0]?.id ?? null;
    } else if (!cur || !doc.slides.some((s) => s.id === cur)) {
      // 지워진 슬라이드였다면 같은 위치(없으면 마지막) 슬라이드로
      const oldIdx = useEditor.getState().doc?.slides.findIndex((s) => s.id === cur) ?? 0;
      cur = doc.slides[Math.min(Math.max(oldIdx, 0), doc.slides.length - 1)]?.id ?? null;
    }
    const slide = findSlide(doc, cur);
    const alive = new Set(slide?.elements.map((e) => e.id));
    const nextSel = selection.filter((id) => alive.has(id));
    const selSet = new Set(nextSel);
    const selEls = slide ? slide.elements.filter((e) => selSet.has(e.id)) : [];
    useEditor.setState({
      doc,
      status,
      slideHtml,
      currentSlideId: cur,
      selection: nextSel,
      activeTab: resolveTabOnSelection(useEditor.getState().activeTab, view, selEls),
    });
  } catch (e) {
    useEditor.setState({ error: String(e) });
  }
}

/** 텍스트 편집을 커밋하고 끝낸다 (실행 취소가 편집 중인 글과 엇갈리지 않게). */
async function endTextEditing(): Promise<void> {
  await flushPendingEdits();
  if (useEditor.getState().editingTextId) useEditor.setState({ editingTextId: null });
}
