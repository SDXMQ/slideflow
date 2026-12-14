import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Ban,
  Brush,
  ChevronsDown,
  CircleHelp,
  MousePointerClick,
  PanelTop,
  ChevronsUp,
  Eye,
  Layers,
  ListOrdered,
  Zap,
  ScanEye,
  SlidersHorizontal,
  Sparkle,
  type LucideIcon,
} from "lucide-react";
import {
  addAnimation,
  KIND_ICON,
  KIND_LABEL,
  moveTarget,
  paragraphCount,
  pickPreset,
  PRESETS,
  presetInfo,
  targetAnim,
  TRIGGERS,
  toggleAnimPainter,
  triggerChoices,
  triggerKey,
  triggerPatch,
  updateAnim,
  useAnimPainter,
  useAnimPrefs,
  useAnimSel,
  type AnimKind,
  type PresetInfo,
} from "../../animation/sequence.ts";
import { editor, useCurrentSlide, useEditor } from "../../editor/store.ts";
import type { AnimPreset, AnimSequence, AnimTrigger, Easing, TransitionSound } from "../../model.ts";
import { previewAnimations } from "../../slideshow/preview.ts";
import { MenuHeader, MenuItem, RibbonButton, RibbonDropdown, RibbonGallery, RibbonGroup, RibbonNumber, RibbonRow, RibbonSelect, RibbonStack } from "../components.tsx";
import { ElementMotionGroup, KeyframeGroup, TextEffectGroup } from "../../effects/groups.tsx";
import type { RibbonTabDef } from "../registry.ts";
import { insertQuiz, insertTabs } from "../../interaction/interact.ts";
import { FrontendOnly } from "../../editor/mode.ts";

/** 채우기 색·글꼴 색 강조에서 고르는 색 (기본은 빨강, 런타임 DEFAULT_EMPHASIS_COLOR) */
const EMPHASIS_COLORS: { value: string; label: string }[] = [
  { value: "#e53935", label: "빨강" },
  { value: "#fb8c00", label: "주황" },
  { value: "#fdd835", label: "노랑" },
  { value: "#43a047", label: "초록" },
  { value: "#1e88e5", label: "파랑" },
  { value: "#8e24aa", label: "보라" },
  { value: "#111827", label: "검정" },
  { value: "#ffffff", label: "흰색" },
];
/** 투명 강조 정도 */
const AMOUNTS = [0.25, 0.5, 0.75, 1];

/** 방향 접미사별 이름. 런타임에서 slide-out-x 는 slide-in-x 를 거꾸로 재생한다 */
const DIRS: { suffix: string; in: string; out: string; inIcon: LucideIcon; outIcon: LucideIcon }[] = [
  { suffix: "up", in: "아래에서", out: "아래로", inIcon: ArrowUp, outIcon: ArrowDown },
  { suffix: "down", in: "위에서", out: "위로", inIcon: ArrowDown, outIcon: ArrowUp },
  { suffix: "left", in: "왼쪽에서", out: "왼쪽으로", inIcon: ArrowRight, outIcon: ArrowLeft },
  { suffix: "right", in: "오른쪽에서", out: "오른쪽으로", inIcon: ArrowLeft, outIcon: ArrowRight },
];

/** 닦아내기 방향 (wipe-in-up = 아래에서) */
const WIPE_DIRS: { suffix: string; in: string; out: string }[] = [
  { suffix: "up", in: "아래에서", out: "위로" },
  { suffix: "down", in: "위에서", out: "아래로" },
  { suffix: "left", in: "오른쪽에서", out: "왼쪽으로" },
  { suffix: "right", in: "왼쪽에서", out: "오른쪽으로" },
];
/** 크게/작게 배율 */
const SIZES = [0.5, 0.75, 1.25, 1.5, 2];

const ANIM_SOUNDS: { value: TransitionSound; label: string }[] = [
  { value: "none", label: "소리 없음" },
  { value: "chime", label: "차임" },
  { value: "click", label: "클릭" },
  { value: "whoosh", label: "휙" },
  { value: "pop", label: "팝" },
  { value: "bell", label: "종" },
];

const EASINGS: { value: Easing; label: string }[] = [
  { value: "ease-out", label: "부드럽게 끝내기" },
  { value: "ease-in", label: "부드럽게 시작" },
  { value: "ease-in-out", label: "부드럽게 시작·끝내기" },
  { value: "ease", label: "기본" },
  { value: "linear", label: "일정한 속도" },
];

