/**
 * 파일 선택 결과를 가짜 경로로 넘긴다. ui 는 데스크톱처럼 open() 이 돌려준 "경로"로
 * open_document 를 부르므로, 고른 File 을 여기 맡겨 두고 경로 문자열로 찾는다.
 */
const picked = new Map<string, File>();
let seq = 0;

export function keepPicked(file: File): string {
  const path = `web-file:${++seq}/${file.name}`;
  picked.set(path, file);
  return path;
}

export function takePicked(path: string): File | undefined {
  const f = picked.get(path);
  picked.delete(path);
  return f;
}

/** <input type=file> 로 파일 하나 고르기. 취소하면 null */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    let done = false;
    const finish = (f: File | null) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(f);
    };
    input.addEventListener("change", () => finish(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}
