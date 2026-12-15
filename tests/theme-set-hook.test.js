const test = require("node:test")
const assert = require("node:assert/strict")
const { execFileSync } = require("node:child_process")
const {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  chmodSync,
  rmSync
} = require("node:fs")
const { join } = require("node:path")
const { tmpdir } = require("node:os")
const process = require("node:process")

const hook = join(process.cwd(), "hooks/theme-set.d/50-theme-manager-memory")
const pluginId = "io.github.mtolhuys.theme-manager"

// The hook acts only while the plugin is installed and the shell reports it
// enabled. The sandbox installs it and answers listPlugins through a stand-in
// omarchy-shell that prints $HOME/shell-plugins.json, or fails without it.
const setShellPlugins = (home, plugins) =>
  writeFileSync(join(home, "shell-plugins.json"), JSON.stringify(plugins))

const sandbox = () => {
  const home = mkdtempSync(join(tmpdir(), "theme-set-hook-"))
  mkdirSync(join(home, "wallpapers"), { recursive: true })
  writeFileSync(join(home, "wallpapers/remembered.png"), "not really a png")
  const pluginDir = join(home, ".config/omarchy/plugins", pluginId)
  mkdirSync(pluginDir, { recursive: true })
  writeFileSync(join(pluginDir, "manifest.json"), JSON.stringify({ id: pluginId }))
  const binDir = join(home, ".local/share/omarchy/bin")
  mkdirSync(binDir, { recursive: true })
  const shell = join(binDir, "omarchy-shell")
  writeFileSync(
    shell,
    '#!/usr/bin/bash\n[[ "$1 $2" == "shell listPlugins" ]] || exit 1\nexec cat "$HOME/shell-plugins.json"\n'
  )
  chmodSync(shell, 0o755)
  setShellPlugins(home, [
    { id: "omarchy.bar", enabled: true },
    { id: pluginId, enabled: true }
  ])
  return home
}

// The hook is not started by Run, so it is handed the environment a theme
// switch leaves it: nothing it needs beyond HOME.
const runHook = (home, themeName, extra = {}) =>
  execFileSync(hook, [themeName], {
    encoding: "utf8",
    env: { PATH: "/usr/bin", HOME: home, LANG: "C.UTF-8", ...extra }
  })

const memory = (home, wallpaper) => ({
  version: 1,
  themes: { catppuccin: { wallpaper: join(home, wallpaper), icons: "Papirus" } }
})

const writeState = (home, base, value) => {
  mkdirSync(base, { recursive: true })
  writeFileSync(join(base, "theme-manager-memory.json"), JSON.stringify(value))
}

const appliedIcons = (home) => {
  const path = join(home, ".local/state/omarchy/current/theme/icons.theme")
  return existsSync(path) ? readFileSync(path, "utf8").trim() : ""
}

test("restores a remembered theme from the private state root", () => {
  const home = sandbox()
  writeState(home, join(home, ".local/state", pluginId), memory(home, "wallpapers/remembered.png"))

  runHook(home, "catppuccin")
  assert.equal(appliedIcons(home), "Papirus")
})

// 0.8.x kept the file under ~/.config/omarchy. A theme switch between the
// upgrade and the picker's next start still has to find it there.
test("falls back to the 0.8.x location until the picker has migrated", () => {
  const home = sandbox()
  writeState(home, join(home, ".config/omarchy"), memory(home, "wallpapers/remembered.png"))

  runHook(home, "catppuccin")
  assert.equal(appliedIcons(home), "Papirus")
})

test("prefers the private root once both files exist", () => {
  const home = sandbox()
  writeState(home, join(home, ".config/omarchy"), {
    version: 1,
    themes: { catppuccin: { icons: "Stale-legacy" } }
  })
  writeState(home, join(home, ".local/state", pluginId), memory(home, "wallpapers/remembered.png"))

  runHook(home, "catppuccin")
  assert.equal(appliedIcons(home), "Papirus")
})

test("honours XDG_STATE_HOME for the private root", () => {
  const home = sandbox()
  const stateHome = join(home, "elsewhere/state")
  writeState(home, join(stateHome, pluginId), memory(home, "wallpapers/remembered.png"))

  runHook(home, "catppuccin", { XDG_STATE_HOME: stateHome })
  assert.equal(appliedIcons(home), "Papirus")
})

