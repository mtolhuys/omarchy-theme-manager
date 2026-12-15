const test = require("node:test")
const assert = require("node:assert/strict")
const { spawnSync } = require("node:child_process")
const {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync
} = require("node:fs")
const { tmpdir } = require("node:os")
const { join } = require("node:path")
const process = require("node:process")

const helper = join(process.cwd(), "icons-browse.sh")
const marker = ".omarchy-theme-manager-install"

// Source icons-browse.sh for its functions and install one extracted theme
// directory, the step that publishes into the user's icon directory.
const harness = () => {
  const home = mkdtempSync(join(tmpdir(), "icons-install-"))
  const iconsRoot = join(home, "data", "icons")
  const pack = (name, body) => {
    const dir = join(home, "extract", name)
    mkdirSync(join(dir, "apps"), { recursive: true })
    writeFileSync(join(dir, "index.theme"), `[Icon Theme]\nName=${name}\n`)
    writeFileSync(join(dir, "apps", "a.svg"), body)
    return dir
  }
  const install = (source) =>
    spawnSync(
      "/usr/bin/bash",
      [
        "-c",
        'source "$1" && install_content_id=42 && install_theme_dir "$2" && printf "%s\\n" "${installed_names[@]}"',
        "bash",
        helper,
        source
      ],
      {
        encoding: "utf8",
        env: { PATH: "/usr/bin", HOME: home, XDG_DATA_HOME: join(home, "data") }
      }
    )
  // Run any snippet against the sourced helper in the same sandbox.
  const shell = (snippet, ...args) =>
    spawnSync("/usr/bin/bash", ["-c", 'source "$1"; shift; ' + snippet, "bash", helper, ...args], {
      encoding: "utf8",
      env: { PATH: "/usr/bin", HOME: home, XDG_DATA_HOME: join(home, "data") }
    })
  return {
    home,
    iconsRoot,
    pack,
    install,
    shell,
    cleanup: () => rmSync(home, { recursive: true })
  }
}

test("installs a new icon theme with Theme Manager's marker", () => {
  const h = harness()
  try {
    const result = h.install(h.pack("Pack", "<svg/>"))
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout.trim(), "Pack")
    assert.equal(readFileSync(join(h.iconsRoot, "Pack", "apps", "a.svg"), "utf8"), "<svg/>")
    assert.match(readFileSync(join(h.iconsRoot, "Pack", marker), "utf8"), /pling:42/)
    assert.deepEqual(readdirSync(h.iconsRoot), ["Pack"], "no staging directory is left")
  } finally {
    h.cleanup()
  }
})

test("leaves an icon theme it did not install in place", () => {
  const h = harness()
  try {
    const mine = join(h.iconsRoot, "Pack")
    mkdirSync(mine, { recursive: true })
    writeFileSync(join(mine, "index.theme"), "[Icon Theme]\nName=Mine\n")

    const result = h.install(h.pack("Pack", "<svg/>"))
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /not installed by Theme Manager, so it was left in place/)
    assert.equal(readFileSync(join(mine, "index.theme"), "utf8"), "[Icon Theme]\nName=Mine\n")
    assert.equal(existsSync(join(mine, "apps")), false)
    assert.deepEqual(readdirSync(h.iconsRoot), ["Pack"])
  } finally {
    h.cleanup()
  }
})

test("leaves a link at the theme's name in place", () => {
  const h = harness()
  try {
    const elsewhere = join(h.home, "elsewhere")
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, marker), "planted\n")
    mkdirSync(h.iconsRoot, { recursive: true })
    symlinkSync(elsewhere, join(h.iconsRoot, "Pack"))

    const result = h.install(h.pack("Pack", "<svg/>"))
    assert.notEqual(result.status, 0)
    assert.equal(lstatSync(join(h.iconsRoot, "Pack")).isSymbolicLink(), true)
    assert.equal(readlinkSync(join(h.iconsRoot, "Pack")), elsewhere)
    assert.deepEqual(readdirSync(elsewhere), [marker])
  } finally {
    h.cleanup()
  }
})

test("replaces an icon theme it installed itself", () => {
  const h = harness()
  try {
    assert.equal(h.install(h.pack("Pack", "<svg>old</svg>")).status, 0)
    rmSync(join(h.home, "extract"), { recursive: true })
    const result = h.install(h.pack("Pack", "<svg>new</svg>"))
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(join(h.iconsRoot, "Pack", "apps", "a.svg"), "utf8"), "<svg>new</svg>")
    assert.deepEqual(readdirSync(h.iconsRoot), ["Pack"], "no previous copy is left")
  } finally {
    h.cleanup()
  }
})

test("installs only a pack's outermost themes, never a nested index.theme", () => {
  const h = harness()
  try {
    let dir = join(h.home, "extract", "Outer")
    for (let depth = 0; depth < 5; depth++) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, "index.theme"), "[Icon Theme]\nName=Nested\n")
      dir = join(dir, "inner" + depth)
    }
    mkdirSync(join(h.home, "extract", "Sibling"), { recursive: true })
    writeFileSync(join(h.home, "extract", "Sibling", "index.theme"), "[Icon Theme]\nName=Sibling\n")

    const result = h.shell(
      'install_content_id=42; top_level_theme_dirs "$1" | tr "\\0" "\\n" | sed "s|^$1/||"',
      join(h.home, "extract")
    )
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.stdout.trim().split("\n").sort(), ["Outer", "Sibling"])
  } finally {
    h.cleanup()
  }
})

