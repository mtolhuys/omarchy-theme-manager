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
        'source "$1" && install_content_id=42 && install_theme_dir "$2"',
        "bash",
        helper,
        source
      ],
      {
        encoding: "utf8",
        env: { PATH: "/usr/bin", HOME: home, XDG_DATA_HOME: join(home, "data") }
      }
    )
  return { home, iconsRoot, pack, install, cleanup: () => rmSync(home, { recursive: true }) }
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