type GalleryItem = PresetInfo | null;

function cell(it: GalleryItem) {
  if (!it) {
    return (
      <span className="sfx-gal-cell">
        <Ban size={22} strokeWidth={1.5} />
        <span>없음</span>
      </span>
    );
  }
  const Icon = KIND_ICON[it.kind];
  return (
    <span className={`sfx-gal-cell is-${it.kind}`} title={`${KIND_LABEL[it.kind]}: ${it.label}`}>
      <Icon size={22} strokeWidth={1.5} />
      <span>{it.label}</span>
    </span>
  );
}

/** 애니메이션 추가 메뉴 (종류별 목록) */
function PresetMenu({ onPick }: { onPick: (p: PresetInfo) => void }) {
  return (
    <>
      {(["entrance", "emphasis", "exit"] as AnimKind[]).map((kind) => (
        <div key={kind}>
          <MenuHeader>{KIND_LABEL[kind]}</MenuHeader>
          {PRESETS.filter((p) => p.kind === kind).map((p) => (
            <MenuItem key={p.preset} icon={KIND_ICON[kind]} label={p.label} onClick={() => onPick(p)} />
          ))}
        </div>
      ))}
    </>
  );
}

/** 텍스트 재생 단위 (효과 옵션 › 시퀀스·텍스트 애니메이션) */
const SEQS: { value: AnimSequence; label: string; para?: boolean }[] = [
  { value: "as-one", label: "하나의 개체로" },
  { value: "by-paragraph", label: "단락별로", para: true },
  { value: "by-word", label: "단어 단위로" },
  { value: "by-letter", label: "글자 단위로" },
];

