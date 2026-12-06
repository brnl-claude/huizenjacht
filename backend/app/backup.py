"""Disk usage and the full backup: a ZIP with the JSON backup plus every file behind it.

ZIP layout:
    huizenjacht.json             the JSON backup, plus the media and listing rows ("files")
    media/<id>, media/<id>.thumb.jpg
    advertenties/<house id>/...  the saved copy of each listing (page and photos)
    documenten/<house id>/...    the documents from the reports repository (not restored:
                                 they come back from that repository)

The ZIP is written while it downloads, so a large backup needs no room on the server.
"""

import contextlib
import gzip
import hashlib
import json
import re
import shutil
import time
import uuid
import zipfile
from collections.abc import Callable, Iterable, Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import IO, Any

from .db import Database

BACKUP_JSON = "huizenjacht.json"
CHUNK = 1024 * 1024
# Already compressed: deflating these again only costs time.
_STORED = re.compile(r"\.(jpe?g|png|webp|gif|heic|mp4|mov|webm|m4a|mp3|ogg|opus|zip|pdf)$", re.I)
_MEDIA_NAME = re.compile(r"media/([A-Za-z0-9_-]{8,40})(\.thumb\.jpg)?")
_LISTING_NAME = re.compile(
    r"advertenties/([a-z0-9][a-z0-9-]{0,99})/([A-Za-z0-9][A-Za-z0-9._-]{0,99})"
)

NIGHTLY = re.compile(r"huizenjacht-(\d{4}-\d{2}-\d{2})\.zip")

MEDIA_CATEGORY = {"foto": "fotos", "video": "videos", "audio": "memos"}


def _size(path: Path) -> int:
    try:
        return path.stat().st_size
    except OSError:
        return 0


def _files(folder: Path) -> Iterator[Path]:
    """Every file below `folder`, without hidden ones (such as .git)."""
    if not folder.is_dir():
        return
    for path in sorted(folder.rglob("*")):
        rel = path.relative_to(folder)
        if any(part.startswith(".") for part in rel.parts) or not path.is_file():
            continue
        yield path


def disk_usage(
    db: Database, data_dir: Path, reports_dir: Path | None, backup_dir: Path | None = None
) -> dict[str, Any]:
    """Bytes and file count per category, and how full the data volume is."""
    usage = {
        key: {"bytes": 0, "count": 0}
        for key in ("fotos", "videos", "memos", "documenten", "advertenties", "gegevens", "backups")
    }
    media = data_dir / "media"
    for media_id, kind in db.media_sizes():
        entry = usage[MEDIA_CATEGORY.get(kind, "fotos")]
        entry["bytes"] += _size(media / media_id) + _size(media / f"{media_id}.thumb.jpg")
        entry["count"] += 1
    for path in _files(data_dir / "listings"):
        usage["advertenties"]["bytes"] += path.stat().st_size
        if path.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"):
            usage["advertenties"]["count"] += 1
    if reports_dir:
        for path in _files(reports_dir / "documenten"):
            usage["documenten"]["bytes"] += path.stat().st_size
            usage["documenten"]["count"] += 1
    for path in data_dir.glob("huizenjacht.sqlite*"):
        usage["gegevens"]["bytes"] += _size(path)
    usage["gegevens"]["count"] = db.house_count()
    if backup_dir:
        usage["backups"]["bytes"] = nightly_disk_bytes(backup_dir)
        usage["backups"]["count"] = len(nightly_backups(backup_dir))
    try:
        disk = shutil.disk_usage(data_dir)
        volume = {"total": disk.total, "free": disk.free}
    except OSError:
        volume = None
    return {
        "categories": usage,
        "total": sum(e["bytes"] for e in usage.values()),
        "disk": volume,
    }


class _Pipe:
    """A file that only collects what is written, for zipfile to stream into."""

    def __init__(self) -> None:
        self.buffer = bytearray()
        self.written = 0

    def write(self, data: bytes) -> int:
        self.buffer += data
        self.written += len(data)
        return len(data)

    def tell(self) -> int:
        return self.written

    def flush(self) -> None:
        pass

    def take(self) -> bytes:
        out = bytes(self.buffer)
        self.buffer.clear()
        return out


def _entry(name: str) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(name, time.localtime()[:6])
    info.compress_type = zipfile.ZIP_STORED if _STORED.search(name) else zipfile.ZIP_DEFLATED
    return info


