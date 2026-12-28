//! A virtual cable that needs nothing installed. It brings the sound of other apps, such as
//! a web browser, through the player's equaliser and volume.
//!
//! Windows can hand over a copy of what one app plays, but the app still plays too. So the
//! app is turned down to almost nothing, and the copy is turned back up by just as much.
//! Windows remembers how loud each app was, so putting that back matters more than anything
//! else here. The amount is always the same, which means an app that was left turned down can
//! be spotted and mended without having to remember what it was.

use serde::{Deserialize, Serialize};

/// What the user has chosen.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Choice {
    pub on: bool,
    /// The apps that play as usual, by the names of their files.
    pub left_out: Vec<String>,
    /// It has been on at some time, so an app may have been left turned down by a power cut.
    pub used: bool,
}

/// An app that's open and has something to play.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct App {
    pub id: String,
    pub name: String,
    /// The user wants it to come through.
    pub on: bool,
    pub playing: bool,
    /// Why it isn't coming through, though it's wanted.
    pub trouble: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Shown {
    pub on: bool,
    pub apps: Vec<App>,
}

/// How far an app is turned down. A power of two loses nothing on the way back.
#[cfg_attr(not(windows), allow(dead_code))]
const TINY: f32 = 1.0 / 16_384.0;

/// Whether these are the volumes of an app that has been turned down.
#[cfg_attr(not(windows), allow(dead_code))]
fn is_down(volumes: &[f32]) -> bool {
    let most = volumes.iter().fold(0.0f32, |a, b| a.max(*b));
    most > 0.0 && most <= TINY * 1.01
}

/// What such an app's volume was before.
#[cfg_attr(not(windows), allow(dead_code))]
fn before(volume: f32) -> f32 {
    let was = volume / TINY;
    if was > 0.98 { 1.0 } else { was }
}

#[cfg(windows)]
pub use here::{watch, Cable};

#[cfg(windows)]
mod here {
    use std::{
        collections::{HashMap, HashSet, VecDeque},
        io::Read,
        path::Path,
        process::{Child, ChildStdin, Command, Stdio},
        sync::{
            atomic::{AtomicBool, AtomicU64, Ordering::Relaxed},
            mpsc::{channel, RecvTimeoutError, Sender},
            Arc, Mutex, OnceLock,
        },
        thread::{self, JoinHandle},
        time::{Duration, Instant},
    };

