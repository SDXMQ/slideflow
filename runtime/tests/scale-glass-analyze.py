#!/usr/bin/env python3
# SlideFlow §7 검증: scale-glass-capture.cjs 결과를 참조(native) 렌더와 비교한다.
# SPDX-License-Identifier: MIT
#
# 사용법: python3 -I scale-glass-analyze.py <캡처폴더> [확대 비교 이미지를 저장할 폴더]
# 지표 (영역별, 스테이지 좌표로 정의 → 장치 픽셀로 환산)
#   mae   : 참조와의 평균 절대 오차 (0-255, 낮을수록 참조와 같음)
#   sharp : 평균 그래디언트 크기 / 참조의 값 (1.0 = 참조만큼 선명, <1 흐림, >1 과선명·계단)
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

REGIONS = {
    # 이름: (x, y, w, h) 스테이지 px
    "A_text": (160, 250, 680, 160),      # 정수 좌표 글래스 카드 위 18px 본문
    "B_text": (1020, 250, 740, 160),     # 소수 좌표 글래스 카드 위 18px 본문
    "A_blur": (200, 430, 600, 110),      # 카드 A 안쪽 backdrop 블러 면
    "A_edge": (100, 100, 160, 160),      # 카드 A 왼쪽 위 모서리 (테두리·블러 경계)
    "B_edge": (1640, 420, 180, 160),     # 카드 B 오른쪽 아래 모서리 (소수 좌표)
    "D_rot": (690, 620, 580, 360),       # 회전된 글래스 카드
    "plain": (1340, 640, 460, 70),       # 글래스 없는 16px 텍스트
    "lines": (120, 780, 480, 200),       # 1px/4px 선 패턴 (모아레)
}


def load(p):
    return np.asarray(Image.open(p).convert("RGB"), dtype=np.float32)


def grad(a):
    g = a.mean(axis=2)
    return np.abs(np.diff(g, axis=1))[:-1, :] + np.abs(np.diff(g, axis=0))[:, :-1]


def main():
    src = Path(sys.argv[1])
    zoom_out = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    data = json.loads((src / "results.json").read_text())
    rows = []
    for r in data["results"]:
        dpr = r["dpr"]
        st = r["stage"]
        shot = load(src / r["file"])
        ref = load(src / r["ref"])
        x0, y0 = round(st["x"] * dpr), round(st["y"] * dpr)
        h = min(ref.shape[0], shot.shape[0] - y0)
        w = min(ref.shape[1], shot.shape[1] - x0)
        crop = shot[y0:y0 + h, x0:x0 + w]
        refc = ref[:h, :w]
        k = r["scale"] * dpr  # 스테이지 px → 장치 px
        row = {"key": r["key"], "mode": r["mode"], "metrics": {}}
        for name, (rx, ry, rw, rh) in REGIONS.items():
            sl = (slice(int(ry * k), int((ry + rh) * k)), slice(int(rx * k), int((rx + rw) * k)))
            a, b = crop[sl], refc[sl]
            mae = float(np.abs(a - b).mean())
            sharp = float(grad(a).mean() / max(grad(b).mean(), 1e-6))
            row["metrics"][name] = {"mae": round(mae, 2), "sharp": round(sharp, 3)}
        p = (r.get("report") or {}).get("paragraphs", {})
        row["breaks_same"] = all(v["sameBreaks"] for v in p.values()) if p else None
        row["height_drift_pct"] = max((abs(v["heightDriftPct"]) for v in p.values()), default=None)
        row["wrap_changed"] = ((r.get("report") or {}).get("wrapStress") or {}).get("changed")
        rows.append(row)

        if zoom_out is not None:
            zoom_out.mkdir(parents=True, exist_ok=True)
            # 카드 B 모서리 + 본문 일부를 4배 확대 (nearest) 로 저장
            rx, ry, rw, rh = (1500, 380, 320, 200)
            sl = (slice(int(ry * k), int((ry + rh) * k)), slice(int(rx * k), int((rx + rw) * k)))
            for tag, img in (("ref", refc), (r["mode"], crop)):
                out = zoom_out / f"{r['key']}.{tag}.zoom.png"
                if tag == "ref" and out.exists():
                    continue
                im = Image.fromarray(img[sl].astype(np.uint8))
                im.resize((im.width * 4, im.height * 4), Image.NEAREST).save(out)

    (src / "analysis.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1))

    # 방식별 평균 요약
    modes = sorted({r["mode"] for r in rows}, key=lambda m: ["transform", "transform-nosnap", "zoom", "units"].index(m) if m in ["transform", "transform-nosnap", "zoom", "units"] else 9)
    names = list(REGIONS)
    print("chrome", data["chrome"], "· 합성", data.get("compositor", "?"), "· 케이스", len(rows) // max(len(modes), 1), "개 평균 (mae / sharp)")
    print("mode".ljust(18) + "".join(n.rjust(16) for n in names))
    for m in modes:
        sel = [r for r in rows if r["mode"] == m]
        line = m.ljust(18)
        for n in names:
            mae = np.mean([r["metrics"][n]["mae"] for r in sel])
            sh = np.mean([r["metrics"][n]["sharp"] for r in sel])
            line += f"{mae:7.2f} / {sh:5.2f}".rjust(16)
        print(line)
    print()
    print("줄바꿈 스트레스 (300문단 중 1:1 레이아웃과 달라진 수, 케이스별)")
    for m in modes:
        print("  " + m.ljust(18) + " ".join(str(r["wrap_changed"]) for r in rows if r["mode"] == m))
    print()
    print("케이스별 (A_text, B_text, B_edge mae)")
    for key in dict.fromkeys(r["key"] for r in rows):
        parts = []
        for r in rows:
            if r["key"] == key:
                mt = r["metrics"]
                parts.append(f"{r['mode']}: {mt['A_text']['mae']:.1f}/{mt['B_text']['mae']:.1f}/{mt['B_edge']['mae']:.1f}")
        print(key.ljust(15), " | ".join(parts))


if __name__ == "__main__":
    main()
