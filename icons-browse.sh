#!/usr/bin/env bash
# Browse / install icon themes via Pling gnome-look.org OCS API (category 132).
# Network stays in this helper — QML never curls.
set -euo pipefail

api_base=${OMARCHY_ICONS_OCS_API:-https://api.gnome-look.org/ocs/v1}
category_id=${OMARCHY_ICONS_OCS_CATEGORY:-132}
pagesize_default=24
max_pagesize=48
max_search_bytes=$((2 * 1024 * 1024))
max_download_bytes=$((200 * 1024 * 1024))
cache_dir=${XDG_CACHE_HOME:-$HOME/.cache}/omarchy-theme-manager/icons-browse
icons_root=${XDG_DATA_HOME:-$HOME/.local/share}/icons

# Scratch paths owned by the running command; the EXIT trap removes them.
search_tmp=""
install_work=""
install_stage=""
install_previous=""
install_target=""
installed_names=()
max_pack_themes=32
max_install_bytes=$((1024 * 1024 * 1024))

# Written into every icon theme directory this helper installs. An existing
# directory is replaced only when it carries this marker; any other theme of
# the same name is the user's and is left in place.
install_marker=.omarchy-theme-manager-install
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)

usage() {
  cat >&2 <<'USAGE'
Usage:
  icons-browse.sh search [--query TEXT] [--sort new|down|high] [--page N] [--pagesize N]
  icons-browse.sh install <content_id> [--file-index N]
USAGE
  exit 2
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Required command not found: $1" >&2
    exit 127
  }
}

is_uint() {
  [[ ${1:-} =~ ^[0-9]+$ ]]
}

die() {
  echo "$1" >&2
  exit "${2:-1}"
}

normalize_sort() {
  case ${1:-new} in
    new | newest) printf '%s\n' new ;;
    down | downloads | download) printf '%s\n' down ;;
    high | score) printf '%s\n' high ;;
    *)
      echo "Unsupported sort mode: $1 (use new, down, or high)" >&2
      exit 2
      ;;
  esac
}

ocs_get() {
  local url=$1
  local destination=$2
  local max_bytes=$3

  curl --fail --location --silent --show-error \
    --proto '=https' --max-filesize "$max_bytes" \
    --connect-timeout 10 --max-time 60 \
    -H 'Accept: application/json' \
    --output "$destination" "$url"
}

file_size() {
  stat -c '%s' "$1"
}

safe_content_id() {
  [[ ${1:-} =~ ^[0-9]{1,12}$ ]]
}

# --- search ------------------------------------------------------------------

search_query=""
search_sort=new
search_page=0
search_pagesize=$pagesize_default

set_search_option() {
  case $1 in
    --query) search_query=$2 ;;
    --sort) search_sort=$(normalize_sort "$2") ;;
    --page) search_page=$2 ;;
    --pagesize) search_pagesize=$2 ;;
    *) usage ;;
  esac
}

