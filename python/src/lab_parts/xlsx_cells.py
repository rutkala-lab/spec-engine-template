"""Every non-empty cell of an Excel workbook (.xlsx, .xlsm) as stored, with the standard library.

    for cell in xlsx_cells.cells(body):       # bytes, a path or an open file
        cell["sheet_name"], cell["cell_ref"], cell["value_text"], cell["number_format"]

For workbooks whose layout is a report, not a table: nothing is guessed about headers or types. Cells come in the order
of the sheets and rows. Values: shared and inline strings as text; numbers as the stored text (``"1234.5"``, no
rounding); booleans ``"0"``/``"1"``; errors as stored (``"#N/A"``); formulas as the value Excel kept. A date is a number
of days: ``number_format`` (``"yyyy-mm-dd"``) says which numbers are dates, and ``dates_from_1904`` from when they
count. Merged areas keep the value in their top-left cell only. Old ``.xls`` files are not read.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from io import BytesIO
import os
import posixpath
import re
from typing import IO, Any
import xml.etree.ElementTree as ET
import zipfile
import zlib

MAIN = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PKG_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
# "Strict Open XML", a choice when Excel saves a file, has other names for the same things.
STRICT_MAIN = "{http://purl.oclc.org/ooxml/spreadsheetml/main}"
STRICT_REL = "{http://purl.oclc.org/ooxml/officeDocument/relationships}"
# Built-in number formats (ECMA-376 18.8.30) that a cell may use without a <numFmt> element.
BUILTIN_FORMATS = {
    0: "General",
    1: "0",
    2: "0.00",
    3: "#,##0",
    4: "#,##0.00",
    9: "0%",
    10: "0.00%",
    11: "0.00E+00",
    12: "# ?/?",
    13: "# ??/??",
    14: "mm-dd-yy",
    15: "d-mmm-yy",
    16: "d-mmm",
    17: "mmm-yy",
    18: "h:mm AM/PM",
    19: "h:mm:ss AM/PM",
    20: "h:mm",
    21: "h:mm:ss",
    22: "m/d/yy h:mm",
    37: "#,##0 ;(#,##0)",
    38: "#,##0 ;[Red](#,##0)",
    39: "#,##0.00;(#,##0.00)",
    40: "#,##0.00;[Red](#,##0.00)",
    45: "mm:ss",
    46: "[h]:mm:ss",
    47: "mmss.0",
    48: "##0.0E+0",
    49: "@",
}
# Locale-dependent built-in date formats (East Asian locales, ids 27-36 and 50-58): recorded as a date format so
# their numbers are read as dates; times among them are rare and would still read as dates of 1899-12-30.
BUILTIN_FORMATS.update({fid: "yyyy-mm-dd (builtin)" for fid in (*range(27, 37), *range(50, 59))})
REF = re.compile(r"^([A-Z]{1,3})([0-9]+)$")
MAX_CELLS = 2_000_000  # a guard against a large file nobody expected
MAX_PART = 1024**3  # bytes of one unpacked part, against a small file that unpacks without end

Source = bytes | str | os.PathLike[str] | IO[bytes]


class NotAWorkbook(zipfile.BadZipFile, ValueError):
    """The file is no XLSX workbook, for example an .xls file or an error page, or it is damaged."""


def cells(source: Source, *, max_cells: int = MAX_CELLS, iso_dates: bool = False) -> Iterator[dict[str, Any]]:
    """One dict for every non-empty cell: sheet_index (from 1), sheet_name, row_number, column_number, cell_ref,
    cell_type (s, n, str, b, e, inlineStr), value_text, number_format.

    A cell that stores its date as a text (type d) is refused with ValueError, because a reader that expects a number
    of days would take it wrongly; iso_dates=True gives it with cell_type d."""
    with _readable(), _open(source) as z:
        strings, formats, count = _shared_strings(z), _formats(z), 0
        for index, (name, part) in enumerate(sheets(z), start=1):
            if part not in z.namelist():
                continue  # a chart sheet or a dangling relationship
            row = column = 0
            with _part(z, part) as opened:
                for event, node in ET.iterparse(opened, events=("start", "end")):
                    tag = _tag(node)
                    if tag == "row":
                        if event == "start":
                            row, column = int(node.attrib.get("r", row + 1)), 0
                        else:
                            node.clear()
                    if tag != "c" or event == "start":
                        continue
                    ref = node.attrib.get("r")
                    if ref is None:  # allowed: the cell stands right after the one before
                        column += 1
                        ref = f"{column_letters(column)}{row}"
                    match = REF.match(ref)
                    if not match:
                        raise ValueError(f"cell with the reference {ref!r} on sheet {name!r}")
                    column = column_number(match.group(1))
                    kind = node.attrib.get("t", "n")
                    value = _value(node, kind, strings, name)
                    if not value:
                        continue
                    if kind == "d" and not iso_dates:
                        raise ValueError(f"ISO date cell (t=d) on sheet {name!r} is not supported")
                    count += 1
                    if count > max_cells:
                        raise ValueError(f"more than {max_cells} cells")
                    style = int(node.attrib.get("s", "0"))
                    yield {
                        "sheet_index": index,
                        "sheet_name": name,
                        "row_number": int(match.group(2)),
                        "column_number": column,
                        "cell_ref": ref,
                        "cell_type": kind,
                        "value_text": value,
                        "number_format": formats[style] if style < len(formats) else None,
                    }


def dates_from_1904(source: Source) -> bool:
    """True when day 0 of this workbook is 1 January 1904 (old Excel for Mac) and not 30 December 1899."""
    with _readable(), _open(source) as z:
        settings = [node for node in ET.fromstring(_read(z, _workbook(z))).iter() if _tag(node) == "workbookPr"]
    return any(node.attrib.get("date1904", "0") in ("1", "true") for node in settings)


def sheets(z: zipfile.ZipFile) -> list[tuple[str, str]]:
    """(sheet name, part of the package) in the order of the workbook."""
    workbook = _workbook(z)
    folder, file = posixpath.split(workbook)
    target = _targets(z, f"{folder}/_rels/{file}.rels".lstrip("/"), folder)
    out = []
    for sheet in ET.fromstring(_read(z, workbook)).iter():
        if _tag(sheet) == "sheet":
            relation = sheet.attrib.get(REL + "id") or sheet.attrib.get(STRICT_REL + "id") or ""
            if relation not in target:
                raise NotAWorkbook(f"sheet {sheet.attrib.get('name')!r} has no part")
            out.append((sheet.attrib["name"], target[relation][1]))
    return out


def column_number(letters: str) -> int:
    """A is 1, AA is 27."""
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n


def column_letters(number: int) -> str:
    """1 is A, 27 is AA."""
    letters = ""
    while number:
        number, rest = divmod(number - 1, 26)
        letters = chr(65 + rest) + letters
    return letters


@contextmanager
def _readable() -> Iterator[None]:
    """A damaged file ends in one kind of error, wherever the damage is found."""
    try:
        yield
    except NotAWorkbook:
        raise
    except (zipfile.BadZipFile, ET.ParseError, zlib.error, EOFError) as fault:
        raise NotAWorkbook(f"not an XLSX workbook: {fault}") from fault


def _open(source: Source) -> zipfile.ZipFile:
    return zipfile.ZipFile(BytesIO(source) if isinstance(source, bytes) else source)


def _part(z: zipfile.ZipFile, name: str) -> IO[bytes]:
    try:
        size = z.getinfo(name).file_size
    except KeyError as fault:
        raise NotAWorkbook(f"not an XLSX workbook: there is no {name}") from fault
    if size > MAX_PART:
        raise ValueError(f"{name} unpacks to {size} bytes, more than {MAX_PART}")
    return z.open(name)


def _read(z: zipfile.ZipFile, name: str) -> bytes:
    with _part(z, name) as part:
        return part.read()


def _tag(node: ET.Element) -> str:
    """The name of an element of a workbook in either spelling, else ""."""
    for space in (MAIN, STRICT_MAIN):
        if node.tag.startswith(space):
            return node.tag[len(space) :]
    return ""


def _targets(z: zipfile.ZipFile, part: str, folder: str) -> dict[str, tuple[str, str]]:
    """The relationships of a part: id to (kind, path)."""
    out = {}
    for node in ET.fromstring(_read(z, part)).iter(PKG_REL + "Relationship"):
        to = node.attrib["Target"]
        path = to.lstrip("/") if to.startswith("/") else posixpath.normpath(posixpath.join(folder, to))
        out[node.attrib["Id"]] = (node.attrib.get("Type", "").rpartition("/")[2], path)
    return out


def _workbook(z: zipfile.ZipFile) -> str:
    """The main part; nearly always xl/workbook.xml, but the package may name another."""
    if "xl/workbook.xml" in z.namelist():
        return "xl/workbook.xml"
    if "_rels/.rels" in z.namelist():
        for kind, path in _targets(z, "_rels/.rels", "").values():
            if kind == "officeDocument" and path.endswith(".xml") and _is_workbook(z, path):
                return path
    raise NotAWorkbook("not an XLSX workbook: the package holds no workbook")


def _is_workbook(z: zipfile.ZipFile, path: str) -> bool:
    return path in z.namelist() and _tag(ET.fromstring(_read(z, path))) == "workbook"


def _related(z: zipfile.ZipFile, kind: str) -> str | None:
    """The shared strings or the styles of the workbook."""
    folder, file = posixpath.split(_workbook(z))
    found = _targets(z, f"{folder}/_rels/{file}.rels".lstrip("/"), folder).values()
    named = next((path for one, path in found if one == kind and path in z.namelist()), None)
    usual = f"xl/{kind}.xml"
    return named or (usual if usual in z.namelist() else None)


def _text(node: ET.Element) -> str:
    """Text of a <si> or <is> element: plain <t>, or the runs' <t> joined (hints on pronunciation skipped)."""
    parts = [t.text or "" for t in node if _tag(t) == "t"]
    parts += [t.text or "" for r in node if _tag(r) == "r" for t in r if _tag(t) == "t"]
    return "".join(parts)


