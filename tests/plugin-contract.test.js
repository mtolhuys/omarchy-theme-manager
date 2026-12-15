const test = require("node:test")
const assert = require("node:assert/strict")
const { readFile } = require("node:fs/promises")
const { dirname, join } = require("node:path")
const process = require("node:process")

const read = (path) => readFile(join(process.cwd(), path), "utf8")

test("keeps the published Theme Manager identity as the sole picker clone", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  assert.equal(manifest.id, "io.github.mtolhuys.theme-manager")
  assert.equal(manifest.version, "0.10.13")
  assert.deepEqual(manifest.kinds, ["overlay"])
  assert.match(manifest.entryPoints.overlay, /^v[0-9]{4}\/ImagePicker\.qml$/)
  assert.equal(manifest.omarchy.clonedFrom, "omarchy.image-picker")
  assert.equal(manifest.keepLoaded, true)
})

test("releases image-selector clients independently of QML loader teardown", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const picker = await read(manifest.entryPoints.overlay)

  // The done mark is written from this process, synchronously, so a rescan
  // that destroys the object right after close() cannot lose it; no child
  // process is involved (Run ends its group on destruction).
  assert.match(picker, /function finishDoneFile\(path\) \{[\s\S]*?writeSmallFile\(path, ""\)/)
  assert.match(picker, /id: smallFileWriter\n\s*blockWrites: true/)
  assert.doesNotMatch(picker, /execDetached|doneFilesToRelease|releaseNextDoneFile|id: releaseProc/)
})

test("versions the complete QML and JavaScript runtime graph", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const runtimeDir = dirname(manifest.entryPoints.overlay)
  const picker = await read(manifest.entryPoints.overlay)

  assert.match(
    picker,
    new RegExp('readonly property string buildIdentity: "' + manifest.version + '"')
  )
  assert.match(picker, /function runtimeIdentity\(\)/)

  for (const file of [
    "ImagePickerModel.js",
    "ThemeManagerController.qml",
    "ThemeManagerModel.js",
    "ThemeCatalogController.qml",
    "ThemeCatalogModel.js",
    "WallpaperBrowserController.qml",
    "WallpaperBrowserModel.js",
    "WallpaperCommandModel.js",
    "WallpaperPalette.qml",
    "WallpaperPaletteModel.js",
    "PluginState.qml",
    "WallhavenFilterBar.qml",
    "WallhavenFilterSheet.qml",
    "ThemeCatalogFilterBar.qml",
    "ThemeCatalogFilterSheet.qml",
    "ThemeMemoryModel.js",
    "IconThemeModel.js",
    "IconBrowseController.qml",
    "IconBrowseModel.js",
    "IconBrowseFilterBar.qml",
    "IconBrowseFilterSheet.qml",
    "ThemeCollectionsController.qml",
    "ThemeCollectionsModel.js",
    "ThemeCollectionsSheet.qml",
    "FolderBrowseController.qml",
    "FolderBrowseModel.js",
    "FolderPathBar.qml",
    "FolderGlyph.qml"
  ]) {
    assert.ok((await read(join(runtimeDir, file))).length > 0, file)
  }
})

test("bounds carousel rendering and defers wallpaper palette work while navigating", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const runtimeDir = dirname(manifest.entryPoints.overlay)
  const picker = await read(join(runtimeDir, "ImagePicker.qml"))
  const palette = await read(join(runtimeDir, "WallpaperPalette.qml"))

  assert.match(picker, /readonly property int carouselPoolSize: 17/)
  assert.match(picker, /model: root\.carouselPoolSize/)
  assert.doesNotMatch(picker, /model: root\.imageArray\.length/)
  assert.match(picker, /ImagePickerModel\.positionsForIndices/)
  assert.match(picker, /Math\.abs\(relativeIndex\) <= 7/)
  assert.match(palette, /readonly property int paletteCacheLimit: 24/)
  assert.match(palette, /root\.queueSample\(\)/)
  assert.doesNotMatch(palette, /Qt\.callLater\(root\.startSample\)/)
})

test("releases image-selector clients independently of QML loader teardown", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const picker = await read(manifest.entryPoints.overlay)

  // The done mark is written from this process, synchronously, so a rescan
  // that destroys the object right after close() cannot lose it; no child
  // process is involved (Run ends its group on destruction).
  assert.match(picker, /function finishDoneFile\(path\) \{[\s\S]*?writeSmallFile\(path, ""\)/)
  assert.match(picker, /id: smallFileWriter\n\s*blockWrites: true/)
  assert.doesNotMatch(picker, /execDetached|doneFilesToRelease|releaseNextDoneFile|id: releaseProc/)
})

test("resolves bundled helpers without private host manifest fields", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const picker = await read(manifest.entryPoints.overlay)

  assert.match(picker, /Qt\.resolvedUrl\("\.\.\/"\)/)
  assert.match(picker, /decodeURIComponent\(value\)/)
  assert.doesNotMatch(picker, /manifest\.__sourceDir/)

  for (const helper of [
    "catalog.sh",
    "icons-browse.sh",
    "icons-inventory.sh",
    "browse-folder.sh",
    "wallpaper-catalog.py",
    "install-theme.py",
    "install-wallpaper.sh",
    // The helpers that replaced the bash -c strings Run refuses.
    "install-hook.sh",
    "verify-wallpaper.sh",
    "apply-icons.sh",
    "reset-icons.sh",
    "probe-theme-lock.sh",
    "remove-wallpaper.sh",
    "reset-wallpaper.sh",
    "theme-inventory.sh",
    "hooks/theme-set.d/50-theme-manager-memory"
  ]) {
    const escaped = helper.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    assert.match(picker, new RegExp('pluginScriptPath\\("' + escaped + '"\\)'))
  }
})