def _backup_and_files(
    db: Database, data_dir: Path, reports_dir: Path | None
) -> tuple[dict[str, Any], list[tuple[str, Path]]]:
    """The JSON backup, and each file of the full backup as (name in the ZIP, path)."""
    backup = db.export()
    backup["files"] = db.file_rows()
    house_ids = [h["id"] for h in backup["houses"]]
    files: list[tuple[str, Path]] = []
    for row in backup["files"]["media"]:
        files.append((f"media/{row['id']}", data_dir / "media" / row["id"]))
        if row["thumb"]:
            thumb = f"{row['id']}.thumb.jpg"
            files.append((f"media/{thumb}", data_dir / "media" / thumb))
    for path in _files(data_dir / "listings"):
        files.append((f"advertenties/{path.relative_to(data_dir / 'listings').as_posix()}", path))
    if reports_dir:
        for house_id in house_ids:
            folder = reports_dir / "documenten" / house_id
            for path in _files(folder):
                files.append((f"documenten/{house_id}/{path.relative_to(folder).as_posix()}", path))
    return backup, files


def _zip(backup: dict[str, Any], files: list[tuple[str, Path]]) -> Iterator[bytes]:
    """The ZIP of a full backup, chunk by chunk. A file that is gone is left out."""
    pipe = _Pipe()
    with zipfile.ZipFile(pipe, "w") as archive:  # type: ignore[arg-type]
        archive.writestr(_entry(BACKUP_JSON), json.dumps(backup, ensure_ascii=False, indent=1))
        yield pipe.take()
        for name, path in files:
            try:
                source = path.open("rb")
            except OSError:
                continue  # removed since the backup started
            with source, archive.open(_entry(name), "w", force_zip64=True) as target:
                while chunk := source.read(CHUNK):
                    target.write(chunk)
                    if len(pipe.buffer) >= CHUNK:
                        yield pipe.take()
            yield pipe.take()
    yield pipe.take()


def full_backup(db: Database, data_dir: Path, reports_dir: Path | None) -> Iterator[bytes]:
    """The full backup as ZIP, chunk by chunk."""
    return _zip(*_backup_and_files(db, data_dir, reports_dir))


def _check(backup: Any) -> dict[str, Any]:
    if not isinstance(backup, dict) or backup.get("format") != "huizenjacht-backup":
        raise ValueError("dit is geen Huizenjacht-back-up")
    if not isinstance(backup.get("files"), dict):
        raise ValueError("de lijst met bestanden ontbreekt")
    return backup


def _restore(
    db: Database,
    data_dir: Path,
    backup: dict[str, Any],
    files: Iterable[tuple[str, Callable[[], IO[bytes]]]],
) -> dict[str, int]:
    """Put back houses, settings, media and listing copies from `backup` and `files`
    ((name in the ZIP, open it)). Replaces what is there now."""
    files_rows = backup["files"]
    media_ids = {r.get("id") for r in files_rows.get("media", []) if isinstance(r, dict)}

    # New files go next to the old ones first; only once the database took the backup
    # do they replace them, so a backup that fails halfway changes nothing.
    staging = data_dir / ".restore"
    shutil.rmtree(staging, ignore_errors=True)
    (staging / "media").mkdir(parents=True)
    (staging / "listings").mkdir()
    try:
        for name, opener in files:
            if (m := _MEDIA_NAME.fullmatch(name)) and m.group(1) in media_ids:
                target = staging / "media" / name.removeprefix("media/")
            elif m := _LISTING_NAME.fullmatch(name):
                target = staging / "listings" / m.group(1) / m.group(2)
                target.parent.mkdir(exist_ok=True)
            else:
                continue  # documents, and anything unexpected
            with opener() as source, target.open("wb") as out:
                shutil.copyfileobj(source, out, CHUNK)
        houses = db.restore(backup, files_rows)
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    for name in ("media", "listings"):
        old = data_dir / f".restore-old-{name}"
        shutil.rmtree(old, ignore_errors=True)
        if (data_dir / name).exists():
            (data_dir / name).rename(old)
        (staging / name).rename(data_dir / name)
        shutil.rmtree(old, ignore_errors=True)
    shutil.rmtree(staging, ignore_errors=True)
    return {"houses": houses, "media": len(media_ids)}


def restore_full(db: Database, data_dir: Path, upload: IO[bytes]) -> dict[str, int]:
    """Put back a full backup ZIP. Raises ValueError when the file is not a full backup."""
    try:
        archive = zipfile.ZipFile(upload)
    except zipfile.BadZipFile as exc:
        raise ValueError("dit is geen ZIP-bestand") from exc
    with archive:
        try:
            backup = json.loads(archive.read(BACKUP_JSON))
        except (KeyError, ValueError) as exc:
            raise ValueError(f"{BACKUP_JSON} ontbreekt of is kapot") from exc
        entries = [
            (info.filename, lambda info=info: archive.open(info))
            for info in archive.infolist()
            if not info.is_dir()
        ]
        return _restore(db, data_dir, _check(backup), entries)


