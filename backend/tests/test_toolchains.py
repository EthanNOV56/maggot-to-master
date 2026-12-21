"""Exercise fixed examples only. Never run code from imported content."""

import subprocess
import sys

import pytest

from backend.app import toolchains
from backend.app.judge import run_judge, run_lsp_diagnostics
from backend.app.schemas import CodingTestCase


@pytest.fixture(autouse=True)
def clear_commands():
    toolchains.command_for.cache_clear()
    yield
    toolchains.command_for.cache_clear()


@pytest.mark.parametrize(("language", "source"), [
    ("python", 'import sys\nassert sys.version_info[:2] == (3, 14)\nprint(t"42".strings[0])'),
    ("rust", """
fn main() {
    if let Some(x) = Some(42) && x > 0 {
        println!("{x}");
    }
}
"""),
    ("cpp", """
#include <cstdio>
static_assert(__cplusplus > 202002L);
constexpr int answer() {
    if consteval { return 42; } else { return 0; }
}
int main() {
    constexpr int x = answer();
    std::printf("%d", x);
}
"""),
])
def test_judge_and_editor_use_matching_versions(language, source):
    try:
        command = toolchains.command_for(language)
    except toolchains.ToolchainError as exc:
        pytest.skip(str(exc))
    if language == "rust":
        assert "--edition=2024" in command
        assert subprocess.check_output(
            [command[0], "--version"], text=True
        ).startswith("rustc 1.95.")
    if language == "cpp":
        assert "-std=c++23" in command
    assert not run_lsp_diagnostics(language=language, code=source).diagnostics
    result = run_judge(language=language, code=source, test_cases=[
        CodingTestCase(input="", expected="42"),
    ])
    assert result.status == "AC", result


@pytest.mark.parametrize(("language", "variable", "actual", "required"), [
    ("python", "PRACTICE_PYTHON", "Python 3.13.1", "Python 3.14"),
    ("rust", "PRACTICE_RUSTC", "rustc 1.96.0", "rustc 1.95"),
    ("cpp", "PRACTICE_CXX", None, "C++23"),
])
def test_unavailable_toolchain_reports_reason(
    monkeypatch, tmp_path, language, variable, actual, required,
):
    if actual:
        monkeypatch.setenv(variable, sys.executable)
        monkeypatch.setattr(subprocess, "check_output", lambda *a, **kw: actual)
    else:
        monkeypatch.setenv(variable, str(tmp_path / "missing"))
    result = run_judge(language=language, code="invalid", test_cases=[], custom_input="")
    assert result.status == "CE" and required in result.compile_error
    assert not result.results
    diagnostics = run_lsp_diagnostics(language=language, code="invalid").diagnostics
    assert len(diagnostics) == 1
    assert diagnostics[0].severity == "warning" and required in diagnostics[0].message


def test_select_installed_rust_without_changing_default(monkeypatch, tmp_path):
    monkeypatch.delenv("PRACTICE_RUSTC", raising=False)
    rustup = str(tmp_path / "rustup")
    rustc = str(tmp_path / "1.95.0" / "rustc")
    monkeypatch.setattr(toolchains.shutil, "which", {"rustup": rustup, rustc: rustc}.get)

    def check_output(args, **kwargs):
        if args[0] == rustup:
            assert args[1:] == ["which", "--toolchain", "1.95.0", "rustc"]
            return rustc + "\n"
        assert args == [rustc, "--edition=2024", "--version"]
        return "rustc 1.95.0"

    monkeypatch.setattr(subprocess, "check_output", check_output)
    assert toolchains.command_for("rust") == (rustc, "--edition=2024")


def test_python_judge_can_differ_from_service(monkeypatch, tmp_path):
    monkeypatch.delenv("PRACTICE_PYTHON", raising=False)
    monkeypatch.setattr(sys, "version_info", (3, 12, 0))
    python = str(tmp_path / "python3.14")
    monkeypatch.setattr(toolchains.shutil, "which", {"python3.14": python}.get)
    monkeypatch.setattr(subprocess, "check_output", lambda *a, **kw: "Python 3.14.4")
    assert toolchains.command_for("python") == (python, "-I")