test("routes theme and wallpaper features by request context", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const runtimeDir = dirname(manifest.entryPoints.overlay)
  const picker = await read(join(runtimeDir, "ImagePicker.qml"))
  const themeModel = await read(join(runtimeDir, "ThemeManagerModel.js"))
  const wallpaperModel = await read(join(runtimeDir, "WallpaperBrowserModel.js"))

  assert.match(themeModel, /themeNameForPath/)
  assert.match(wallpaperModel, /isWallpaperPickerRequest/)
  assert.match(picker, /wallpaperPickerRequest = WallpaperBrowserModel\.isWallpaperPickerRequest/)
  assert.match(picker, /themeManager\.themePickerActive/)
  assert.match(picker, /root\.openCatalog\(\)/)
  assert.match(picker, /root\.openCatalogFilters\(\)/)
  assert.match(picker, /ThemeCatalogFilterBar/)
  assert.match(picker, /root\.openWallhaven\(\)/)
  assert.match(picker, /if \(catalogMode\).*themeCatalog\.requestPrimaryAction/s)
  assert.match(picker, /if \(wallhavenMode\).*wallhaven\.download/s)

  const catalogController = await read(join(runtimeDir, "ThemeCatalogController.qml"))
  const catalogModel = await read(join(runtimeDir, "ThemeCatalogModel.js"))
  const catalogRuntime = [picker, catalogController, catalogModel].join("\n")
  assert.match(
    catalogController,
    /installProc\.command = \[installScriptPath, entry\.repositoryUrl\]/
  )
  assert.match(catalogController, /requestInstall/)
  assert.match(catalogController, /requestPrimaryAction/)
  assert.match(catalogController, /confirmInstall/)
  assert.match(catalogController, /temporaryFailureExitCode: 75/)
  assert.match(catalogController, /resourceLimitExitCode: 65/)
  assert.match(catalogController, /sourceFallbackRepository/)
  assert.match(catalogController, /GitHub rate limit reached/)
  assert.match(catalogController, /exceeds Theme Manager's safety limits/)
  assert.match(picker, /catalogAction: themeCatalog\.selectedStatus/)
  assert.match(picker, /catalogCanOpenSource: themeCatalog\.canOpenSelectedSource/)
  assert.match(picker, /pluginScriptPath\("install-theme\.py"\)/)
  assert.match(picker, /sourceOpener\.command = \["\/usr\/bin\/xdg-open", repositoryUrl\]/)
  assert.doesNotMatch(catalogRuntime, /execDetached\(\["xdg-open"|execArgv/)

  assert.match(picker, /ThemeMemoryModel/)
  assert.match(picker, /root\.openIcons\(\)/)
  assert.match(picker, /function openIcons\(\)/)
  assert.match(picker, /theme-manager-memory\.json/)
  assert.match(picker, /theme-catalog-filters\.json/)
  assert.match(picker, /wallpaper-browser-filters\.json/)
  assert.match(picker, /persistWallhavenFilters/)
  assert.match(picker, /catalogStickyQuery/)
  assert.match(picker, /refreshCatalogRows/)
  assert.doesNotMatch(picker, /io\.github\.mtolhuys\.wallpaper-manager/)
})

test("answers the Omarchy 4.5 themes summon without losing the 4.0 route", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const picker = await read(manifest.entryPoints.overlay)

  // Omarchy 4.5+ summons omarchy.image-picker with {"source":"themes"} for the
  // Theme menu and SUPER+CTRL+T. Without the branch, the payload fell through
  // open() into openSelector's default dirs and the summon surfaced the
  // wallpaper picker instead of the theme picker.
  assert.match(picker, /if \(args\.source === "themes"\) \{\s*openThemesSummoned\(\)\s*return\s*\}/)

  // The summoned relay reuses the cross-nav switcher while a picker is open,
  // and starts omarchy-theme-switcher itself from a closed picker, where no
  // menu wrapper exists to apply the chosen theme afterwards.
  assert.match(picker, /function openThemesSummoned\(\) \{[\s\S]*?openThemesSwitcher\(\)/)
  assert.match(picker, /function openThemesSummoned\(\) \{[\s\S]*?startThemeSwitcher\(\)/)
  assert.match(picker, /function openThemesSwitcher\(\) \{[\s\S]*?startThemeSwitcher\(\)/)
  // Run.start() cancels a live run, whose cancelled result arrives after the
  // next start set switcherKind: only a run that ended ok may consume it, or
  // W then T from the picker dropped the chosen theme.
  assert.match(
    picker,
    /onFinished: function\(result\) \{[^}]*?if \(switcherKind !== "themes" \|\| result\.state !== "ok"\) return/
  )
  assert.doesNotMatch(picker, /switcherKind = ""/)

  // A closed picker keeps its last selection state, so themePickerActive
  // stays true after a theme session ends. The skip guard must require the
  // picker to be on screen: without root.opened, the second themes summon
  // no-op'd until a wallpaper summon reset the selection state.
  assert.match(
    picker,
    /if \(root\.opened && themeManager\.themePickerActive && !wallpaperPickerActive && !iconsMode && !iconsBrowseMode\) return/
  )

  // Omarchy 4.0.x never sends the payload: its menu runs the switcher script
  // directly, so the positional open() contract and the theme-preview
  // detection it relies on must stay exactly as they were.
  assert.match(picker, /const dirs = String\(args\.imageDirs \|\| imageDirs\)/)
  assert.match(picker, /ThemeManagerModel\.isThemePreviewPath\(imageArray\[0\]\.filePath\)/)
})

test("answers the Omarchy 4.6 backgrounds summon through the wallpaper switcher", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const picker = await read(manifest.entryPoints.overlay)

  // Omarchy 4.6+ summons omarchy.image-picker with {"source":"backgrounds"}
  // for the Background menu, SUPER+CTRL+SPACE and SUPER+CTRL+W. The payload
  // has no selection file, so without the branch Enter or a click cancelled
  // the picker and the wallpaper never changed.
  assert.match(
    picker,
    /if \(args\.source === "backgrounds"\) \{\s*openBackgroundsSummoned\(\)\s*return\s*\}/
  )

  // The relay starts omarchy-theme-bg-switcher, whose image-selector IPC
  // reopens the picker with a selection file the wallpaper apply path finishes.
  assert.match(picker, /function openBackgroundsSummoned\(\) \{[\s\S]*?startWallpaperSwitcher\(\)/)
  assert.match(
    picker,
    /function startWallpaperSwitcher\(\) \{[^}]*?switcherKind = "wallpapers"[^}]*?omarchy-theme-bg-switcher/
  )
  // The cross-nav W key shares the same start.
  assert.match(picker, /function openWallpapersSwitcher\(\) \{[\s\S]*?startWallpaperSwitcher\(\)/)

  // A closed picker keeps its last request state: only a picker on screen may
  // skip the summon, or the second summon after a wallpaper session no-op'd.
  // Icons opened from the wallpaper picker keep its request, so they must not
  // count as wallpapers on screen.
  assert.match(
    picker,
    /if \(root\.opened && wallpaperPickerActive && !iconsMode && !iconsBrowseMode\) return/
  )
})

test("installs a catalog theme in a session the run's group kill cannot reach", async () => {
  const installer = await read("install-theme.py")

  // `omarchy theme install` ends in omarchy-theme-set, which since 4.5 leaves
  // the app retints and theme-set hooks running in its process group after it
  // returns. Run ends the group when install-theme.py exits, so the catalog
  // install must start it in a session of its own, as the picker does.
  assert.match(
    installer,
    /run\(\["\/usr\/bin\/setsid", "--fork", "--wait", "omarchy", "theme", "install", safe\.as_uri\(\)\]\)/
  )
  assert.doesNotMatch(installer, /run\(\["omarchy", "theme", "install"/)
})

test("applies the chosen theme in a session the run's group kill cannot reach", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const picker = await read(manifest.entryPoints.overlay)

  // Omarchy 4.5's omarchy-theme-set exits once the screen has changed and
  // leaves the app retints, the theme-set hooks and its cleanup running in its
  // process group. Run TERMs the leader's group as soon as the leader exits, so
  // a bare omarchy-theme-set lost all of that: the browser never took the new
  // colour and no theme-set hook ran. setsid --fork puts theme-set in its own
  // session; --wait keeps its exit status for the "Could not switch theme"
  // status line.
  assert.match(
    picker,
    /themeSetRun\.command = \["\/usr\/bin\/setsid", "--fork", "--wait", root\.omarchyBin \+ "\/omarchy-theme-set", name\]/
  )
  assert.doesNotMatch(picker, /themeSetRun\.command = \[root\.omarchyBin \+ "\/omarchy-theme-set"/)
})

test("organises installed themes locally through the existing state writer", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const runtimeDir = dirname(manifest.entryPoints.overlay)
  const picker = await read(join(runtimeDir, "ImagePicker.qml"))
  const controller = await read(join(runtimeDir, "ThemeCollectionsController.qml"))
  const model = await read(join(runtimeDir, "ThemeCollectionsModel.js"))
  const sheet = await read(join(runtimeDir, "ThemeCollectionsSheet.qml"))

  // Same private state file as the sticky memory; no network, and the only
  // process is the one Store starts.
  assert.match(picker, /theme-collections\.json/)
  assert.match(
    controller,
    /PluginState \{\s+id: stateFile\s+pluginId: root\.pluginId\s+name: "theme-collections\.json"\s+legacyPath: root\.statePath/
  )
  assert.match(
    controller,
    /PluginState \{\s+id: backupFile[\s\S]*?name: ThemeCollectionsModel\.backupFileName/
  )
  assert.match(controller, /backupFile\.save\(ThemeCollectionsModel\.serializeBackup\(/)
  assert.doesNotMatch(controller, /Process \{|FileView|execDetached|execArgv|Quickshell\.env/)
  assert.doesNotMatch(model + sheet, /XMLHttpRequest|http/)

  // Grid view rides on the bounded carousel pool instead of a second Repeater.
  assert.match(picker, /themeCollections\.gridCell\(index\)/)
  assert.match(picker, /poolSize: root\.carouselPoolSize/)
  assert.equal((picker.match(/model: root\.carouselPoolSize/g) || []).length, 1)
  assert.match(picker, /model: root\.themeGridActive \? themeCollections\.gridHeaders : \[\]/)
  assert.match(model, /slots\[cell\.position % size\]/)

  // The grid is drawn inside the carousel, which is wider than the card and
  // starts left of it once the card clamps to a narrow screen. Cells and
  // section titles must both be placed from the card's centre, not that origin.
  assert.match(picker, /gridWidth: Math\.min\(carousel\.width, card\.width\)/)
  assert.match(
    picker,
    /readonly property real gridOriginX: \(width - themeCollections\.gridWidth\) \/ 2/
  )
  assert.match(picker, /readonly property real gridOriginY:/)
  assert.match(picker, /x: carousel\.gridOriginX \+ themeCollections\.geometry\.offsetX/)
  assert.match(picker, /width: themeCollections\.geometry\.contentWidth/)
  assert.match(picker, /gridCell \? carousel\.gridOriginX \+ gridCell\.x : 0/)
  assert.match(picker, /gridCell \? carousel\.gridOriginY \+ gridCell\.y : 0/)
  assert.doesNotMatch(picker, /width: carousel\.width - 2 \* themeCollections/)

  // A grid taller than the viewport has to take the wheel, and the wheel makes
  // scrollTop free, which is what the pool bound in the model has to survive.
  assert.match(picker, /WheelHandler \{\s+enabled: root\.themeGridActive/)
  assert.match(picker, /themeCollections\.scrollGrid\(event\.angleDelta\.y\)/)
  assert.match(controller, /ThemeCollectionsModel\.scrollBy\(/)
  assert.match(model, /const gridMinCellWidth = 254/)
  assert.match(model, /if \(filled >= size\) break/)

  // Search extends the existing installed-theme match to collection names.
  assert.match(controller, /ImagePickerModel\.textMatches/)
  assert.match(
    picker,
    /themeCollectionsActive \? themeCollections\.matchingIndices : textMatchingIndices/
  )

  // Bindings: Delete edits a collection only when one is selected.
  assert.match(
    picker,
    /if \(!themeCollections\.removeSelectedFromCollection\(\)\)\s+themeManager\.requestUninstall\(\)/
  )
  for (const key of ["Key_G", "Key_M", "Key_R"]) {
    assert.match(
      picker,
      new RegExp(
        "event\\.key === Qt\\." +
          key +
          "\\s+&& \\(event\\.modifiers & Qt\\.ControlModifier\\) !== 0\\s+&& root\\.themeCollectionsActive"
      )
    )
  }
  assert.match(
    picker,
    /Key_N\s+&& \(event\.modifiers & Qt\.ControlModifier\) !== 0\s+&& \(event\.modifiers & Qt\.ShiftModifier\) !== 0\s+&& root\.themeCollectionsActive/
  )
  assert.match(
    picker,
    /Key_D\s+&& \(event\.modifiers & Qt\.ControlModifier\) !== 0\s+&& \(event\.modifiers & Qt\.ShiftModifier\) !== 0\s+&& root\.themeCollectionsActive/
  )
  assert.match(picker, /ThemeCollectionsSheet \{/)
  assert.match(picker, /id: themeGridButton/)
  assert.match(picker, /text: "ACTIVE"/)

  // The chosen layout is remembered in the same file, not just the session.
  assert.match(model, /const viewValues = \{ carousel: true, grid: true \}/)
  assert.match(controller, /ThemeCollectionsModel\.isGridView\(collectionsState\)/)
  assert.match(controller, /ThemeCollectionsModel\.setView\(/)
})

test("keeps every picker backdrop above a readable contrast floor", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const runtimeDir = dirname(manifest.entryPoints.overlay)
  const picker = await read(join(runtimeDir, "ImagePicker.qml"))

  // A theme's own image-picker.scrim-alpha may be as low as 0.5, which is
  // unreadable over a bright window. Nothing may paint text on the raw value.
  assert.match(picker, /readonly property real minBackdropAlpha: 0\.9/)
  assert.match(picker, /Math\.max\(surface\.a, floor\)/)
  assert.match(picker, /activeScrim: livePaletteReady\s+\? readableBackdrop\(/)
  assert.doesNotMatch(picker, /scrim: root\.scrim\b/)
  assert.doesNotMatch(picker, /styleColor: Util\.alpha\(root\.dimColor/)

  // Controls carry their own fill: Style.controlFill at rest is 4% alpha.
  assert.ok(
    (picker.match(/background: root\.chromeFill/g) || []).length >= 15,
    "every footer button needs an at-rest fill"
  )
  assert.equal(
    (picker.match(/bordered: true/g) || []).length,
    (picker.match(/background: root\.chromeFill/g) || []).length
  )
})

test("documents the release in the changelog and the readme", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const changelog = await read("CHANGELOG.md")
  const readme = await read("README.md")

  // The changelog entry is what a release is described in, and what the
  // marketplace submission is written from; a stale one is a stale review.
  const heading = new RegExp("^## " + manifest.version.replace(/\./g, "\\.") + " - ", "m")
  assert.match(changelog, heading, "the changelog needs an entry for this version")
  assert.match(readme, /theme-collections\.json/)
  assert.match(readme, /`Ctrl\+G`/)
})

test("keeps its own state under the private Store root, adopting 0.8.x once", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const runtimeDir = dirname(manifest.entryPoints.overlay)
  const picker = await read(join(runtimeDir, "ImagePicker.qml"))
  const pluginState = await read(join(runtimeDir, "PluginState.qml"))
  const collections = await read(join(runtimeDir, "ThemeCollectionsController.qml"))
  const notice = await read("omakit/NOTICE")

  // The block is vendored unmodified; a fix belongs in omakit, not the copy.
  assert.match(notice, /block store 0\.2\.0/)
  assert.match(await read("omakit/Store.qml"), /^\/\/ omakit block: store 0\.2\.0/)
  assert.match(await read("omakit/store-helper.py"), /^# omakit block: store 0\.2\.0/)

  // Every plugin-owned file goes through Store, under the plugin's own id.
  assert.match(pluginState, /property Store _store: Store \{/)
  assert.match(pluginState, /kind: "state"/)
  assert.match(picker, /readonly property string pluginId: "io\.github\.mtolhuys\.theme-manager"/)
  for (const name of [
    "theme-catalog-filters.json",
    "wallpaper-browser-filters.json",
    "wallpaper-command-center.json",
    "theme-manager-memory.json"
  ]) {
    assert.match(picker, new RegExp('name: "' + name.replace(/\./g, "\\.") + '"'))
  }
  assert.match(collections, /name: "theme-collections\.json"/)
  assert.equal((picker.match(/PluginState \{/g) || []).length, 4)
  assert.equal((collections.match(/PluginState \{/g) || []).length, 2)

  // The five 0.8.x paths are still named, because they are still read -- once,
  // when Store reports nothing of ours there yet -- and never written again.
  for (const legacy of [
    "theme-catalog-filters.json",
    "wallpaper-browser-filters.json",
    "wallpaper-command-center.json",
    "theme-manager-memory.json",
    "theme-collections.json"
  ]) {
    assert.match(
      picker,
      new RegExp("\\.config/omarchy/" + legacy.replace(/\./g, "\\.")),
      legacy + " keeps its 0.8.x path for the one-time read"
    )
  }
  assert.match(pluginState, /result\.state === "missing" && legacyPath && !_migrated/)
  assert.match(pluginState, /_migrated = true/)
  // The originals are left where they are, so a downgrade still finds them.
  assert.doesNotMatch(pluginState, /_legacy\.setText|_legacy\.remove|blockWrites/)
  // A FileView nested in a QtObject never delivers onLoaded, and blockLoading
  // blocks on access rather than on reload(), so the migration read has to be
  // taken synchronously. Driven against a real quickshell; an onLoaded handler
  // here would silently never run and the migration would do nothing.
  assert.match(pluginState, /blockLoading: true/)
  assert.match(pluginState, /_adopt\(_legacy\.text\(\)\)/)
  assert.doesNotMatch(pluginState, /_legacy[\s\S]*?onLoaded:/)

  // Nothing writes a plugin-owned file behind Store's back any more. The two
  // FileViews left in the picker read Omarchy's own state, and the third
  // writes the caller's selection and done files, which are not ours.
  assert.equal((picker.match(/FileView \{/g) || []).length, 3)
  assert.doesNotMatch(picker, /setText\(ThemeMemoryModel|setText\(WallpaperCommandModel/)
  for (const id of [
    "catalogFiltersFile",
    "wallhavenFiltersFile",
    "wallpaperCommandState",
    "themeMemoryStateFile"
  ]) {
    assert.doesNotMatch(picker, new RegExp(id + "\\.setText\\("))
  }

  // The hook runs where Run did not start it and reads the new root.
  const hook = await read("hooks/theme-set.d/50-theme-manager-memory")
  assert.match(hook, /XDG_STATE_HOME/)
  assert.match(hook, /io\.github\.mtolhuys\.theme-manager/)
})

test("publishes catalog cache entries through a checked directory descriptor", async () => {
  const cache = await read("catalog-cache.py")
  assert.match(cache, /os\.O_DIRECTORY \| os\.O_NOFOLLOW/)
  assert.match(cache, /info\.st_uid != os\.getuid\(\)/)
  assert.match(cache, /os\.O_EXCL \| os\.O_NOFOLLOW/)
  assert.match(cache, /os\.replace\(/)
  assert.match(cache, /src_dir_fd=cache_fd/)
  assert.match(cache, /dst_dir_fd=cache_fd/)
})

test("runs open wallpaper traffic through the bounded bundled provider", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const runtimeDir = dirname(manifest.entryPoints.overlay)
  const sources = await Promise.all(
    [
      "ImagePicker.qml",
      "WallpaperBrowserController.qml",
      "WallpaperBrowserModel.js",
      "WallhavenFilterBar.qml",
      "WallhavenFilterSheet.qml"
    ].map((file) => read(join(runtimeDir, file)))
  )
  const [picker, controller, model, filterBar, filterSheet] = sources

  const provider = await read("wallpaper-catalog.py")

  assert.match(model, /"--wallpaper-thumbs"/)
  assert.match(model, /"--wallpaper-download"/)
  assert.match(model, /"--collection"/)
  assert.match(model, /"--license"/)
  assert.match(controller, /maxSearchOutputBytes:\s*4 \* 1024 \* 1024/)
  assert.match(controller, /pagesPerRequest:\s*1/)
  assert.match(controller, /maxDownloadOutputBytes:\s*8 \* 1024/)
  assert.match(controller, /command\[0\] = root\.commandPath/)
  assert.match(picker, /commandPath: root\.pluginScriptPath\("wallpaper-catalog\.py"\)/)
  assert.match(provider, /MAX_API_BYTES = 4 \* 1024 \* 1024/)
  assert.match(provider, /MAX_THUMB_BYTES = 12 \* 1024 \* 1024/)
  assert.match(provider, /MAX_IMAGE_BYTES = 64 \* 1024 \* 1024/)
  assert.match(provider, /SEARCH_CACHE_TTL_SECONDS = 6 \* 60 \* 60/)
  assert.match(provider, /ThreadPoolExecutor\(max_workers=3\)/)
  assert.match(provider, /os\.O_DIRECTORY \| os\.O_NOFOLLOW/)
  assert.match(provider, /os\.O_EXCL \| os\.O_NOFOLLOW/)
  assert.match(provider, /def trusted_host\(host: str\)/)
  assert.doesNotMatch(provider, /wallhaven\.cc/)
  // Both provider runs go through omakit's Run block: the byte caps are the
  // block's, counted while reading, and every run has a deadline. The
  // hand-rolled StdioCollector/onDataChanged/signal(9) bound is gone, and
  // with it the separate stderr cap -- Run bounds each stream at maxBytes.
  assert.equal((controller.match(/^  Run \{/gm) || []).length, 2)
  assert.doesNotMatch(controller, /Process \{|StdioCollector|onDataChanged|\.signal\(9\)/)
  assert.match(controller, /maxBytes: root\.maxSearchOutputBytes/)
  assert.match(controller, /keepBytes: root\.maxSearchOutputBytes/)
  assert.match(controller, /maxBytes: root\.maxDownloadOutputBytes/)
  assert.equal((controller.match(/deadlineMs: \d+/g) || []).length, 2)
  assert.match(controller, /environment: root\.helperEnvironment/)
  assert.match(picker, /helperEnvironment: root\.helperEnvironment/)
  // The provider's own JSON error still outranks stderr, as it did on Process.
  assert.equal(
    (
      controller.match(
        /WallpaperBrowserModel\.processError\(\s*result\.stdout,\s*result\.stderr,/g
      ) || []
    ).length,
    2
  )
  assert.match(filterBar, /Filters/)
  assert.match(filterSheet, /Bundled Omarchy wallpapers/)
  assert.match(filterSheet, /getCollectionOptions/)
  assert.match(filterSheet, /getLicenseOptions/)
  assert.match(picker, /filterSheet\.openWith/)
  assert.doesNotMatch(sources.join("\n"), /wallhaven\.cc\/api/)
  assert.doesNotMatch(sources.join("\n"), /--colors|--purity/)
  assert.doesNotMatch(sources.join("\n"), /\bcurl\b/)
})

test("lists the shipped hook among the ones the installer may replace", async () => {
  const { createHash } = require("node:crypto")
  const hook = await read("hooks/theme-set.d/50-theme-manager-memory")
  const installer = await read("install-hook.py")

  // install-hook.py replaces an existing hook only when its bytes are one this
  // plugin shipped, so the next release can replace this one only if its hash
  // is listed. Add the new hash to OWN_HOOK_SHA256 whenever the hook changes.
  const digest = createHash("sha256").update(hook).digest("hex")
  assert.match(installer, new RegExp('"' + digest + '"'))

  // README's cleanup command accepts exactly the hooks the installer may replace.
  const readme = await read("README.md")
  const cleanup = readme.match(/```bash\nhook=~\/\.config\/omarchy\/hooks\/[\s\S]*?\n```/)
  assert.ok(cleanup, "README names the hook cleanup")
  const listed = (text) => [...new Set(text.match(/\b[0-9a-f]{64}\b/g) || [])].sort()
  assert.deepEqual(listed(cleanup[0]), listed(installer))

  // The hook acts only while the plugin is installed and enabled.
  assert.match(hook, /plugins\/\$\{PLUGIN_ID\}\/manifest\.json/)
  assert.match(hook, /shell listPlugins/)
})

test("ships theme-set memory hook, Icons showcase chip, and Actions dropdown", async () => {
  const { access } = require("node:fs/promises")
  const { constants } = require("node:fs")
  const hook = "hooks/theme-set.d/50-theme-manager-memory"
  await access(join(process.cwd(), hook), constants.X_OK)
  const hookText = await read(hook)
  assert.match(hookText, /theme-manager-memory\.json/)
  assert.match(hookText, /omarchy-theme-bg-set/)
  assert.match(hookText, /icons\.theme/)

  const manifest = JSON.parse(await read("manifest.json"))
  const picker = await read(manifest.entryPoints.overlay)
  assert.match(picker, /ensureThemeSetMemoryHook/)
  assert.match(picker, /probe-theme-lock\.sh/)
  assert.match(await read("probe-theme-lock.sh"), /omarchy-theme-set\.lock/)
  assert.match(picker, /footerIconLabel/)
  assert.match(picker, /Wallpaper saved for/)
  assert.match(picker, /id: iconsBrowseButton/)
  assert.match(picker, /model: \[root\.footerIconFolder/)
  assert.match(picker, /PanelToolTip/)
  assert.match(picker, /visible: !root\.footerIconHasPreviews/)
  assert.match(picker, /id: wallpaperActionsDropdown/)
  assert.match(picker, /wallpaperActionOptions/)
  assert.match(picker, /text: "☰"/)
  assert.match(picker, /font\.pixelSize: Style\.font\.icon/)
  assert.match(picker, /rotation: wallpaperActionsDropdown\.popupOpen \? 180 : 0/)
  assert.match(picker, /Behavior on rotation/)
  assert.match(picker, /id: actionsPopup/)
  assert.match(picker, /reloadLocalWallpapersFromDisk/)
  assert.match(picker, /refreshInPlace/)
  assert.match(picker, /function openIcons\(\)/)
  assert.doesNotMatch(picker, /value: "Actions"/)
  assert.doesNotMatch(picker, /id: iconsDropdown/)
  assert.doesNotMatch(picker, /SearchableDropdown/)
  assert.doesNotMatch(picker, /iconThemeOptions/)
  assert.match(picker, /footerPreviewIconTheme/)
  assert.match(picker, /function ensureFooterIconsReady/)
  assert.match(picker, /function ensureCurrentIconTheme/)
  assert.match(picker, /onManifestChanged/)
  assert.match(picker, /iconThemeProbeProc/)
  assert.match(picker, /id: wallpapersCrossNavButton/)
  assert.match(picker, /id: themesCrossNavButton/)
  assert.match(picker, /function openWallpapersSwitcher/)
  assert.match(picker, /function openThemesSwitcher/)
  assert.match(picker, /function browseForCurrentMode/)
  assert.match(picker, /packageIcons/)
  assert.match(picker, /function openIconsBrowse/)
  assert.match(picker, /icons-browse\.sh/)
  assert.match(picker, /IconBrowseController/)
  assert.match(picker, /id: iconsBrowseOcsButton/)
  assert.match(picker, /readonly property bool localIconsMode: iconsMode && !iconsBrowseMode\n/)
  assert.match(
    picker,
    /canOpenIconsMode:[\s\S]*?&& \(wallpaperPickerActive \|\| themeManager\.themePickerActive\)/
  )
  assert.match(picker, /text: iconBrowse\.loading \? "Loading…" : "Browse icons"/)
  assert.match(
    picker,
    /visible: root\.showLabels \|\| root\.wallpaperPickerActive \|\| root\.iconsMode \|\| root\.iconsBrowseMode/
  )
  assert.match(
    picker,
    /anchors\.right: iconsBrowseOcsButton\.visible \? iconsBrowseOcsButton\.left : parent\.right/
  )
  assert.match(picker, /id: iconsBrowseBackButton/)
  assert.match(picker, /id: iconsBrowseLoadMoreButton/)
})

test("delegates Pling icon browsing to the bounded icons-browse helper", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const runtimeDir = dirname(manifest.entryPoints.overlay)
  const picker = await read(join(runtimeDir, "ImagePicker.qml"))
  const model = await read(join(runtimeDir, "IconBrowseModel.js"))
  const controller = await read(join(runtimeDir, "IconBrowseController.qml"))
  const helper = await read("icons-browse.sh")

  assert.match(model, /images\\\.pling\\\.com/)
  assert.match(model, /safePreviewUrl/)
  assert.match(controller, /maxSearchOutputBytes/)
  assert.match(controller, /icons-browse|scriptPath/)
  assert.match(helper, /api\.gnome-look\.org/)
  assert.match(helper, /OMARCHY_ICONS_OCS_CATEGORY:-132/)
  assert.match(helper, /categories=\$\{category_id\}/)
  assert.match(helper, /content\/download/)
  assert.match(helper, /XDG_DATA_HOME:.*\.local\/share\}\/icons|icons_root=/)
  assert.match(helper, /index\.theme/)
  assert.match(picker, /iconBrowse\.requestInstall/)
  assert.match(picker, /iconInstallConfirm/)
  assert.doesNotMatch(picker, /api\.gnome-look\.org/)
})

test("installs external wallpapers into theme backgrounds for the local picker", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const runtimeDir = dirname(manifest.entryPoints.overlay)
  const picker = await read(join(runtimeDir, "ImagePicker.qml"))
  const memoryModel = await read(join(runtimeDir, "ThemeMemoryModel.js"))
  const installer = await read("install-wallpaper.sh")

  assert.match(memoryModel, /needsWallpaperInstall/)
  assert.match(memoryModel, /installedWallpaperPath/)
  assert.match(picker, /install-wallpaper\.sh/)
  assert.match(picker, /beginWallpaperInstall/)
  assert.match(picker, /ensureRememberedWallpaperInPicker/)
  assert.match(picker, /pruneRememberedWallpaper/)
  assert.match(picker, /localWallpaperScanDirs/)
  assert.match(picker, /list\.sh is the source of/)
  assert.doesNotMatch(picker, /injectWallpaperIntoCarousel\(remembered\)/)
  assert.match(picker, /acceptInstalledWallpaper/)
  assert.match(
    picker,
    /id: wallpaperInstallProc[\s\S]*?onFinished: function\(result\)[\s\S]*?result\.stdout/
  )
  assert.match(picker, /pendingInstallSourcePath/)
  assert.match(picker, /syncInstalledWallpaperIntoLocalSnapshot/)
  assert.match(picker, /installedWallpaperPath\(/)
  assert.match(picker, /root\.acceptInstalledWallpaper\(installed\)/)
  assert.doesNotMatch(picker, /onStreamFinished: root\.acceptInstalledWallpaper/)
  assert.match(picker, /canRemoveInstalledWallpaper/)
  assert.match(picker, /canResetWallpaper/)
  assert.match(picker, /removeCurrentInstalledWallpaper/)
  assert.match(picker, /resetWallpaperDefaults/)
  assert.match(picker, /remove-wallpaper\.sh/)
  assert.match(picker, /reset-wallpaper\.sh/)
  assert.match(picker, /dropWallpaperFromCarousel/)
  assert.match(picker, /reloadLocalWallpapersFromDisk/)
  assert.match(
    picker,
    /acceptRemovedInstalledWallpaper\(String\(result\.stdout \|\| ""\)\.trim\(\)\)/
  )
  assert.match(picker, /acceptResetWallpaper\(String\(result\.stdout \|\| ""\)\.trim\(\)\)/)
  assert.match(picker, /Optimistic UI drop BEFORE Process starts/)
  assert.doesNotMatch(picker, /root\.wallpaperRemoveProc\.succeeded/)
  assert.doesNotMatch(picker, /root\.wallpaperResetProc\.succeeded/)
  assert.match(picker, /model: root\.carouselPoolSize/)
  assert.match(picker, /readonly property int carouselPoolSize: 17/)
  assert.doesNotMatch(picker, /model: root\.imageArray\.length/)
  assert.match(picker, /replaceImageArray/)
  assert.match(picker, /imageModelEpoch/)
  assert.match(picker, /Live Remove must paint immediately/)
  assert.match(picker, /leftReserved/)
  assert.match(picker, /rightReserved/)
  assert.match(memoryModel, /isUserInstalledWallpaper/)
  assert.match(installer, /\.config\/omarchy\/backgrounds/)
  assert.match(installer, /realpath -e/)
  const publisher = await read("publish-wallpaper.py")
  assert.match(publisher, /os\.O_NOFOLLOW/)
  assert.match(publisher, /info\.st_uid != os\.getuid\(\)/)
  assert.match(publisher, /os\.O_EXCL/)
  assert.match(publisher, /os\.link\(/)
  assert.doesNotMatch(installer, /cp -f/)

  const remover = await read("remove-wallpaper.sh")
  const resetter = await read("reset-wallpaper.sh")
  assert.match(remover, /omarchy-theme-bg-set/)
  assert.match(remover, /Refusing to delete non-user wallpaper/)
  assert.match(resetter, /current\/theme\/backgrounds/)
  assert.match(resetter, /omarchy-theme-bg-set/)
  assert.match(resetter, /stock_dir=\$home\/\.local\/state\/omarchy\/current\/theme\/backgrounds/)
  assert.match(resetter, /theme_dir=\$home\/\.config\/omarchy\/backgrounds\/\$theme/)
  // Both delete only what the plugin installed, through delete-wallpapers.py,
  // never by pattern across the user's own wallpaper folder.
  assert.doesNotMatch(resetter, /-delete|rm -/)
  assert.doesNotMatch(remover, /rm -/)
  assert.match(resetter, /delete-wallpapers\.py" "\$theme" all/)
  assert.match(remover, /delete-wallpapers\.py" "\$theme" one/)
  assert.match(publisher, /OWNER_ATTRIBUTE/)
  assert.match(await read("list.sh"), /stat -c '%s'/)
  assert.match(await read("list.sh"), /4096/)
  assert.match(await read("install-wallpaper.sh"), /too small/)
})

test("keeps folder browsing inside the home directory and on the install path", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const runtimeDir = dirname(manifest.entryPoints.overlay)
  const picker = await read(join(runtimeDir, "ImagePicker.qml"))
  const controller = await read(join(runtimeDir, "FolderBrowseController.qml"))
  const model = await read(join(runtimeDir, "FolderBrowseModel.js"))
  const helper = await read("browse-folder.sh")

  // Every path the browser opens is normalized against HOME in the model, in
  // the controller, and once more by the helper against the resolved path.
  assert.match(controller, /FolderBrowseModel\.normalizeDir\(path, homeDir\)/)
  assert.match(model, /const normalizeDir = \(dir, home\) =>/)
  assert.match(helper, /Directory must be under HOME/)
  assert.match(helper, /realpath -e/)
  assert.match(helper, /find -P /)

  // The listing is bounded on every axis the helper controls.
  assert.match(helper, /readonly max_dirs=/)
  assert.match(helper, /readonly max_files=/)
  assert.match(helper, /readonly max_bytes=/)
  assert.match(controller, /maxListingBytes:\s*2 \* 1024 \* 1024/)

  // A chosen file leaves through the same install path a catalog download
  // takes, so it is copied into the theme backgrounds and remembered.
  assert.match(picker, /function chooseFolderImage\(path\) \{[\s\S]*?finishSelection\(target\)/)
  assert.match(picker, /scriptPath: root\.pluginScriptPath\("browse-folder\.sh"\)/)

  // A folder that will not read costs one listing, never the user's place:
  // the browser steps up a level and the remembered folder is left alone.
  const failure = picker.match(/function acceptFolderFailure\([\s\S]*?\n  \}/)[0]
  assert.doesNotMatch(failure, /folderRememberedDirectory\s*=/)
  assert.match(failure, /folderRecovering = true/)
  assert.match(failure, /FolderBrowseModel\.parentOf\(directory, homeDir\)/)

  // And a listing reached that way is not written back over it.
  const listing = picker.match(/function acceptFolderListing\([\s\S]*?\n  \}/)[0]
  assert.match(listing, /if \(!recovered && folderRememberedDirectory !== directory\)/)

  // Picking a wallpaper records its folder before the picker starts closing.
  assert.match(
    picker,
    /function chooseFolderImage\([\s\S]*?folderRememberedDirectory = folderDirectory[\s\S]*?saveWallpaperCommandState\(\)/
  )
})

test("qualifies shell palette references and avoids removed image-picker tokens", async () => {
  const { readdir } = require("node:fs/promises")
  const runtimeDir = dirname(JSON.parse(await read("manifest.json")).entryPoints.overlay)
  for (const file of await readdir(runtimeDir)) {
    if (!file.endsWith(".qml")) continue
    const source = await read(join(runtimeDir, file))
    assert.doesNotMatch(source, /(?<![\w.])Color\./, file)
    assert.doesNotMatch(source, /Commons\.Color\.imagePicker\.scrim/, file)
  }
})

test("theme discovery does not wait for the installation inventory", async () => {
  const { runInNewContext } = require("node:vm")
  const runtimeDir = dirname(JSON.parse(await read("manifest.json")).entryPoints.overlay)
  const source = await read(join(runtimeDir, "ImagePicker.qml"))
  const body = source.match(/function openCatalog\(\) \{([\s\S]*?)\n  \}/)[1]
  let loads = 0
  runInNewContext("(function() {" + body + "})()", {
    wallhavenMode: false,
    folderMode: false,
    iconsMode: false,
    iconsBrowseMode: false,
    catalogMode: false,
    themeManager: { themePickerActive: true, inventoryReady: false, refreshInventory: () => {} },
    themeCatalog: { load: () => loads++ }
  })
  assert.equal(loads, 1)
})

test("loads rows before choosing the selected index (issue #3)", async () => {
  const manifest = JSON.parse(await read("manifest.json"))
  const picker = await read(manifest.entryPoints.overlay)
  const body = picker.match(/function loadRows\(rows, reveal\) \{([\s\S]*?)\n  \}/)[1]
  const swap = body.indexOf("root.replaceImageArray(newImages)")
  const select = body.indexOf("root.selectedIndex = root.indexForSelectedImage(newImages)")
  assert.ok(swap >= 0 && select > swap, "loadRows must swap the rows in before it selects")
  // The real controller and carousel sync behind this order.
  assert.match(await read("tests/qml/theme-selection.qml"), /ThemeCollectionsController \{/)
})

test("loads theme catalog and Pling previews only from the stripped preview cache", async () => {
  const runtimeDir = dirname(JSON.parse(await read("manifest.json")).entryPoints.overlay)
  const picker = await read(join(runtimeDir, "ImagePicker.qml"))
  const controller = await read(join(runtimeDir, "RemotePreviewController.qml"))
  // Every card image is a local file; no mode passes a URL to Image.
  assert.match(
    picker,
    /source: item\.sourceActivated && item\.thumbnailPath && \(!root\.iconsMode \|\| root\.iconsBrowseMode\)\s+\? Util\.fileUrl\(item\.thumbnailPath\)\s+: ""/
  )
  assert.match(picker, /readonly property string thumbnailPath: root\.previewPathFor\(imageData\)/)
  assert.match(picker, /item\.previewUrl \? remotePreviews\.pathFor\(item\.previewUrl\)/)
  assert.match(
    picker,
    /RemotePreviewController \{\s+id: remotePreviews\s+commandPath: root\.pluginScriptPath\("wallpaper-catalog\.py"\)/
  )
  assert.match(
    controller,
    /WallpaperBrowserModel\.parsePreviewResponse\(result\.stdout, batch, root\.cacheHome\)/
  )
})

test("normalizes lists at the picker signal boundary before strict array guards", async () => {
  const runtimeDir = dirname(JSON.parse(await read("manifest.json")).entryPoints.overlay)
  const picker = await read(join(runtimeDir, "ImagePicker.qml"))
  assert.match(picker, /enterCatalog\(ImagePickerModel\.signalRows\(rows\)\)/)
  assert.match(picker, /acceptWallhavenResults\(ImagePickerModel\.signalRows\(rows\), append\)/)
  assert.match(picker, /acceptIconsBrowseResults\(ImagePickerModel\.signalRows\(rows\), append\)/)
  assert.match(picker, /applyMemberships\(themeId, ImagePickerModel\.signalRows\(rows\)\)/)
})
