from __future__ import annotations

import argparse
from pathlib import Path

from pypdf import PdfReader, PdfWriter


def find_dp_pages(reader: PdfReader) -> dict[str, int]:
  targets = {"DP1": None, "DP2": None, "DP4": None}
  for page_index, page in enumerate(reader.pages):
    text = (page.extract_text() or "").upper()
    for key in list(targets.keys()):
      if targets[key] is None and f"{key} -" in text:
        targets[key] = page_index
  return targets


def build_cover_dp_test_pdf(cover_pdf: Path, dp_mairie_pdf: Path, output_pdf: Path) -> None:
  cover_reader = PdfReader(str(cover_pdf))
  dp_reader = PdfReader(str(dp_mairie_pdf))
  dp_pages = find_dp_pages(dp_reader)

  missing = [key for key, index in dp_pages.items() if index is None]
  if missing:
    raise RuntimeError(f"Impossible de localiser les pages {', '.join(missing)} dans {dp_mairie_pdf}")

  writer = PdfWriter()
  for page in cover_reader.pages:
    writer.add_page(page)

  for key in ["DP1", "DP2", "DP4"]:
    writer.add_page(dp_reader.pages[int(dp_pages[key])])

  output_pdf.parent.mkdir(parents=True, exist_ok=True)
  with output_pdf.open("wb") as handle:
    writer.write(handle)


if __name__ == "__main__":
  parser = argparse.ArgumentParser(description="Build a DP test PDF with cover + DP1 + DP2 + DP4")
  parser.add_argument("--cover", required=True, help="Path to cover PDF")
  parser.add_argument("--dp", required=True, help="Path to dp_mairie_complet_v1.pdf")
  parser.add_argument("--out", required=True, help="Output PDF path")
  args = parser.parse_args()

  build_cover_dp_test_pdf(
    cover_pdf=Path(args.cover),
    dp_mairie_pdf=Path(args.dp),
    output_pdf=Path(args.out),
  )
  print(f"Wrote {args.out}")
