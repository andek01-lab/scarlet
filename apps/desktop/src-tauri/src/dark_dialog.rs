//! Windows owner-modal confirmation. No renderer event can return a positive result.
use std::ptr::{null, null_mut};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, WPARAM, RECT},
    Graphics::{Dwm::DwmSetWindowAttribute, Gdi::*},
    UI::{Controls::{DRAWITEMSTRUCT, ODS_FOCUS, ODS_SELECTED}, HiDpi::GetDpiForWindow,
        WindowsAndMessaging::*, Input::KeyboardAndMouse::SetFocus},
};

const PAPER: u32 = 0x181818;
const TEXT: u32 = 0xf1f1f1;
const ACCEPT: i32 = 101;
fn wide(value: &str) -> Vec<u16> { value.encode_utf16().chain([0]).collect() }

struct Content {
    title: Vec<u16>, body: Vec<u16>, yes: Vec<u16>, cancel: Vec<u16>, font: HFONT,
}

// A template without a menu, custom class, title or controls. Win32 reads the three
// zero WORDs immediately following DLGTEMPLATE. Controls are created in WM_INITDIALOG.
#[repr(C, align(4))]
struct Template { dialog: DLGTEMPLATE, tail: [u16; 3] }

pub fn ask(owner: isize, title: String, body: String, yes: String, cancel: String) -> bool {
    let owner = owner as HWND;
    let template = Template {
        dialog: DLGTEMPLATE {
            style: WS_POPUP | WS_CAPTION | WS_SYSMENU | (DS_MODALFRAME | DS_CENTER) as u32,
            dwExtendedStyle: 0, cdit: 0, x: 0, y: 0, cx: 300, cy: 154,
        },
        tail: [0; 3],
    };
    let mut content = Content {
        title: wide(&title), body: wide(&body.replace('\n', "\r\n")),
        yes: wide(&yes), cancel: wide(&cancel), font: null_mut(),
    };
    // DialogBox is synchronous. The init pointer is valid until the modal loop exits.
    unsafe {
        if owner.is_null() || IsWindow(owner) == 0 { return false; }
        let result = DialogBoxIndirectParamW(null_mut(), &template.dialog, owner,
            Some(handle), &mut content as *mut Content as LPARAM);
        if !content.font.is_null() { DeleteObject(content.font); }
        result == ACCEPT as isize
    }
}

unsafe extern "system" fn handle(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> isize {
    match msg {
        WM_INITDIALOG => {
            let ui = &mut *(lp as *mut Content);
            let dark = 1i32;
            DwmSetWindowAttribute(hwnd, 20, (&dark as *const i32).cast(), 4);
            SetWindowTextW(hwnd, ui.title.as_ptr());
            let dpi = GetDpiForWindow(hwnd).max(96) as i32;
            let px = |n: i32| (n * dpi + 48) / 96;
            let mut r = RECT::default();
            GetClientRect(hwnd, &mut r);
            let gap = px(16);
            let h = px(34);
            let y = r.bottom - gap - h;
            let w = (r.right - 3 * gap) / 2;
            ui.font = CreateFontW(-px(15), 0, 0, 0, 400, 0, 0, 0, DEFAULT_CHARSET as u32,
                0, 0, CLEARTYPE_QUALITY as u32, 0, wide("Segoe UI").as_ptr());
            let control = |class: &str, label: &[u16], style: u32, x, top, width, height, id: i32| {
                let child = CreateWindowExW(0, wide(class).as_ptr(), label.as_ptr(),
                    WS_CHILD | WS_VISIBLE | WS_TABSTOP | style, x, top, width, height, hwnd,
                    id as usize as HMENU, null_mut(), null());
                if !child.is_null() { SendMessageW(child, WM_SETFONT, ui.font as usize, 1); }
                child
            };
            let body = control("EDIT", &ui.body, (ES_MULTILINE | ES_READONLY | ES_AUTOVSCROLL) as u32 | WS_VSCROLL,
                gap, gap, r.right - 2*gap, y - 2*gap, 100);
            let cancel = control("BUTTON", &ui.cancel, BS_OWNERDRAW as u32, gap, y, w, h, IDCANCEL);
            let yes = control("BUTTON", &ui.yes, BS_OWNERDRAW as u32, 2*gap+w, y, w, h, ACCEPT);
            if body.is_null() || cancel.is_null() || yes.is_null() || ui.font.is_null()
                || GetWindowTextLengthW(body) as usize + 1 != ui.body.len() {
                EndDialog(hwnd, 0);
            } else {
                SendMessageW(hwnd, DM_SETDEFID, IDCANCEL as usize, 0);
                SetFocus(cancel);
            }
            0
        }
        WM_CTLCOLORDLG | WM_CTLCOLORSTATIC | WM_CTLCOLOREDIT => {
            let dc = wp as HDC;
            SetTextColor(dc, TEXT);
            SetBkColor(dc, PAPER);
            SetDCBrushColor(dc, PAPER);
            GetStockObject(DC_BRUSH) as isize
        }
        WM_DRAWITEM if lp != 0 && (wp == ACCEPT as usize || wp == IDCANCEL as usize) => {
            let item = &*(lp as *const DRAWITEMSTRUCT);
            let dc = item.hDC;
            let mut rect = item.rcItem;
            let primary = wp == ACCEPT as usize;
            let bg = match (primary, item.itemState & ODS_SELECTED != 0) {
                (true, false) => TEXT, (true, true) => 0xcacaca,
                (false, false) => 0x333333, (false, true) => 0x505050,
            };
            let saved = SaveDC(dc);
            SetDCBrushColor(dc, bg);
            FillRect(dc, &rect, GetStockObject(DC_BRUSH));
            SetTextColor(dc, if primary { PAPER } else { TEXT });
            SetBkMode(dc, TRANSPARENT as i32);
            SelectObject(dc, SendMessageW(item.hwndItem, WM_GETFONT, 0, 0) as HGDIOBJ);
            let mut label = [0u16; 128];
            let length = GetWindowTextW(item.hwndItem, label.as_mut_ptr(), 128);
            DrawTextW(dc, label.as_ptr(), length, &mut rect, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
            if item.itemState & ODS_FOCUS != 0 {
                InflateRect(&mut rect, -3, -3);
                DrawFocusRect(dc, &rect);
            }
            RestoreDC(dc, saved);
            1
        }
        WM_COMMAND => {
            let id = (wp & 0xffff) as i32;
            if id == IDCANCEL || id == IDOK { EndDialog(hwnd, 0); return 1; }
            if id == ACCEPT && wp >> 16 == 0 && lp != 0 && lp as HWND == GetDlgItem(hwnd, ACCEPT) {
                EndDialog(hwnd, ACCEPT as isize);
                return 1;
            }
            0
        }
        WM_CLOSE => { EndDialog(hwnd, 0); 1 }
        _ => 0,
    }
}