# Nightly backups, incremental: every file is stored once, under its SHA-256, and each
# night only writes what is new. On disk, in the backup dir:
#     huizenjacht-<date>.json.gz   the JSON backup plus which file has which content
#     objects/<ab>/<sha256>        the content of each file, shared by all nights
# Outside the server each night is still one ZIP (the same as the full backup), made while
# it downloads. Removing a night removes the contents no other night uses.

MANIFEST = re.compile(r"huizenjacht-(\d{4}-\d{2}-\d{2})\.json\.gz")
_OLD_ZIP = re.compile(r"\.?huizenjacht-\d{4}-\d{2}-\d{2}\.zip(\.part)?")
_SHA = re.compile(r"[0-9a-f]{64}")


def _manifest_path(backup_dir: Path, name: str) -> Path:
    day = NIGHTLY.fullmatch(name).group(1)  # type: ignore[union-attr]
    return backup_dir / f"huizenjacht-{day}.json.gz"


def _object(backup_dir: Path, sha: str) -> Path:
    return backup_dir / "objects" / sha[:2] / sha


def _read_manifest(path: Path) -> dict[str, Any]:
    with gzip.open(path, "rt", encoding="utf-8") as source:
        manifest = json.load(source)
    if not isinstance(manifest, dict) or manifest.get("format") != "huizenjacht-nacht":
        raise ValueError("dit is geen nachtelijke back-up")
    return manifest


def nightly_backups(backup_dir: Path) -> list[dict[str, Any]]:
    """The nightly backups, newest first. `size` is the size of its ZIP, `added` what that
    night stored that was not there yet."""
    if not backup_dir.is_dir():
        return []
    found = []
    for path in backup_dir.iterdir():
        if not (m := MANIFEST.fullmatch(path.name)) or not path.is_file():
            continue
        try:
            manifest = _read_manifest(path)
        except (OSError, ValueError, EOFError):
            continue
        found.append(
            {
                "name": f"huizenjacht-{m.group(1)}.zip",
                "size": manifest.get("size", 0),
                "added": manifest.get("added", 0) + path.stat().st_size,
                "createdAt": manifest.get("createdAt", ""),
            }
        )
    return sorted(found, key=lambda f: f["name"], reverse=True)


def nightly_disk_bytes(backup_dir: Path) -> int:
    """What the nightly backups really take on disk."""
    if not backup_dir.is_dir():
        return 0
    total = sum(_size(p) for p in backup_dir.iterdir() if MANIFEST.fullmatch(p.name))
    objects = backup_dir / "objects"
    if objects.is_dir():
        total += sum(_size(p) for p in objects.rglob("*") if p.is_file())
    return total


def nightly_zip(backup_dir: Path, name: str) -> Iterator[bytes]:
    """A nightly backup as the ZIP of the full backup, chunk by chunk."""
    manifest = _read_manifest(_manifest_path(backup_dir, name))
    files = [(f["name"], _object(backup_dir, f["sha256"])) for f in manifest["files"]]
    return _zip(manifest["backup"], files)


def restore_nightly(db: Database, data_dir: Path, backup_dir: Path, name: str) -> dict[str, int]:
    """Put back a nightly backup. Raises ValueError when it is broken."""
    try:
        manifest = _read_manifest(_manifest_path(backup_dir, name))
    except (OSError, EOFError) as exc:
        raise ValueError("de back-up is niet te lezen") from exc
    entries = []
    for f in manifest["files"]:
        path = _object(backup_dir, f["sha256"])
        if (_MEDIA_NAME.fullmatch(f["name"]) or _LISTING_NAME.fullmatch(f["name"])) and (
            not path.is_file()
        ):
            raise ValueError(f"{f['name']} ontbreekt in de back-up")
        entries.append((f["name"], lambda path=path: path.open("rb")))
    return _restore(db, data_dir, _check(manifest["backup"]), entries)