test("installs at most max_pack_themes themes from one pack", () => {
  const h = harness()
  try {
    for (let index = 0; index < 5; index++) h.pack("T" + index, "<svg/>")
    const result = h.shell(
      'max_pack_themes=3; top_level_theme_dirs "$1" | tr "\\0" "\\n"',
      join(h.home, "extract")
    )
    assert.equal(result.stdout.trim().split("\n").length, 3)
    assert.match(result.stderr, /more than 3 themes/)
  } finally {
    h.cleanup()
  }
})

test("puts the previous theme back when a replacement is interrupted", () => {
  const h = harness()
  try {
    assert.equal(h.install(h.pack("Pack", "<svg>old</svg>")).status, 0)
    // As if TERM arrived between moving the old copy aside and publishing.
    const result = h.shell(
      `install_target="$1/Pack"
       install_previous=$(mktemp -d "$1/.theme-manager-previous.XXXXXX")
       install_stage=$(mktemp -d "$1/.theme-manager-stage.XXXXXX")
       mv -T "$1/Pack" "$install_previous/theme"
       restore_install_state`,
      h.iconsRoot
    )
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(join(h.iconsRoot, "Pack", "apps", "a.svg"), "utf8"), "<svg>old</svg>")
    assert.deepEqual(readdirSync(h.iconsRoot), ["Pack"])
  } finally {
    h.cleanup()
  }
})

test("sweeps what a killed install left behind on the next run", () => {
  const h = harness()
  try {
    assert.equal(h.install(h.pack("Pack", "<svg>old</svg>")).status, 0)
    const stage = join(h.iconsRoot, ".theme-manager-stage.abc123")
    mkdirSync(join(stage, "apps"), { recursive: true })
    const previous = join(h.iconsRoot, ".theme-manager-previous.def456")
    mkdirSync(previous)
    // KILL between the two renames: the old copy is aside, the name is free.
    const { renameSync } = require("node:fs")
    renameSync(join(h.iconsRoot, "Pack"), join(previous, "theme"))
    writeFileSync(join(previous, "name"), "Pack\n")
    // A user's own hidden folder of a similar name is not ours to touch.
    mkdirSync(join(h.iconsRoot, ".theme-manager-mine"))

    const result = h.shell("sweep_install_leftovers")
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(readdirSync(h.iconsRoot).sort(), [".theme-manager-mine", "Pack"])
    assert.equal(readFileSync(join(h.iconsRoot, "Pack", "apps", "a.svg"), "utf8"), "<svg>old</svg>")
  } finally {
    h.cleanup()
  }
})

test("keeps the old theme and its copy when publishing the new one fails", () => {
  const h = harness()
  try {
    assert.equal(h.install(h.pack("Pack", "<svg>old</svg>")).status, 0)
    // Every rename into the theme's name fails: publishing the new copy and
    // putting the old one back. The old copy must survive in its previous
    // directory, and the next install's sweep puts it back.
    const result = h.shell(
      `blocked="$1/Pack"
       mv() { [[ \${@: -1} == "$blocked" ]] && return 1; command mv "$@"; }
       install_content_id=42
       install_theme_dir "$2"`,
      h.iconsRoot,
      h.pack("Pack", "<svg>new</svg>")
    )
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Could not publish icon theme Pack/)
    assert.match(result.stderr, /Could not put back icon theme Pack/)
    const previous = readdirSync(h.iconsRoot).filter((name) =>
      name.startsWith(".theme-manager-previous.")
    )
    assert.equal(previous.length, 1)
    assert.equal(
      readFileSync(join(h.iconsRoot, previous[0], "theme", "apps", "a.svg"), "utf8"),
      "<svg>old</svg>"
    )
    assert.equal(h.shell("sweep_install_leftovers").status, 0)
    assert.equal(readFileSync(join(h.iconsRoot, "Pack", "apps", "a.svg"), "utf8"), "<svg>old</svg>")
    assert.deepEqual(readdirSync(h.iconsRoot), ["Pack"])
  } finally {
    h.cleanup()
  }
})

test("refuses a pack whose themes together exceed the install budget", () => {
  const h = harness()
  try {
    h.pack("One", "x".repeat(6000))
    h.pack("Two", "x".repeat(6000))
    const result = h.shell(
      'max_install_bytes=10000; install_content_id=42; install_extracted_themes "$1"',
      join(h.home, "extract")
    )
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /larger than/)
    assert.equal(existsSync(h.iconsRoot), false, "nothing was copied")
  } finally {
    h.cleanup()
  }
})

test("picks theme directories by NUL-separated path, never outside the pack", () => {
  const h = harness()
  try {
    // A directory name with a newline, as a hostile archive could carry if the
    // extractor let it through: its tail must not become a theme of its own.
    const outside = join(h.home, "outside")
    mkdirSync(outside)
    writeFileSync(join(outside, "index.theme"), "[Icon Theme]\nName=Outside\n")
    const odd = join(h.home, "extract", "a\n" + outside)
    mkdirSync(odd, { recursive: true })
    writeFileSync(join(odd, "index.theme"), "[Icon Theme]\nName=Odd\n")
    h.pack("Pack", "<svg/>")
    const result = h.shell('top_level_theme_dirs "$1" | tr "\\0" "|"', join(h.home, "extract"))
    assert.equal(result.status, 0, result.stderr)
    const dirs = result.stdout.split("|").filter(Boolean)
    assert.equal(dirs.includes(outside), false)
    assert.ok(dirs.every((dir) => dir.startsWith(join(h.home, "extract") + "/")))
    assert.ok(dirs.includes(join(h.home, "extract", "Pack")))
  } finally {
    h.cleanup()
  }
})
