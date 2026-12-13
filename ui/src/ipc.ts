import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Command, Presentation } from "./model.ts";

export type { Command, Presentation } from "./model.ts";

export interface EditorStatus {
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
}

/** Tauri 밖(브라우저에서 npm run dev)에서는 IPC가 없으므로 빈 스테이지만 보여 준다. */
export const hasBackend = isTauri();

export const api = {
  getDocument: () => invoke<Presentation>("get_document"),
  applyCommand: (command: Command) => invoke<EditorStatus>("apply_command", { command }),
  amendCommand: (command: Command) => invoke<EditorStatus>("amend_command", { command }),
  undo: () => invoke<EditorStatus>("undo"),
  redo: () => invoke<EditorStatus>("redo"),
  status: () => invoke<EditorStatus>("editor_status"),
  renderSlide: (slideId: string, inlineAssets = false) => invoke<string>("render_slide", { slideId, inlineAssets }),
  runtimeCss: () => invoke<string>("runtime_css"),
  /** 슬라이드 쇼용 덱 마크업 (.sf-deck, 런타임 없음) */
  renderShowDeck: () => invoke<string>("render_show_deck"),
};
