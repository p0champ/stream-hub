// Yggdrasil for Windows and Mac: the live Yggdrasil site in its own window, so improvements arrive without
// reinstalling (like the Google TV app). Links that leave Yggdrasil (Bifrost, trailers) open outside it: in the
// default browser, or in the service's own app where the computer hands that link to one.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{WebviewUrl, WebviewWindowBuilder};
use tauri::window::Color;
use tauri_plugin_opener::OpenerExt;

const SITE: &str = "https://yggdrasil-gray.vercel.app/";
const HOST: &str = "yggdrasil-gray.vercel.app";

/// Runs in the page before it loads: links to other sites (Bifrost opens in a new tab on computers) become plain
/// navigations, which the window turns into "open outside" below.
const OUTSIDE_LINKS: &str = r#"
(() => {
  window.__YGG_DESKTOP = true;
  const outside = (u) => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) && x.host !== location.host; } catch { return false; } };
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a && outside(a.href)) { e.preventDefault(); location.assign(a.href); }
  }, true);
  const open = window.open.bind(window);
  window.open = (u, t, f) => (u && outside(u) ? (location.assign(new URL(u, location.href).href), null) : open(u, t, f));
})();
"#;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = app.handle().clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(SITE.parse().expect("site URL")))
                .title("Yggdrasil")
                .inner_size(1360.0, 860.0)
                .min_inner_size(760.0, 540.0)
                .center()
                .background_color(Color(7, 11, 20, 255))
                .initialization_script(OUTSIDE_LINKS)
                .on_navigation(move |url| {
                    let inside = url.host_str() == Some(HOST) || !matches!(url.scheme(), "http" | "https");
                    if !inside {
                        let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    inside
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Yggdrasil couldn't start");
}
