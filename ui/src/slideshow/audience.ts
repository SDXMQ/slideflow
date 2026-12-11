/**
 * 두 번째 모니터 쇼 창. 발표자 창(main)이 덱을 조종하고, 청중 창(show-audience)은
 * 같은 덱 마크업을 같은 런타임으로 따라 그린다 (슬라이드·단계·잉크·레이저·검은 화면).
 *
 * main → 청중: "sf-show" 이벤트 (AudienceMsg)
 * 청중 → main: "sf-show-audience" 이벤트 (PresenterMsg: 준비됨, 청중 창에서 누른 키·클릭)
 */
import { emitTo, type UnlistenFn } from "@tauri-apps/api/event";
import { WebviewWindow, getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { PhysicalPosition, availableMonitors, currentMonitor, getCurrentWindow } from "@tauri-apps/api/window";
import type { ToolEvent } from "./runtime.ts";

export const AUDIENCE_LABEL = "show-audience";
export const PRESENTER_LABEL = "main";
export const TO_AUDIENCE = "sf-show";
export const TO_PRESENTER = "sf-show-audience";

export type AudienceMsg =
  | { type: "sync"; index: number; step: number; instant?: boolean }
  | { type: "tool"; ev: ToolEvent }
  | { type: "end"; on: boolean };

export type PresenterMsg =
  | { type: "ready" }
  | { type: "key"; key: string; ctrl: boolean; shift: boolean; alt: boolean; meta: boolean }
  | { type: "click" };

export interface AudienceLink {
  send(msg: AudienceMsg): void;
  close(): void;
}

/**
 * 다른 모니터에 청중 창을 연다. 모니터가 하나뿐이거나 창을 못 열면 null.
 * onMessage: 청중 창에서 온 메시지, onClosed: 청중 창이 닫힘 (사용자가 닫았을 때 포함)
 */
export async function openAudience(onMessage: (m: PresenterMsg) => void, onClosed: () => void): Promise<AudienceLink | null> {
  const [monitors, here] = await Promise.all([availableMonitors(), currentMonitor()]);
  if (monitors.length < 2) return null;
  const same = (a: { position: { x: number; y: number } }, b: { position: { x: number; y: number } }) =>
    a.position.x === b.position.x && a.position.y === b.position.y;
  const target = monitors.find((m) => !here || !same(m, here));
  if (!target) return null;

  (await WebviewWindow.getByLabel(AUDIENCE_LABEL))?.close();
  const k = target.scaleFactor || 1;
  const win = new WebviewWindow(AUDIENCE_LABEL, {
    url: "index.html#audience",
    title: "SlideFlow 슬라이드 쇼",
    x: target.position.x / k,
    y: target.position.y / k,
    width: target.size.width / k,
    height: target.size.height / k,
    decorations: false,
    visible: false,
    focus: false,
  });
  await new Promise<void>((resolve, reject) => {
    win.once("tauri://created", () => resolve());
    win.once("tauri://error", (e) => reject(e.payload));
  });

  let closed = false;
  const unlisten: UnlistenFn[] = [];
  unlisten.push(await getCurrentWebviewWindow().listen<PresenterMsg>(TO_PRESENTER, (e) => onMessage(e.payload)));
  unlisten.push(
    await win.once("tauri://destroyed", () => {
      if (closed) return;
      closed = true;
      unlisten.forEach((u) => u());
      onClosed();
    }),
  );
  try {
    await win.setPosition(new PhysicalPosition(target.position.x, target.position.y));
    await win.setFullscreen(true);
    await win.show();
    // 키보드는 발표자 창이 받는다
    await getCurrentWindow().setFocus();
  } catch (e) {
    console.warn("[SlideFlow] 청중 창 배치 실패", e);
  }

  return {
    send(msg) {
      if (!closed) void emitTo(AUDIENCE_LABEL, TO_AUDIENCE, msg).catch(() => {});
    },
    close() {
      if (closed) return;
      closed = true;
      unlisten.forEach((u) => u());
      void win.close().catch(() => {});
    },
  };
}

/** 청중 창에서: 발표자 창으로 보낸다 */
export function toPresenter(msg: PresenterMsg) {
  void emitTo(PRESENTER_LABEL, TO_PRESENTER, msg).catch(() => {});
}

/** 청중 창에서: 발표자 창의 메시지를 받는다 */
export function listenPresenter(fn: (m: AudienceMsg) => void): Promise<UnlistenFn> {
  return getCurrentWebviewWindow().listen<AudienceMsg>(TO_AUDIENCE, (e) => fn(e.payload));
}
