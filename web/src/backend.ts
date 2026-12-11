/**
 * 웹 데모의 "백엔드". 데스크톱 앱의 Tauri 명령(src-tauri/src/*.rs)을 브라우저 안에서 흉내 낸다.
 * 문서 편집·렌더링·저장 형식은 slideflow-core 를 WebAssembly 로 빌드한 것을 그대로 쓴다.
 *
 * 데스크톱과 다른 점
 * - 파일 경로가 없다: 열기는 파일 선택, 저장·내보내기는 다운로드.
 * - 복구본(자동 저장)은 브라우저 IndexedDB 에 둔다.
 * - PC 글꼴 목록은 비어 있다 (웹 글꼴과 가져온 글꼴 파일은 쓸 수 있다).
 */
import init, { Session, runtimeCss } from "./wasm-pkg/slideflow.js";
import { takePicked } from "./files.ts";
import { clearRecovery, loadRecovery, saveRecovery, type RecoveryInfo } from "./recovery.ts";
import { showDemoBanner } from "./banner.ts";

interface FileInfo {
  path: string | null;
  fromHtml: boolean;
}

interface EditorStatus {
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
}

let session: Session;
const file: FileInfo = { path: null, fromHtml: false };
let lastStatus: EditorStatus = { canUndo: false, canRedo: false, dirty: false };

/** samples/*.json (주소의 ?sample=이름 으로 연다) */
const samples = import.meta.glob("../../samples/*.json", { query: "?raw", import: "default" }) as Record<string, () => Promise<string>>;

export const sampleNames = Object.keys(samples).map((k) => k.split("/").pop()!.replace(/\.json$/, ""));

const ready: Promise<void> = (async () => {
  await init();
  session = new Session();
  const name = new URLSearchParams(location.search).get("sample");
  const load = name ? samples[`../../samples/${name}.json`] : undefined;
  if (load) session.openJson(await load());
  showDemoBanner(sampleNames);
  window.addEventListener("beforeunload", (e) => {
    if (lastStatus.dirty) e.preventDefault();
  });
})();

function status(json: string): EditorStatus {
  lastStatus = JSON.parse(json);
  return lastStatus;
}

function info(): FileInfo {
  return { ...file };
}

/** 브라우저 다운로드로 파일을 내려준다 */
function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function withExt(name: string, ext: string): string {
  const base = name.replace(/^.*[\\/]/, "");
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base.replace(/\.[^.]*$/, "")}.${ext}`;
}

function bytesOf(body: unknown): Uint8Array {
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (Array.isArray(body)) return Uint8Array.from(body);
  throw new Error("본문은 바이트여야 함");
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

type Args = Record<string, unknown> | Uint8Array | ArrayBuffer | number[] | undefined;
type Handler = (args: Args, headers: Record<string, string>) => unknown | Promise<unknown>;

const obj = (a: Args) => (a ?? {}) as Record<string, unknown>;

const handlers: Record<string, Handler> = {
  app_info: () => ({ name: "SlideFlow", version: "web" }),
  get_document: () => JSON.parse(session.getDocument()),
  apply_command: (a) => status(session.applyCommand(JSON.stringify(obj(a).command))),
  editor_status: () => status(session.status()),
  undo: () => status(session.undo()),
  redo: () => status(session.redo()),
  render_slide: (a) => session.renderSlide(String(obj(a).slideId)),
  runtime_css: () => runtimeCss(),
  render_show_deck: () => session.renderShowDeck(),

  add_asset: (a, h) =>
    JSON.parse(
      session.addAsset(h["x-sf-kind"] ?? "", h["x-sf-mime"] ?? "", bytesOf(a), Number(h["x-sf-width"]) || 0, Number(h["x-sf-height"]) || 0),
    ),
  get_asset: (a) => toArrayBuffer(session.getAsset(String(obj(a).assetId))),
  import_font: (a) => JSON.parse(session.importFont(bytesOf(a))),
  list_system_fonts: () => [],

  file_info: () => info(),
  new_document: () => {
    session.newDocument();
    file.path = null;
    file.fromHtml = false;
    return info();
  },
  open_document: async (a) => {
    const picked = takePicked(String(obj(a).path));
    if (!picked) throw new Error("파일을 다시 골라 주세요");
    const fromHtml = session.openDocument(picked.name, new Uint8Array(await picked.arrayBuffer()));
    // HTML 원본 이름으로 덮어 내려받지 않도록 저장 이름은 비워 둔다 (데스크톱과 같다)
    file.path = fromHtml ? null : picked.name;
    file.fromHtml = fromHtml;
    return info();
  },
  save_document: async (a) => {
    const asked = obj(a).path as string | null | undefined;
    const target = asked ? withExt(asked, "sflow") : file.path;
    if (!target) throw new Error("NO_PATH");
    download(target, session.saveDocument(true) as Uint8Array<ArrayBuffer>, "application/zip");
    file.path = target;
    file.fromHtml = false;
    await clearRecovery();
    return info();
  },
  export_html: (a) => {
    const { path, imageQuality } = obj(a) as { path: string; imageQuality: number | null };
    const name = withExt(path, "html");
    download(name, session.exportHtml(imageQuality ?? 0), "text/html");
    return name;
  },

  autosave: async () => {
    if (!lastStatus.dirty) return false;
    await saveRecovery(session.saveDocument(false), { path: file.path, savedAt: Date.now(), title: session.title() });
    return true;
  },
  recovery_info: async (): Promise<RecoveryInfo | null> => (await loadRecovery())?.info ?? null,
  restore_recovery: async () => {
    const rec = await loadRecovery();
    if (!rec) throw new Error("복구본이 없습니다");
    session.restoreRecovery(rec.bytes);
    file.path = rec.info.path;
    file.fromHtml = false;
    return info();
  },
  clear_recovery: () => clearRecovery(),
  startup_path: () => null,
  quit_app: () => undefined,
};

/** Tauri `invoke` 와 같은 모양. 오류는 데스크톱처럼 문자열로 던진다. */
export async function call<T>(cmd: string, args?: Args, headers: Record<string, string> = {}): Promise<T> {
  await ready;
  const h = handlers[cmd];
  if (!h) throw `웹 데모에서는 지원하지 않는 기능입니다 (${cmd})`;
  try {
    return (await h(args, headers)) as T;
  } catch (e) {
    throw e instanceof Error ? e.message : String(e);
  }
}
