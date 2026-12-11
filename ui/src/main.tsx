import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { AudienceShow } from "./slideshow/AudienceShow.tsx";
import "./styles.css";

// 두 번째 모니터 쇼 창은 같은 번들을 #audience 로 연다 (편집기 없이 쇼만)
const audience = window.location.hash === "#audience";

createRoot(document.getElementById("root")!).render(<StrictMode>{audience ? <AudienceShow /> : <App />}</StrictMode>);