parse_search_args() {
  while (($# > 0)); do
    set_search_option "$1" "${2:-}"
    shift 2
  done
}

validate_search_paging() {
  is_uint "$search_page" || die "--page must be a non-negative integer" 2
  is_uint "$search_pagesize" || die "--pagesize must be a positive integer" 2
  if ((search_pagesize < 1 || search_pagesize > max_pagesize)); then
    die "--pagesize must be between 1 and $max_pagesize" 2
  fi
}

# Bound and strip control characters from the search query.
sanitize_query() {
  printf '%s' "$1" | tr -d '\000-\037\177' | head -c 120
}

search_url() {
  local encoded_query
  encoded_query=$(jq -rn --arg q "$search_query" '$q|@uri')
  local api_pagesize=$search_pagesize
  if ((api_pagesize < 10)); then
    api_pagesize=10
  fi
  local url="${api_base}/content/data?categories=${category_id}&sortmode=${search_sort}&pagesize=${api_pagesize}&page=${search_page}&format=json"
  if [[ -n $search_query ]]; then
    url+="&search=${encoded_query}"
  fi
  printf '%s\n' "$url"
}

fetch_search_payload() {
  local url=$1
  local destination=$2
  if ! ocs_get "$url" "$destination" "$max_search_bytes"; then
    die "Icon catalog search failed."
  fi
  if [[ $(file_size "$destination") -gt $max_search_bytes ]]; then
    die "Icon catalog search response exceeds the safe size limit."
  fi
}

# jq variables are supplied with --arg/--argjson when this literal is evaluated.
# shellcheck disable=SC2016
search_result_filter='
  if (.status != "ok")
     or ((.data | type) != "array")
     or ((.data | length) > $maxItems)
  then
    error("unexpected OCS search payload")
  else
    {
      source: "gnome-look-ocs",
      apiBase: $apiBase,
      category: 132,
      query: $query,
      sort: $sort,
      page: $page,
      pagesize: $pagesize,
      totalitems: ((.totalitems | tonumber?) // 0),
      itemsperpage: ((.itemsperpage | tonumber?) // $pagesize),
      items: [
        .data[]
        | select(((.typeid | tonumber?) // 0) == 132 or (.xdg_type // "") == "icons")
        | {
            id: (.id | tostring),
            name: ((.name // "") | tostring | .[0:160]),
            summary: ((.summary // "") | tostring | .[0:280]),
            version: ((.version // "") | tostring | .[0:40]),
            downloads: ((.downloads | tonumber?) // 0),
            score: ((.score | tonumber?) // 0),
            personid: ((.personid // "") | tostring | .[0:80]),
            detailpage: ((.detailpage // "") | tostring | .[0:240]),
            previewUrl: ((.previewpic1 // "") | tostring | .[0:512]),
            downloadName: ((.downloadname1 // "") | tostring | .[0:160]),
            downloadSize: ((.downloadsize1 | tonumber?) // 0)
          }
        | select(.id | test("^[0-9]{1,12}$"))
      ][0:$pagesize]
    }
  end
'

render_search_result() {
  jq -e \
    --argjson maxItems "$max_pagesize" \
    --arg apiBase "$api_base" \
    --arg sort "$search_sort" \
    --argjson page "$search_page" \
    --argjson pagesize "$search_pagesize" \
    --arg query "$search_query" \
    "$search_result_filter" "$1"
}

cmd_search() {
  parse_search_args "$@"
  validate_search_paging
  search_query=$(sanitize_query "$search_query")

  mkdir -p "$cache_dir"
  search_tmp=$(mktemp "$cache_dir/.search.XXXXXX")
  trap 'rm -f "${search_tmp:-}"' EXIT

  fetch_search_payload "$(search_url)" "$search_tmp"
  render_search_result "$search_tmp"
}

# --- archives ----------------------------------------------------------------

archive_kind() {
  case $(file -b --mime-type "$1") in
    application/gzip | application/x-gzip | application/x-tar | application/x-gtar | application/x-xz | application/x-bzip2 | application/zstd)
      printf '%s\n' tar
      ;;
    application/zip | application/x-zip-compressed)
      printf '%s\n' zip
      ;;
    *)
      echo "Unsupported icon theme archive type." >&2
      return 1
      ;;
  esac
}

extract_archive() {
  local packed=$1
  local unpack_root=$2
  mkdir -p "$unpack_root"

  local kind
  kind=$(archive_kind "$packed") || return 1

  # extract-icons.py, shipped with the plugin, reads the downloaded archive as
  # data: it counts the members and their expanded bytes before it writes
  # anything, keeps every member inside unpack_root, and counts again while
  # writing. Nothing from the archive is executed.
  python3 -I -B "$script_dir/extract-icons.py" "$kind" "$packed" "$unpack_root"
}

# --- theme directories ---------------------------------------------------------

theme_name_from_index() {
  local index=$1
  awk -F= '
    BEGIN { in_theme=0 }
    /^\[Icon Theme\]/ { in_theme=1; next }
    /^\[/ { in_theme=0 }
    in_theme && $1 ~ /^Name[[:space:]]*$/ {
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", $2)
      print $2
      exit
    }
  ' "$index"
}

safe_theme_dirname() {
  local name=$1
  [[ $name =~ ^[A-Za-z0-9][A-Za-z0-9._+-]*$ ]] || return 1
  [[ $name != default && $name != hicolor ]] || return 1
  [[ ${#name} -le 255 ]] || return 1
  return 0
}

# The folder name when it is safe, otherwise a sanitized display name.
resolve_target_name() {
  local source_dir=$1
  local index=$2
  local folder_name=${source_dir##*/}
  if safe_theme_dirname "$folder_name"; then
    printf '%s\n' "$folder_name"
    return 0
  fi
  local display_name
  display_name=$(theme_name_from_index "$index")
  if [[ -n $display_name ]]; then
    printf '%s' "$display_name" | tr ' ' '-' | tr -cd 'A-Za-z0-9._+-'
    printf '\n'
    return 0
  fi
  printf '%s\n' "$folder_name"
}

# Drop any symlink that escapes the install root.
prune_escaping_symlinks() {
  local target=$1
  find "$target" -type l -print0 | while IFS= read -r -d '' link; do
    local resolved
    if ! resolved=$(readlink -f "$link" 2>/dev/null); then
      rm -f "$link"
      continue
    fi
    case $resolved in
      "$target" | "$target"/*) ;;
      *) rm -f "$link" ;;
    esac
  done
}

# Put back a theme whose replacement did not complete, and drop the scratch
# copies. Called from the EXIT trap (TERM, INT and HUP exit through it) and
# when a step fails, so a run that is stopped (Run's deadline sends TERM)
# leaves the icon directory as it was. A KILL cannot be trapped:
# sweep_install_leftovers handles that on the next install.
restore_install_state() {
  if [[ -n $install_previous ]]; then
    if [[ -n $install_target && ! -e $install_target && ! -L $install_target && -d $install_previous/theme ]]; then
      mv -T -- "$install_previous/theme" "$install_target" || true
    fi
    # The previous copy is deleted only once it is back in place; if putting
    # it back failed, it stays for the next install's sweep to restore.
    if [[ ! -e $install_previous/theme ]]; then
      rm -rf -- "$install_previous"
    else
      echo "Could not put back icon theme ${install_target##*/}; it is kept in $install_previous." >&2
    fi
  fi
  if [[ -n $install_stage ]]; then
    rm -rf -- "$install_stage"
  fi
  install_previous=""
  install_stage=""
  install_target=""
}

# Leftovers of a run that was killed outright: staging copies are removed, and
# a previous copy is put back when its theme is missing, else removed. Only
# directories this helper names are touched, never a link.
sweep_install_leftovers() {
  [[ -d $icons_root && ! -L $icons_root ]] || return 0
  local leftover name
  for leftover in "$icons_root"/.theme-manager-stage.* "$icons_root"/.theme-manager-previous.*; do
    [[ -d $leftover && ! -L $leftover ]] || continue
    if [[ $leftover == */.theme-manager-previous.* && -d $leftover/theme && ! -L $leftover/theme && -f $leftover/name ]]; then
      name=$(head -c 256 "$leftover/name")
      if safe_theme_dirname "$name" && [[ ! -e $icons_root/$name && ! -L $icons_root/$name ]]; then
        mv -T -- "$leftover/theme" "$icons_root/$name" || continue
      fi
    fi
    rm -rf -- "$leftover"
  done
}

# Install one extracted theme directory as $icons_root/<name>; appends the name
# to installed_names. Returns non-zero, leaving the icon directory unchanged,
# when the name is taken by a theme this helper did not install or a step
# fails.
install_theme_dir() {
  local source_dir=$1
  local index=$source_dir/index.theme
  [[ -f $index ]] || return 1

  local target_name
  target_name=$(resolve_target_name "$source_dir" "$index")
  safe_theme_dirname "$target_name" || {
    echo "Icon theme name is unsafe: $target_name" >&2
    return 1
  }

  mkdir -p "$icons_root" || return 1
  local target=$icons_root/$target_name
  local replacing=0
  if [[ -e $target || -L $target ]]; then
    if [[ -L $target || ! -d $target || -L $target/$install_marker || ! -f $target/$install_marker ]]; then
      echo "An icon theme named $target_name is already installed and was not installed by Theme Manager, so it was left in place." >&2
      return 1
    fi
    replacing=1
  fi

  # Build the new copy beside the target and publish it by rename, so the
  # target is never half-copied and nothing is deleted before the new copy
  # is in place.
  install_target=$target
  install_stage=$(mktemp -d "$icons_root/.theme-manager-stage.XXXXXX") || {
    install_target=""
    return 1
  }
  # Copy contents, never follow absolute symlinks out of the tree.
  if ! cp -a --no-preserve=ownership "$source_dir"/. "$install_stage"/ \
    || ! prune_escaping_symlinks "$install_stage" \
    || ! rm -rf -- "${install_stage:?}/$install_marker" \
    || ! printf 'io.github.mtolhuys.theme-manager pling:%s\n' "$install_content_id" >"$install_stage/$install_marker" \
    || ! chmod 0755 "$install_stage"; then
    echo "Could not copy icon theme $target_name." >&2
    restore_install_state
    return 1
  fi

  if ((replacing)); then
    if ! install_previous=$(mktemp -d "$icons_root/.theme-manager-previous.XXXXXX") \
      || ! printf '%s\n' "$target_name" >"$install_previous/name" \
      || ! mv -T -- "$target" "$install_previous/theme"; then
      echo "Could not replace icon theme $target_name." >&2
      restore_install_state
      return 1
    fi
  fi
  if ! mv -T -- "$install_stage" "$target"; then
    echo "Could not publish icon theme $target_name." >&2
    restore_install_state
    return 1
  fi
  install_stage=""
  if [[ -n $install_previous ]]; then
    rm -rf -- "$install_previous"
    install_previous=""
  fi
  install_target=""

  installed_names+=("$target_name")
}

# --- install -------------------------------------------------------------------

install_file_index=1
install_content_id=""

parse_install_args() {
  while (($# > 0)); do
    case $1 in
      --file-index)
        install_file_index=${2:-}
        shift 2
        ;;
      *)
        usage
        ;;
    esac
  done
}

validate_install_args() {
  safe_content_id "$1" || die "Invalid content id." 2
  if ! is_uint "$install_file_index" || ((install_file_index < 1 || install_file_index > 20)); then
    die "--file-index must be between 1 and 20" 2
  fi
}

fetch_download_meta() {
  local content_id=$1
  local meta=$2
  local url="${api_base}/content/download/${content_id}/${install_file_index}?format=json"
  ocs_get "$url" "$meta" 65536 || die "Could not resolve icon theme download link."
}

download_link_from_meta() {
  jq -er '
    if (.status != "ok")
       or ((.data | type) != "array")
       or ((.data | length) < 1)
       or ((.data[0].downloadlink | type) != "string")
       or ((.data[0].downloadlink | length) < 12)
    then error("unexpected OCS download payload")
    else .data[0].downloadlink
    end
  ' "$1"
}

archive_name_from_meta() {
  local file_name
  file_name=$(jq -r '
    ((.data[0].downloadlink // "") | split("/") | last) as $fromLink
    | if ($fromLink | length) > 0 then $fromLink else "icon-theme-archive" end
  ' "$1")
  file_name=${file_name%%\?*}
  file_name=$(printf '%s' "$file_name" | tr -cd 'A-Za-z0-9._+-')
  [[ -n $file_name ]] || file_name=icon-theme-archive
  printf '%s\n' "$file_name"
}

require_download_host() {
  if [[ ! $1 =~ ^https://files[0-9]+\.pling\.com/ ]] \
    && [[ ! $1 =~ ^https://dl\.opendesktop\.org/ ]]; then
    die "Refusing unexpected download host."
  fi
}

download_archive() {
  local download_link=$1
  local archive=$2
  if ! curl --fail --location --silent --show-error \
    --proto '=https' --max-filesize "$max_download_bytes" \
    --connect-timeout 10 --max-time 180 \
    --output "$archive" "$download_link"; then
    die "Icon theme download failed."
  fi
  if [[ $(file_size "$archive") -le 64 ]]; then
    die "Downloaded icon theme archive is empty."
  fi
}

# A pack installs its outermost theme directories only: an index.theme inside
# a theme already chosen is part of that theme, not a theme of its own, so a
# pack cannot copy one subtree many times over. At most max_pack_themes.
top_level_theme_dirs() {
  local extract_dir=$1
  local index_path theme_dir chosen nested count=0
  local -a chosen_dirs=()
  while IFS= read -r -d '' index_path; do
    theme_dir=${index_path%/index.theme}
    # Paths are NUL-separated, and each must still be a directory of the pack.
    [[ $theme_dir == "$extract_dir"/* && $theme_dir != *$'\n'* ]] || continue
    nested=0
    for chosen in "${chosen_dirs[@]+"${chosen_dirs[@]}"}"; do
      if [[ $theme_dir == "$chosen"/* ]]; then
        nested=1
        break
      fi
    done
    ((nested)) && continue
    if ((count >= max_pack_themes)); then
      echo "Icon theme archive holds more than $max_pack_themes themes; installing the first $max_pack_themes." >&2
      break
    fi
    chosen_dirs+=("$theme_dir")
    count=$((count + 1))
    printf '%s\0' "$theme_dir"
  done < <(find -P "$extract_dir" -type f -name index.theme -printf '%d %p\0' | LC_ALL=C sort -z -n -s -k1,1 | cut -z -d' ' -f2-)
}

# Runs in this shell, not a subshell, so the trap sees what it publishes.
install_extracted_themes() {
  local extract_dir=$1
  local -a theme_dirs=()
  mapfile -d '' -t theme_dirs < <(top_level_theme_dirs "$extract_dir")
  # What will be copied, counted before the first copy: the chosen directories
  # do not overlap and links are copied as links, so this is what the install
  # writes, and it must fit the same budget as the extraction.
  if ((${#theme_dirs[@]} > 0)); then
    local install_bytes
    install_bytes=$(du -s -c -b -P -- "${theme_dirs[@]}" | tail -n 1 | cut -f1) || return 1
    if ! is_uint "$install_bytes" || ((install_bytes > max_install_bytes)); then
      echo "Icon themes in this archive are larger than $((max_install_bytes / 1048576)) MiB." >&2
      return 1
    fi
  fi
  local theme_dir
  for theme_dir in "${theme_dirs[@]+"${theme_dirs[@]}"}"; do
    install_theme_dir "$theme_dir" || continue
  done
}

render_install_result() {
  local content_id=$1
  shift
  jq -n \
    --arg id "$content_id" \
    --arg iconsRoot "$icons_root" \
    --argjson themes "$(printf '%s\n' "$@" | jq -R . | jq -s .)" \
    '{
      contentId: $id,
      iconsRoot: $iconsRoot,
      themeNames: $themes,
      themeName: $themes[0]
    }'
}

# Resolve, check and download the content's archive into the work directory; prints its path.
fetch_archive() {
  local content_id=$1
  local meta=$install_work/download.json
  fetch_download_meta "$content_id" "$meta"
  local download_link
  download_link=$(download_link_from_meta "$meta")
  require_download_host "$download_link"
  local archive
  archive=$install_work/$(archive_name_from_meta "$meta")
  download_archive "$download_link" "$archive"
  printf '%s\n' "$archive"
}

cmd_install() {
  local content_id=${1:-}
  shift || true
  parse_install_args "$@"
  validate_install_args "$content_id"
  install_content_id=$content_id

  mkdir -p "$cache_dir"
  install_work=$(mktemp -d "$cache_dir/.install.XXXXXX")
  trap 'restore_install_state; rm -rf "${install_work:-}"' EXIT
  trap 'exit 143' TERM
  trap 'exit 130' INT
  trap 'exit 129' HUP
  sweep_install_leftovers

  local archive
  archive=$(fetch_archive "$content_id")
  extract_archive "$archive" "$install_work/extract"

  install_extracted_themes "$install_work/extract" || exit 1
  ((${#installed_names[@]} > 0)) || die "No icon theme (index.theme) could be installed from this archive."
  render_install_result "$content_id" "${installed_names[@]}"
}

# Sourced by the tests for its functions; run, it does its command.
[[ ${BASH_SOURCE[0]} == "$0" ]] || return 0

require_cmd curl
require_cmd jq
require_cmd file
require_cmd find
require_cmd python3

command=${1:-}
shift || true

case $command in
  search) cmd_search "$@" ;;
  install) cmd_install "$@" ;;
  *) usage ;;
esac
