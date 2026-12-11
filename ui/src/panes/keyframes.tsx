import { KeyframeEditor } from "../effects/KeyframeEditor.tsx";
import type { PaneDef } from "./registry.ts";

/** 키프레임 편집 창. 열기: editor().toggleRightPane("keyframes") */
const pane: PaneDef = { id: "keyframes", title: "키프레임 편집", width: 340, level: "frontend", Component: KeyframeEditor };
export default pane;
