import { useState } from "react";
import { BookmarkMinus, BookmarkPlus, Play, Repeat, Scissors, Volume, Volume1, Volume2, VolumeX } from "lucide-react";
import { setMediaOptions } from "../../editor/insert.ts";
import { isMedia, VOLUMES, fmtTime } from "../../editor/media.ts";
import { selectedElements, useEditor } from "../../editor/store.ts";
import { MediaEditDialog } from "../../media/MediaEditDialog.tsx";
import { MenuHeader, MenuItem, RibbonButton, RibbonDropdown, RibbonGroup, RibbonNumber, RibbonSelect, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

const VOLUME_ICON = [VolumeX, Volume, Volume1, Volume2];
const volumeIcon = (v: number) => VOLUME_ICON[v <= 0 ? 0 : v <= 25 ? 1 : v <= 50 ? 2 : 3];

/** 상황별 탭 "재생": 비디오·오디오 하나를 고르면 보인다 (트리밍·페이드·볼륨·책갈피·시작 방법) */
function PlaybackTab() {
  const el = useEditor((s) => {
    if (s.selection.length !== 1) return null;
    const slide = s.doc?.slides.find((x) => x.id === s.currentSlideId);
    const e = slide?.elements.find((x) => x.id === s.selection[0]);
    return isMedia(e) ? e : null;
  });
  const [editing, setEditing] = useState(false);
  if (!el) return null;
  const m = el.content.media;
  const kind = el.content.type === "video" ? "비디오" : "오디오";
  const marks = m.bookmarks ?? [];
  const volume = m.volume ?? 100;
  const VolIcon = volumeIcon(volume);

  return (
    <>
      <RibbonGroup label="책갈피">
        <RibbonButton
          size="large"
          icon={BookmarkPlus}
          label="책갈피 추가"
          title="미디어 편집 창에서 재생 위치에 책갈피를 넣습니다. 책갈피에 닿으면 트리거 애니메이션을 시작할 수 있습니다"
          onClick={() => setEditing(true)}
        />
        <RibbonDropdown size="large" icon={BookmarkMinus} label="책갈피 제거" disabled={!marks.length}>
          {(close) => (
            <>
              <MenuHeader>제거할 책갈피</MenuHeader>
              {marks.map((b) => (
                <MenuItem
                  key={b.id}
                  label={`${b.name || b.id} (${fmtTime(b.timeMs)})`}
                  onClick={() => {
                    const rest = marks.filter((x) => x.id !== b.id);
                    void setMediaOptions({ bookmarks: rest.length ? rest : undefined });
                    close();
                  }}
                />
              ))}
            </>
          )}
        </RibbonDropdown>
      </RibbonGroup>
      <RibbonGroup label="편집">
        <RibbonButton size="large" icon={Scissors} label={`${kind} 트리밍`} title="시작·종료 지점을 정해 앞뒤를 잘라 냅니다 (원본 파일은 그대로)" onClick={() => setEditing(true)} />
        <RibbonStack>
          <RibbonNumber
            label="페이드 인:"
            value={(m.fadeInMs ?? 0) / 1000}
            min={0}
            max={600}
            step={0.25}
            suffix="초"
            onCommit={(v) => void setMediaOptions({ fadeInMs: Math.round(v * 1000) || undefined })}
          />
          <RibbonNumber
            label="페이드 아웃:"
            value={(m.fadeOutMs ?? 0) / 1000}
            min={0}
            max={600}
            step={0.25}
            suffix="초"
            onCommit={(v) => void setMediaOptions({ fadeOutMs: Math.round(v * 1000) || undefined })}
          />
        </RibbonStack>
      </RibbonGroup>
      <RibbonGroup label="옵션">
        <RibbonDropdown size="large" icon={VolIcon} label="볼륨">
          {(close) => (
            <>
              {VOLUMES.map(([name, v]) => (
                <MenuItem
                  key={name}
                  label={name}
                  checked={volume === v}
                  onClick={() => {
                    void setMediaOptions({ volume: v === 100 ? undefined : v });
                    close();
                  }}
                />
              ))}
            </>
          )}
        </RibbonDropdown>
        <RibbonStack>
          <label className="rb-number">
            <span>시작:</span>
            <RibbonSelect
              value={m.autoplay ? "auto" : "click"}
              width={110}
              options={[
                { value: "click", label: "클릭할 때" },
                { value: "auto", label: "자동 실행" },
              ]}
              onChange={(v) => void setMediaOptions({ autoplay: v === "auto" })}
            />
          </label>
          <RibbonButton icon={Repeat} label="반복 재생" active={m.loop} onClick={() => void setMediaOptions({ loop: !m.loop })} />
          <RibbonButton
            icon={Play}
            label="구간 미리 보기"
            title="트리밍한 구간을 편집 창에서 재생합니다"
            onClick={() => setEditing(true)}
          />
        </RibbonStack>
      </RibbonGroup>
      {editing && <MediaEditDialog el={el} title={`${kind} 트리밍·책갈피`} onClose={() => setEditing(false)} />}
    </>
  );
}

const tab: RibbonTabDef = {
  id: "playback",
  label: "재생",
  order: 100,
  Component: PlaybackTab,
  visible: () => {
    const sel = selectedElements();
    return sel.length === 1 && isMedia(sel[0]);
  },
};
export default tab;
