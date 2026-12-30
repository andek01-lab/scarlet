use std::sync::atomic::{AtomicBool, Ordering};
use tauri::WebviewWindow;

static ENGLISH: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn ui_language(window: WebviewWindow, english: bool) {
    if window.label() == "main" { ENGLISH.store(english, Ordering::Relaxed); }
}

pub fn english() -> bool { ENGLISH.load(Ordering::Relaxed) }

pub async fn confirm(window: &WebviewWindow, title: &str, body: &str, yes: &str) -> bool {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let cancel = if english() { "Cancel" } else { "Anuluj" };
    #[cfg(windows)]
    {
        let Ok(owner) = window.hwnd() else { return false; };
        let hwnd = owner.0 as isize;
        let (title, body, yes) = (title.to_owned(), body.to_owned(), yes.to_owned());
        if window.run_on_main_thread(move || {
            let _ = tx.send(crate::dark_dialog::ask(hwnd, title, body, yes, cancel.into()));
        }).is_err() { return false; }
    }
    #[cfg(not(windows))]
    {
        use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
        window.dialog().message(body).title(title).kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(yes.into(), cancel.into()))
            .show(move |answer| { let _ = tx.send(answer); });
    }
    rx.await.unwrap_or(false)
}