function AnimationsTab() {
  const slide = useCurrentSlide();
  const selection = useEditor((s) => s.selection);
  const sel = useAnimSel((s) => s.sel);
  const pane = useEditor((s) => s.rightPane);
  const target = targetAnim(slide, selection, sel);
  const a = target?.anim;
  const info = a ? presetInfo(a.preset) : null;
  const stack = useAnimPrefs((p) => p.stack);
  const hasSel = selection.length > 0;
  const anyAnim = !!slide?.elements.some((e) => e.animations.length);
  const selAnim = !!slide?.elements.some((e) => selection.includes(e.id) && e.animations.length);

  const items: GalleryItem[] = [null, ...PRESETS];
  const family = info?.family;
  const targetEl = target?.element;
  const multiPara = !!targetEl && paragraphCount(targetEl) > 1;
  const isText = targetEl?.content.type === "text";
  const triggers = triggerChoices(slide, targetEl?.id ?? "");
  const painting = useAnimPainter((s) => !!s.anims);
  const srcHasAnim = !!slide?.elements.some((e) => e.id === selection[0] && e.animations.length);

  return (
    <>
      <RibbonGroup label="미리 보기">
        <RibbonButton size="large" icon={Eye} label="미리 보기" disabled={!anyAnim} onClick={() => previewAnimations()} />
        <RibbonButton
          size="large"
          icon={ScanEye}
          label="선택 개체만"
          title="선택한 개체의 애니메이션만 재생합니다 (다른 개체는 제자리에 가만히 있음)"
          disabled={!selAnim}
          onClick={() => previewAnimations(undefined, editor().selection)}
        />
      </RibbonGroup>
      <RibbonGroup label="애니메이션">
        <RibbonGallery
          items={items}
          itemWidth={62}
          itemHeight={62}
          selected={(it) => (it ? it.preset === a?.preset : hasSel && !a)}
          onPick={(it) => pickPreset(it)}
          render={cell}
        />
        <RibbonButton
          size="large"
          icon={Layers}
          label="효과 겹치기"
          title="켜면 갤러리에서 고른 효과가 기존 효과를 바꾸지 않고 하나 더 붙습니다 (한 요소에 나타내기 + 강조 + 이동 경로 + 끝내기를 겹쳐 쓰기)"
          active={stack}
          onClick={() => useAnimPrefs.getState().setStack(!stack)}
        />
        <RibbonDropdown size="large" icon={SlidersHorizontal} label="효과 옵션" disabled={!a}>
            {(close) => (
              <>
                {info?.option === "color" && (
                  <>
                    <MenuHeader>색</MenuHeader>
                    {EMPHASIS_COLORS.map((c) => (
                      <MenuItem
                        key={c.value}
                        label={c.label}
                        checked={(a?.color ?? "#e53935").toLowerCase() === c.value}
                        onClick={() => {
                          updateAnim({ color: c.value });
                          close();
                        }}
                      />
                    ))}
                  </>
                )}
                {info?.option === "amount" && (
                  <>
                    <MenuHeader>투명도</MenuHeader>
                    {AMOUNTS.map((v) => (
                      <MenuItem
                        key={v}
                        label={`${Math.round(v * 100)}%`}
                        checked={(a?.amount ?? 0.5) === v}
                        onClick={() => {
                          updateAnim({ amount: v });
                          close();
                        }}
                      />
                    ))}
                  </>
                )}
                {info?.option === "size" && (
                  <>
                    <MenuHeader>크기</MenuHeader>
                    {SIZES.map((v) => (
                      <MenuItem
                        key={v}
                        label={`${Math.round(v * 100)}%`}
                        checked={(a?.amount ?? 1.5) === v}
                        onClick={() => {
                          updateAnim({ amount: v });
                          close();
                        }}
                      />
                    ))}
                  </>
                )}
                {isText && (
                  <>
                    <MenuHeader>텍스트 애니메이션</MenuHeader>
                    {SEQS.filter((q) => !q.para || multiPara).map((q) => (
                      <MenuItem
                        key={q.value}
                        label={q.label}
                        checked={(a?.sequence ?? "as-one") === q.value}
                        onClick={() => {
                          updateAnim({ sequence: q.value === "as-one" ? undefined : q.value });
                          close();
                        }}
                      />
                    ))}
                    <MenuItem
                      label="마지막부터 역순"
                      checked={!!a?.reverseOrder}
                      onClick={() => {
                        const nextRev = !a?.reverseOrder;
                        updateAnim(
                          nextRev && (a?.sequence ?? "as-one") !== "by-paragraph"
                            ? { reverseOrder: true, sequence: "by-paragraph" }
                            : { reverseOrder: nextRev || undefined },
                        );
                        close();
                      }}
                    />
                  </>
                )}
                {(family === "wipe-in" || family === "wipe-out") && (
                  <>
                    <MenuHeader>방향</MenuHeader>
                    {WIPE_DIRS.map((d) => {
                      const preset = `${family}-${d.suffix}` as AnimPreset;
                      return (
                        <MenuItem
                          key={d.suffix}
                          label={family === "wipe-in" ? d.in : d.out}
                          checked={a?.preset === preset}
                          onClick={() => {
                            updateAnim({ preset });
                            close();
                          }}
                        />
                      );
                    })}
                  </>
                )}
                {(family === "slide-in" || family === "slide-out") && (
                  <>
                    <MenuHeader>방향</MenuHeader>
                    {DIRS.map((d) => {
                      const preset = `${family}-${d.suffix}` as AnimPreset;
                      return (
                        <MenuItem
                          key={d.suffix}
                          icon={family === "slide-in" ? d.inIcon : d.outIcon}
                          label={family === "slide-in" ? d.in : d.out}
                          checked={a?.preset === preset}
                          onClick={() => {
                            updateAnim({ preset });
                            close();
                          }}
                        />
                      );
                    })}
                  </>
                )}
                <MenuHeader>애니메이션 소리</MenuHeader>
                {ANIM_SOUNDS.map((s) => (
                  <MenuItem
                    key={s.value}
                    label={s.label}
                    checked={(a?.sound ?? "none") === s.value}
                    onClick={() => {
                      updateAnim({ sound: s.value === "none" ? undefined : s.value });
                      close();
                    }}
                  />
                ))}
                <MenuHeader>속도 변화</MenuHeader>
                {EASINGS.map((e) => (
                  <MenuItem
                    key={e.value}
                    label={e.label}
                    checked={a?.easing === e.value}
                    onClick={() => {
                      updateAnim({ easing: e.value });
                      close();
                    }}
                  />
                ))}
              </>
            )}
          </RibbonDropdown>
        <RibbonButton
          size="large"
          icon={Brush}
          label="애니메이션 복사"
          title="선택한 개체의 애니메이션을 다음에 고르는 개체에 붙입니다. 빠르게 두 번 누르면 여러 개체에 계속 붙이고, Esc 로 끝냅니다."
          active={painting}
          disabled={!painting && !srcHasAnim}
          onClick={() => toggleAnimPainter()}
        />
      </RibbonGroup>
      <RibbonGroup label="고급 애니메이션">
        <RibbonDropdown size="large" icon={Sparkle} label="애니메이션 추가" disabled={!hasSel}>
          {(close) => (
            <PresetMenu
              onPick={(p) => {
                void addAnimation(p);
                close();
              }}
            />
          )}
        </RibbonDropdown>
        <RibbonDropdown size="large" icon={Zap} label="트리거" disabled={!a}>
          {(close) => (
            <>
              <MenuItem
                label="클릭 순서대로"
                checked={!a?.triggerEl && !a?.bookmarkTrigger}
                onClick={() => {
                  updateAnim(triggerPatch(""));
                  close();
                }}
              />
              {triggers.some((c) => !c.mark) && <MenuHeader>다음 개체를 누를 때</MenuHeader>}
              {triggers
                .filter((c) => !c.mark)
                .map((c) => (
                  <MenuItem
                    key={c.value}
                    label={c.label.replace(/ 누를 때$/, "")}
                    checked={!!a && triggerKey(a) === c.value}
                    onClick={() => {
                      updateAnim(triggerPatch(c.value));
                      close();
                    }}
                  />
                ))}
              {triggers.some((c) => c.mark) && <MenuHeader>책갈피에 닿을 때</MenuHeader>}
              {triggers
                .filter((c) => c.mark)
                .map((c) => (
                  <MenuItem
                    key={c.value}
                    label={c.label}
                    checked={!!a && triggerKey(a) === c.value}
                    onClick={() => {
                      updateAnim(triggerPatch(c.value));
                      close();
                    }}
                  />
                ))}
            </>
          )}
        </RibbonDropdown>
        <RibbonButton
          size="large"
          icon={ListOrdered}
          label="애니메이션 창"
          active={pane === "animation"}
          onClick={() => editor().toggleRightPane("animation")}
        />
      </RibbonGroup>
      <RibbonGroup label="타이밍">
        <RibbonStack>
          <RibbonRow>
            <span className="sfx-label">시작:</span>
            <RibbonSelect
              value={a?.trigger ?? "on-click"}
              width={130}
              disabled={!a}
              options={TRIGGERS}
              onChange={(v) => updateAnim({ trigger: v as AnimTrigger })}
            />
          </RibbonRow>
          <RibbonNumber
            label="재생 시간:"
            value={(a?.durationMs ?? 500) / 1000}
            min={0.05}
            max={60}
            step={0.05}
            suffix="초"
            disabled={!a}
            onCommit={(v) => updateAnim({ durationMs: Math.round(v * 1000) })}
          />
          <RibbonNumber
            label="지연:"
            value={(a?.delayMs ?? 0) / 1000}
            min={0}
            max={60}
            step={0.05}
            suffix="초"
            disabled={!a}
            onCommit={(v) => updateAnim({ delayMs: Math.round(v * 1000) })}
          />
        </RibbonStack>
        <RibbonStack>
          <span className="sfx-label">애니메이션 순서 바꾸기</span>
          <RibbonButton icon={ChevronsUp} label="앞으로 이동" disabled={!a} onClick={() => moveTarget(-1)} />
          <RibbonButton icon={ChevronsDown} label="뒤로 이동" disabled={!a} onClick={() => moveTarget(1)} />
        </RibbonStack>
      </RibbonGroup>
      <RibbonGroup label="인터랙션" frontend>
        <RibbonButton
          size="large"
          icon={MousePointerClick}
          label="인터랙션"
          title="누르거나 마우스를 올리면 보이기·숨기기, 효과 재생, 슬라이드 이동, 링크"
          active={pane === "interaction"}
          onClick={() => editor().toggleRightPane("interaction")}
        />
        <RibbonStack>
          <RibbonButton icon={PanelTop} label="탭 넣기" onClick={() => void insertTabs()} />
          <RibbonButton icon={CircleHelp} label="퀴즈 넣기" onClick={() => void insertQuiz()} />
        </RibbonStack>
      </RibbonGroup>
      <FrontendOnly>
        <ElementMotionGroup />
        <TextEffectGroup />
      </FrontendOnly>
      <KeyframeGroup />
    </>
  );
}

const tab: RibbonTabDef = { id: "animations", label: "애니메이션", order: 60, Component: AnimationsTab };
export default tab;
