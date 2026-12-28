# Review findings

1. **Closing the Online window can freeze the whole UI.** Add a music folder on a network share that becomes unresponsive when `Library::add` rechecks it with `is_dir()` under the database mutex. Close Online during that wait. The window event handler calls `keep_place` on the UI thread, which waits for the same mutex before Windows can finish closing the window or process other UI events. (`main.rs:408, 551`, `library.rs:182, 463`)

2. **Sign out can leave site sessions intact.** Sign in, close Online, then confirm “Sign out of all sites.” The command errors because there is no live window, although the profile persists on disk. With Online open, the app can report success even when clearing fails. Wry queues the clear and discards WebView2’s completion result, while the app immediately requests close. (`main.rs:249, 273`, `App.tsx:339`, Wry 0.58.2)

3. **Starting a local song can leave listening mode in control.** While a local track plays, enable listening and immediately start another local track. If the DJ drains Pause and Play in the same batch, it publishes `playing: true` both before and after. The takeover requires a false-to-true transition, so external mode stays on and the transport still targets Windows sessions. (`main.rs:198, 500`, `dj.rs:281, 819`, `App.tsx:185`)

4. **A queued stop can cancel a newer request to listen.** Stop listening while the worker is fetching Windows metadata, then open an online site before it processes Stop. Opening the site enables capture immediately. The worker then handles the older Stop and turns capture off. When it reaches the newer Listen message, that handler does nothing. (`outside.rs:64, 100`, `main.rs:262`)

5. **Unplugging headphones can end listening even after Windows finds another output.** Unplug the active device while listening. If reopening runs before the replacement endpoint is ready, the first failed open clears the listening flag. Subsequent passes skip reopening, so playback can resume through the speakers with the visualiser still disconnected until listening is enabled again. (`listen.rs:50, 105`)

6. **A paused media session can mask audible playback.** Pause Spotify, leave its Windows session registered, and play a stream in an app that publishes no media session. The listener detects audio, but `find` falls back to Spotify. Because Spotify supports transport controls, the audible signal cannot set `playing` to true. The toolbar shows Play and pressing it starts Spotify over the stream. (`outside.rs:82, 148, 172`, `Top.tsx:10`)

7. **An online tile can keep opening the wrong page.** Select sites A and B in quick succession with Online already open. If A records its URL and stalls before dispatching navigation, B can record and navigate first, followed by A. The cached URL is now B while the window shows A. Clicking B again only focuses A. (`main.rs:232, 243, 375`)