def _shared_strings(z: zipfile.ZipFile) -> list[str]:
    part = _related(z, "sharedStrings")
    return [_text(si) for si in ET.fromstring(_read(z, part)) if _tag(si) == "si"] if part else []


def _formats(z: zipfile.ZipFile) -> list[str]:
    """Number format code per cell style index (cellXfs order)."""
    part = _related(z, "styles")
    if not part:
        return []
    groups = {_tag(group): group for group in ET.fromstring(_read(z, part))}
    # Only the list numFmts: formats of conditional formatting (dxfs) may use the same numbers for something else.
    custom = {int(f.attrib["numFmtId"]): f.attrib.get("formatCode", "") for f in groups.get("numFmts", ())}
    out = []
    for entry in groups.get("cellXfs", ()):
        # Some programs wrap an entry in choices for newer and older readers; it still counts as one.
        xf = next((node for node in entry.iter() if _tag(node) == "xf"), entry)
        fid = int(xf.attrib.get("numFmtId", "0"))
        out.append(custom.get(fid, BUILTIN_FORMATS.get(fid, f"builtin:{fid}")))
    return out


def _value(cell: ET.Element, kind: str, strings: list[str], sheet: str) -> str | None:
    inside = {_tag(node): node for node in cell}
    if kind == "inlineStr":
        return _text(inside["is"]) if "is" in inside else None
    stored = inside["v"].text if "v" in inside else None
    if stored is None or kind != "s":
        return stored
    if not 0 <= int(stored) < len(strings):
        raise ValueError(f"shared string {stored} out of range on sheet {sheet!r}")
    return strings[int(stored)]
