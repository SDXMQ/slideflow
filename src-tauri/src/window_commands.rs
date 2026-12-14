//! 다중 편집 창 관리: 새 창 열기, 모두 정렬(타일), 계단식 배열.

use std::sync::atomic::{AtomicU64, Ordering};

use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Position, Size, WebviewUrl, WebviewWindowBuilder};

type IpcResult<T> = Result<T, String>;

static NEXT_WIN: AtomicU64 = AtomicU64::new(1);

/// 현재 문서를 공유하는 새 편집 창(`edit-*`)을 연다.
#[tauri::command]
pub fn open_new_window(app: AppHandle) -> IpcResult<String> {
    let mut label = format!("edit-{}", NEXT_WIN.fetch_add(1, Ordering::Relaxed));
    while app.get_webview_window(&label).is_some() {
        label = format!("edit-{}", NEXT_WIN.fetch_add(1, Ordering::Relaxed));
    }
    let title = app
        .get_webview_window("main")
        .and_then(|w| w.title().ok())
        .unwrap_or_else(|| "SlideFlow".into());
    let (w, h) = app
        .get_webview_window("main")
        .and_then(|win| win.inner_size().ok().zip(win.scale_factor().ok()))
        .map(|(sz, sf)| {
            (
                (sz.width as f64 / sf).clamp(800.0, 1600.0),
                (sz.height as f64 / sf).clamp(560.0, 1000.0),
            )
        })
        .unwrap_or((1200.0, 780.0));

    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html#secondary".into()))
        .title(format!("{title} (새 창)"))
        .inner_size(w, h)
        .build()
        .map_err(|e| format!("새 창을 열 수 없음: {e}"))?;
    Ok(label)
}

/// 열려 있는 편집 창(`main`, `edit-*`)을 나란히(`tile`) 또는 계단식(`cascade`)으로 배치한다.
#[tauri::command]
pub fn arrange_windows(app: AppHandle, mode: String) -> IpcResult<usize> {
    let mut wins: Vec<_> = app
        .webview_windows()
        .into_iter()
        .filter(|(k, _)| k == "main" || k.starts_with("edit-"))
        .collect();
    wins.sort_by(|a, b| a.0.cmp(&b.0));
    if wins.is_empty() {
        return Ok(0);
    }

    let area = wins[0]
        .1
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten())
        .map(|m| *m.work_area());

    let (ax, ay, aw, ah) = match area {
        Some(a) => (a.position.x, a.position.y, a.size.width as i32, a.size.height as i32),
        None => (0, 0, 1920, 1040),
    };

    let n = wins.len();
    if mode == "cascade" {
        let step = 36_i32;
        let w = ((aw as f64) * 0.72).max(640.0).min(aw as f64) as u32;
        let h = ((ah as f64) * 0.78).max(480.0).min(ah as f64) as u32;
        for (i, (_, win)) in wins.iter().enumerate() {
            let offset = (i as i32) * step;
            let _ = win.unmaximize();
            let _ = win.set_size(Size::Physical(PhysicalSize::new(w, h)));
            let _ = win.set_position(Position::Physical(PhysicalPosition::new(ax + offset, ay + offset)));
            let _ = win.set_focus();
        }
        return Ok(n);
    }

    // tile (모두 정렬): 격자 배치
    let cols = if n <= 1 {
        1
    } else if n <= 4 {
        2
    } else {
        (n as f64).sqrt().ceil() as usize
    };
    let rows = n.div_ceil(cols);
    let cell_w = (aw / cols as i32).max(320) as u32;
    let cell_h = (ah / rows as i32).max(240) as u32;
    for (i, (_, win)) in wins.iter().enumerate() {
        let r = (i / cols) as i32;
        let c = (i % cols) as i32;
        let x = ax + c * (cell_w as i32);
        let y = ay + r * (cell_h as i32);
        let _ = win.unmaximize();
        let _ = win.set_size(Size::Physical(PhysicalSize::new(cell_w, cell_h)));
        let _ = win.set_position(Position::Physical(PhysicalPosition::new(x, y)));
    }
    Ok(n)
}
