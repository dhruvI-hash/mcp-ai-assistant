"""MCP server: spreadsheets. Local CSV files by default, Google Sheets when configured."""

import csv
import os
import re

from mcp.server.mcpserver import MCPServer

from .common import READ, WRITE, data_dir

server = MCPServer("sheets")


def _google():
    """Return the configured Google spreadsheet, or None for local demo mode."""
    key_file, sheet_id = os.getenv("GOOGLE_SERVICE_ACCOUNT_FILE"), os.getenv("GOOGLE_SHEET_ID")
    if not (key_file and sheet_id):
        return None
    import gspread

    return gspread.service_account(filename=key_file).open_by_key(sheet_id)


def _folder():
    folder = data_dir() / "sheets"
    if not folder.exists():
        folder.mkdir()
        _write_csv(folder / "sales_targets.csv", [
            ["region", "monthly_target"], ["North America", 120000], ["Europe", 90000],
            ["Asia Pacific", 60000], ["Latin America", 30000],
        ])
    return folder


def _path(sheet: str):
    if not re.fullmatch(r"[\w\- ]{1,60}", sheet):
        raise ValueError("Sheet names may only contain letters, numbers, spaces, '-' and '_'.")
    return _folder() / f"{sheet}.csv"


def _write_csv(path, rows, mode="w"):
    with open(path, mode, newline="", encoding="utf-8") as f:
        csv.writer(f).writerows(rows)


@server.tool(annotations=READ)
def list_sheets() -> list[str]:
    """List the available sheets."""
    if book := _google():
        return [w.title for w in book.worksheets()]
    return sorted(p.stem for p in _folder().glob("*.csv"))


@server.tool(annotations=READ)
def read_sheet(sheet: str) -> list[list[str]]:
    """Read every row of a sheet. The first row is the header."""
    if book := _google():
        return book.worksheet(sheet).get_all_values()
    path = _path(sheet)
    if not path.exists():
        raise ValueError(f"No sheet named {sheet!r}.")
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.reader(f))


@server.tool(annotations=WRITE)
def write_sheet(sheet: str, rows: list[list[str | float]]) -> str:
    """Create a sheet, or replace its whole contents, with these rows (header first)."""
    if book := _google():
        import gspread

        try:
            tab = book.worksheet(sheet)
            tab.clear()
        except gspread.WorksheetNotFound:
            tab = book.add_worksheet(sheet, rows=max(len(rows), 100), cols=26)
        tab.update(rows)
    else:
        _write_csv(_path(sheet), rows)
    return f"Wrote {len(rows)} rows to {sheet}."


@server.tool(annotations=WRITE)
def append_rows(sheet: str, rows: list[list[str | float]]) -> str:
    """Add rows to the end of an existing sheet."""
    if book := _google():
        book.worksheet(sheet).append_rows(rows)
    else:
        path = _path(sheet)
        if not path.exists():
            raise ValueError(f"No sheet named {sheet!r}.")
        _write_csv(path, rows, mode="a")
    return f"Appended {len(rows)} rows to {sheet}."


if __name__ == "__main__":
    server.run()
