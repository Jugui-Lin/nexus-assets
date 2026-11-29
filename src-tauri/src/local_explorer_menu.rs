#[derive(Default, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LocalExplorerMenuResult {
    shown: bool,
    action: Option<String>,
    command_invoked: bool,
}

#[derive(serde::Deserialize)]
pub(crate) struct MenuAnchor {
    x: i32,
    y: i32,
}

#[cfg(windows)]
mod cancellation;
#[cfg(windows)]
mod worker;
#[cfg(windows)]
pub(crate) use worker::{run as run_shell_menu_worker, SHELL_MENU_WORKER_ARG};

#[tauri::command]
pub(crate) async fn show_local_explorer_context_menu(
    window: tauri::Window,
    directory_path: String,
    selected_paths: Vec<String>,
    anchor: Option<MenuAnchor>,
    view: Option<String>,
    sort_by: Option<String>,
    descending: Option<bool>,
    group_by: Option<String>,
    can_rename: Option<bool>,
    track_recycle: Option<bool>,
    request_id: Option<String>,
) -> Result<LocalExplorerMenuResult, String> {
    #[cfg(windows)]
    {
        use std::path::Path;

        if selected_paths.len() > crate::local_explorer::MAX_ENTRIES
            || crate::local_explorer::validate_file_path(Path::new(&directory_path)).is_err()
        {
            return Ok(LocalExplorerMenuResult::default());
        }

        let Some((owner, pointer)) = window.hwnd().ok().and_then(|owner| {
            let mut pointer = windows_menu::MenuPointer::read()?;
            pointer.align_to(owner, anchor);
            Some((owner.0 as usize, pointer))
        }) else {
            return Ok(LocalExplorerMenuResult::default());
        };
        let (reservation, cancel) = match request_id {
            Some(id) => {
                let Ok(id) = uuid::Uuid::parse_str(&id) else {
                    return Ok(LocalExplorerMenuResult::default());
                };
                let Some((reservation, cancel)) = cancellation::reserve(window.label(), id) else {
                    return Ok(LocalExplorerMenuResult::default());
                };
                (Some(reservation), Some(cancel))
            }
            None => (None, None),
        };
        let result = worker::show(
            worker::MenuRequest {
                owner,
                directory_path,
                selected_paths,
                pointer,
                can_rename: can_rename.unwrap_or_default(),
                track_recycle: track_recycle.unwrap_or_default(),
                layout: windows_menu::MenuLayout {
                    view,
                    sort_by,
                    descending,
                    group_by,
                },
            },
            cancel,
        )
        .await;
        drop(reservation);
        result
    }

    #[cfg(not(windows))]
    {
        let _ = (
            window,
            directory_path,
            selected_paths,
            anchor.map(|anchor| (anchor.x, anchor.y)),
            view,
            sort_by,
            descending,
            group_by,
            can_rename,
            track_recycle,
            request_id,
        );
        Ok(LocalExplorerMenuResult::default())
    }
}

#[tauri::command]
pub(crate) fn cancel_local_explorer_context_menu(window: tauri::Window, request_id: String) {
    #[cfg(windows)]
    if let Ok(id) = uuid::Uuid::parse_str(&request_id) {
        cancellation::cancel(window.label(), id);
    }
    #[cfg(not(windows))]
    let _ = (window, request_id);
}

