"""Keep only the chunks a PNG needs to render.

The shell decodes images in its own process. zTXt, iTXt and iCCP are
compressed, and libpng inflates up to 1000 of them at 8 MB each while Qt reads
the header, before its pixel-allocation limit applies, so a small file from a
provider could exhaust the shell's memory. None of them are needed for a
preview, a wallpaper, a theme background or an icon. Every path that writes a
downloaded PNG where the shell will decode it goes through strip_png.
"""

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
# Uncompressed chunks that affect how a PNG renders; strip_png drops the rest.
PNG_RENDER_CHUNKS = {b"IHDR", b"PLTE", b"IDAT", b"IEND", b"tRNS", b"gAMA", b"cHRM", b"sRGB", b"sBIT", b"bKGD", b"pHYs"}


class InvalidPng(ValueError):
    pass


def strip_png(data: bytes) -> bytes:
    """Return data with non-rendering PNG chunks removed; other formats pass unchanged."""
    if not data.startswith(PNG_SIGNATURE):
        return data
    kept = [PNG_SIGNATURE]
    dropped = False
    offset = len(PNG_SIGNATURE)
    while offset + 12 <= len(data):
        length = int.from_bytes(data[offset:offset + 4], "big")
        kind = data[offset + 4:offset + 8]
        end = offset + 12 + length
        if end > len(data) or (offset == len(PNG_SIGNATURE) and kind != b"IHDR"):
            break
        if kind in PNG_RENDER_CHUNKS:
            kept.append(data[offset:end])
        else:
            dropped = True
        offset = end
        if kind == b"IEND":
            return b"".join(kept) if dropped or end != len(data) else data
    raise InvalidPng("invalid PNG")
