// 프레젠테이션 모드 / 프론트엔드 모드 미리보기: 편집 화면 모형과 모드 소개 칸을 함께 바꾼다.
(() => {
  const mock = document.querySelector(".mock");
  const modes = document.getElementById("modes");
  const toggle = mock && mock.querySelector(".mode-switch");
  const segButtons = modes ? modes.querySelectorAll(".seg button") : [];

  function setMode(mode) {
    if (mock) mock.dataset.mode = mode;
    if (modes) modes.dataset.mode = mode;
    if (toggle) toggle.setAttribute("aria-pressed", String(mode === "frontend"));
    segButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.set === mode)));
  }

  if (toggle) {
    toggle.addEventListener("click", () => {
      setMode(mock.dataset.mode === "frontend" ? "presentation" : "frontend");
    });
  }
  segButtons.forEach((b) => b.addEventListener("click", () => setMode(b.dataset.set)));
})();
