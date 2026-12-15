#!/usr/bin/env python3
"""Extract a downloaded icon theme archive under a file, byte and memory budget.

Started by icons-browse.sh (itself started by Run) as
  python3 -I -B extract-icons.py <tar|zip> <archive> <destination>
into an empty directory of the helper's own work directory. The archive is
read as data; nothing in it is executed.

Budgets:
- Members are counted and their expanded sizes added up before anything is
  written: at most MAX_MEMBERS members and MAX_EXPANDED_BYTES bytes. A tar
  member's data is exactly its header size, and zipfile never returns more
  than a member's declared size (Info-ZIP's unzip inflates to the end of the
  stream, so it is not used). Bytes are counted again while writing.
- The process's address space and file size are capped with setrlimit, so a
  header or index that would need more memory than MAX_MEMORY_BYTES (a tar
  PAX or long-name header, a zip central directory) ends in a refusal rather
  than in the shell's session running out of memory.

Containment: absolute paths and `..` are refused, hard links, sparse members
and special files are skipped. Files and directories are written first, while
the tree holds no symbolic links at all, so nothing can be written through
one. Links are made last, each only when its parent and its target resolve
inside the destination, and a final pass removes any link a later link made
resolve outside.

PNG files are rewritten through png_strip.strip_png, as every other image
the plugin writes for the shell to decode; a PNG that does not parse, or one
over MAX_PNG_BYTES, is dropped.

Usage: extract-icons.py <tar|zip> <archive> <destination>
"""

import lzma
import os
import resource
import signal
import stat
import struct
import sys
import tarfile
import zipfile
import zlib

# The plugin's own modules sit beside this file; -I leaves that directory off
# the path, so name it.
sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import png_strip  # noqa: E402

MAX_MEMBERS = 50000
MAX_EXPANDED_BYTES = 1024 * 1024 * 1024
MAX_MEMORY_BYTES = 512 * 1024 * 1024
MAX_LINK_BYTES = 4096
MAX_PNG_BYTES = 16 * 1024 * 1024
MAX_PNG_SIDE = 2048
CHUNK = 1024 * 1024


class Refused(Exception):
    pass


def limit_process():
    signal.signal(signal.SIGXFSZ, signal.SIG_IGN)
    resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_EXPANDED_BYTES, MAX_EXPANDED_BYTES))
    resource.setrlimit(resource.RLIMIT_AS, (MAX_MEMORY_BYTES, MAX_MEMORY_BYTES))


