# Python helpers

One package, `lab_parts`, with four modules that stand alone. A product names a fixed commit and keeps no copy. It needs Python 3.12 or newer and no other package; only `Robots.enforce()` and `robots.by_requests()` need `requests`. Why it is built this way: `.spec-engine/changes/python-helpers/`.

| Module | What it does |
| :--- | :--- |
| `robots` | Asks a site's robots.txt whether this program may read an address (RFC 9309) |
| `report` | Annotations and the summary page of a GitHub Actions run; plain lines elsewhere |
| `workers` | Runs work in parallel processes and goes on when one is killed: names its item, tries it once more alone |
| `xlsx_cells` | Every non-empty cell of an `.xlsx` workbook as stored, with its number format |

## Install

Take the commit and the checksum from the table of versions. With checked hashes, in `requirements.in` or `requirements.txt`:

```
rutkala-lab-parts @ https://github.com/rutkala-lab/spec-engine-template/archive/<commit>.tar.gz#subdirectory=python \
    --hash=sha256:<checksum>
```

Without hashes: `pip install "rutkala-lab-parts @ git+https://github.com/rutkala-lab/spec-engine-template@<commit>#subdirectory=python"`. pip refuses this form together with `--require-hashes`.

pip builds the package and fetches `flit_core` for it, at a fixed version but without a checked hash. GitHub promises [six months' notice](https://github.blog/open-source/git/update-on-the-future-stability-of-source-code-archives-and-hashes/) before the checksum of an archive changes; when it does, the install stops and the new checksum goes in.

## Use

```python
from lab_parts import report, robots, workers, xlsx_cells

rules = robots.Robots("my-program", "my-program/1.0 (+https://example.org)")
rules.check("https://example.com/page")  # raises robots.Disallowed when the site closes it
rules.enforce()  # or: checks every call of `requests` in this process, redirects included

report.annotate("notice", "prices loaded", {"files": 3, "rows": 390})
report.step_summary("| file | rows |\n| --- | --- |\n| a.csv | 390 |")

if __name__ == "__main__":  # needed, because workers start as new processes
    found = workers.run(load, ["a.csv", "b.csv"], workers=4)  # load(item) stands at the top level of its module
    found["done"], found["refused"], found["left"]

for cell in xlsx_cells.cells("report.xlsx"):  # or bytes, or an open file
    cell["sheet_name"], cell["cell_ref"], cell["value_text"], cell["number_format"]
```

## What to know

**robots**
- No robots.txt (400 to 499) means everything is open. An answer of 429, or 500 and more, closes the site; it is asked again after 5 minutes. A failed connection is the caller's error.
- Rules hold for 24 hours. `kept=` takes a store of yours (`read(host)`, `write(host, record)`), so the next run does not ask again. `get=` takes your own way to ask, for example `by_requests(verify="roots.pem")`.
- `enforce()` holds for one process. Processes it starts, such as those of `workers`, call it themselves.
- `Crawl-delay` is not part of the RFC and is not read.
- The text of an error leaves out what stands after `?`, because it may hold a key.

**report**
- With the variable `RUN_FACTS` every annotation is also added, uncut, to that file, one JSON list a line.
- An annotation is cut at 3,900 characters, a summary at 1 MiB, because GitHub drops a larger one [as a whole](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands).

**workers**
- Items are keys of the answer: texts, numbers, tuples; each only once.
- `deadline` stops new work. What was begun is waited for, however long it takes.

**xlsx_cells**
- A date is a number; `number_format` says which numbers are dates. They count from 30 December 1899, or from 1 January 1904 when `dates_from_1904(source)` is true.
- `NotAWorkbook` (a `ValueError` and a `BadZipFile`): another kind of file, or a damaged one. Old `.xls` files are not read.
- Guards for files from outside: 2 million cells (`max_cells`), 1 GiB for one unpacked part.

## Versions

| Version | Commit | sha256 of the archive | What changed |
| :--- | :--- | :--- | :--- |
| 1.0.0 | `e84900c34a99cfe61deab874853cbfbe922ff031` | `1ba785e187b32ddd6c3f48b274f123d94feeaa9b3d4f70ae8f23ba178b7af7d1` | First version, from zohelo-data's `ingestion/common`, with the repairs listed in `02_ARCH.md` |

## Change it

`pip install --require-hashes -r tests/requirements.txt && pip install -e . --no-deps`, then `python -m unittest discover -s tests`, `ruff check .`, `mypy --strict src`. A new version: raise it in `pyproject.toml` and `__init__.py`, merge, then add its commit and checksum above.
