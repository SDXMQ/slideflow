/** 웹 데모 안내 배지 (오른쪽 아래). ui 를 건드리지 않도록 shim 이 직접 붙인다. */

const LABELS: Record<string, string> = {
  showcase: "소개 덱",
  "effects-demo": "효과 모음",
  demo: "기본 데모",
};

const RELEASES = "https://github.com/SDXMQ/slideflow/releases";

export function showDemoBanner(samples: string[]) {
  if (document.getElementById("sf-web-badge")) return;
  const style = document.createElement("style");
  style.textContent = `
#sf-web-badge{position:fixed;right:12px;bottom:34px;z-index:2147483000;font:12px/1.4 system-ui,"Malgun Gothic",sans-serif;
  color:#1f2328;background:rgba(255,255,255,.96);border:1px solid #d0d7de;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.12);
  max-width:300px;overflow:hidden}
#sf-web-badge summary{cursor:pointer;list-style:none;padding:6px 10px;font-weight:600;display:flex;gap:6px;align-items:center}
#sf-web-badge summary::-webkit-details-marker{display:none}
#sf-web-badge summary::before{content:"";width:8px;height:8px;border-radius:50%;background:#2da44e}
#sf-web-badge .body{padding:0 10px 10px;display:grid;gap:6px}
#sf-web-badge p{margin:0;color:#57606a}
#sf-web-badge a{color:#0969da;text-decoration:none}
#sf-web-badge a:hover{text-decoration:underline}
#sf-web-badge .row{display:flex;flex-wrap:wrap;gap:4px}
#sf-web-badge .row a{border:1px solid #d0d7de;border-radius:6px;padding:2px 8px;color:#1f2328}
`;
  document.head.appendChild(style);

  const box = document.createElement("details");
  box.id = "sf-web-badge";
  const sampleLinks = samples
    .sort((a, b) => order(a) - order(b))
    .map((s) => `<a href="?sample=${encodeURIComponent(s)}">${LABELS[s] ?? s}</a>`)
    .join("");
  box.innerHTML = `
<summary>SlideFlow 웹 데모</summary>
<div class="body">
  <p>모든 편집은 이 브라우저 안에서만 이루어지고 서버로 보내지 않습니다. 저장(.sflow)과 HTML 내보내기는 파일 내려받기로 됩니다.</p>
  <div class="row">${sampleLinks}</div>
  <p><a href="../">소개 페이지</a> · <a href="${RELEASES}" target="_blank" rel="noopener">데스크톱 앱 받기</a></p>
</div>`;
  document.body.appendChild(box);
}

function order(name: string): number {
  const i = ["showcase", "effects-demo", "demo"].indexOf(name);
  return i < 0 ? 99 : i;
}