// The NUL this test used to guard against is stripped out of a bash pattern,
// which left `**` behind and rejected every theme name, so nothing was ever
// restored. The guard has to reject the unsafe names and only those.
test("rejects unsafe theme names without rejecting ordinary ones", () => {
  const home = sandbox()
  writeState(home, join(home, ".local/state", pluginId), {
    version: 1,
    themes: {
      catppuccin: { icons: "Papirus" },
      "../escape": { icons: "Traversal" },
      "a/b": { icons: "Slash" }
    }
  })

  for (const unsafe of ["../escape", "a/b", "has\tcontrol"]) {
    runHook(home, unsafe)
    assert.equal(appliedIcons(home), "", unsafe + " must restore nothing")
  }

  runHook(home, "catppuccin")
  assert.equal(appliedIcons(home), "Papirus")
})

// Run gives a child PATH=/usr/bin, and Omarchy's commands are not there. The
// hook resolves omarchy-theme-bg-set from OMARCHY_PATH by absolute path rather
// than reopening PATH, so a dev-linked checkout is found as well as a normal
// install.
const fakeBgSet = (home, binDir) => {
  mkdirSync(binDir, { recursive: true })
  const script = join(binDir, "omarchy-theme-bg-set")
  writeFileSync(script, `#!/usr/bin/bash\nprintf '%s\\n' "$1" > ${join(home, "bg-set-called")}\n`)
  chmodSync(script, 0o755)
}

const bgSetArgument = (home) => {
  const path = join(home, "bg-set-called")
  return existsSync(path) ? readFileSync(path, "utf8").trim() : ""
}

test("restores the remembered wallpaper through OMARCHY_PATH's bin", () => {
  const home = sandbox()
  const omarchyPath = join(home, "Projects/omarchy/core")
  fakeBgSet(home, join(omarchyPath, "bin"))
  writeState(home, join(home, ".local/state", pluginId), memory(home, "wallpapers/remembered.png"))

  runHook(home, "catppuccin", { OMARCHY_PATH: omarchyPath })
  assert.equal(bgSetArgument(home), join(home, "wallpapers/remembered.png"))
})

test("falls back to the normal install path when OMARCHY_PATH is unset", () => {
  const home = sandbox()
  fakeBgSet(home, join(home, ".local/share/omarchy/bin"))
  writeState(home, join(home, ".local/state", pluginId), memory(home, "wallpapers/remembered.png"))

  runHook(home, "catppuccin")
  assert.equal(bgSetArgument(home), join(home, "wallpapers/remembered.png"))
})

test("does not restore a remembered wallpaper whose file is gone", () => {
  const home = sandbox()
  fakeBgSet(home, join(home, ".local/share/omarchy/bin"))
  writeState(home, join(home, ".local/state", pluginId), memory(home, "wallpapers/vanished.png"))

  runHook(home, "catppuccin")
  assert.equal(bgSetArgument(home), "")
})

test("succeeds with nothing remembered and no state file at all", () => {
  const home = sandbox()
  runHook(home, "catppuccin")
  assert.equal(appliedIcons(home), "")
})

// omarchy plugin remove and disable leave the copied hook behind, so the hook
// itself has to stop acting once the plugin is gone or off.
test("does nothing once the plugin has been removed", () => {
  const home = sandbox()
  fakeBgSet(home, join(home, ".local/share/omarchy/bin"))
  writeState(home, join(home, ".local/state", pluginId), memory(home, "wallpapers/remembered.png"))
  rmSync(join(home, ".config/omarchy/plugins", pluginId), { recursive: true })

  runHook(home, "catppuccin")
  assert.equal(appliedIcons(home), "")
  assert.equal(bgSetArgument(home), "")
})

test("does nothing while the plugin is disabled", () => {
  const home = sandbox()
  fakeBgSet(home, join(home, ".local/share/omarchy/bin"))
  writeState(home, join(home, ".local/state", pluginId), memory(home, "wallpapers/remembered.png"))
  setShellPlugins(home, [{ id: pluginId, enabled: false }])

  runHook(home, "catppuccin")
  assert.equal(appliedIcons(home), "")
  assert.equal(bgSetArgument(home), "")
})

test("does nothing when the shell cannot say the plugin is enabled", () => {
  const home = sandbox()
  writeState(home, join(home, ".local/state", pluginId), memory(home, "wallpapers/remembered.png"))

  rmSync(join(home, "shell-plugins.json"))
  runHook(home, "catppuccin")
  assert.equal(appliedIcons(home), "", "shell not answering")

  writeFileSync(join(home, "shell-plugins.json"), "not json")
  runHook(home, "catppuccin")
  assert.equal(appliedIcons(home), "", "unreadable answer")

  setShellPlugins(home, [{ id: "omarchy.bar", enabled: true }])
  runHook(home, "catppuccin")
  assert.equal(appliedIcons(home), "", "plugin not listed")
})
