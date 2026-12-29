"""Workbooks written by hand, and by openpyxl, a program that shares no code with ours."""

from __future__ import annotations

import datetime as dt
import io
from pathlib import Path
import tempfile
from typing import Any
import unittest
from unittest import mock
import zipfile

import openpyxl

from lab_parts import xlsx_cells

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
KIND = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
STRICT = {MAIN: "http://purl.oclc.org/ooxml/spreadsheetml/main", REL: "http://purl.oclc.org/ooxml/officeDocument/relationships"}  # fmt: skip  # noqa: E501


def book(rows: str, *, strings: str = "", styles: str = "", settings: str = "", **changes: str | None) -> bytes:
    """A workbook with one sheet S; changes replaces a part, or leaves it out with None."""
    parts: dict[str, str | None] = {
        "xl/workbook.xml": f'<workbook xmlns="{MAIN}" xmlns:r="{REL}">{settings}<sheets><sheet name="S" sheetId="1" '
        'r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{PKG}"><Relationship Id="rId1" Type="{KIND}/worksheet" '
        'Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/worksheets/sheet1.xml": f'<worksheet xmlns="{MAIN}"><sheetData>{rows}</sheetData></worksheet>',
        "xl/sharedStrings.xml": f'<sst xmlns="{MAIN}">{strings}</sst>',
        "xl/styles.xml": f'<styleSheet xmlns="{MAIN}">{styles}</styleSheet>',
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for name, text in (parts | changes).items():
            if text is not None:
                z.writestr(name, text)
    return out.getvalue()


def values(body: bytes, **more: Any) -> dict[str, str]:
    return {cell["cell_ref"]: cell["value_text"] for cell in xlsx_cells.cells(body, **more)}


class Cells(unittest.TestCase):
    def test_kinds(self) -> None:
        body = book(
            '<row r="2"><c r="B2" t="s"><v>0</v></c><c r="C2" s="1"><v>1234.50</v></c><c r="D2" t="b"><v>1</v></c>'
            '<c r="E2" t="e"><v>#N/A</v></c><c r="F2" t="str"><f>A1</f><v>x</v></c><c r="G2" s="7"/>'
            '<c r="AA2" t="inlineStr"><is><t>in</t></is></c></row>',
            strings="<si><r><t>one </t></r><r><t>two</t></r><rPh><t>no</t></rPh></si>",
            styles='<cellXfs><xf numFmtId="0"/><xf numFmtId="4"/></cellXfs>',
        )
        found = list(xlsx_cells.cells(body))
        first = {"sheet_index": 1, "sheet_name": "S", "row_number": 2, "column_number": 2, "cell_ref": "B2"}
        self.assertEqual(found[0], {**first, "cell_type": "s", "value_text": "one two", "number_format": "General"})
        rest = [(c["column_number"], c["cell_type"], c["value_text"], c["number_format"]) for c in found[1:]]
        self.assertEqual(
            rest,
            [
                (3, "n", "1234.50", "#,##0.00"),
                (4, "b", "1", "General"),
                (5, "e", "#N/A", "General"),
                (6, "str", "x", "General"),
                (27, "inlineStr", "in", "General"),
            ],
        )

    def test_cells_without_an_address(self) -> None:
        body = book(
            '<row><c><v>1</v></c></row><row r="5"><c r="C5"><v>2</v></c><c><v>3</v></c></row>'
            "<row><c/><c><v>4</v></c></row>"
        )
        self.assertEqual(values(body), {"A1": "1", "C5": "2", "D5": "3", "B6": "4"})

    def test_a_format_of_conditional_formatting_is_not_the_one_of_the_cell(self) -> None:
        styles = (
            '<numFmts><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><cellXfs><xf numFmtId="164"/>'
            '</cellXfs><dxfs><dxf><numFmt numFmtId="164" formatCode="0.0"/></dxf></dxfs>'
        )
        body = book('<row r="1"><c r="A1"><v>1</v></c></row>', styles=styles)
        self.assertEqual(next(xlsx_cells.cells(body))["number_format"], "yyyy-mm-dd")

    def test_a_style_with_choices_counts_once(self) -> None:
        choices = (
            '<m:A xmlns:m="mc"><m:Choice><xf numFmtId="9"/></m:Choice><m:Fallback><xf numFmtId="9"/></m:Fallback></m:A>'
        )
        styles = f'<cellXfs>{choices}<xf numFmtId="14"/></cellXfs>'
        body = book('<row r="1"><c r="A1"><v>1</v></c><c r="B1" s="1"><v>1</v></c></row>', styles=styles)
        self.assertEqual([cell["number_format"] for cell in xlsx_cells.cells(body)], ["0%", "mm-dd-yy"])

    def test_strict(self) -> None:
        with zipfile.ZipFile(io.BytesIO(book('<row r="1"><c r="A1" t="d"><v>2026-12-29</v></c></row>'))) as z:
            parts = {name: z.read(name).decode() for name in z.namelist()}
        for old, new in STRICT.items():
            parts = {name: text.replace(f'"{old}"', f'"{new}"') for name, text in parts.items()}
        body = book("", **parts)
        self.assertEqual(values(body, iso_dates=True), {"A1": "2026-12-29"})
        with self.assertRaisesRegex(ValueError, "ISO date"):
            values(body)

    def test_dates_from_1904(self) -> None:
        for settings, expected in {
            "": False,
            '<workbookPr date1904="1"/>': True,
            '<workbookPr date1904="true"/>': True,
            '<workbookPr date1904="0"/>': False,
        }.items():
            self.assertIs(xlsx_cells.dates_from_1904(book("", settings=settings)), expected)

    def test_parts_with_other_names(self) -> None:
        with zipfile.ZipFile(
            io.BytesIO(book('<row r="1"><c r="A1" t="s"><v>0</v></c></row>', strings="<si><t>x</t></si>"))
        ) as z:
            parts = {
                name.replace("xl/", "Data/").replace("workbook", "book"): z.read(name).decode() for name in z.namelist()
            }
        parts["Data/strings.xml"] = parts.pop("Data/sharedStrings.xml")
        parts["Data/_rels/book.xml.rels"] = parts["Data/_rels/book.xml.rels"].replace(
            "</Rel", f'<Relationship Id="s" Type="{KIND}/sharedStrings" Target="/Data/strings.xml"/></Rel'
        )
        parts["_rels/.rels"] = (
            f'<Relationships xmlns="{PKG}"><Relationship Id="1" Type="{KIND}/officeDocument" Target="Data/book.xml"/>'
            "</Relationships>"
        )
        nothing = dict.fromkeys(zipfile.ZipFile(io.BytesIO(book(""))).namelist())
        self.assertEqual(values(book("", **{**nothing, **parts})), {"A1": "x"})

    def test_what_is_refused(self) -> None:
        one = '<row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>1</v></c></row>'
        for name, body in {
            "no zip": b"<html>",
            "another zip": book("", **{"xl/workbook.xml": None}),
            "broken XML": book("<row>"),
            "no relationships": book("", **{"xl/_rels/workbook.xml.rels": None}),
        }.items():
            with self.subTest(name), self.assertRaises(xlsx_cells.NotAWorkbook):
                values(body)
        for name, rows in {
            "an address": '<row r="1"><c r="1A"><v>1</v></c></row>',
            "a string": '<row r="1"><c r="A1" t="s"><v>5</v></c></row>',
        }.items():
            with self.subTest(name), self.assertRaises(ValueError):
                values(book(rows))
        self.assertEqual(len(values(book(one), max_cells=2)), 2)
        with self.assertRaisesRegex(ValueError, "more than 1 cells"):
            values(book(one), max_cells=1)
        with mock.patch.object(xlsx_cells, "MAX_PART", 50), self.assertRaisesRegex(ValueError, "unpacks to"):
            values(book(one))

    def test_columns(self) -> None:
        for number in (1, 26, 27, 52, 53, 702, 703, 16384):
            self.assertEqual(xlsx_cells.column_number(xlsx_cells.column_letters(number)), number)
        self.assertEqual(xlsx_cells.column_letters(16384), "XFD")


class AgainstOpenpyxl(unittest.TestCase):
    def test_the_same_cells(self) -> None:
        made = openpyxl.Workbook()
        first = made.active
        first.title = "Żółw & co"
        first.append(["a", 1, 2.5, None, True, "x\ny", " spaces "])
        first["J20"] = dt.datetime(2026, 12, 29, 12, 0)
        first["AB3"] = 0.1
        first["AB3"].number_format = "0.00%"
        first.merge_cells("A5:C5")
        first["A5"] = "merged"
        made.create_sheet("Empty")
        made.create_sheet("Third")["B2"] = 7
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "made.xlsx"
            made.save(path)
            found = list(xlsx_cells.cells(path))
            self.assertEqual(found, list(xlsx_cells.cells(path.read_bytes())))
            again = openpyxl.load_workbook(path)
        expected = {
            (sheet.title, cell.coordinate): cell
            for sheet in again
            for row in sheet
            for cell in row
            if cell.value is not None
        }
        self.assertEqual([(c["sheet_name"], c["cell_ref"]) for c in found], list(expected))
        for cell in found:
            other = expected[cell["sheet_name"], cell["cell_ref"]]
            value: Any = cell["value_text"]
            if other.is_date:
                value = dt.datetime(1899, 12, 30) + dt.timedelta(days=float(value))
            elif cell["cell_type"] == "b":
                value = value == "1"
            elif cell["cell_type"] == "n":
                value = float(value)
            self.assertEqual(value, other.value)
            self.assertEqual((cell["row_number"], cell["column_number"]), (other.row, other.column))
            self.assertEqual(cell["number_format"].lower(), other.number_format.lower())


if __name__ == "__main__":
    unittest.main()
