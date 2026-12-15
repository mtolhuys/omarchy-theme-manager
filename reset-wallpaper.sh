#!/usr/bin/env bash
# Restore wallpaper defaults for a theme: delete the wallpapers Theme Manager
# installed under ~/.config/omarchy/backgrounds/<theme>/ (never the user's own),
# then apply a stock theme background.
#
# Usage: reset-wallpaper.sh <theme-name>
# Prints the restored stock background path on stdout.

set -euo pipefail

theme=${1:-}

if [[ -z $theme || $theme == */* || $theme == "." || $theme == ".." || ${#theme} -gt 255 ]]; then
  echo "Invalid theme name" >&2
  exit 1
fi

home=${HOME:-}
if [[ -z $home || $home != /* ]]; then
  echo "HOME is not absolute" >&2
  exit 1
fi

theme_dir=$home/.config/omarchy/backgrounds/$theme
stock_dir=$home/.local/state/omarchy/current/theme/backgrounds

# Remove the wallpapers Theme Manager installed for this theme. The directory
# is also where Omarchy keeps the user's own wallpapers, so delete-wallpapers.py
# deletes only files carrying the attribute publish-wallpaper.py set.
if [[ -d $theme_dir ]]; then
  script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
  # A wallpaper folder the helper will not open (a link in the path, or a
  # folder others can write to) holds nothing the plugin published, so the
  # reset deletes nothing there and still restores the stock background.
  python3 -B "$script_dir/delete-wallpapers.py" "$theme" all >/dev/null \
    || echo "Left the theme's wallpaper folder as it is." >&2
fi

mapfile -d '' -t bgs < <(
  find -L "$stock_dir" -maxdepth 1 -type f \
    \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' -o -iname '*.gif' \
    -o -iname '*.bmp' -o -iname '*.webp' \) -print0 2>/dev/null | sort -z
)

# Prefer a usable stock wallpaper (>=4KiB) so near-empty brand tiles are skipped.
stock=""
for candidate in "${bgs[@]+"${bgs[@]}"}"; do
  size=$(stat -c '%s' "$candidate" 2>/dev/null || echo 0)
  if [[ $size -ge 4096 ]]; then
    stock=$candidate
    break
  fi
done

if [[ -z $stock ]]; then
  echo "No stock theme background found for $theme" >&2
  exit 1
fi

omarchy-theme-bg-set "$stock"
printf '%s\n' "$stock"
