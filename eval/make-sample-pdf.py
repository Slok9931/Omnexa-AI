#!/usr/bin/env python3
"""Builds eval/sample-document.pdf from eval/sample-document.md.

The PDF is committed so the eval is reproducible without running this script,
but the markdown is the source of truth: edit it, regenerate, commit both.

    python3 eval/make-sample-pdf.py

Requires reportlab (pip install reportlab). The output is deterministic: no
timestamps, no randomness, so regenerating an unchanged document produces
byte-identical content.
"""

import pathlib
import sys
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

ROOT = pathlib.Path(__file__).resolve().parent
SOURCE = ROOT / "sample-document.md"
OUTPUT = ROOT / "sample-document.pdf"

TITLE = ParagraphStyle("title", fontName="Helvetica-Bold", fontSize=19, leading=24, spaceAfter=2)
HEADING = ParagraphStyle(
    "heading", fontName="Helvetica-Bold", fontSize=12.5, leading=16, spaceBefore=14, spaceAfter=6
)
BODY = ParagraphStyle("body", fontName="Helvetica", fontSize=10.5, leading=15, spaceAfter=8)
CELL = ParagraphStyle("cell", fontName="Helvetica", fontSize=9.5, leading=12)


def build_table(rows):
    header, *body = rows
    data = [[Paragraph(escape(cell), CELL) for cell in header]]
    data += [[Paragraph(escape(cell), CELL) for cell in row] for row in body]
    table = Table(data, colWidths=[88 * mm, 33 * mm, 33 * mm], hAlign="LEFT")
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e8e8e8")),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#999999")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return table


def parse(markdown):
    """Yields Paragraph / Table / PageBreak flowables from the markdown."""
    story = []
    table = []

    def flush_table():
        nonlocal table
        if table:
            story.append(build_table(table))
            story.append(Spacer(1, 8))
            table = []

    for raw in markdown.splitlines():
        line = raw.strip()
        if line.startswith("|"):
            cells = [cell.strip() for cell in line.strip("|").split("|")]
            table.append(cells)
            continue
        flush_table()
        if not line:
            continue
        if line == "<!-- pagebreak -->":
            story.append(PageBreak())
        elif line.startswith("# "):
            story.append(Paragraph(escape(line[2:]), TITLE))
        elif line.startswith("## "):
            story.append(Paragraph(escape(line[3:]), HEADING))
        else:
            story.append(Paragraph(escape(line), BODY))
    flush_table()
    return story


def main():
    markdown = SOURCE.read_text(encoding="utf-8")
    doc = SimpleDocTemplate(
        str(OUTPUT),
        pagesize=A4,
        leftMargin=22 * mm,
        rightMargin=22 * mm,
        topMargin=20 * mm,
        bottomMargin=20 * mm,
        title="Northwind Grid Authority - FY2027 Operations Review and Capital Plan",
        author="Northwind Grid Authority",
        subject="Fictional sample document for the Omnexa PDF Q&A eval",
    )
    doc.build(parse(markdown))
    print(f"wrote {OUTPUT.relative_to(ROOT.parent)} ({OUTPUT.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
