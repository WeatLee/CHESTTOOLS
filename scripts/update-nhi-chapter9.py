#!/usr/bin/env python3
"""Import the official chapter 9 DOCX, retaining tables in document order.

Run from the repository with python-docx installed. Pass the verified official
DOCX and its version dates; review the diff and run the tests before publishing.
Section 6 is retained unchanged. This does not change curated clinical cards.
"""
import argparse
import difflib
import json
import re
import unicodedata
from pathlib import Path
from docx import Document
from docx.oxml.ns import qn
from docx.text.paragraph import Paragraph

root = Path(__file__).resolve().parents[1]
tools = root / "Tools"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("docx", type=Path)
parser.add_argument("--label", required=True)
parser.add_argument("--effective-date", required=True, help="ROC date, e.g. 116/1/1")
parser.add_argument("--retrieved-at", required=True, help="ISO datetime with Taiwan offset")
parser.add_argument("--source", required=True, help="Official source DOCX URL")
args = parser.parse_args()

paths = sorted(tools.glob("nhi-data-*.js"))
def read_part(path):
    return json.loads(re.fullmatch(r"window\.NHI_DATA_PARTS\.push\((.*)\);\s*", path.read_text(encoding="utf-8"), re.S)[1])
db = json.loads("".join(map(read_part, paths)))
old = [p["text"] for p in db["paragraphs"] if p["section"] == 9]
document = Document(args.docx)
new = [Paragraph(p, document).text.strip() for p in document.element.body.iter(qn("w:p"))]
new = [p for p in new if p]
def norm(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s))
assert new and "抗癌瘤藥物" in new[0], "Not official chapter 9"
assert any("給付範圍" in p for p in new), "Missing table paragraphs"
assert len(new) > .9 * len(old), "Unexpected paragraph loss"
diff = difflib.SequenceMatcher(None, list(map(norm, old)), list(map(norm, new)), autojunk=False)
assert diff.ratio() > .9, "Unexpected large change; review manually"
ordinal_map = {}
for tag, a, b, c, d in diff.get_opcodes():
    if tag == "equal":
        ordinal_map.update({i + 1: j + 1 for i, j in zip(range(a, b), range(c, d))})
    else:
        print(f"{tag}: old {a+1}-{b}, new {c+1}-{d}")
        print("  old:", " | ".join(old[a:b])[:150])
        print("  new:", " | ".join(new[c:d])[:150])
        # Some tracked heading texts legitimately change without shifting ordinal.
        if b - a == d - c == 1:
            ordinal_map[a + 1] = c + 1

# The bundled dose helper uses chapter 9 ordinal keys in three pages.
# Remap them against the extracted document before moving the data.
page_changes = {}
for name in ("nhi-drug-rules.html", "nhi-quick-finder.html", "lung-cancer-nhi-pathway.html"):
    path = tools / name
    text = path.read_text(encoding="utf-8")
    def remap_map(match):
        return "const io={" + re.sub(r"(\d+):", lambda m: str(ordinal_map[int(m[1])]) + ":", match[1]) + "};"
    text, count = re.subn(r"const io=\{([^{}]+)\};", remap_map, text)
    assert count == 1, name
    text, count = re.subn(r"(key==='9\.69' && row\.ordinal!==)(\d+)", lambda m: m[1] + str(ordinal_map[int(m[2])]), text)
    assert count == 1, name
    # UFT ordinal must remain the same with this version (fail closed otherwise).
    assert ordinal_map[88] == 88
    page_changes[path] = text

db["versions"] = [
    v if v["section"] != 9 else dict(v, update_label=args.label,
                                    effective_date=args.effective_date,
                                    retrieved_at=args.retrieved_at,
                                    source_url=args.source)
    for v in db["versions"]
]
db["paragraphs"] = [p for p in db["paragraphs"] if p["section"] != 9] + [
    dict(section=9, ordinal=i, text=p, update_label=args.label)
    for i, p in enumerate(new, 1)
]
serialized = json.dumps(db, ensure_ascii=False, separators=(",", ":"))
chunks = [serialized[i:i+42000] for i in range(0, len(serialized), 42000)]
# HTML includes a fixed list of part scripts. Fail if the count changes; update
# the list and cache token together before deployment.
assert len(chunks) == len(paths), "Shard count changed; update HTML script list"
for path, part in zip(paths, chunks):
    path.write_text("window.NHI_DATA_PARTS.push(" + json.dumps(part, ensure_ascii=False) + ");\n", encoding="utf-8")
for path, content in page_changes.items():
    path.write_text(content, encoding="utf-8")
print(f"Imported {len(new)} chapter 9 paragraphs; preserved section 6; {len(chunks)} shards.")