#[cfg(windows)]
mod windows_menu {
    use super::{LocalExplorerMenuResult, MenuAnchor};
    use std::{
        os::windows::ffi::OsStrExt,
        path::Path,
        ptr::{null_mut, NonNull},
    };
    use windows::{
        core::{w, Interface, PCSTR, PCWSTR, PSTR},
        Win32::{
            Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM},
            Graphics::Gdi::{
                ClientToScreen, GetMonitorInfoW, MonitorFromPoint, MONITORINFO,
                MONITOR_DEFAULTTONEAREST,
            },
            System::{
                Com::{CoTaskMemFree, IBindCtx},
                DataExchange::GetClipboardSequenceNumber,
                Ole::OleFlushClipboard,
            },
            UI::{
                Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL, VK_SHIFT},
                Shell::{
                    Common::ITEMIDLIST, DefSubclassProc, IContextMenu, IContextMenu2,
                    IContextMenu3, ILClone, ILFindLastID, ILIsEqual, ILRemoveLastID, IShellFolder,
                    RemoveWindowSubclass, SHBindToParent, SHGetDesktopFolder, SHParseDisplayName,
                    SetWindowSubclass, CMF_CANRENAME, CMF_EXTENDEDVERBS, CMF_ITEMMENU, CMF_NORMAL,
                    CMIC_MASK_CONTROL_DOWN, CMIC_MASK_PTINVOKE, CMIC_MASK_SHIFT_DOWN,
                    CMINVOKECOMMANDINFO, CMINVOKECOMMANDINFOEX, GCS_VERBW, SEE_MASK_NOASYNC,
                    SEE_MASK_UNICODE,
                },
                WindowsAndMessaging::{
                    AppendMenuW, CreatePopupMenu, DestroyMenu, GetCursorPos, GetMenuItemCount,
                    InsertMenuW, PostMessageW, SetMenuInfo, TrackPopupMenuEx, HMENU, MENUINFO,
                    MF_BYPOSITION, MF_CHECKED, MF_POPUP, MF_SEPARATOR, MF_STRING,
                    MIM_APPLYTOSUBMENUS, MIM_MAXHEIGHT, SW_SHOWNORMAL, TPM_RETURNCMD,
                    TPM_RIGHTBUTTON, TPM_WORKAREA, WM_DRAWITEM, WM_INITMENUPOPUP, WM_MEASUREITEM,
                    WM_MENUCHAR, WM_NULL,
                },
            },
        },
    };

    const FIRST_COMMAND: i32 = 1;
    const LAST_COMMAND: i32 = 0x7fff;

    pub(super) struct ShellId(NonNull<ITEMIDLIST>);

    impl ShellId {
        fn from_path(path: &str) -> Option<Self> {
            let path = Path::new(path);
            crate::local_explorer::validate_file_path(path).ok()?;
            let mut name: Vec<_> = path.as_os_str().encode_wide().collect();
            if name.contains(&0) {
                return None;
            }
            name.push(0);
            let mut id = null_mut();
            unsafe {
                SHParseDisplayName(PCWSTR(name.as_ptr()), None::<&IBindCtx>, &mut id, 0, None)
            }
            .ok()?;
            NonNull::new(id).map(Self)
        }

        fn parent(&self) -> Option<Self> {
            let parent = Self(NonNull::new(unsafe { ILClone(self.0.as_ptr()) })?);
            unsafe { ILRemoveLastID(Some(parent.0.as_ptr())) }
                .as_bool()
                .then_some(parent)
        }
    }

    impl Drop for ShellId {
        fn drop(&mut self) {
            unsafe { CoTaskMemFree(Some(self.0.as_ptr().cast())) };
        }
    }

    pub(super) enum MenuTarget {
        Background(ShellId),
        Selection { ids: Vec<ShellId>, can_rename: bool, track_recycle: bool },
    }

    impl MenuTarget {
        pub(super) fn prepare(
            directory: &str,
            selection: &[String],
            allow_rename: bool,
            track_recycle: bool,
        ) -> Option<Self> {
            if selection.is_empty() {
                ShellId::from_path(directory).map(Self::Background)
            } else {
                let can_rename = allow_rename
                    && selection.len() == 1
                    && Path::new(&selection[0]).file_name().is_some();
                selection
                    .iter()
                    .map(|path| ShellId::from_path(path))
                    .collect::<Option<Vec<_>>>()
                    .map(|ids| Self::Selection { ids, can_rename, track_recycle })
            }
        }
    }

    #[derive(serde::Deserialize, serde::Serialize)]
    pub(super) struct MenuPointer {
        x: i32,
        y: i32,
        shift: bool,
        control: bool,
    }

    impl MenuPointer {
        pub(super) fn position(&self) -> (i32, i32) {
            (self.x, self.y)
        }

        pub(super) fn extended(&self) -> bool {
            self.shift
        }

        pub(super) fn read() -> Option<Self> {
            let mut at = POINT::default();
            unsafe { GetCursorPos(&mut at) }.ok()?;
            Some(Self {
                x: at.x,
                y: at.y,
                shift: unsafe { GetAsyncKeyState(i32::from(VK_SHIFT.0)) } < 0,
                control: unsafe { GetAsyncKeyState(i32::from(VK_CONTROL.0)) } < 0,
            })
        }

        pub(super) fn align_to(&mut self, window: HWND, anchor: Option<MenuAnchor>) {
            if let Some(MenuAnchor { x, y }) = anchor {
                let mut at = POINT { x, y };
                if unsafe { ClientToScreen(window, &mut at) }.as_bool() {
                    self.x = at.x;
                    self.y = at.y;
                }
            }
        }
    }

    struct Popup(HMENU);

    impl Popup {
        fn new() -> windows::core::Result<Self> {
            unsafe { CreatePopupMenu() }.map(Self)
        }

        fn choice(
            &self,
            action: MenuAction,
            label: PCWSTR,
            checked: bool,
        ) -> windows::core::Result<()> {
            let flags = if checked {
                MF_STRING | MF_CHECKED
            } else {
                MF_STRING
            };
            unsafe { AppendMenuW(self.0, flags, action as usize, label) }
        }

        fn separator(&self) -> windows::core::Result<()> {
            unsafe { AppendMenuW(self.0, MF_SEPARATOR, 0, PCWSTR::null()) }
        }

        fn fit_work_area(&self, pointer: &MenuPointer) {
            let point = POINT {
                x: pointer.x,
                y: pointer.y,
            };
            let monitor = unsafe { MonitorFromPoint(point, MONITOR_DEFAULTTONEAREST) };
            let mut info = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
                let height = info.rcWork.bottom.saturating_sub(info.rcWork.top);
                if height > 0 {
                    // Windows otherwise sizes scrolling menus to the full screen, including the taskbar.
                    let menu = MENUINFO {
                        cbSize: size_of::<MENUINFO>() as u32,
                        fMask: MIM_MAXHEIGHT | MIM_APPLYTOSUBMENUS,
                        cyMax: height as u32,
                        ..Default::default()
                    };
                    let _ = unsafe { SetMenuInfo(self.0, &menu) };
                }
            }
        }

        fn submenu(
            &self,
            position: u32,
            label: PCWSTR,
            choices: &[(MenuAction, PCWSTR, bool)],
        ) -> windows::core::Result<()> {
            let submenu = Popup::new()?;
            for &(action, label, checked) in choices {
                if matches!(action, MenuAction::SortAscending) {
                    submenu.separator()?;
                }
                submenu.choice(action, label, checked)?;
            }
            unsafe {
                InsertMenuW(
                    self.0,
                    position,
                    MF_BYPOSITION | MF_POPUP,
                    submenu.0 .0 as usize,
                    label,
                )
            }?;
            // The parent menu now owns and releases the submenu.
            std::mem::forget(submenu);
            Ok(())
        }
    }

    impl Drop for Popup {
        fn drop(&mut self) {
            let _ = unsafe { DestroyMenu(self.0) };
        }
    }

    #[derive(Clone, Copy)]
    #[repr(usize)]
    enum MenuAction {
        ViewDetails = 0x8001,
        ViewGrid,
        SortName,
        SortDate,
        SortType,
        SortSize,
        SortAscending,
        SortDescending,
        GroupNone,
        GroupDate,
        Refresh,
        NexusActions,
    }

    impl MenuAction {
        fn name(command: i32) -> Option<&'static str> {
            const NAMES: &[&str] = &[
                "view-details",
                "view-grid",
                "sort-name",
                "sort-date",
                "sort-type",
                "sort-size",
                "sort-asc",
                "sort-desc",
                "group-none",
                "group-date",
                "refresh",
                "nexus-actions",
            ];
            let index = command.checked_sub(Self::ViewDetails as i32)?;
            NAMES.get(usize::try_from(index).ok()?).copied()
        }
    }

    #[derive(serde::Deserialize, serde::Serialize)]
    pub(super) struct MenuLayout {
        pub(super) view: Option<String>,
        pub(super) sort_by: Option<String>,
        pub(super) descending: Option<bool>,
        pub(super) group_by: Option<String>,
    }

    impl MenuLayout {
        fn populate(&self, popup: &Popup) -> windows::core::Result<()> {
            use MenuAction::*;

            let grid = self.view.as_deref() == Some("grid");
            popup.submenu(
                0,
                w!("查看"),
                &[
                    (ViewGrid, w!("图标"), grid),
                    (ViewDetails, w!("详细信息"), !grid),
                ],
            )?;
            let sort = self.sort_by.as_deref().unwrap_or("name");
            let descending = self.descending.unwrap_or_default();
            popup.submenu(
                1,
                w!("排序方式"),
                &[
                    (SortName, w!("名称"), sort == "name"),
                    (SortDate, w!("修改日期"), sort == "date"),
                    (SortType, w!("类型"), sort == "type"),
                    (SortSize, w!("大小"), sort == "size"),
                    (SortAscending, w!("升序"), !descending),
                    (SortDescending, w!("降序"), descending),
                ],
            )?;
            let group_date = self.group_by.as_deref() == Some("date");
            popup.submenu(
                2,
                w!("分组依据"),
                &[
                    (GroupNone, w!("无"), !group_date),
                    (GroupDate, w!("修改日期"), group_date),
                ],
            )?;
            unsafe {
                InsertMenuW(
                    popup.0,
                    3,
                    MF_BYPOSITION | MF_STRING,
                    Refresh as usize,
                    w!("刷新"),
                )?;
                InsertMenuW(popup.0, 4, MF_BYPOSITION | MF_SEPARATOR, 0, PCWSTR::null())
            }
        }
    }

    enum MenuMessages {
        WithResult(IContextMenu3),
        WithoutResult(IContextMenu2),
    }

    // The subclass holds a pointer to `MenuMessages` only while TrackPopupMenu runs.
    struct MenuSubclass<'a> {
        window: HWND,
        messages: &'a MenuMessages,
    }

    impl<'a> MenuSubclass<'a> {
        fn install(window: HWND, messages: &'a MenuMessages) -> Option<Self> {
            let address = messages as *const MenuMessages as usize;
            unsafe { SetWindowSubclass(window, Some(menu_message), address, address) }
                .as_bool()
                .then_some(Self { window, messages })
        }
    }

    impl Drop for MenuSubclass<'_> {
        fn drop(&mut self) {
            unsafe {
                let _ = RemoveWindowSubclass(
                    self.window,
                    Some(menu_message),
                    self.messages as *const MenuMessages as usize,
                );
            }
        }
    }

    unsafe extern "system" fn menu_message(
        window: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _subclass: usize,
        data: usize,
    ) -> LRESULT {
        let is_menu_message = match message {
            WM_DRAWITEM | WM_MEASUREITEM => wparam.0 == 0,
            WM_INITMENUPOPUP | WM_MENUCHAR => true,
            _ => false,
        };
        if is_menu_message {
            let messages = &*(data as *const MenuMessages);
            match messages {
                MenuMessages::WithResult(menu) => {
                    let mut result = LRESULT(0);
                    if menu
                        .HandleMenuMsg2(message, wparam, lparam, Some(&mut result))
                        .is_ok()
                    {
                        return result;
                    }
                }
                MenuMessages::WithoutResult(menu) if message != WM_MENUCHAR => {
                    if menu.HandleMenuMsg(message, wparam, lparam).is_ok() {
                        return LRESULT((message != WM_INITMENUPOPUP) as isize);
                    }
                }
                MenuMessages::WithoutResult(_) => {}
            }
        }
        DefSubclassProc(window, message, wparam, lparam)
    }

    fn folder_menu(window: HWND, directory: &ShellId) -> Option<IContextMenu> {
        unsafe {
            let desktop = SHGetDesktopFolder().ok()?;
            let folder: IShellFolder = desktop
                .BindToObject(directory.0.as_ptr(), None::<&IBindCtx>)
                .ok()?;
            folder.CreateViewObject(window).ok()
        }
    }

    fn selection_menu(window: HWND, ids: &[ShellId]) -> Option<IContextMenu> {
        let first = ids.first()?;
        let mut children = Vec::with_capacity(ids.len());
        unsafe {
            let mut first_child = null_mut();
            let parent: IShellFolder =
                SHBindToParent(first.0.as_ptr(), Some(&mut first_child)).ok()?;
            children.push(first_child as *const ITEMIDLIST);
            if ids.len() > 1 {
                let parent_id = first.parent()?;
                for id in &ids[1..] {
                    let other_parent = id.parent()?;
                    if !ILIsEqual(parent_id.0.as_ptr(), other_parent.0.as_ptr()).as_bool() {
                        return None;
                    }
                    children.push(ILFindLastID(id.0.as_ptr()) as *const ITEMIDLIST);
                }
            }
            parent.GetUIObjectOf(window, &children, None).ok()
        }
    }

    fn canonical_verb(context: &IContextMenu, index: usize) -> Option<String> {
        let mut text = [0u16; 128];
        unsafe {
            context.GetCommandString(
                index,
                GCS_VERBW,
                None,
                PSTR(text.as_mut_ptr().cast()),
                text.len() as u32,
            )
        }
        .ok()?;
        let end = text.iter().position(|&unit| unit == 0)?;
        String::from_utf16(&text[..end]).ok()
    }

    fn selection_action(verb: &str, count: usize) -> Option<&'static str> {
        match (verb.to_ascii_lowercase().as_str(), count) {
            ("open", 1) => Some("open"),
            ("properties", 1) => Some("properties"),
            ("openas" | "openwith", 1) => Some("open-with"),
            ("rename", 1) => Some("rename"),
            ("paste", 1) => Some("paste"),
            ("cut", 1..) => Some("cut"),
            ("copy", 1..) => Some("copy"),
            _ => None,
        }
    }

    pub(super) enum MenuStage {
        Show,
        Invoke,
    }

    pub(super) fn show(
        window: HWND,
        directory_path: &str,
        pointer: MenuPointer,
        target: MenuTarget,
        layout: MenuLayout,
        can_recycle: impl FnOnce() -> bool,
        mut notify: impl FnMut(MenuStage) -> Result<bool, String>,
    ) -> Result<LocalExplorerMenuResult, String> {
        let (context, mut flags) = match &target {
            MenuTarget::Background(directory) => (folder_menu(window, directory), CMF_NORMAL),
            MenuTarget::Selection { ids, can_rename, .. } => (
                selection_menu(window, ids),
                CMF_ITEMMENU | if *can_rename { CMF_CANRENAME } else { 0 },
            ),
        };
        let Some(context) = context else {
            return Ok(LocalExplorerMenuResult::default());
        };
        let Ok(popup) = Popup::new() else {
            return Ok(LocalExplorerMenuResult::default());
        };
        if pointer.shift {
            flags |= CMF_EXTENDEDVERBS;
        }
        let result = unsafe {
            context.QueryContextMenu(popup.0, 0, FIRST_COMMAND as u32, LAST_COMMAND as u32, flags)
        };
        if result.is_err() || unsafe { GetMenuItemCount(Some(popup.0)) } <= 0 {
            return Ok(LocalExplorerMenuResult::default());
        }
        if matches!(target, MenuTarget::Background(_)) {
            layout.populate(&popup).map_err(|error| error.to_string())?;
        }
        popup
            .separator()
            .and_then(|_| popup.choice(MenuAction::NexusActions, w!("Nexus 操作…"), false))
            .map_err(|error| error.to_string())?;

        popup.fit_work_area(&pointer);
        let messages = context
            .cast::<IContextMenu3>()
            .map(MenuMessages::WithResult)
            .or_else(|_| {
                context
                    .cast::<IContextMenu2>()
                    .map(MenuMessages::WithoutResult)
            })
            .ok();
        let subclass = messages
            .as_ref()
            .and_then(|messages| MenuSubclass::install(window, messages));
        if messages.is_some() && subclass.is_none() {
            return Ok(LocalExplorerMenuResult::default());
        }
        if !notify(MenuStage::Show)? {
            return Ok(LocalExplorerMenuResult::default());
        }
        let command = unsafe {
            TrackPopupMenuEx(
                popup.0,
                (TPM_RETURNCMD | TPM_RIGHTBUTTON | TPM_WORKAREA).0,
                pointer.x,
                pointer.y,
                window,
                None,
            )
        }
        .0;
        let _ = unsafe { PostMessageW(Some(window), WM_NULL, WPARAM(0), LPARAM(0)) };
        drop(subclass);
        let command_invoked = (FIRST_COMMAND..=LAST_COMMAND).contains(&command);
        if command_invoked {
            let verb = (command - FIRST_COMMAND) as usize;
            let canonical = canonical_verb(&context, verb);
            if let (MenuTarget::Selection { ids, track_recycle, .. }, Some(verb)) = (&target, canonical.as_deref())
            {
                let ordinary_delete = *track_recycle
                    && !pointer.shift
                    && verb.eq_ignore_ascii_case("delete")
                    && unsafe { GetAsyncKeyState(i32::from(VK_SHIFT.0)) } >= 0
                    && can_recycle();
                if let Some(action) = if ordinary_delete { Some("trash") } else { selection_action(verb, ids.len()) } {
                    return Ok(LocalExplorerMenuResult {
                        shown: true,
                        action: Some(action.into()),
                        command_invoked: false,
                    });
                }
            }
            notify(MenuStage::Invoke)?;
            let directory: Vec<_> = Path::new(directory_path)
                .as_os_str()
                .encode_wide()
                .chain([0])
                .collect();
            let mut mask = SEE_MASK_UNICODE | CMIC_MASK_PTINVOKE | SEE_MASK_NOASYNC;
            if pointer.shift {
                mask |= CMIC_MASK_SHIFT_DOWN;
            }
            if pointer.control {
                mask |= CMIC_MASK_CONTROL_DOWN;
            }
            let invoke = CMINVOKECOMMANDINFOEX {
                cbSize: size_of::<CMINVOKECOMMANDINFOEX>() as u32,
                fMask: mask,
                hwnd: window,
                lpVerb: PCSTR(verb as *const u8),
                nShow: SW_SHOWNORMAL.0,
                lpVerbW: PCWSTR(verb as *const u16),
                lpDirectoryW: PCWSTR(directory.as_ptr()),
                ptInvoke: POINT {
                    x: pointer.x,
                    y: pointer.y,
                },
                ..Default::default()
            };
            let clipboard_before = unsafe { GetClipboardSequenceNumber() };
            unsafe {
                context.InvokeCommand(
                    (&invoke as *const CMINVOKECOMMANDINFOEX).cast::<CMINVOKECOMMANDINFO>(),
                )
            }
            .map_err(|error| format!("Windows 无法执行该菜单命令：{error}"))?;
            if unsafe { GetClipboardSequenceNumber() } != clipboard_before
                || canonical.as_deref().is_some_and(|command| {
                    command.eq_ignore_ascii_case("copy") || command.eq_ignore_ascii_case("cut")
                })
            {
                // Persist delayed OLE data before releasing its short-lived owner.
                let _ = unsafe { OleFlushClipboard() };
            }
        }
        Ok(LocalExplorerMenuResult {
            shown: true,
            action: MenuAction::name(command).map(str::to_owned),
            command_invoked,
        })
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn standard_selection_commands_return_to_nexus() {
            for (verb, action) in [
                ("OPEN", "open"),
                ("properties", "properties"),
                ("openas", "open-with"),
                ("rename", "rename"),
                ("paste", "paste"),
                ("cut", "cut"),
                ("copy", "copy"),
            ] {
                assert_eq!(selection_action(verb, 1), Some(action));
            }
            assert_eq!(selection_action("copy", 2), Some("copy"));
            assert_eq!(selection_action("cut", 2), Some("cut"));
            assert_eq!(selection_action("open", 2), None);
            assert_eq!(selection_action("delete", 1), None);
            assert_eq!(selection_action("copyaspath", 1), None);
            assert_eq!(
                MenuAction::name(MenuAction::NexusActions as i32),
                Some("nexus-actions")
            );
        }
    }
}
