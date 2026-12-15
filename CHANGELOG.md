# Changelog

## 0.10.13 - 2026-12-15

Marketplace review of 0.10.12's icon pack install, and a full review of the
plugin for the same classes of problem.

- **Replacing an icon theme keeps the old one until the new one is in place.**
  Every copy and rename is checked. The old theme is deleted only once the new
  one is published; if publishing fails it is put back, and if that fails too
  it is kept beside the icons and the next install puts it back. The install
  runs in the helper's own shell, so a stopped install (Run's deadline sends
  TERM) does the same, and leftovers of a killed one are swept by the next.
- **What a pack installs is bounded as a whole.** Only outermost theme
  directories are installed (an `index.theme` inside another theme is part of
  it, so a pack can no longer copy one subtree many times), at most 32 per
  pack, and their size together is checked against 1 GiB before the first
  copy. Theme directories are read NUL-separated and must lie inside the pack,
  and the extractor refuses member names with control characters, which a
  line-based read could have split into a path outside the pack.
- **Extraction memory is capped.** `extract-icons.py` limits its address space
  to 512 MiB and file size to 1 GiB with `setrlimit`, so an oversized header
  is refused rather than read. Links are now made after every file and
  directory, so a chain of links cannot route a later member outside. Any
  decoder error refuses the pack cleanly.
- **Remove and Reset delete only wallpapers the plugin installed.**
  `~/.config/omarchy/backgrounds/<theme>/` is also where Omarchy keeps the
  user's own wallpapers, and Reset deleted every image there. Copies the
  plugin publishes now carry the `user.io.github.mtolhuys.theme-manager`
  extended attribute, bound to that file's inode, size and modification time,
  and the new `delete-wallpapers.py` deletes only files it still matches. A
  copy (even `cp -a`), a file edited in place, a link and anything published
  before 0.10.13 are left in place. Reset still restores the stock background
  when the folder cannot be opened safely (a link in its path, or writable by
  others), and then deletes nothing there.
- **PNGs are reduced to the chunks they render with everywhere.** Catalog
  theme previews and backgrounds and the PNGs of icon packs now go through the
  same `strip_png` as wallpapers (moved to `png_strip.py`). Pack PNGs larger
  than 2048 px on a side are dropped, and icon previews set `sourceSize`.
- **Theme memory is applied on theme switches only.** Loading the plugin no
  longer re-applies the remembered wallpaper and icons. A wallpaper that does
  not take is re-applied at most once per switch, and only while that theme is
  still current.
- The theme-set hook runs its Python with `-I`, and a wallpaper search that
  looks like an option is searched for rather than parsed as one.

## 0.10.12 - 2026-12-15

- Installing an icon pack no longer replaces an icon theme the plugin did not
  install (marketplace review). Installed packs carry a
  `.omarchy-theme-manager-install` marker. An existing theme of the same name
  is replaced only when it has that marker, and then by rename from a staged
  copy, so nothing is deleted before the new copy is complete. Any other
  directory or link of that name is left in place, and the install says so.
  Packs installed before 0.10.12 have no marker, so delete one by hand to
  reinstall it from the browser.
- Bound what an icon pack may expand to (marketplace review). The new
  `extract-icons.py` counts members (at most 50,000) and expanded bytes (at
  most 1 GiB) before writing anything, and counts again while writing. Zip
  packs are read with Python's `zipfile`, which never writes more than a
  member's declared size; Info-ZIP's `unzip` wrote a member whose header
  understated its size in full. Hard links and special files are skipped,
  and a symbolic link is kept only when it is relative and stays inside the
  pack.

## 0.10.11 - 2026-12-15

- The README's cleanup for the theme-set hook now removes the file only when
  it is a hook Theme Manager shipped, and leaves a file of the user's or a
  link in place (marketplace review). The README also says when an older
  copy is upgraded: when the shell loads the plugin, which is at shell start
  and right after `omarchy plugin update`, not when the picker opens. Tests
  run the README's command and keep its list of hooks equal to the
  installer's.

## 0.10.10 - 2026-12-15

- Make the theme-set hook inert once the plugin is removed or disabled, and
  never replace a hook the plugin did not ship (marketplace review). The hook
  now checks that the plugin is still installed and that the shell reports it
  enabled, and otherwise does nothing; when the shell cannot answer, it does
  nothing as well. The picker replaces an existing hook only when its bytes
  match a hook this plugin shipped, so copies from earlier releases are
  upgraded and a hook of the user's at the same path is left in place. The
  README's Remove section names the hook file.

## 0.10.9 - 2026-12-15

