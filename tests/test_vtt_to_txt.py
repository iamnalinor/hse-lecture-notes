from pathlib import Path

import vtt_to_txt

VTT = """WEBVTT
Kind: captions
Language: ru

00:00:01.000 --> 00:00:03.000 align:start position:0%
Здравствуйте,<00:00:02.000><c> давайте</c>

00:00:03.000 --> 00:00:04.000 align:start position:0%
Здравствуйте, давайте
начинать

00:00:40.000 --> 00:00:42.000 align:start position:0%
начинать
вторая фраза

00:01:15.000 --> 00:01:17.000
третья фраза
"""


def test_strips_tags_and_repeated_lines():
    text = vtt_to_txt.convert(VTT)
    assert "<c>" not in text and "<00:" not in text
    assert text.count("начинать") == 1
    assert text.count("Здравствуйте, давайте") == 1


def test_groups_into_timestamped_blocks():
    lines = vtt_to_txt.convert(VTT).splitlines()
    assert [line[:10] for line in lines] == ["[00:00:01]", "[00:00:40]", "[00:01:15]"]


def test_convert_dir_writes_txt_next_to_vtt(tmp_path: Path):
    (tmp_path / "lec03.ru.vtt").write_text(VTT, encoding="utf-8")
    written, errors = vtt_to_txt.convert_dir(tmp_path)
    assert not errors
    assert written == [tmp_path / "lec03.txt"]
    assert (tmp_path / "lec03.txt").read_text(encoding="utf-8").startswith("[00:00:01]")


def test_numbered_cues_and_failed_conversion_preserve_text(tmp_path):
    source = tmp_path / "lec01.ru.vtt"
    source.write_text("WEBVTT\n\n1\n00:01.000 --> 00:02.000\nhello")
    vtt_to_txt.convert_dir(tmp_path)
    target = tmp_path / "lec01.txt"
    assert target.read_text() == "[00:00:01] hello\n"
    source.write_text("WEBVTT")
    assert vtt_to_txt.convert_dir(tmp_path)[1]
    assert target.read_text() == "[00:00:01] hello\n"
