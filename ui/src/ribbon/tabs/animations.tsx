import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Ban,
  ChevronsDown,
  CircleHelp,
  MousePointerClick,
  PanelTop,
  ChevronsUp,
  Eye,
  ListOrdered,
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
  pickPreset,
  PRESETS,
  presetInfo,
  targetAnim,
  TRIGGERS,
  updateAnim,
  useAnimSel,
  type AnimKind,
  type PresetInfo,
} from "../../animation/sequence.ts";
import { editor, useCurrentSlide, useEditor } from "../../editor/store.ts";
import type { AnimPreset, AnimTrigger, Easing } from "../../model.ts";
import { previewAnimations } from "../../slideshow/preview.ts";
import { MenuHeader, MenuItem, RibbonButton, RibbonDropdown, RibbonGallery, RibbonGroup, RibbonNumber, RibbonRow, RibbonSelect, RibbonStack } from "../components.tsx";
import { ElementMotionGroup, KeyframeGroup, TextEffectGroup } from "../../effects/groups.tsx";
import type { RibbonTabDef } from "../registry.ts";
import { insertQuiz, insertTabs } from "../../interaction/interact.ts";
import { Advanced } from "../../editor/mode.ts";

/** 방향 접미사별 이름. 런타임에서 slide-out-x 는 slide-in-x 를 거꾸로 재생한다 */
const DIRS: { suffix: string; in: string; out: string; inIcon: LucideIcon; outIcon: LucideIcon }[] = [
  { suffix: "up", in: "아래에서", out: "아래로", inIcon: ArrowUp, outIcon: ArrowDown },
  { suffix: "down", in: "위에서", out: "위로", inIcon: ArrowDown, outIcon: ArrowUp },
  { suffix: "left", in: "왼쪽에서", out: "왼쪽으로", inIcon: ArrowRight, outIcon: ArrowLeft },
  { suffix: "right", in: "오른쪽에서", out: "오른쪽으로", inIcon: ArrowLeft, outIcon: ArrowRight },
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
function PresetMenu({ onPick }: { onPick: (p: AnimPreset) => void }) {
  return (
    <>
      {(["entrance", "emphasis", "exit"] as AnimKind[]).map((kind) => (
        <div key={kind}>
          <MenuHeader>{KIND_LABEL[kind]}</MenuHeader>
          {PRESETS.filter((p) => p.kind === kind).map((p) => (
            <MenuItem key={p.preset} icon={KIND_ICON[kind]} label={p.label} onClick={() => onPick(p.preset)} />
          ))}
        </div>
      ))}
    </>
  );
}

function AnimationsTab() {
  const slide = useCurrentSlide();
  const selection = useEditor((s) => s.selection);
  const sel = useAnimSel((s) => s.sel);
  const pane = useEditor((s) => s.rightPane);
  const target = targetAnim(slide, selection, sel);
  const a = target?.anim;
  const info = a ? presetInfo(a.preset) : null;
  const hasSel = selection.length > 0;
  const anyAnim = !!slide?.elements.some((e) => e.animations.length);
  const selAnim = !!slide?.elements.some((e) => selection.includes(e.id) && e.animations.length);

  const items: GalleryItem[] = [null, ...PRESETS];
  const family = info?.family;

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
          onPick={(it) => pickPreset(it ? it.preset : null)}
          render={cell}
        />
        <Advanced>
          <RibbonDropdown size="large" icon={SlidersHorizontal} label="효과 옵션" disabled={!a}>
            {(close) => (
              <>
                {family && (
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
        </Advanced>
      </RibbonGroup>
      <RibbonGroup label="고급 애니메이션" advanced>
        <RibbonDropdown size="large" icon={Sparkle} label="애니메이션 추가" disabled={!hasSel}>
          {(close) => (
            <PresetMenu
              onPick={(p) => {
                addAnimation(p);
                close();
              }}
            />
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
      <RibbonGroup label="타이밍" advanced>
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
      <RibbonGroup label="인터랙션" advanced>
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
      <Advanced>
        <ElementMotionGroup />
        <TextEffectGroup />
        <KeyframeGroup />
      </Advanced>
    </>
  );
}

const tab: RibbonTabDef = { id: "animations", label: "애니메이션", order: 60, Component: AnimationsTab };
export default tab;