    use anyhow::{anyhow, Result};
    use groovebox_engine::{cable::PIPES, deck::Controls, SAMPLE_RATE};
    use wasapi::{AudioClient, Direction, SampleType, StreamMode, WaveFormat};
    use windows::{
        core::{w, Interface, PCWSTR, PWSTR},
        Win32::{
            Foundation::{CloseHandle, FILETIME, HANDLE, HWND, LPARAM, LRESULT, WAIT_ABANDONED, WAIT_OBJECT_0, WPARAM},
            Media::Audio::{Endpoints::IAudioMeterInformation, *},
            UI::WindowsAndMessaging::{
                CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW, MSG, WINDOW_EX_STYLE, WM_ENDSESSION, WNDCLASSW, WS_OVERLAPPED,
            },
            Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW},
            System::{
                Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED},
                Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS},
                Threading::{
                    AvSetMmThreadCharacteristicsW, CreateMutexW, GetProcessTimes, OpenProcess, QueryFullProcessImageNameW, ReleaseMutex,
                    WaitForSingleObject, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
                },
            },
        },
    };

    use super::{before, is_down, App, Choice, Shown, TINY};

    /// How often to look for apps that have started or stopped.
    const LOOK: Duration = Duration::from_millis(200);
    /// How often to look for one that was left turned down, while the cable is off.
    const MEND: Duration = Duration::from_secs(3);
    /// An app that's been still for this long goes back to how it was.
    const REST: Duration = Duration::from_secs(30);
    /// How long an app that can't be heard is given before it's left alone.
    const DEAF: Duration = Duration::from_millis(2500);
    /// How long to wait before trying again after something went wrong.
    const AGAIN: Duration = Duration::from_secs(5);

    enum Do {
        Set(Choice),
        Stop(Sender<()>),
    }

    pub struct Cable {
        send: Sender<Do>,
        shown: Arc<Mutex<Shown>>,
    }

    impl Cable {
        /// `changed` is told what to show, and `say` is told what the user should know.
        pub fn start(controls: Arc<Controls>, choice: Choice, changed: impl Fn(&Shown) + Send + 'static, say: impl Fn(String) + Send + 'static) -> Self {
            let (send, asked) = channel();
            before_windows_closes(send.clone());
            let shown = Arc::<Mutex<Shown>>::default();
            let showing = shown.clone();
            thread::spawn(move || {
                unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
                let mut work = Work::new(controls, choice);
                loop {
                    let new = work.look(&say);
                    let mut old = showing.lock().unwrap();
                    if *old != new {
                        *old = new.clone();
                        drop(old);
                        changed(&new);
                    } else {
                        drop(old);
                    }
                    let next = match (work.choice.on, work.choice.used) {
                        (true, _) => asked.recv_timeout(LOOK),
                        (false, true) => asked.recv_timeout(MEND),
                        _ => asked.recv().map_err(|_| RecvTimeoutError::Disconnected),
                    };
                    match next {
                        Ok(Do::Set(choice)) => work.choice = choice,
                        Ok(Do::Stop(done)) => {
                            work.finish();
                            let _ = done.send(());
                            return;
                        }
                        Err(RecvTimeoutError::Timeout) => {}
                        Err(RecvTimeoutError::Disconnected) => return work.finish(),
                    }
                }
            });
            Self { send, shown }
        }

        pub fn set(&self, choice: Choice) {
            let _ = self.send.send(Do::Set(choice));
        }

        /// Puts every app back as it was. Call before the player closes.
        pub fn stop(&self) {
            stop(&self.send);
        }

        pub fn shown(&self) -> Shown {
            self.shown.lock().unwrap().clone()
        }
    }

    fn stop(send: &Sender<Do>) {
        let (done, wait) = channel();
        if send.send(Do::Stop(done)).is_ok() {
            let _ = wait.recv_timeout(Duration::from_secs(2));
        }
    }

    /// Windows ends programs without closing them first when the PC is turned off, but it
    /// tells their windows. This one is never seen.
    fn before_windows_closes(send: Sender<Do>) {
        static SEND: OnceLock<Mutex<Sender<Do>>> = OnceLock::new();
        extern "system" fn hear(window: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
            if message == WM_ENDSESSION && w.0 != 0 {
                if let Some(send) = SEND.get() {
                    stop(&send.lock().unwrap());
                }
            }
            unsafe { DefWindowProcW(window, message, w, l) }
        }
        if SEND.set(Mutex::new(send)).is_err() {
            return;
        }
        thread::spawn(|| unsafe {
            let class = WNDCLASSW { lpfnWndProc: Some(hear), lpszClassName: w!("SparkysGrooveboxCable"), ..Default::default() };
            RegisterClassW(&class);
            let _window = CreateWindowExW(WINDOW_EX_STYLE(0), class.lpszClassName, w!(""), WS_OVERLAPPED, 0, 0, 0, 0, None, None, None, None);
            let mut message = MSG::default();
            while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                DispatchMessageW(&message);
            }
        });
    }

    /// What one app is playing through one device.
    #[derive(Clone)]
    struct Session {
        pid: u32,
        active: bool,
        control: IAudioSessionControl2,
        slider: ISimpleAudioVolume,
        channels: IChannelAudioVolume,
    }

    impl Session {
        fn volumes(&self) -> Vec<f32> {
            unsafe {
                let count = self.channels.GetChannelCount().unwrap_or(0);
                (0..count).map(|i| self.channels.GetChannelVolume(i).unwrap_or(0.0)).collect()
            }
        }

        fn set(&self, volumes: &[f32]) -> Result<()> {
            Ok(unsafe { self.channels.SetAllVolumes(volumes, std::ptr::null())? })
        }

        fn turn_down(&self) -> Result<()> {
            let now = self.volumes();
            if is_down(&now) { Ok(()) } else { self.set(&now.iter().map(|v| v * TINY).collect::<Vec<_>>()) }
        }

        /// Puts it back as it was, if it's been turned down.
        fn put_back(&self) {
            let now = self.volumes();
            if !is_down(&now) {
                return;
            }
            let was: Vec<f32> = now.iter().map(|v| before(*v)).collect();
            for _ in 0..3 {
                if self.set(&was).is_ok() {
                    return;
                }
                thread::sleep(Duration::from_millis(20));
            }
        }

        /// It says it's making a sound, that Windows would let out.
        fn sounds(&self) -> bool {
            unsafe {
                let loud = self.slider.GetMasterVolume().is_ok_and(|v| v > 0.01) && self.slider.GetMute().is_ok_and(|m| !m.as_bool());
                loud && self.control.cast::<IAudioMeterInformation>().and_then(|m| m.GetPeakValue()).is_ok_and(|p| p > 0.0)
            }
        }
    }

    /// Everything that's playing through the device that's in use.
    struct Looked {
        here: Vec<Session>,
        /// Sessions on the PC's other devices.
        elsewhere: Vec<Session>,
    }

    fn look() -> Result<Looked> {
        unsafe {
            let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let id = |device: &IMMDevice| -> Result<String> {
                let text = device.GetId()?;
                let id = text.to_string();
                CoTaskMemFree(Some(text.0 as _));
                Ok(id?)
            };
            let device = all.GetDefaultAudioEndpoint(eRender, eConsole).ok().and_then(|d| id(&d).ok()).unwrap_or_default();
            let (mut here, mut elsewhere) = (Vec::new(), Vec::new());
            let devices = all.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
            for i in 0..devices.GetCount()? {
                let one = devices.Item(i)?;
                let found = if id(&one)? == device { &mut here } else { &mut elsewhere };
                // A device that's just been unplugged isn't worth stopping for.
                let Ok(manager) = one.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
                let Ok(sessions) = manager.GetSessionEnumerator() else { continue };
                for i in 0..sessions.GetCount().unwrap_or(0) {
                    if let Ok(Some(session)) = sessions.GetSession(i).and_then(|s| read(s)) {
                        found.push(session);
                    }
                }
            }
            Ok(Looked { here, elsewhere })
        }
    }

    fn read(session: IAudioSessionControl) -> windows::core::Result<Option<Session>> {
        unsafe {
            let control: IAudioSessionControl2 = session.cast()?;
            let pid = control.GetProcessId()?;
            // Windows' own sounds belong to no app.
            if pid == 0 || control.IsSystemSoundsSession().0 == 0 {
                return Ok(None);
            }
            Ok(Some(Session { pid, active: control.GetState()? == AudioSessionStateActive, slider: control.cast()?, channels: control.cast()?, control }))
        }
    }

    /// Which program started which.
    struct Family(HashMap<u32, u32>);

    impl Family {
        fn now() -> Self {
            let mut parents = HashMap::new();
            unsafe {
                if let Ok(list) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
                    let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
                    let mut more = Process32FirstW(list, &mut entry);
                    while more.is_ok() {
                        parents.insert(entry.th32ProcessID, entry.th32ParentProcessID);
                        more = Process32NextW(list, &mut entry);
                    }
                    let _ = CloseHandle(list);
                }
            }
            Self(parents)
        }

        /// The programs that led to this one, nearest first.
        fn above(&self, pid: u32) -> Vec<u32> {
            let (mut at, mut found) = (pid, Vec::new());
            while let Some(&parent) = self.0.get(&at).filter(|p| **p != 0 && found.len() < 32) {
                // Windows gives old numbers to new programs, so a real parent has to be older.
                if parent == at || !began(parent).zip(began(at)).is_some_and(|(a, b)| a <= b) {
                    break;
                }
                found.push(parent);
                at = parent;
            }
            found
        }
    }

    fn with_process<T>(pid: u32, ask: impl FnOnce(HANDLE) -> Option<T>) -> Option<T> {
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let answer = ask(process);
            let _ = CloseHandle(process);
            answer
        }
    }

    fn began(pid: u32) -> Option<u64> {
        with_process(pid, |p| unsafe {
            let mut times = [FILETIME::default(); 4];
            let [a, b, c, d] = &mut times;
            GetProcessTimes(p, a, b, c, d).ok()?;
            Some((times[0].dwHighDateTime as u64) << 32 | times[0].dwLowDateTime as u64)
        })
    }

    /// An app's file, and what it calls itself.
    fn who(pid: u32) -> Option<(String, String)> {
        let path = with_process(pid, |p| unsafe {
            let mut text = vec![0u16; 1024];
            let mut length = text.len() as u32;
            QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(text.as_mut_ptr()), &mut length).ok()?;
            Some(String::from_utf16_lossy(&text[..length as usize]))
        })?;
        let file = Path::new(&path);
        let id = file.file_name()?.to_string_lossy().to_lowercase();
        let name = described(&path).unwrap_or_else(|| file.file_stem().unwrap_or_default().to_string_lossy().into_owned());
        Some((id, name))
    }

    /// The name that's kept inside a program's file.
    fn described(path: &str) -> Option<String> {
        let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let path = wide(path);
        unsafe {
            let size = GetFileVersionInfoSizeW(PCWSTR(path.as_ptr()), None);
            if size == 0 {
                return None;
            }
            let mut info = vec![0u8; size as usize];
            GetFileVersionInfoW(PCWSTR(path.as_ptr()), None, size, info.as_mut_ptr() as _).ok()?;
            let ask = |what: &str| {
                let (mut at, mut length, what) = (std::ptr::null_mut(), 0u32, wide(what));
                (VerQueryValueW(info.as_ptr() as _, PCWSTR(what.as_ptr()), &mut at, &mut length).as_bool() && length > 0).then_some((at as *const u16, length as usize))
            };
            let (language, _) = ask(r"\VarFileInfo\Translation").filter(|(_, bytes)| *bytes >= 4)?;
            let (text, length) = ask(&format!(r"\StringFileInfo\{:04x}{:04x}\FileDescription", *language, *language.add(1)))?;
            let name = String::from_utf16_lossy(std::slice::from_raw_parts(text, length));
            Some(name.trim_end_matches('\0').trim().to_string()).filter(|n| !n.is_empty())
        }
    }

    /// How an app's sound is getting on, as told by the thread that's fetching it.
    #[derive(Default)]
    struct Fetching {
        stop: AtomicBool,
        failed: AtomicBool,
        /// When it was last loud enough to hear, in milliseconds since it started.
        loud: AtomicU64,
        /// There has been any sound at all.
        any: AtomicBool,
    }

    struct Route {
        pid: u32,
        pipe: usize,
        /// Kept even after the app closes, as its volume can still be put back.
        sessions: Vec<Session>,
        state: Arc<Fetching>,
        thread: Option<JoinHandle<()>>,
        began: Instant,
        active: Instant,
        /// Since when it has said it's making a sound that never came.
        deaf: Option<Instant>,
    }

    impl Route {
        fn end(mut self) {
            self.state.stop.store(true, Relaxed);
            if let Some(thread) = self.thread.take() {
                let _ = thread.join();
            }
            self.sessions.iter().for_each(Session::put_back);
        }
    }

    /// Only one copy of the player may turn apps up and down.
    struct Turn(HANDLE);

    impl Turn {
        fn take() -> Option<Self> {
            unsafe {
                let mutex = CreateMutexW(None, false, w!("Local\\SparkysGrooveboxCable")).ok()?;
                match WaitForSingleObject(mutex, 0) {
                    WAIT_OBJECT_0 | WAIT_ABANDONED => Some(Self(mutex)),
                    _ => {
                        let _ = CloseHandle(mutex);
                        None
                    }
                }
            }
        }
    }

    impl Drop for Turn {
        fn drop(&mut self) {
            unsafe {
                let _ = ReleaseMutex(self.0);
                let _ = CloseHandle(self.0);
            }
        }
    }

    /// A second copy of this program, which puts the apps back if the player is ended suddenly.
    struct Helper {
        child: Child,
        /// Closing this is how it knows the player has gone.
        line: Option<ChildStdin>,
    }

    impl Helper {
        fn start() -> Result<Self> {
            let mut child = Command::new(std::env::current_exe()?).arg(super::WATCH).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
            let line = child.stdin.take();
            Ok(Self { child, line })
        }

        fn end(mut self) {
            self.line = None;
            let _ = self.child.wait();
        }
    }

    struct Work {
        controls: Arc<Controls>,
        choice: Choice,
        turn: Option<Turn>,
        helper: Option<Helper>,
        routes: Vec<Route>,
        /// Apps that couldn't come through, why, and when that was if it's worth trying again.
        /// Each try is a moment of silence, so an app that won't ever work isn't tried again.
        trouble: HashMap<u32, (String, Option<Instant>)>,
        names: HashMap<u32, Option<(String, String)>>,
        /// The programs that led to each one, and to this one.
        above: HashMap<u32, Vec<u32>>,
        mine: Vec<u32>,
        told: bool,
        retry: Option<Instant>,
    }

    impl Work {
        fn new(controls: Arc<Controls>, choice: Choice) -> Self {
            Self { controls, choice, turn: None, helper: None, routes: Vec::new(), trouble: HashMap::new(), names: HashMap::new(), above: HashMap::new(), mine: Family::now().above(std::process::id()), told: false, retry: None }
        }

        fn finish(&mut self) {
            self.routes.drain(..).for_each(Route::end);
            if let Some(helper) = self.helper.take() {
                helper.end();
            }
            if self.turn.is_some() {
                mend(&look().map(|l| [l.here, l.elsewhere].concat()).unwrap_or_default(), &[]);
            }
            self.turn = None;
        }

        fn look(&mut self, say: &impl Fn(String)) -> Shown {
            let nothing = Shown { on: self.choice.on, apps: Vec::new() };
            if !self.choice.on {
                self.told = false;
                self.trouble.clear();
                if self.choice.used {
                    self.turn = self.turn.take().or_else(Turn::take);
                    self.finish();
                }
                return nothing;
            }
            if self.turn.is_none() {
                self.turn = Turn::take();
                if self.turn.is_none() {
                    if !std::mem::replace(&mut self.told, true) {
                        say("Another copy of the Groovebox is already playing your other apps, so this one can’t until that’s closed.".into());
                    }
                    return nothing;
                }
            }
            if self.helper.as_mut().is_some_and(|h| h.child.try_wait().is_ok_and(|ended| ended.is_some())) {
                self.helper = None;
            }
            if self.helper.is_none() && self.retry.is_none_or(|r| r.elapsed() > AGAIN) {
                self.retry = Some(Instant::now());
                self.helper = Helper::start().ok();
            }
            match look() {
                Ok(looked) => self.arrange(looked),
                Err(_) => nothing,
            }
        }

        /// Fetches the apps that should come through, and puts back any that shouldn't.
        fn arrange(&mut self, looked: Looked) -> Shown {
            let me = std::process::id();
            let helper = self.helper.as_ref().map(|h| h.child.id());
            let here: Vec<&Session> = looked.here.iter().filter(|s| s.pid != me && Some(s.pid) != helper).collect();
            let pids: HashSet<u32> = here.iter().map(|s| s.pid).collect();
            self.names.retain(|pid, _| pids.contains(pid));
            self.above.retain(|pid, _| pids.contains(pid));
            if pids.iter().any(|pid| !self.above.contains_key(pid)) {
                let family = Family::now();
                for pid in &pids {
                    self.above.entry(*pid).or_insert_with(|| family.above(*pid));
                }
            }

            // One app can be several programs, and fetching one brings those it started too.
            let mut wanted: Vec<(u32, Vec<Session>)> = Vec::new();
            let mut roots: HashMap<u32, u32> = HashMap::new();
            for pid in &pids {
                self.names.entry(*pid).or_insert_with(|| who(*pid));
            }
            let chosen = |pid: &u32| self.names.get(pid).is_some_and(|n| n.as_ref().is_some_and(|(id, _)| !self.choice.left_out.contains(id)));
            for session in here.iter().filter(|s| chosen(&s.pid)) {
                let above = self.above[&session.pid].iter().filter(|p| chosen(p) && !self.mine.contains(p));
                let root = above.last().copied().unwrap_or(session.pid);
                roots.insert(session.pid, root);
                match wanted.iter_mut().find(|(pid, _)| *pid == root) {
                    Some((_, sessions)) => sessions.push((*session).clone()),
                    None => wanted.push((root, vec![(*session).clone()])),
                }
            }

            self.trouble.retain(|pid, (_, when)| pids.contains(pid) && roots.contains_key(pid) && when.is_none_or(|w| w.elapsed() < AGAIN * 4));
            let mut keep = Vec::new();
            for mut route in std::mem::take(&mut self.routes) {
                let sessions = wanted.iter().find(|(pid, _)| *pid == route.pid).map(|(_, s)| s.as_slice()).unwrap_or_default();
                if sessions.iter().any(|s| s.active) {
                    route.active = Instant::now();
                }
                let failed = route.state.failed.load(Relaxed) || !self.controls.pipes[route.pipe].open.load(Relaxed) && route.began.elapsed() > Duration::from_secs(3);
                // Some apps, such as those playing films that are protected, can't be copied.
                let deaf = !route.state.any.load(Relaxed) && sessions.iter().any(|s| s.active && s.sounds());
                route.deaf = if deaf { route.deaf.or(Some(Instant::now())) } else { None };
                let deaf = route.deaf.is_some_and(|d| d.elapsed() > DEAF);
                if sessions.is_empty() || helper.is_none() || failed || deaf || route.active.elapsed() > REST {
                    let pid = route.pid;
                    route.end();
                    if deaf || failed {
                        let why = if deaf { "Windows won’t share this app’s sound, so it’s playing as usual. Switch it off and on to try again." } else { "Its sound couldn’t be fetched, so it’s playing as usual." };
                        self.trouble.insert(pid, (why.into(), if deaf { None } else { Some(Instant::now()) }));
                    }
                    continue;
                }
                for session in sessions {
                    let _ = session.turn_down();
                }
                route.sessions = sessions.to_vec();
                keep.push(route);
            }
            self.routes = keep;

            for (pid, sessions) in &wanted {
                if helper.is_none() {
                    break; // nothing's turned down without someone to put it back
                }
                if self.routes.iter().any(|r| r.pid == *pid) || self.trouble.contains_key(pid) || !sessions.iter().any(|s| s.active) {
                    continue;
                }
                if self.mine.contains(pid) {
                    self.trouble.insert(*pid, ("It started the Groovebox, so it can’t come through. Open the Groovebox from its own icon instead.".into(), None));
                    continue;
                }
                let Some(pipe) = (0..PIPES).find(|i| self.routes.iter().all(|r| r.pipe != *i)) else {
                    self.trouble.insert(*pid, (format!("Only {PIPES} apps can come through at once."), Some(Instant::now())));
                    continue;
                };
                if sessions.iter().any(|s| s.turn_down().is_err()) {
                    sessions.iter().for_each(Session::put_back);
                    self.trouble.insert(*pid, ("Windows won’t let its volume be changed, so it’s playing as usual.".into(), Some(Instant::now())));
                    continue;
                }
                let state = Arc::<Fetching>::default();
                let thread = {
                    let (controls, state, pid) = (self.controls.clone(), state.clone(), *pid);
                    thread::spawn(move || {
                        // What's already on its way is still loud.
                        thread::sleep(Duration::from_millis(40));
                        if fetch(&controls, pipe, pid, &state).is_err() {
                            state.failed.store(true, Relaxed);
                        }
                        controls.pipes[pipe].open.store(false, Relaxed);
                    })
                };
                let now = Instant::now();
                self.routes.push(Route { pid: *pid, pipe, sessions: sessions.clone(), state, thread: Some(thread), began: now, active: now, deaf: None });
            }

            let routed: Vec<u32> = self.routes.iter().flat_map(|r| &r.sessions).map(|s| s.pid).collect();
            let skip: Vec<u32> = routed.into_iter().chain(helper).collect();
            mend(&looked.here, &skip);
            mend(&looked.elsewhere, &helper.into_iter().collect::<Vec<_>>());
            Shown { on: true, apps: self.apps(&here, &roots) }
        }

        fn apps(&self, here: &[&Session], roots: &HashMap<u32, u32>) -> Vec<App> {
            let mut apps: Vec<App> = Vec::new();
            for session in here {
                let Some(Some((id, name))) = self.names.get(&session.pid) else { continue };
                let root = roots.get(&session.pid).copied().unwrap_or(session.pid);
                let route = self.routes.iter().find(|r| r.pid == root);
                let loud = route.is_some_and(|r| {
                    let last = r.state.loud.load(Relaxed);
                    last > 0 && (r.began.elapsed().as_millis() as u64).saturating_sub(last) < 1500
                });
                let playing = if route.is_some() { loud } else { session.active && session.sounds() };
                let trouble = self.trouble.get(&root).map(|t| t.0.clone()).unwrap_or_default();
                // The player's own windows for music sites are web pages underneath.
                let ours = id == "msedgewebview2.exe" && self.above.get(&session.pid).is_some_and(|a| a.contains(&std::process::id()));
                let name = if ours { "Sparkys Groovebox online window" } else { name.as_str() };
                match apps.iter_mut().find(|a| a.id == *id && a.name == name) {
                    Some(app) => {
                        app.playing |= playing;
                        if app.trouble.is_empty() {
                            app.trouble = trouble;
                        }
                    }
                    None => apps.push(App { id: id.clone(), name: name.into(), on: !self.choice.left_out.contains(id), playing, trouble }),
                }
            }
            apps.sort_by_key(|a| (a.name.to_lowercase(), a.id.clone()));
            apps
        }
    }

    /// Puts back any app that's been left turned down.
    fn mend(sessions: &[Session], skip: &[u32]) {
        sessions.iter().filter(|s| !skip.contains(&s.pid)).for_each(Session::put_back);
    }

    /// Opens a copy of what a program plays, and those it started.
    struct Copy {
        client: AudioClient,
        event: wasapi::Handle,
        capture: wasapi::AudioCaptureClient,
        raw: VecDeque<u8>,
    }

    impl Copy {
        fn of(pid: u32) -> Result<Self> {
            let wrong = |e: wasapi::WasapiError| anyhow!("{e}");
            let mut client = AudioClient::new_application_loopback_client(pid, true).join().map_err(|e| anyhow!("{e}"))?;
            let format = WaveFormat::new(32, 32, SampleType::Float, SAMPLE_RATE as usize, 2, None);
            client.initialize_client(&format, Direction::Capture, StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 0 }, None).map_err(wrong)?;
            let event = client.set_get_eventhandle().map_err(wrong)?;
            let capture = client.get_audiocaptureclient().map_err(wrong)?;
            client.start_stream().map_err(wrong)?;
            Ok(Self { client, event, capture, raw: VecDeque::new() })
        }

        /// Waits a moment for sound, and gives back what came.
        fn next(&mut self) -> Result<Vec<[f32; 2]>> {
            let wrong = |e: wasapi::WasapiError| anyhow!("{e}");
            let _ = self.event.wait_for_event(100);
            while self.capture.get_next_packet_size().map_err(wrong)?.unwrap_or(0) > 0 {
                self.capture.read_from_device_to_deque(&mut self.raw).map_err(wrong)?;
            }
            let whole = self.raw.len() / 8 * 8;
            let bytes: Vec<u8> = self.raw.drain(..whole).collect();
            let real = |b: &[u8]| f32::from_le_bytes([b[0], b[1], b[2], b[3]]);
            Ok(bytes.chunks_exact(8).map(|b| [real(b), real(&b[4..])]).collect())
        }
    }

    impl Drop for Copy {
        fn drop(&mut self) {
            let _ = self.client.stop_stream();
        }
    }

    /// Brings one app's sound to the player until it's told to stop.
    fn fetch(controls: &Controls, pipe: usize, pid: u32, state: &Fetching) -> Result<()> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let _ = AvSetMmThreadCharacteristicsW(w!("Pro Audio"), &mut 0);
        }
        let mut copy = Copy::of(pid)?;
        let pipe = &controls.pipes[pipe];
        pipe.open.store(true, Relaxed);
        let (began, up) = (Instant::now(), 1.0 / TINY);
        while !state.stop.load(Relaxed) {
            let sound = copy.next()?;
            let peak = sound.iter().fold(0.0f32, |most, f| most.max(f[0].abs()).max(f[1].abs())) * up;
            if peak > 0.0 {
                state.any.store(true, Relaxed);
            }
            // Louder than an app can be means it isn't turned down, so it's heard already.
            let up = if peak > 4.0 { 0.0 } else { up };
            if up > 0.0 && peak > 0.001 {
                state.loud.store((began.elapsed().as_millis() as u64).max(1), Relaxed);
            }
            pipe.give(sound.into_iter().map(|f| f.map(|s| s * up)));
        }
        Ok(())
    }

    /// The helper's whole job. It ends when the player does.
    pub fn watch() {
        unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
        let gone = Arc::new(AtomicBool::new(false));
        let listening = gone.clone();
        thread::spawn(move || {
            let _ = std::io::stdin().read(&mut [0]);
            listening.store(true, Relaxed);
        });
        // An app that closes takes its volume with it, unless it's been kept hold of.
        let mut held: HashMap<u32, Vec<Session>> = HashMap::new();
        let me = std::process::id();
        while !gone.load(Relaxed) {
            if let Ok(looked) = look() {
                for session in looked.here.iter().chain(&looked.elsewhere).filter(|s| s.pid != me && is_down(&s.volumes())) {
                    let kept = held.entry(session.pid).or_default();
                    if !kept.iter().any(|k| k.control == session.control) {
                        kept.push(session.clone());
                    }
                }
                held.retain(|_, kept| {
                    kept.retain(|s| is_down(&s.volumes()));
                    !kept.is_empty()
                });
            }
            for _ in 0..10 {
                if !gone.load(Relaxed) {
                    thread::sleep(Duration::from_millis(50));
                }
            }
        }
        // If the player ended well this finds nothing to do. If another copy has taken over, it's not our turn.
        thread::sleep(Duration::from_millis(100));
        if let Some(_turn) = Turn::take() {
            held.values().flatten().for_each(Session::put_back);
            mend(&look().map(|l| [l.here, l.elsewhere].concat()).unwrap_or_default(), &[]);
        }
    }
}

/// Starts this program as the helper instead of the player.
pub const WATCH: &str = "--cable-watch";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_turned_down_app_is_spotted_and_goes_back_exactly() {
        for was in [[1.0f32, 1.0], [0.5, 1.0], [0.25, 0.0], [0.3, 0.3]] {
            assert!(!is_down(&was));
            let down = was.map(|v| v * TINY);
            assert!(is_down(&down));
            assert_eq!(down.map(before), was);
        }
        assert!(!is_down(&[0.0, 0.0]), "silent isn't turned down");
        assert!(!is_down(&[]) && !is_down(&[0.01, 0.01]));
        assert_eq!(before(TINY * 0.999), 1.0);
    }
}
