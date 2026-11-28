// Yggdrasil for Windows and Mac: the live Yggdrasil site in its own window, so improvements arrive without
// reinstalling (like the Google TV app). Links that leave Yggdrasil (Bifrost, trailers) open outside it: in the
// default browser, or in the service's own app where the computer hands that link to one.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{WebviewUrl, WebviewWindowBuilder};
use tauri::window::Color;
use tauri_plugin_opener::OpenerExt;

const SITE: &str = "https://yggdrasil-gray.vercel.app/";
const HOST: &str = "yggdrasil-gray.vercel.app";

/// Runs in the page before it loads: links to other sites (Bifrost opens in a new tab on computers) are sent to
/// the marker address /__outside?u=…, which the window turns into "open outside" below. Only those leave the
/// window, so frames inside the page (a trailer) load normally.
const OUTSIDE_LINKS: &str = r#"
(() => {
  window.__YGG_DESKTOP = true;
  const outside = (u) => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) && x.host !== location.host; } catch { return false; } };
  const send = (u) => location.assign('/__outside?u=' + encodeURIComponent(new URL(u, location.href).href));
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a && outside(a.href)) { e.preventDefault(); send(a.href); }
  }, true);
  const open = window.open.bind(window);
  window.open = (u, t, f) => (u && outside(u) ? (send(u), null) : open(u, t, f));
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
                    if url.host_str() == Some(HOST) && url.path() == "/__outside" {
                        if let Some((_, target)) = url.query_pairs().find(|(k, _)| k == "u") {
                            if target.starts_with("https://") || target.starts_with("http://") {
                                let _ = handle.opener().open_url(target.as_ref(), None::<&str>);
                            }
                        }
                        return false;
                    }
                    true
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Yggdrasil couldn't start");
}