def check_budget(count, total):
    if count > MAX_MEMBERS:
        raise Refused("Icon theme archive has too many files.")
    if total > MAX_EXPANDED_BYTES:
        raise Refused(
            "Icon theme archive expands to more than %d MiB." % (MAX_EXPANDED_BYTES // (1024 * 1024))
        )


def member_parts(name):
    # Control characters are refused outright: a newline in a member name
    # would split it in two for any line-based tool reading the tree later.
    if not name or name.startswith("/") or any(ord(char) < 0x20 or ord(char) == 0x7F for char in name):
        raise Refused("Refusing archive member with unsafe path: %r" % name)
    parts = [part for part in name.split("/") if part not in ("", ".")]
    if any(part == ".." for part in parts):
        raise Refused("Refusing archive member with unsafe path: %r" % name)
    return parts


def inside(root, path):
    return path == root or path.startswith(root + os.sep)


def make_link(root, path, target):
    """Create path -> target when both its parent and its target resolve inside root.

    Never creates a directory: by now links exist, so a missing parent is
    skipped rather than made through one. Parents were made before any link.
    """
    if not target or "\0" in target or os.path.isabs(target) or len(target) > MAX_LINK_BYTES:
        return
    parent = os.path.dirname(path)
    real_parent = os.path.realpath(parent)
    if not inside(root, real_parent) or not os.path.isdir(real_parent):
        return
    if not inside(root, os.path.realpath(os.path.join(real_parent, target))):
        return
    link = os.path.join(real_parent, os.path.basename(path))
    if not os.path.lexists(link):
        os.symlink(target, link)


def remove_escaping_links(root):
    for directory, names, files in os.walk(root):
        for name in names + files:
            path = os.path.join(directory, name)
            if os.path.islink(path) and not inside(root, os.path.realpath(path)):
                os.unlink(path)


def icon_sized(png):
    # The shell decodes a PNG at its full declared size before scaling it, so
    # an icon larger than MAX_PNG_SIDE on either side is dropped from the pack.
    width, height = struct.unpack(">II", png[16:24])
    return 0 < width <= MAX_PNG_SIDE and 0 < height <= MAX_PNG_SIDE


def strip_pngs(root):
    for directory, _names, files in os.walk(root):
        for name in files:
            path = os.path.join(directory, name)
            if os.path.islink(path):
                continue
            fd = os.open(path, os.O_RDWR | os.O_NOFOLLOW | os.O_CLOEXEC)
            try:
                info = os.fstat(fd)
                if not stat.S_ISREG(info.st_mode):
                    continue
                if os.pread(fd, len(png_strip.PNG_SIGNATURE), 0) != png_strip.PNG_SIGNATURE:
                    continue
                keep = info.st_size <= MAX_PNG_BYTES
                if keep:
                    try:
                        data = png_strip.strip_png(os.pread(fd, info.st_size, 0))
                    except png_strip.InvalidPng:
                        keep = False
                if keep and not icon_sized(data):
                    keep = False
                if keep and len(data) != info.st_size:
                    os.ftruncate(fd, 0)
                    os.pwrite(fd, data, 0)
            finally:
                os.close(fd)
            if not keep:
                os.unlink(path)


# --- tar ---------------------------------------------------------------------


def extract_tar(archive, root):
    with tarfile.open(archive, "r:*") as bundle:
        members = []
        total = 0
        for member in bundle:
            member_parts(member.name)
            members.append(member)
            if member.isfile() and not member.issparse():
                total += member.size
            check_budget(len(members), total)

        def content_filter(member, path):
            if member.isfile() and not member.issparse() or member.isdir():
                return tarfile.data_filter(member, path)
            return None

        written = 0
        for member in members:
            if member.isfile() and not member.issparse():
                written += member.size
                check_budget(0, written)
            bundle.extract(member, root, filter=content_filter)
            if member.issym():
                parent = os.path.dirname(os.path.join(root, *member_parts(member.name)))
                os.makedirs(parent, mode=0o755, exist_ok=True)

        for member in members:
            if member.issym():
                make_link(root, os.path.join(root, *member_parts(member.name)), member.linkname)


# --- zip ---------------------------------------------------------------------


def extract_zip(archive, root):
    with zipfile.ZipFile(archive) as bundle:
        infos = bundle.infolist()
        total = sum(info.file_size for info in infos if not info.is_dir())
        check_budget(len(infos), total)
        for info in infos:
            member_parts(info.filename)

        links = []
        written = 0
        for info in infos:
            path = os.path.join(root, *member_parts(info.filename))
            if path == root:
                continue
            kind = stat.S_IFMT(info.external_attr >> 16)
            if info.is_dir():
                os.makedirs(path, mode=0o755, exist_ok=True)
                continue
            if kind == stat.S_IFLNK:
                if info.file_size <= MAX_LINK_BYTES:
                    os.makedirs(os.path.dirname(path), mode=0o755, exist_ok=True)
                    links.append((path, bundle.read(info).decode("utf-8", "replace")))
                continue
            if kind not in (0, stat.S_IFREG):
                continue
            os.makedirs(os.path.dirname(path), mode=0o755, exist_ok=True)
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644)
            with os.fdopen(fd, "wb") as output, bundle.open(info) as source:
                while True:
                    block = source.read(CHUNK)
                    if not block:
                        break
                    written += len(block)
                    check_budget(0, written)
                    output.write(block)

        for path, target in links:
            make_link(root, path, target)


def extract(kind, archive, root):
    if kind == "tar":
        extract_tar(archive, root)
    else:
        extract_zip(archive, root)
    remove_escaping_links(root)
    strip_pngs(root)


def main():
    if len(sys.argv) != 4 or sys.argv[1] not in ("tar", "zip"):
        print("Usage: extract-icons.py <tar|zip> <archive> <destination>", file=sys.stderr)
        return 2
    kind, archive, destination = sys.argv[1:]
    root = os.path.realpath(destination)
    if not os.path.isdir(root) or os.listdir(root):
        print("Extraction destination must be an empty directory.", file=sys.stderr)
        return 2
    try:
        limit_process()
        extract(kind, archive, root)
    except Refused as error:
        print(str(error), file=sys.stderr)
        return 1
    except MemoryError:
        print("Icon theme archive needs more memory to read than is allowed.", file=sys.stderr)
        return 1
    except (OSError, EOFError, tarfile.TarError, zipfile.BadZipFile, ValueError,
            lzma.LZMAError, zlib.error) as error:
        print("Could not read icon theme archive: %s" % error, file=sys.stderr)
        return 1
    except Exception as error:  # noqa: BLE001 - any other failure refuses the pack
        print("Could not read icon theme archive: %s" % type(error).__name__, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
