# Research: what a DJ app's song list should offer

We make a small Windows DJ and music player for ordinary home users. It has two decks, an automatic mixer, a sampler
(16 pads), and one song list with columns Title, Artist, Status, BPM and Length. It already has: search, sorting by a column,
user-made lists, a queue, select several, right-click (play, queue, add to a list, fix the beat, show the file, remove from
the library), and a "remove duplicates" tool. Files on disk are never changed or deleted.

Problem: adding a folder also brings in hundreds of very short sound files (samples a few seconds long) that aren't songs.
Also, finding every song's BPM starts by itself, and some users want to choose when.

Find out, from official manuals and help pages where you can, how these handle a song list: VirtualDJ, Serato DJ, rekordbox,
Traktor, Mixxx, and one or two plain players (MusicBee, foobar2000). Keep it small: about 10 to 12 web pages in all, then stop.

Answer:
1. How do they filter by length, BPM, genre, rating and so on? What does it look like, and can a filter be saved?
2. How do they stop short files being added, or tidy them up afterwards?
3. When do they analyse BPM: by itself, on load, or when asked? What are the settings, and can it be paused?
4. What is on their right-click menus for one song and for several? Which are used most?
5. What do users most often ask for or complain about with big libraries?

Write REPORT.md in this folder, at most 900 words, in plain English, with a link for each claim. Say when something is your
guess. End with a table of at most 12 ideas for our app, best first: idea, which programs have it, where it should go
(button, right-click or options), how much work (small, medium, large), and why it helps.
Don't write any code. Don't contact anyone or sign in anywhere.
