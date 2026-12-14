import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, ImagePlus, Trash2, X } from "lucide-react";
import { batch } from "../../editor/actions.ts";
import { addAsset, mediaSize, stageSize } from "../../editor/insert.ts";
import {
  ALBUM_FRAME_LABELS,
  ALBUM_LAYOUT_LABELS,
  buildPhotoAlbumSlides,
  type AlbumFrameStyle,
  type AlbumLayout,
  type AlbumPhoto,
} from "../../editor/photoAlbum.ts";
import { editor } from "../../editor/store.ts";
import { clone, type Command } from "../../model.ts";

interface QueuedPhoto {
  key: number;
  file: File;
  previewUrl: string;
  caption: string;
  width: number;
  height: number;
}

const stemOf = (name: string) => name.replace(/\.[^.]+$/, "");

/** 사진 앨범 대화상자: 여러 이미지를 선택·순서 조정해 한 번에 슬라이드 묶음으로 삽입 */
export function PhotoAlbumDialog({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("사진 앨범");
  const [subtitle, setSubtitle] = useState("");
  const [includeTitleSlide, setIncludeTitleSlide] = useState(true);
  const [layout, setLayout] = useState<AlbumLayout>("one");
  const [frameStyle, setFrameStyle] = useState<AlbumFrameStyle>("rect");
  const [showCaptions, setShowCaptions] = useState(false);
  const [items, setItems] = useState<QueuedPhoto[]>([]);
  const [busy, setBusy] = useState(false);

  const keyRef = useRef(0);
  const urlsRef = useRef<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const addFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => !f.type || f.type.startsWith("image/"));
    if (files.length === 0) return;
    const added: QueuedPhoto[] = await Promise.all(
      files.map(async (file) => {
        const size = await mediaSize(file, "image");
        const previewUrl = URL.createObjectURL(file);
        urlsRef.current.add(previewUrl);
        return {
          key: ++keyRef.current,
          file,
          previewUrl,
          caption: stemOf(file.name),
          width: size?.w ?? 1600,
          height: size?.h ?? 900,
        };
      }),
    );
    setItems((prev) => [...prev, ...added]);
  };

  const removeItem = (key: number) => {
    setItems((prev) => {
      const target = prev.find((it) => it.key === key);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        urlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((it) => it.key !== key);
    });
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const next = index + delta;
    if (next < 0 || next >= items.length) return;
    setItems((prev) => {
      const list = prev.slice();
      const [picked] = list.splice(index, 1);
      list.splice(next, 0, picked);
      return list;
    });
  };

  const create = async () => {
    const s = editor();
    const doc = s.doc;
    if (!doc || items.length === 0 || busy) return;
    setBusy(true);
    try {
      const registered: AlbumPhoto[] = [];
      for (const it of items) {
        const asset = await addAsset(it.file, "image", { w: it.width, h: it.height });
        registered.push({ assetId: asset.id, width: it.width, height: it.height, caption: it.caption });
      }
      const { width, height } = stageSize();
      const slides = buildPhotoAlbumSlides(registered, {
        title,
        subtitle,
        layout,
        frameStyle,
        showCaptions,
        includeTitleSlide,
        slideWidth: width,
        slideHeight: height,
      });
      if (slides.length === 0) return;
      const curIdx = doc.slides.findIndex((sl) => sl.id === s.currentSlideId);
      const insertAt = curIdx >= 0 ? curIdx + 1 : doc.slides.length;
      const before = new Set(doc.slides.map((sl) => sl.id));
      const cmds: Command[] = slides.map((slide, i) => ({
        type: "insertSlide",
        index: insertAt + i,
        slide: clone(slide),
      }));
      const ok = await s.apply(batch(cmds));
      if (ok) {
        const firstNew = editor().doc?.slides.find((sl) => !before.has(sl.id));
        if (firstNew) editor().selectSlide(firstNew.id);
        onClose();
      }
    } catch (e) {
      editor().setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="ins-modal album-modal" role="dialog" aria-label="사진 앨범 만들기">
        <div className="ins-modal-title">
          <span>사진 앨범</span>
          <button type="button" className="icon-btn" title="닫기" disabled={busy} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="ins-modal-body album-body">
          <div className="album-top">
            <label className="album-field">
              <span>앨범 제목</span>
              <input className="ins-text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="사진 앨범" />
            </label>
            <label className="ins-check">
              <input type="checkbox" checked={includeTitleSlide} onChange={(e) => setIncludeTitleSlide(e.target.checked)} />
              제목 슬라이드 포함
            </label>
          </div>
          {includeTitleSlide && (
            <label className="album-field">
              <span>부제목</span>
              <input className="ins-text" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="선택 사항" />
            </label>
          )}

          <div className="album-list-head">
            <span>앨범 사진 ({items.length}장)</span>
            <button type="button" className="ins-btn" onClick={() => fileInputRef.current?.click()}>
              <ImagePlus size={14} /> 파일에서 사진 추가…
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                void addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          <div className="album-list">
            {items.length === 0 ? (
              <div className="album-empty">추가된 사진이 없습니다. 여러 이미지 파일을 한 번에 고르세요.</div>
            ) : (
              items.map((it, i) => (
                <div key={it.key} className="album-item">
                  <img className="album-thumb" src={it.previewUrl} alt="" />
                  <input
                    className="ins-text album-cap"
                    value={it.caption}
                    placeholder="캡션 또는 대체 텍스트"
                    onChange={(e) =>
                      setItems((prev) => prev.map((x) => (x.key === it.key ? { ...x, caption: e.target.value } : x)))
                    }
                  />
                  <button type="button" className="icon-btn" title="위로" disabled={i === 0} onClick={() => moveItem(i, -1)}>
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="아래로"
                    disabled={i === items.length - 1}
                    onClick={() => moveItem(i, 1)}
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button type="button" className="icon-btn" title="제거" onClick={() => removeItem(it.key)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="album-opts">
            <label className="album-field">
              <span>사진 레이아웃</span>
              <select className="rb-select" value={layout} onChange={(e) => setLayout(e.target.value as AlbumLayout)}>
                {ALBUM_LAYOUT_LABELS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="album-field">
              <span>프레임 모양</span>
              <select className="rb-select" value={frameStyle} onChange={(e) => setFrameStyle(e.target.value as AlbumFrameStyle)}>
                {ALBUM_FRAME_LABELS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="ins-check">
            <input
              type="checkbox"
              checked={showCaptions && layout !== "fit"}
              disabled={layout === "fit"}
              onChange={(e) => setShowCaptions(e.target.checked)}
            />
            모든 그림 아래 캡션 표시
          </label>
        </div>

        <div className="ins-modal-actions">
          <button type="button" className="ins-btn is-primary" disabled={items.length === 0 || busy} onClick={() => void create()}>
            {busy ? "만드는 중…" : "만들기"}
          </button>
          <button type="button" className="ins-btn" disabled={busy} onClick={onClose}>
            취소
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