def _store(backup_dir: Path, path: Path) -> tuple[str, int, int] | None:
    """Store `path` under its SHA-256. Returns (sha, size, bytes newly written), or None
    when the file is gone."""
    tmp = backup_dir / "objects" / f".{uuid.uuid4().hex}.part"
    digest = hashlib.sha256()
    size = 0
    try:
        with path.open("rb") as source, tmp.open("wb") as out:
            while chunk := source.read(CHUNK):
                digest.update(chunk)
                out.write(chunk)
                size += len(chunk)
    except FileNotFoundError:
        tmp.unlink(missing_ok=True)
        return None
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    sha = digest.hexdigest()
    target = _object(backup_dir, sha)
    if target.is_file():
        tmp.unlink()
        return sha, size, 0
    target.parent.mkdir(exist_ok=True)
    tmp.replace(target)
    return sha, size, size


def write_nightly(
    db: Database,
    data_dir: Path,
    reports_dir: Path | None,
    backup_dir: Path,
    day: date,
    keep_days: int,
) -> Path:
    """Write the backup of `day`, storing only new file contents, then remove the backups
    older than `keep_days` days and the contents only they used."""
    (backup_dir / "objects").mkdir(parents=True, exist_ok=True)
    backup, files = _backup_and_files(db, data_dir, reports_dir)

    # A file with the same name, size and time as last night has the same content: no need
    # to read it again.
    known: dict[str, dict[str, Any]] = {}
    if previous := nightly_backups(backup_dir):
        with contextlib.suppress(OSError, ValueError, EOFError):
            last = _read_manifest(_manifest_path(backup_dir, previous[0]["name"]))
            known = {f["name"]: f for f in last["files"]}

    entries = []
    added = 0
    for name, path in files:
        try:
            stat = path.stat()
        except OSError:
            continue  # removed since the backup started
        old = known.get(name)
        if (
            old
            and old["size"] == stat.st_size
            and old["mtime"] == stat.st_mtime_ns
            and _object(backup_dir, old["sha256"]).is_file()
        ):
            entries.append(old)
            continue
        stored = _store(backup_dir, path)
        if stored is None:
            continue
        sha, size, new = stored
        added += new
        entries.append({"name": name, "sha256": sha, "size": size, "mtime": stat.st_mtime_ns})

    raw = json.dumps(backup, ensure_ascii=False, indent=1).encode()
    manifest = {
        "format": "huizenjacht-nacht",
        "createdAt": datetime.now(UTC).isoformat(timespec="seconds"),
        # About the size of its ZIP: the JSON plus every file.
        "size": len(raw) + sum(e["size"] for e in entries),
        "added": added,
        "backup": backup,
        "files": entries,
    }
    target = backup_dir / f"huizenjacht-{day.isoformat()}.json.gz"
    partial = target.with_name(f".{target.name}.part")
    try:
        with gzip.open(partial, "wt", encoding="utf-8") as out:
            json.dump(manifest, out, ensure_ascii=False)
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)
    prune_nightly(backup_dir, day, keep_days)
    return target


def prune_nightly(backup_dir: Path, today: date, keep_days: int) -> None:
    """Keep the backups of the last `keep_days` days (today included). The newest one always
    stays, also when the server was off for a while. Then remove the contents no remaining
    backup uses, and the full ZIPs of before 0.40.0."""
    oldest = today - timedelta(days=keep_days - 1)
    for found in nightly_backups(backup_dir)[1:]:
        if date.fromisoformat(NIGHTLY.fullmatch(found["name"]).group(1)) < oldest:
            _manifest_path(backup_dir, found["name"]).unlink(missing_ok=True)

    used: set[str] = set()
    for path in backup_dir.iterdir():
        if MANIFEST.fullmatch(path.name):
            try:
                used.update(f["sha256"] for f in _read_manifest(path)["files"])
            except (OSError, ValueError, EOFError):
                return  # rather keep too much than lose what a backup needs
        elif _OLD_ZIP.fullmatch(path.name) and path.is_file():
            path.unlink(missing_ok=True)
    objects = backup_dir / "objects"
    if not objects.is_dir():
        return
    for folder in objects.iterdir():
        if folder.is_file() and folder.name.endswith(".part"):
            folder.unlink(missing_ok=True)  # left behind by a backup that stopped halfway
            continue
        if not folder.is_dir():
            continue
        for path in folder.iterdir():
            if not (_SHA.fullmatch(path.name) and path.name in used):
                path.unlink(missing_ok=True)
        with contextlib.suppress(OSError):
            folder.rmdir()  # only when empty


def next_run(now: datetime, at: str) -> datetime:
    """The next moment at `at` (HH:MM) in now's time zone, after now."""
    hour, minute = (int(part) for part in at.split(":"))
    run = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    return run if run > now else run + timedelta(days=1)
