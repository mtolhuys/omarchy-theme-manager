#!/usr/bin/env python3
"""Extract a downloaded icon theme archive under a file and byte budget.

Started by icons-browse.sh (itself started by Run) as
  python3 -I -B extract-icons.py <tar|zip> <archive> <destination>
into an empty directory of the helper's own work directory.

Nothing is written until the archive's members are counted and their
expanded sizes add up within MAX_EXPANDED_BYTES. The sizes are exact bounds
on what is written: a tar member's data is exactly its header size, and
zipfile never returns more than a member's declared size (Info-ZIP's unzip
inflates to the end of the stream, so it is not used). Bytes are counted
again while writing, so the budget holds even if that reasoning ever does
not.

Members stay inside the destination: absolute paths, `..` and special files
are refused, hard links are skipped, and a symbolic link is kept only when it
is relative and resolves inside the destination; an icon theme is mostly
such links.

Usage: extract-icons.py <tar|zip> <archive> <destination>
"""

import os
import stat
import sys
import tarfile
import zipfile

MAX_MEMBERS = 50000
MAX_EXPANDED_BYTES = 1024 * 1024 * 1024
MAX_LINK_BYTES = 4096
CHUNK = 1024 * 1024


class Refused(Exception):
    pass


def check_budget(count, total):
    if count > MAX_MEMBERS:
        raise Refused("Icon theme archive has too many files.")
    if total > MAX_EXPANDED_BYTES:
        raise Refused(
            "Icon theme archive expands to more than %d MiB." % (MAX_EXPANDED_BYTES // (1024 * 1024))
        )


def member_parts(name):
    if not name or "\0" in name or name.startswith("/"):
        raise Refused("Refusing archive member with unsafe path: %r" % name)
    parts = [part for part in name.split("/") if part not in ("", ".")]
    if any(part == ".." for part in parts):
        raise Refused("Refusing archive member with unsafe path: %r" % name)
    return parts


def inside(root, path):
    return path == root or path.startswith(root + os.sep)


def link_stays_inside(root, link_path, target):
    if not target or "\0" in target or os.path.isabs(target):
        return False
    resolved = os.path.normpath(os.path.join(os.path.dirname(link_path), target))
    return inside(root, resolved)


def parent_directory(root, path):
    """Create the member's parent and check it resolves inside the root."""
    parent = os.path.dirname(path)
    os.makedirs(parent, mode=0o755, exist_ok=True)
    if not inside(root, os.path.realpath(parent)):
        raise Refused("Refusing archive member outside the extraction root.")
    return parent


# --- tar ---------------------------------------------------------------------


def extract_tar(archive, root):
    with tarfile.open(archive, "r:*") as bundle:
        members = []
        total = 0
        for member in bundle:
            member_parts(member.name)
            members.append(member)
            if member.isfile():
                total += member.size
            check_budget(len(members), total)

        def icon_filter(member, path):
            if member.islnk() or not (member.isfile() or member.isdir() or member.issym()):
                return None
            if member.issym() and not link_stays_inside(
                root, os.path.join(root, *member_parts(member.name)), member.linkname
            ):
                return None
            try:
                return tarfile.data_filter(member, path)
            except (tarfile.LinkOutsideDestinationError, tarfile.AbsoluteLinkError):
                return None

        written = 0
        for member in members:
            if member.isfile():
                written += member.size
                check_budget(0, written)
            bundle.extract(member, root, filter=icon_filter)


# --- zip ---------------------------------------------------------------------


def extract_zip(archive, root):
    with zipfile.ZipFile(archive) as bundle:
        infos = bundle.infolist()
        total = sum(info.file_size for info in infos if not info.is_dir())
        check_budget(len(infos), total)
        for info in infos:
            member_parts(info.filename)

        written = 0
        for info in infos:
            path = os.path.join(root, *member_parts(info.filename))
            if path == root:
                continue
            kind = stat.S_IFMT(info.external_attr >> 16)
            if info.is_dir():
                os.makedirs(path, mode=0o755, exist_ok=True)
                if not inside(root, os.path.realpath(path)):
                    raise Refused("Refusing archive member outside the extraction root.")
                continue
            if kind == stat.S_IFLNK:
                if info.file_size > MAX_LINK_BYTES:
                    continue
                target = bundle.read(info).decode("utf-8", "replace")
                parent_directory(root, path)
                if link_stays_inside(root, path, target) and not os.path.lexists(path):
                    os.symlink(target, path)
                continue
            if kind not in (0, stat.S_IFREG):
                continue
            parent_directory(root, path)
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644)
            with os.fdopen(fd, "wb") as output, bundle.open(info) as source:
                while True:
                    block = source.read(CHUNK)
                    if not block:
                        break
                    written += len(block)
                    check_budget(0, written)
                    output.write(block)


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
        if kind == "tar":
            extract_tar(archive, root)
        else:
            extract_zip(archive, root)
    except Refused as error:
        print(str(error), file=sys.stderr)
        return 1
    except (OSError, EOFError, tarfile.TarError, zipfile.BadZipFile, ValueError) as error:
        print("Could not read icon theme archive: %s" % error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
