import { invoke } from "@tauri-apps/api/core";
import { hasBackend } from "../ipc.ts";
import type { DocFont, Id } from "../model.ts";
import { editor, useEditor } from "../editor/store.ts";
import { ensureFontLinks } from "./themes.ts";

/**
 * 글꼴: 무료 웹 글꼴 모음, PC 글꼴, 가져온 글꼴 파일.
 * - 웹 글꼴은 CDN 링크로 내보낸다 (DESIGN §6). 모두 OFL 등 무료 라이선스 글꼴.
 * - 가져온 파일·PC 글꼴은 내보낼 때 쓰인 글자만 WOFF2 로 넣는다 (코어). 임베딩 금지 글꼴은 넣지 않는다.
 */

const SANS = ["Malgun Gothic", "Apple SD Gothic Neo", "sans-serif"];
const SERIF = ["Batang", "AppleMyungjo", "serif"];
const google = (family: string, weights: string) =>
  `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}:wght@${weights}&display=swap`;

export interface WebFont {
  family: string;
  /** 고르는 목록에 보일 이름 */
  label: string;
  group: "한글 고딕" | "한글 명조" | "한글 손글씨·장식" | "영문";
  cssUrl: string;
  fallback: string[];
}

const g = (family: string, label: string, group: WebFont["group"], weights: string): WebFont => ({
  family,
  label,
  group,
  cssUrl: google(family, weights),
  fallback: group === "한글 명조" ? SERIF : SANS,
});

export const WEB_FONTS: WebFont[] = [
  {
    family: "Pretendard",
    label: "프리텐다드",
    group: "한글 고딕",
    cssUrl: "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css",
    fallback: SANS,
  },
  g("Noto Sans KR", "노토 산스", "한글 고딕", "400;700"),
  g("Nanum Gothic", "나눔고딕", "한글 고딕", "400;700;800"),
  g("IBM Plex Sans KR", "IBM 플렉스 산스", "한글 고딕", "400;700"),
  g("Gothic A1", "고딕 A1", "한글 고딕", "400;700"),
  g("Gowun Dodum", "고운 돋움", "한글 고딕", "400"),
  g("Sunflower", "해바라기", "한글 고딕", "300;500;700"),
  g("Orbit", "오르빗", "한글 고딕", "400"),
  g("Black Han Sans", "검은고딕", "한글 고딕", "400"),
  g("Do Hyeon", "도현", "한글 고딕", "400"),
  g("Jua", "주아", "한글 고딕", "400"),
  g("Dongle", "동글", "한글 고딕", "400;700"),
  g("Nanum Gothic Coding", "나눔고딕코딩", "한글 고딕", "400;700"),
  g("Noto Serif KR", "노토 세리프", "한글 명조", "400;700"),
  g("Nanum Myeongjo", "나눔명조", "한글 명조", "400;700;800"),
  g("Gowun Batang", "고운 바탕", "한글 명조", "400;700"),
  g("Hahmlet", "함렛", "한글 명조", "400;700"),
  g("Song Myung", "송명", "한글 명조", "400"),
  g("Nanum Pen Script", "나눔손글씨 펜", "한글 손글씨·장식", "400"),
  g("Nanum Brush Script", "나눔손글씨 붓", "한글 손글씨·장식", "400"),
  g("Gaegu", "개구", "한글 손글씨·장식", "400;700"),
  g("Hi Melody", "하이멜로디", "한글 손글씨·장식", "400"),
  g("Gamja Flower", "감자꽃", "한글 손글씨·장식", "400"),
  g("Yeon Sung", "연성", "한글 손글씨·장식", "400"),
  g("Gugi", "구기", "한글 손글씨·장식", "400"),
  g("Inter", "Inter", "영문", "400;700"),
  g("Roboto", "Roboto", "영문", "400;700"),
  g("Montserrat", "Montserrat", "영문", "400;700"),
  g("Poppins", "Poppins", "영문", "400;700"),
  g("Playfair Display", "Playfair Display", "영문", "400;700"),
  g("Lora", "Lora", "영문", "400;700"),
  g("Merriweather", "Merriweather", "영문", "400;700"),
  g("Oswald", "Oswald", "영문", "400;700"),
  g("JetBrains Mono", "JetBrains Mono", "영문", "400;700"),
];

/** PC 글꼴 파일 하나 (IPC list_system_fonts) */
export interface SystemFont {
  family: string;
  familyEn: string;
  weight: number;
  italic: boolean;
  fsType: number;
  embeddable: boolean;
}

let systemList: Promise<SystemFont[]> | null = null;
/** PC 글꼴 (처음 한 번 읽는다) */
export function systemFonts(): Promise<SystemFont[]> {
  if (!hasBackend) return Promise.resolve([]);
  if (!systemList) {
    systemList = invoke<SystemFont[]>("list_system_fonts");
    systemList.catch(() => (systemList = null));
  }
  return systemList;
}

/** PC 글꼴을 패밀리로 묶는다 (CSS 이름 = 영어 이름, 보이는 이름 = 한국어 이름이 있으면 그것) */
export function groupSystemFonts(list: SystemFont[]) {
  const map = new Map<string, { family: string; label: string; embeddable: boolean; faces: number }>();
  for (const f of list) {
    const cur = map.get(f.familyEn);
    if (cur) {
      cur.faces++;
      cur.embeddable &&= f.embeddable;
    } else {
      map.set(f.familyEn, { family: f.familyEn, label: f.family, embeddable: f.embeddable, faces: 1 });
    }
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "ko"));
}

