//! macOS notch mode: the window hangs from the top of the screen like the
//! notch itself. Collapsed, it shows the price and 24 h change on either side
//! of the notch; when the cursor rests there, it drops down to the full app.
//!
//! Screens without a notch (external displays, older Macs) get a drawn one,
//! sized to the menu bar.
//!
//! The window always has its expanded size. While collapsed it ignores the
//! mouse, so clicks pass straight through to the menu bar under it; a timer
//! watches the cursor instead of relying on hover events in the web view.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplication, NSEvent, NSScreen, NSWindow, NSWindowCollectionBehavior};
use objc2_foundation::{NSPoint, NSRect, NSSize};
use serde::Serialize;
use tauri::{ActivationPolicy, App, AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Expanded size, in points: the 800×480 app at about 0.8 scale, below the
/// notch, with a 26 pt lane for the dinosaur between the notch and the app.
/// The panel height is the notch height plus BODY_H.
pub const PANEL_W: f64 = 680.0;
const BODY_H: f64 = 436.0;
const PANEL_H: f64 = 32.0 + BODY_H;
/// Width of each side wing (price on the left, change on the right).
const WING: f64 = 92.0;
/// Width of the drawn notch on screens without one.
const FAKE_W: f64 = 150.0;
/// Menu bar height to assume when it is hidden.
const FAKE_H_MIN: f64 = 24.0;
/// Above the menu bar (NSMainMenuWindowLevel = 24), like other notch apps.
const LEVEL: isize = 27;

const TICK: Duration = Duration::from_millis(60);
/// The cursor must rest on the notch this long before it opens, so passing
/// over it on the way to a menu does not.
const DWELL: Duration = Duration::from_millis(150);
/// Grace period after the cursor leaves before it closes.
const GRACE: Duration = Duration::from_millis(400);

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Geom {
    /// true: a real notch; false: drawn on a screen without one
    pub real: bool,
    pub notch_w: f64,
    pub notch_h: f64,
    pub wing: f64,
    pub panel_w: f64,
    pub panel_h: f64,
    /// notch centre and screen top, in global screen coordinates
    #[serde(skip)]
    cx: f64,
    #[serde(skip)]
    top: f64,
}

#[derive(Default)]
pub struct State {
    pub geom: Option<Geom>,
    pub expanded: bool,
    pub pinned: bool,
    enter_since: Option<Instant>,
    left_since: Option<Instant>,
}

pub type Shared = Mutex<State>;

#[derive(Clone, Serialize)]
pub struct Snapshot {
    pub geom: Option<Geom>,
    pub expanded: bool,
}

pub fn snapshot(st: &State) -> Snapshot {
    Snapshot { geom: st.geom, expanded: st.expanded }
}

/// Pick the screen with a notch, else the one with the menu bar.
fn geometry(mtm: MainThreadMarker) -> Option<Geom> {
    let screens = NSScreen::screens(mtm);
    let notched = screens.iter().find(|s| s.safeAreaInsets().top > 0.0);
    let real = notched.is_some();
    let screen = notched.or_else(|| screens.firstObject())?;
    let frame = screen.frame();
    let top = frame.origin.y + frame.size.height;

    if real {
        let left = screen.auxiliaryTopLeftArea();
        let right = screen.auxiliaryTopRightArea();
        let notch_w = (frame.size.width - left.size.width - right.size.width).max(120.0);
        let notch_h = screen.safeAreaInsets().top;
        let cx = left.origin.x + left.size.width + notch_w / 2.0;
        Some(Geom { real, notch_w, notch_h, wing: WING, panel_w: PANEL_W, panel_h: notch_h + BODY_H, cx, top })
    } else {
        let visible = screen.visibleFrame();
        let menu_h = top - (visible.origin.y + visible.size.height);
        let notch_h = if menu_h >= FAKE_H_MIN { menu_h } else { FAKE_H_MIN };
        let cx = frame.origin.x + frame.size.width / 2.0;
        Some(Geom { real, notch_w: FAKE_W, notch_h, wing: WING, panel_w: PANEL_W, panel_h: notch_h + BODY_H, cx, top })
    }
}

fn ns_window(win: &WebviewWindow) -> Option<&NSWindow> {
    let ptr = win.ns_window().ok()?;
    // SAFETY: Tauri hands out the live NSWindow of this window; we only use it
    // on the main thread while the window exists.
    unsafe { ptr.cast::<NSWindow>().as_ref() }
}

/// Hang the window from the top edge, centred on the notch.
fn place(win: &WebviewWindow, g: &Geom) {
    let Some(ns) = ns_window(win) else { return };
    ns.setLevel(LEVEL);
    ns.setHasShadow(false);
    ns.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    let rect = NSRect::new(
        NSPoint::new(g.cx - g.panel_w / 2.0, g.top - g.panel_h),
        NSSize::new(g.panel_w, g.panel_h),
    );
    // setFrame (not Tauri's set_position): the menu bar area is off limits to
    // the usual window constraints.
    ns.setFrame_display(rect, true);
    ns.orderFrontRegardless();
}

fn inside(p: NSPoint, x0: f64, x1: f64, y0: f64, y1: f64) -> bool {
    p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 + 1.0
}

fn set_expanded(app: &AppHandle, win: &WebviewWindow, st: &mut State, on: bool, mtm: MainThreadMarker) {
    if st.expanded == on {
        return;
    }
    st.expanded = on;
    st.enter_since = None;
    st.left_since = None;
    let _ = win.set_ignore_cursor_events(!on);
    if !on {
        // give the keyboard back to whatever app was in front
        NSApplication::sharedApplication(mtm).deactivate();
    }
    let _ = app.emit("notch", snapshot(st));
}

fn tick(app: &AppHandle) {
    let Some(mtm) = MainThreadMarker::new() else { return };
    let Some(win) = app.get_webview_window("main") else { return };
    let shared = app.state::<Shared>();
    let Ok(mut st) = shared.lock() else { return };

    let g = geometry(mtm);
    if g != st.geom {
        st.geom = g;
        if let Some(g) = &g {
            place(&win, g);
        }
        let _ = app.emit("notch", snapshot(&st));
    }
    let Some(g) = st.geom else { return };

    let p = NSEvent::mouseLocation();
    let now = Instant::now();
    if !st.expanded {
        let half = g.notch_w / 2.0 + g.wing;
        if inside(p, g.cx - half, g.cx + half, g.top - g.notch_h, g.top) {
            let since = *st.enter_since.get_or_insert(now);
            if now.duration_since(since) >= DWELL {
                set_expanded(app, &win, &mut st, true, mtm);
            }
        } else {
            st.enter_since = None;
        }
    } else if !st.pinned {
        let half = g.panel_w / 2.0;
        if inside(p, g.cx - half, g.cx + half, g.top - g.panel_h, g.top) {
            st.left_since = None;
        } else {
            let since = *st.left_since.get_or_insert(now);
            if now.duration_since(since) >= GRACE {
                set_expanded(app, &win, &mut st, false, mtm);
            }
        }
    }
}

pub fn setup(app: &mut App) -> tauri::Result<()> {
    app.set_activation_policy(ActivationPolicy::Accessory); // no Dock icon
    app.manage::<Shared>(Mutex::new(State::default()));

    let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("BTC Rex")
        .initialization_script("window.__BTC_REX_NOTCH__ = true;")
        .inner_size(PANEL_W, PANEL_H)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible_on_all_workspaces(true)
        .accept_first_mouse(true)
        .focused(false)
        .visible(false)
        .build()?;
    win.set_ignore_cursor_events(true)?;

    if let Some(mtm) = MainThreadMarker::new() {
        let g = geometry(mtm);
        if let Some(g) = &g {
            place(&win, g);
        }
        app.state::<Shared>().lock().unwrap().geom = g;
    }

    let handle = app.handle().clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(TICK);
        let h = handle.clone();
        if handle.run_on_main_thread(move || tick(&h)).is_err() {
            break; // app is shutting down
        }
    });
    Ok(())
}