- Finish theme installs from the catalog on Omarchy 4.5 and later (#8).
  `omarchy theme install` ends in `omarchy-theme-set`, which leaves the app
  retints and the theme-set hooks running in its process group after it
  returns. `Run` ended that group when `install-theme.py` exited, so no
  `theme-set.d` hook ran, this plugin's own `50-theme-manager-memory`
  included. The install now runs in a session of its own, as the picker's
  theme switch has since 0.10.7.

## 0.10.8 - 2026-12-15

- Apply wallpapers chosen from Omarchy 4.6's background switcher (#9). 4.6's
  Background menu, SUPER+CTRL+SPACE and SUPER+CTRL+W summon the image picker
  with `{"source":"backgrounds"}` instead of running
  `omarchy-theme-bg-switcher`. `open()` passed that payload to the generic
  selector with no selection file, so Enter or a click closed the picker and
  the wallpaper never changed, and the picker did not mark the current
  wallpaper. The picker now answers the summon by starting
  `omarchy-theme-bg-switcher`, as the W cross-nav key already did, and the
  wallpaper apply path finishes the choice.

## 0.10.7 - 2026-11-09

- Finish Omarchy 4.5 theme switches started from the picker (#6). On 4.5,
  `omarchy-theme-set` returns once the screen has changed and leaves the app
  retints, the theme-set hooks and its cleanup running in its process group;
  `Run` ended that group as soon as the leader exited, so Chromium kept the old
  colour, GTK, VS Code, pi and the other apps were never retinted, no
  `theme-set.d` hook ran (this plugin's own `50-theme-manager-memory`
  included), and background-transition snapshots piled up in
  `~/.cache/omarchy/background-transitions`. The picker now starts it through
  `setsid --fork --wait`, in a session of its own, and still reads its exit
  status for the error toast.

## 0.10.6 - 2026-11-02

- Load theme catalog and Pling icon previews only from stripped local files.
  Both came from community data and were handed to Qt by URL, so they skipped
  the PNG chunk stripping 0.10.5 added for wallpaper thumbnails.
  `wallpaper-catalog.py --preview` now fetches each preview a card brings into
  view from its own host allowlist (raw GitHub, GitHub attachments and their
  asset redirect, Pling images), strips it, and caches it under
  `preview-thumbs`; the picker loads only that file. Catalog and Pling rows
  carry the URL as `previewUrl` and no longer have a remote `thumbnailPath`.

## 0.10.5 - 2026-11-01

- Answer Omarchy 4.5's theme summons. The 4.5 Theme menu and SUPER+CTRL+T
  summon the image picker with `{"source":"themes"}` instead of running
  `omarchy-theme-switcher`; the payload previously fell through `open()` into
  the default wallpaper directories, so the shortcut and menu entry opened the
  wallpaper picker and themes were reachable only through the `T` shortcut.
  The summon now relays to the theme switcher from any state — closed, an open
  picker, or the catalog — and applies the chosen theme itself, because the
  4.5 menu action starts no wrapper that would.
- Fix the second themes summon after a theme session: a closed picker keeps
  its last selection state, so the "already showing themes" skip guard fired
  against a closed picker and every following summon did nothing until a
  wallpaper summon reset the selection state. The guard now requires the
  picker to actually be on screen.
- Fix cancelled pickers leaving `omarchy-menu-images` polling forever (#4):
  Quickshell's `FileView` skipped every empty done mark after the first, so
  each done mark now carries a distinct serial.
- Apply the theme chosen after cross-navigating with `T`: the picker starts
  `omarchy-theme-switcher` itself, so it now applies the printed name with
  `omarchy-theme-set`. Only a switcher run that ended on its own is applied,
  so a run superseded by `W` then `T` cannot drop the next choice.
- Keep the Omarchy 4.0 route untouched: 4.0.x menus run the switcher script
  directly, re-entering `open()` positionally, and that contract and its
  theme-preview detection are unchanged. Add contract tests pinning both
  routes.
- Open the theme picker on the current theme (#3). Loading fresh rows chose
  the selected index before the rows were swapped in, and the theme-collection
  bindings settled through match sets that did not hold it, so the picker
  opened on the first theme until a reopen took the cached-rows path. Rows are
  now swapped in first; a QML test runs the real collections controller.
- Strip every PNG chunk that does not affect rendering from wallpaper catalog
  thumbnails and downloads before the shell decodes them. Compressed text and
  ICC chunks could expand to gigabytes inside the shell before Qt's pixel
  allocation limit applies. Thumbnails cached by earlier releases are stripped
  on reuse.

## 0.10.4 - 2026-10-18

- Apply every wallpaper selection explicitly, including already-local images
  selected after navigating from themes to wallpapers. That route previously
  returned a filename without the caller that normally applies it.
- Complete the selection and remember it only after the background command
  succeeds. Keep failures visible for retry, and discard stale completions.
- Add regression tests for application, failure, retry, and cancelled requests,
  plus a Qt-only signal compatibility suite. The same suite passes with Qt
  6.11.2 and 6.12.0 and independently confirms the signal representation change.
- Document the host update timeline and both host integration contracts in
  UPSTREAM.md, including the live checks required after a host update.

## 0.10.3 - 2026-10-18

- Fix the actual list handoff failure on Qt 6.12: QML `var` signals deliver
  QVariantList sequences for which `Array.isArray` is false. The catalog was
  loading successfully but the picker discarded every result. Normalize the
  signal payload before strict array checks for themes, wallpapers, icons,
  folder listings, and collection memberships, including nested lists.
- Extend the real QML test through that signal-to-picker boundary, checking
  native JavaScript arrays instead of just the received list length. This
  regression fails on 0.10.2 with the same silent discard seen locally.

## 0.10.2 - 2026-10-18

- Allow Browse themes while local theme inventory is pending or unavailable;
  installation still waits for inventory so installed-name checks stay intact.
- Qualify shell palette references for Qt 6.12 and derive the backdrop from
  the base color instead of Omarchy's removed image-picker scrim property.
- Keep discovery available when the optional official-badge source fails,
  ignore personal curl configuration, and allow both source refreshes to
  finish within the catalog deadline.
- Cancel wallpaper requests on leaving the browser; show incompatible provider
  records and process failure reasons instead of a misleading empty catalog.
- Extend runtime diagnostics and add real windowless QML loading, failure and
  retry tests, plus regressions for the Browse gate and optional badge outage.
- Verify Run (19 scenarios) and Store (15 scenarios) with Omakit on its
  disposable Omarchy 4.0.4-1 guest; this is plumbing proof, not a full browsing
  UI acceptance run.

## 0.10.1 - 2026-09-23

- Install the theme-set hook through checked no-follow descriptors. The picker
  runs `install-hook.sh` on load, without a user asking it to, and it published
  with `mkdir -p` and `cp` over caller-supplied paths: a symbolic link planted
  at the destination redirected the copy onto whatever it pointed at, and a
  planted parent directory did the same.
- The copy now happens in `install-hook.py`, which walks
  `~/.config/omarchy/hooks/theme-set.d` one component at a time with
  `O_NOFOLLOW|O_DIRECTORY`, checks the descriptor it got rather than the name it
  asked for, and refuses a component owned by another user or writable by one.
  The destination is derived rather than trusted: anything outside that one
  directory is refused and only the final name is kept. Publication is an
  `O_EXCL` temporary file renamed relative to the directory descriptor, with the
  directory revalidated against its device and inode immediately before the
  rename, so a directory swapped or chmodded after the walk cannot redirect it.
  A destination that is a symbolic link or anything other than a regular file is
  replaced by that rename and never opened for writing.
- The primitives that do this were already in `publish-wallpaper.py`, written
  for the same class of finding. They move to `safe_paths.py` so the next helper
  cannot reimplement the walk and get it wrong; `publish-wallpaper.py` keeps its
  behaviour and its tests unchanged. Nine tests drive `install-hook.sh` itself
  against a temporary `HOME`; seven of them fail against the previous script.
- Both Python helpers now run with `-B`. Sharing a module made the interpreter
  write `__pycache__/` into the plugin's own installation directory on every
  run, which is a write the plugin does not own.

## 0.10.0 - 2026-09-23

- Pick a wallpaper from your own files. **Open folder** in the wallpaper
  picker's footer, `O`, `Ctrl+O`, or **Open folder…** in the Actions menu turns
  the carousel into a folder browser over your home directory: folder cards
  carry a preview of the first image inside and how many images the folder
  holds, image cards behave exactly as local wallpapers do, live palette
  included. `Enter` opens a folder or applies an image, `Backspace`, `Alt+↑` and
  the **Up** chip step back out onto the folder just left, the breadcrumb above
  the footer jumps to any step of the path, typing filters the current folder
  with the same fuzzy search the rest of the picker uses, and `Ctrl+H` adds
  dot-entries. The folder and that choice are remembered in
  `wallpaper-command-center.json`, so the next visit resumes where the last one
  stopped.
- A chosen file leaves through the path a catalog download already takes:
  `install-wallpaper.sh` copies it into `~/.config/omarchy/backgrounds/<theme>/`
  and sticky memory remembers it, so it survives theme switches and shows up in
  the local carousel like every other wallpaper.
- The new `browse-folder.sh` helper lists one directory at a time and is bounded
  on every axis: the path must resolve under `$HOME` (a parent, `/etc`, or a
  symlink pointing out of the tree is refused and never followed), the walk uses
  `find -P`, and a listing stops at 240 directories, 600 images, previews for
  the first 96 directories and 1 MiB of output, with a truncation marker the
  picker reports rather than hiding. Names carrying a tab or newline are dropped
  instead of escaped. It reuses Omarchy's own thumbnail index where the index
  has an entry and falls back to the image itself otherwise, decoding capped at
  twice the card height so a camera original costs no more than a thumbnail.
- No new capability, host, timer or permission. One new helper process, started
  through Run with a 30-second deadline and a 2 MiB output cap. `omakit verify`
  reports no findings and the disposition is still `review-required` for the
  unchanged `installer` capability. `omakit inspect` against 0.9.0: file and
  state boundary 7 → 7, argument grammar 17 → 17, process lifecycle and
  unbounded buffering still 0; environment trust 469 → 514, 17 of the 45 in
  `browse-folder.sh` (the same PATH-resolution rows every other helper already
  carries, all of them started in Run's closed `PATH`) and 28 in
  `tests/lab/acceptance.sh`, which ships nothing. The size score moves 7.14 →
  6.94, from the folder steps added to that same lab script.

## 0.9.0 - 2026-09-22

- Start every program through omakit's Run block. Each of the 24 sites in QML
  now has a deadline and a byte cap counted while reading, the whole process
  group is ended when the run finishes or the picker closes, and the
  environment the program gets is closed: `PATH=/usr/bin`, `HOME`, `LANG` and
  `XDG_RUNTIME_DIR`, plus only the variables that program actually needs.
  Nothing the picker starts can outlive it or grow without bound. Same
  commands, same arguments, same exit codes, same output.
- Keep the five files the plugin owns in its own `0700` directory under
  `$XDG_STATE_HOME` through omakit's Store block, reached by a descriptor walk
  with `O_NOFOLLOW` at every step and written through an exclusive `0600`
  staging file renamed into place. Theme memory, collections, starred
  wallpapers and both filter files move from `~/.config/omarchy/`. They are
  adopted once, on the first start after the upgrade; **the originals are left
  exactly where they are**, so downgrading to 0.8.x keeps working and nothing
  is destroyed if the migration is wrong.
- Fix the per-theme wallpaper and icon restore in the `theme-set` hook, which
  has never run. Its unsafe-name guard tested for a NUL that bash strips out of
  the pattern, leaving `**` behind — a pattern that matches every theme name,
  so the hook returned without restoring anything on every theme switch. Sticky
  memory still worked while the picker was running, which is why this went
  unnoticed. The hook also reads the new state root, falls back to the 0.8.x
  file until the picker has migrated, and closes its own environment, since
  `omarchy-hook` starts it rather than Run.
- Replace the hand-rolled output bounds in the wallpaper and icon browsers with
  Run's. The `StdioCollector` byte counts and `signal(9)` kills are gone; both
  browsers keep the same 4 MiB search and 8 KiB download caps, and both gain a
  deadline they did not have: two minutes for a thumbnails page, three for a
  full-size download, sized from the catalog helper's own 30-second socket
  timeout.
- No new capability, host, process, timer or permission. `omakit verify`
  reports no findings and the only capability is still `installer`, unchanged
  since 0.7.1. `omakit inspect` moves process-lifecycle from 23 to 0,
  unbounded-buffering from 18 to 0, and environment-trust from 490 to 469.

## 0.8.0 - 2026-09-22

- Star installed themes with `Ctrl+D`, filter to starred themes with
  `Ctrl+Shift+D`, and group themes into named collections: `Ctrl+M` edits the
  highlighted theme's memberships, `Ctrl+Shift+N` creates a collection with it,
  `Ctrl+R` renames the selected collection, and `Delete` inside that sheet
  removes the collection. Inside Favorites or a collection, `Delete` removes the
  theme from that list only; everywhere else it keeps the uninstall confirmation.
- Switch the theme picker between the carousel and a grouped grid with `Ctrl+G`
  or the footer **Grid** chip: Favorites, Omarchy defaults, Installed, then your
  collections, scrolled with the arrow keys or the mouse wheel and rendered on
  the existing 17-delegate pool, which holds at most 16 cells and four section
  titles on screen at any width or scroll offset. The chosen layout is
  remembered across shell restarts. An **ACTIVE** badge marks the applied theme apart from the
  highlighted card, and the installed-theme search also matches collection names
  without a new index.
- Give every surface the picker paints text on a minimum opacity, so the footer
  controls, labels, hints and card captions stay readable when a theme asks for a
  thin `image-picker.scrim-alpha` and a bright window sits behind the overlay.
  Matte Black's own 0.5 wash put body text at 1.9:1 against a white page; the
  floor lifts that to 7.8:1 while keeping each theme's color and honouring a
  higher alpha where a theme sets one. Buttons, menus and dialogs carry their own
  fill instead of the 4%-alpha wash they had at rest.
- Keep favorites, collections and the chosen layout in
  `~/.config/omarchy/theme-collections.json`, written through the same atomic
  `FileView` block as the sticky memory file. Missing themes stay in the file and
  reappear when reinstalled; an unreadable file is copied to
  `theme-collections.json.bak` and treated as empty. Nothing is written until the
  first star, collection or layout switch, and the capability set is unchanged
  from 0.7.1: local files only, no helper process, no network.
- Fix an empty theme inventory on a fresh install. A machine with no themes of
  its own has no `~/.config/omarchy/themes`, and the inventory helper ended
  there with a failing status, so the picker reported that it could not read the
  inventory and listed no stock themes either. An empty user set is now a valid
  state: stock themes are listed, uninstall and catalog browsing stay available,
  and the grid still separates Omarchy defaults from installed themes.
- Credit ejuro's Extended Theme Picker for the collections feature set,
  reimplemented here on the picker's bounded delegate pool.

## 0.7.1 - 2026-09-21

- Check ownership and permissions of every directory between `HOME` and the
  open-wallpaper catalog's cache and data locations, opening each component
  without following symlinks, matching the theme catalog cache and the
  wallpaper publisher; a relative `XDG_CACHE_HOME` or `XDG_DATA_HOME`, or one
  outside `HOME`, is now refused instead of silently falling back, as the theme
  catalog cache already does.

## 0.7.0 - 2026-09-20

- Replace Wallhaven browsing with a free open-wallpaper catalog: desktop-oriented
  official Omarchy art by default, with OpenDesktop community art and Commons
  photography kept as optional collections.
  No paid account or API key is required.
- Use the local Omarchy-bundled wallpaper library as the curated, offline
  default, excluding the Omarchy-logo variants from browsing.
- Load one 24-item batch initially, generate previews with a faster scaler, and
  invalidate cached previews only when their installed source changes.
- Clarify that this is an independent community plugin and that bundled wallpaper
  and Omarchy trademark rights are not granted by the plugin's MIT license.
- Use OpenDesktop's broad Abstract category instead of GNOME-Look's GNOME-specific
  category, and exclude obvious desktop, distro, OS, and logo branding.
- Rename **Browse Wallhaven** to **Browse wallpapers** and make all exposed
  filters functional: Abstract/Minimal/Dark/Space/Neon/Photography collection,
  Featured/Popular/Newest ordering, and open-license class.
- Admit only direct image downloads carrying explicit CC0, CC-BY, or CC-BY-SA
  metadata; reject packages, paid files, ambiguous licensing, and untrusted hosts.
- Bundle a bounded provider helper for search, three-wide thumbnail fetching,
  six-hour result caching, outage fallback, full downloads, and attribution sidecars.

## 0.6.9 - 2026-09-19

- Decode Aether's structured JSON errors from stdout when Wallhaven searches or
  downloads fail. Upstream HTTP 5xx responses, rate limits, and connectivity
  failures now show accurate recovery guidance instead of incorrectly claiming
  that Aether 4.19+ is missing.

## 0.6.8 - 2026-09-17

- Explain resource-limit refusals with the resource, observed size, configured
  safety limit, and exact excess whenever GitHub declares the total. For chunked
  archives, report that the download stopped at the limit without pretending to
  know the unseen remainder.
- Treat an oversized theme as a typed, non-retryable refusal. The catalog action
  changes to **View source**, while the existing 88 MiB archive, 20 MiB per-image,
  and 80 MiB combined-image boundaries remain intact.

## 0.6.7 - 2026-09-16

- Remove theme installation's dependency on GitHub's unauthenticated REST API
  quota. Resolve the exact default-branch commit through a 1 MiB-bounded Git
  smart-HTTP reference advertisement, then fetch one archive pinned to that SHA.
- Keep the marketplace-reviewed data-only boundary: refuse redirects and HTTP
  content encoding, cap the compressed archive at 88 MiB, each decompression
  pass at 160 MiB, entries at 4,096, and paths at 4,096 bytes under the exact
  commit root. Validate the complete archive before extracting selected regular
  files into private temporary storage.
- Preserve the palette, image, aggregate download, deadline, host allowlist,
  provenance, and sanitized-local-repository checks. Scripts, links, devices,
  nested backgrounds, application configuration, and unknown files still never
  reach Omarchy.

## 0.6.6 - 2026-09-16

- Treat a confirmed GitHub API rate limit as a temporary install failure instead
  of exposing the raw HTTP exception.
- Offer a one-shot **View source** action for the affected catalog theme. The
  normalized repository URL opens through a literal argv call, and the action
  immediately returns to **Install** after opening or when selection changes.
- Keep unrelated HTTP and installation failures on the ordinary error path, so
  the source fallback never masks a local collision or another real failure.

## 0.6.5 - 2026-09-16

- Address marketplace issue #5344: replace remote partial Git clones and lazy
  blob fetching with bounded HTTP reads of one exact commit, two nonrecursive
  trees, and selected data files. Check declared sizes before fetching blobs,
  enforce per-response and aggregate byte budgets during reads, refuse
  redirects/compression, and compare downloaded blobs with their tree identities.
- Bound the QML carousel to a reusable 17-delegate pool (at most 15 visible)
  instead of constructing one masked, GPU-backed delegate for every catalog or
  wallpaper result. This prevents name/filter changes from exhausting the shell
  and removes collection-size-dependent navigation work.
- Build one search/match index per query and pre-index catalog search metadata,
  replacing repeated fuzzy scans from every delegate with constant-time carousel
  positioning.
- Debounce palette extraction through rapid wallpaper navigation and cache the
  24 most recent palettes, so stale ImageMagick completions no longer immediately
  start more work while the selection is still moving.
- Add disposable Omarchy 4.0.3 performance acceptance for catalog search,
  repeated catalog navigation, rapid wallpaper navigation, palette settle, and
  shell resource-error checks.

## 0.6.4 - 2026-09-15

- Merge the 0.5.12–0.5.16 hardening line into 0.6.x: Omarchy 4.0.3 helper
  path resolution, discovery-only remote catalog with fail-closed data-only
  theme installs, owner-checked no-follow wallpaper publication, and
  descriptor-relative atomic catalog cache publication (`catalog-cache.py`).
- Replace object and array spread syntax that the supported QML JavaScript
  runtime rejects, restoring startup after 0.6.3.

## 0.6.3 - 2026-09-07

- **Sticky filters**: Wallhaven sheet filters + last query persist in
  `~/.config/omarchy/wallhaven-filters.json` and restore on Browse Wallhaven /
  mode re-entry / shell restart. Theme catalog filters keep using
  `~/.config/omarchy/theme-catalog-filters.json`, now also sticky for the last
  name search query across leave/reopen.
- **Visible active filters**: Filters chip shows a count badge, accent summary,
  and stronger selected state when non-default filters are on (Wallhaven +
  catalog).
- **Search that finds things**: looser-but-safe fuzzy matching (phrase/compact
  hits, typo distance by token length, soft multi-word); catalog name search
  rebuilds from full source rows and will not be blanked by sticky stars/listing
  alone; Wallhaven text queries auto-use Relevant sort when the stored sort is
  Latest.

## 0.6.2 - 2026-09-07

- Harden Wallhaven/external wallpaper install→apply against an intermittent race:
  `wallpaperInstallProc` now captures stdout on a root property and drives
  `acceptInstalledWallpaper` from `onExited` when `exitCode === 0` (same pattern
  as Remove/Reset). A missed or empty `onStreamFinished` previously left the
  copied file on disk unset until the picker was reopened.
- Fallback to `ThemeMemoryModel.installedWallpaperPath` when stdout is empty on
  a successful install exit.
- On finish: sync the Wallhaven `localImages` snapshot and call
  `omarchy-theme-bg-set` directly as belt-and-suspenders beside the existing
  selection-file handoff (happy path unchanged).

## 0.6.1 - 2026-09-07

- Fix Icons mode footer entry points: 0.6.0 accidentally moved the
  `canOpenIconsMode` picker-active gate onto `localIconsMode`, so once the
  icon carousel replaced theme rows `themePickerActive` went false and
  **Browse icons** / **Back** / **Icon defaults** all disappeared (title only).
- Restore that gate on `canOpenIconsMode`; keep `localIconsMode` as
  `iconsMode && !iconsBrowseMode`.
- Place **Browse icons** on the far right (same as **Browse themes** /
  **Browse Wallhaven**); **Icon defaults** sits to its left. Icon browse
  gallery keeps Back / Install / Load more like Wallhaven/catalog.

## 0.6.0 - 2026-09-07

- **Browse icons** — from Icons mode, open a Pling / gnome-look.org OCS gallery
  (category 132 Full Icon Themes) with search, sort (newest / downloads / score),
  preview thumbnails, confirmation, and safe install into `~/.local/share/icons`.
- Network via `icons-browse.sh` (not QML curl); Esc returns to installed icons;
  install applies through existing sticky `applyIconTheme` memory.

## 0.5.16 - 2026-09-13

- Restore confirmed one-click theme installation through a fail-closed,
  data-only boundary. Remote repositories are fetched as bare exact snapshots
  and never checked out; only a strictly parsed palette and bounded verified
  image formats are copied into a new local repository for Omarchy to install.
  Scripts, symlinks, submodules, configs, nested content, and unknown files are
  excluded, while the exact source commit is retained as provenance.

## 0.5.15 - 2026-09-12

- Harden remote catalog caching against directory and cache-file symlink
  attacks. Cache directories now use owner-checked no-follow descriptors;
  downloads are staged exclusively and atomically published relative to the
  held cache descriptor.

## 0.5.14 - 2026-09-11

- Harden external wallpaper installation against destination symlink attacks.
  Every destination directory is opened without following symlinks and checked
  for current-user ownership and safe write permissions; wallpaper bytes are
  staged in an exclusive file and atomically published without replacing an
  existing name.

## 0.5.13 - 2026-09-11

- Make the remote theme catalog fail closed: catalog entries are discovery
  metadata only and can no longer flow into `omarchy theme install`. The former
  install action now opens the normalized GitHub repository for source review,
  keeping mutable catalog data outside the theme execution and apply path.

## 0.5.12 - 2026-09-10

- Omarchy 4.0.3 compatibility: resolve all bundled helper scripts from the
  plugin's own file location instead of the host's private `__sourceDir`
  manifest field, which third-party manifests no longer carry. Theme and icon
  inventory, wallpaper install/remove/reset, catalog loading, and the theme-set
  hook run again.

## 0.5.11 - 2026-09-08

- Fix image-selector launchers surviving a local plugin reload. Completion now
  uses a detached process, so destroying the QML loader cannot cancel the done
  marker that releases `omarchy-menu-images`.
- Add a real Plugin Lab regression that opens the theme shortcut, reloads the
  plugin, and asserts that the original launcher PID exits.

## 0.5.10 - 2026-09-06

- Fix Icons chip cold-start: after shell restart the footer showed plain
  **Icons** until an icon set was picked. Inventory previously ran in
  `Component.onCompleted` before the shell injected `manifest`, so
  `pluginScriptPath("icons-inventory.sh")` was empty and previews never
  warmed. Resolve the current icon theme early (`icons.theme`, sticky memory,
  then `gsettings`), run inventory once `manifest` is available and again on
  picker open, and populate the 3-preview showcase before first paint.

## 0.5.9 - 2026-09-06

- Footer layout: move **Browse themes** / **Browse Wallhaven** to the right,
  beside the Icons showcase; add **Wallpapers** / **Themes** cross-nav on the
  left (hamburger + Themes on local wallpapers).
- Theme carousel Icons chip previews the **highlighted theme’s** icons (sticky
  memory, else package `icons.theme`) instead of the globally applied set.
- Shortcuts: `Ctrl+T` Themes, `Ctrl+W` Wallpapers (or leave Wallhaven),
  `B`/`Ctrl+B` Browse for the current mode, `M` Actions menu on local
  wallpapers; bare letter shortcuts stay off while filter typing is active.
- Theme inventory now includes each package’s `icons.theme` for live previews.

## 0.5.8 - 2026-09-06

- Fix Remove TypeError: `root.wallpaperRemoveProc` is undefined inside its own
  `StdioCollector.onStreamFinished`, so `acceptRemovedInstalledWallpaper` never
  ran after a successful delete. Capture stdout on a root string property and
  drive accept from `onExited` when `exitCode === 0` (same pattern for Reset).
- Drop the Remove tile **before** starting `remove-wallpaper.sh`; on nonzero
  exit, restore the carousel via `reloadLocalWallpapersFromDisk`.

## 0.5.7 - 2026-09-06

- Fix live **Remove** tile drop: optimistic `dropWallpaperFromCarousel` while the
  picker stays visible, then authoritative `list.sh` rescan (no more
  `imagesLoaded=false` blank that deferred Repeater teardown).
- Carousel Repeater now uses a length + epoch model with index-bound
  `imageArray[index]` (JS-array object model left Behaviors/sourceActivated
  ghosts until Escape/reopen). Hamburger Actions → Remove shares the same path.

## 0.5.6 - 2026-09-06

- Fix empty black **Wallhaven Zp92gy**-style ghosts after Remove/reopen: remembered
  picker paths are only selected when `list.sh` actually found them. Missing or
  <4KiB remembered files are pruned from theme memory instead of being injected
  (blind inject recreated the deleted tile as a black preview).
- Row-backed wallpaper opens leave `imageDirs` empty; Remove/Reset now rebuild
  from derived theme+stock scan dirs via `list.sh` so the live carousel matches
  disk immediately (no drop-only fallback that left Repeater ghosts).
- Clear wallpaper memory on Remove when path/basename matches; treat verify
  `MISSING` / failed ensure-install as stale memory to drop.

## 0.5.5 - 2026-09-06

- Enlarge the wallpaper footer Actions hamburger (☰) slightly (`Style.font.icon`).
- Animate the Actions chevron open/closed with a short rotation
  (0° → 180°) via `Behavior` / `NumberAnimation`.

## 0.5.4 - 2026-09-06

- Icons footer chip keeps the live 3-preview showcase but drops the wide theme
  name label (name stays in the tooltip); click / Ctrl+I still opens Icons mode.
- Replace the left **Actions** word trigger with a compact hamburger (☰) +
  chevron menu, and fix popup layout (gap under trigger, padded list, full-width
  hover) so the open menu no longer clips or double-borders.

## 0.5.3 - 2026-09-06

- Restore the live **Icons** three-preview showcase chip (folder/app/mime) that
  opens Icons mode (`Ctrl+I`). The SearchableDropdown broke icon selection.
- Collapse crowded left footer chips (☆ Save / All / Reset wallpaper / Remove)
  into a single **Actions** dropdown; keep Browse Wallhaven + Icons on the right.
- Fix still-stale **Remove** tiles: clear the carousel model and force a
  `list.sh` rescan of `imageDirs` after delete/reset so ghosts vanish immediately
  without closing the picker (in-memory Repeater surgery was not enough).

## 0.5.2 - 2026-09-06

- **Remove** now drops the tile from the live carousel immediately (array-backed
  Repeater, path/basename match, row-cache sync, neighbor reselect) so deleted
  wallpapers no longer ghost until Escape/reopen.
- **Reset wallpaper** deletes ALL user/external wallpapers under
  `~/.config/omarchy/backgrounds/<theme>/`, clears wallpaper memory, applies a
  usable stock background, and purges externals from the open carousel.
- Replace the Icons footer chip/mode entry with a real **Icons SearchableDropdown**
  (`Icons · <theme>` trigger, searchable popup, applies with the same persistence).
- Skip empty/near-empty wallpaper files (<4KiB) in `list.sh` / install / reset so
  solid-black brand tiles like vantablack `omarchy.webp` (712B) cannot reappear.

## 0.5.1 - 2026-09-06

- Fix **Remove** and **Reset wallpaper**: dedicated `remove-wallpaper.sh` /
  `reset-wallpaper.sh` scripts (QML inline `find \(` was eaten by JS string
  escaping and always failed). Reset now restores stock theme backgrounds only
  and stays enabled without a memory override.
- Replace the wide three-icon Icons footer chip with a compact
  `Icons · <theme>` button matching Wallhaven/Save chip style.

## 0.5.0 - 2026-09-06

- Add Wallhaven-style **theme catalog filters** (Listing / Availability / Sort / Min stars) with stage-then-apply sheet, Ctrl+F, summary bar, and optional persistence in `~/.config/omarchy/theme-catalog-filters.json`.
- Upgrade picker search to tokenized fuzzy matching (hyphen/underscore normalization, unordered tokens, compact forms like `vangogh` ↔ `van-gogh`, light subsequence/edit-distance).
- Install Wallhaven/external wallpaper picks into `~/.config/omarchy/backgrounds/<theme>/` so they appear in the local wallpaper picker carousel.
- Add a stylish **Remove** control for user-installed theme backgrounds (deletes the file, updates memory/carousel, and retargets the current background when needed).
- Reserve independent left/right footer space so the selected wallpaper title no longer overlaps Save/Reset or Browse Wallhaven/Icons.
- Remember per-theme wallpaper and icon overrides in
  `~/.config/omarchy/theme-manager-memory.json`, restoring them after theme
  switches (including native `omarchy-theme-set`) once theme-set finishes.
- Add a stylish Icons mode with live previews of installed icon themes, sticky
  apply via `icons.theme` + `gsettings`, and keyboard access (`Ctrl+I`).
- Add one-shot **Reset wallpaper** / **Icon defaults** controls for the active
  theme without disturbing Wallhaven favorites or the wallpaper command center.

## 0.4.0 - 2026-09-04

- Add persistent, theme-aware local wallpaper favorites with favorite-first
  ordering and a favorites-only view.
- Add live wallpaper palette extraction and palette-driven picker atmosphere
  without changing the active desktop theme.
- Add native mouse controls and smooth, no-overshoot carousel motion.
- Keep palette sampling bounded to one attempt per selected source and fall
  back cleanly when an image cannot be sampled.
- Extend disposable-VM acceptance to cover favorite persistence, public
  shortcuts, live palette readiness, and the complete plugin lifecycle.
- Thanks to [Fred Nix](https://github.com/nixfred) for the wallpaper command
  center contribution.

## 0.2.0 - 2026-08-29

- Add contextual SFW Wallhaven browse, keyword search, staged filters,
  continuous pagination, full-resolution download, and apply to the native
  background-picker path.
- Delegate Wallhaven search, thumbnail caching, and downloads to Aether 4.19+
  with bounded output, strict record validation, and cache/data path checks.
- Keep theme catalog, safe uninstall, and generic image selection independent
  by classifying every row-backed picker request instead of retaining stale
  directories between invocations.
- Use Wallhaven's official palette values and document that color is a metadata
  palette match rather than dominant color or brightness.
- Version the complete QML/JavaScript runtime graph to prevent mixed Qt caches
  during updates.
- Add combined contract, model, source-quality, and disposable-VM acceptance
  coverage for both theme and wallpaper journeys.

## 0.1.0

- Add catalog browsing, search, previews, trust metadata, and confirmed theme
  installation through Omarchy's CLI.
- Add safe uninstall controls for non-active user themes.
- Deduplicate by canonical GitHub repository and block installed or stock-theme
  collisions.
- Add validated caching with offline fallback.
- Bound remote downloads, catalog records, and the QML payload, and allowlist
  GitHub preview hosts and paths.
- Preserve the native theme and background picker behavior.
- Add model tests and reproducible JavaScript, shell, QML, formatting, and
  manifest checks.