export const docFonts = (): DocFont[] => editor().doc?.fonts ?? [];

export async function setDocFonts(fonts: DocFont[]) {
  await editor().apply({ type: "setFonts", fonts });
}

/**
 * 글꼴을 고를 때 부른다: 웹 글꼴 모음이나 PC 글꼴이면 문서 글꼴 목록에 올린다
 * (그래야 내보낼 때 링크나 서브셋이 들어간다). 이미 있거나 모르는 이름이면 그대로 둔다.
 */
export async function registerFont(family: string) {
  const doc = editor().doc;
  if (!doc || docFonts().some((f) => f.family === family)) return;
  if ([doc.theme.fonts.heading.family, doc.theme.fonts.body.family].includes(family)) return;
  const web = WEB_FONTS.find((w) => w.family === family);
  if (web) return setDocFonts([...docFonts(), { family, source: "web", cssUrl: web.cssUrl, fallback: web.fallback }]);
  const sys = (await systemFonts()).find((s) => s.familyEn === family || s.family === family);
  if (sys) return setDocFonts([...docFonts(), { family: sys.familyEn, source: "system", fallback: SANS }]);
}

/** 가져온 글꼴 파일 결과 (IPC import_font) */
interface ImportedFont {
  asset: { id: Id };
  info: SystemFont;
  embeddable: boolean;
}

/** TTF/OTF 여러 개 가져오기. 같은 패밀리는 굵기별 파일로 묶는다. 돌려주는 값: 임베딩이 막힌 글꼴 이름 */
export async function importFontFiles(files: File[]): Promise<{ added: string[]; locked: string[] }> {
  const fonts = docFonts().map((f) => ({ ...f, files: [...(f.files ?? [])] }));
  const added: string[] = [];
  const locked: string[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const r = await invoke<ImportedFont>("import_font", bytes);
    const family = r.info.family;
    if (!r.embeddable) locked.push(family);
    let f = fonts.find((x) => x.family === family && x.source === "file");
    if (!f) {
      f = { family, source: "file", files: [], fallback: SANS };
      fonts.push(f);
      added.push(family);
    }
    const files2 = (f.files ?? []).filter((x) => !(x.weight === r.info.weight && x.italic === r.info.italic));
    f.files = [...files2, { assetId: r.asset.id, weight: r.info.weight, italic: r.info.italic }];
  }
  await setDocFonts(fonts);
  return { added, locked };
}

/** 에디터 화면에 문서 글꼴을 싣는다: 웹 글꼴은 링크, 가져온 파일은 FontFace (PC 글꼴은 그대로 보인다) */
const loadedFaces = new Set<string>();
export function ensureDocFonts(fonts: DocFont[] | undefined) {
  for (const f of fonts ?? []) {
    if (f.source === "web" && f.cssUrl) ensureFontLinks([{ family: f.family, cssUrl: f.cssUrl, fallback: [] }]);
    if (f.source !== "file" || !hasBackend) continue;
    for (const file of f.files ?? []) {
      const key = `${f.family}|${file.assetId}`;
      if (loadedFaces.has(key)) continue;
      loadedFaces.add(key);
      invoke<ArrayBuffer>("get_asset", { assetId: file.assetId })
        .then((buf) => new FontFace(f.family, buf, { weight: String(file.weight), style: file.italic ? "italic" : "normal" }).load())
        .then((face) => document.fonts.add(face))
        .catch(() => loadedFaces.delete(key));
    }
  }
}

/** 글꼴 고르는 목록 (문서 글꼴 → 웹 글꼴 모음 → 시스템 기본) */
export function fontOptions(): { value: string; label?: string }[] {
  const doc = editor().doc;
  const seen = new Set<string>();
  const out: { value: string; label?: string }[] = [];
  const push = (value: string, label?: string) => {
    if (seen.has(value)) return;
    seen.add(value);
    out.push({ value, label });
  };
  // 디자인 토큰 글꼴: var(--이름) 이 들어가 토큰 값을 따라간다
  for (const t of doc?.tokens ?? []) if (t.kind === "font") push(`var(--${t.name})`, `토큰 · ${t.value}`);
  if (doc) {
    push(doc.theme.fonts.heading.family, "테마 제목 글꼴");
    push(doc.theme.fonts.body.family, "테마 본문 글꼴");
  }
  for (const f of doc?.fonts ?? []) push(f.family, f.source === "file" ? "가져온 글꼴" : f.source === "system" ? "PC 글꼴" : "웹 글꼴");
  for (const w of WEB_FONTS) push(w.family, `${w.label} · 무료 웹 글꼴`);
  for (const s of ["Malgun Gothic", "Batang", "Gulim", "Arial", "Times New Roman", "Consolas"]) push(s, "기본 글꼴");
  return out;
}

// 문서 글꼴을 항상 불러 둔다 (캔버스·썸네일·쇼). 홈 탭이 이 모듈을 앱 시작 때 불러온다.
useEditor.subscribe((s) => ensureDocFonts(s.doc?.fonts));
