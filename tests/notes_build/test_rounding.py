import json
import subprocess

from notes_build.common import CONTENT, PANDOC
from notes_build.pud_text import ROUNDING_CLAUSE


def test_default_rounding_clause():
    document = CONTENT / "legal" / f"{ROUNDING_CLAUSE['slug']}.md"
    ast = json.loads(subprocess.check_output([PANDOC, str(document), "-t", "json"]))
    (clause,) = [
        body
        for block in ast["blocks"]
        if block["t"] == "Div"
        for (anchor, classes, _), body in [block["c"]]
        if anchor == ROUNDING_CLAUSE["anchor"] and "clause" in classes
    ]
    text = subprocess.check_output(
        [PANDOC, "-f", "json", "-t", "plain", "--wrap=none"],
        input=json.dumps({**ast, "blocks": clause}),
        text=True,
    )
    assert "Если в ПУД отсутствует правило округления" in text
    assert "арифметическое округление" in text
