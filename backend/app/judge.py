from __future__ import annotations

import json
import re
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Literal

from .toolchains import ToolchainError, command_for
from .config import (
    JUDGE_CPP_COMPILE_TIMEOUT_SEC,
    JUDGE_CPP_RUN_TIMEOUT_SEC,
    JUDGE_MAX_OUTPUT_CHARS,
    JUDGE_PYTHON_TIMEOUT_SEC,
)
from .schemas import (
    CodingTestCase,
    JudgeRunResponse,
    JudgeStatus,
    JudgeTestResult,
    LspDiagnostic,
    LspDiagnosticsResponse,
)

_GCC_DIAG_RE = re.compile(
    r"^(?:<stdin>|[^:\n]+):(\d+):(\d+):\s*(fatal error|error|warning):\s*(.+)$"
)
_IDENT_AT_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*|\S")


def normalize_output(text: str) -> str:
    """Normalize line endings, trailing spaces per line, and trailing empty lines."""
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    lines = [line.rstrip() for line in lines]
    while lines and lines[-1] == "":
        lines.pop()
    return "\n".join(lines)


def _truncate(text: str, limit: int = JUDGE_MAX_OUTPUT_CHARS) -> str:
    if len(text) <= limit:
        return text
    return text[:limit] + "\n...[truncated]"


def _run_single_process(
    cmd: list[str],
    *,
    stdin_text: str,
    timeout_sec: float,
    cwd: Path,
) -> tuple[str, str, int | None, bool, int]:
    """Run subprocess and return (stdout, stderr, returncode, timed_out, runtime_ms)."""
    start = time.perf_counter()
    try:
        proc = subprocess.run(
            cmd,
            input=stdin_text,
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            cwd=str(cwd),
        )
        elapsed_ms = max(1, int(round((time.perf_counter() - start) * 1000)))
        return (
            _truncate(proc.stdout or ""),
            _truncate(proc.stderr or ""),
            proc.returncode,
            False,
            elapsed_ms,
        )
    except subprocess.TimeoutExpired as exc:
        elapsed_ms = max(1, int(round((time.perf_counter() - start) * 1000)))
        stdout = (
            exc.stdout.decode("utf-8", errors="replace")
            if isinstance(exc.stdout, bytes)
            else (exc.stdout or "")
        )
        stderr = (
            exc.stderr.decode("utf-8", errors="replace")
            if isinstance(exc.stderr, bytes)
            else (exc.stderr or "")
        )
        if not stderr:
            stderr = f"Time Limit Exceeded (> {timeout_sec:.1f}s)"
        return _truncate(stdout), _truncate(stderr), None, True, elapsed_ms


def run_judge(
    *,
    language: Literal["python", "cpp", "rust"],
    code: str,
    test_cases: list[CodingTestCase],
    include_hidden: bool = True,
    custom_input: str | None = None,
) -> JudgeRunResponse:
    """Execute user code in Python, Rust or C++ against test cases or a custom input."""
    is_custom = custom_input is not None
    if is_custom:
        cases_with_idx: list[tuple[int, CodingTestCase]] = [
            (
                0,
                CodingTestCase(
                    input=custom_input,
                    expected="",
                    hidden=False,
                    note="自测用例",
                ),
            )
        ]
    else:
        cases_with_idx = [
            (idx, tc)
            for idx, tc in enumerate(test_cases)
            if include_hidden or not tc.hidden
        ]

    try:
        command = command_for(language)
    except ToolchainError as exc:
        return JudgeRunResponse(
            language=language, status="CE", compile_error=str(exc),
            passed_count=0, total_count=len(cases_with_idx), total_runtime_ms=0, results=[],
        )

    with tempfile.TemporaryDirectory(prefix="practice_judge_") as tmp_str:
        tmpdir = Path(tmp_str)

        if language == "python":
            src_path = tmpdir / "solution.py"
            src_path.write_text(code, encoding="utf-8")
            run_cmd = [*command, str(src_path)]
            timeout_sec = JUDGE_PYTHON_TIMEOUT_SEC
        elif language in ("cpp", "rust"):
            if language == "rust":
                args = [*command, "-O"]
            else:
                args = [*command, "-O2", "-pipe"]
            src_path = tmpdir / ("solution.rs" if language == "rust" else "solution.cpp")
            bin_path = tmpdir / "solution"
            src_path.write_text(code, encoding="utf-8")

            compile_start = time.perf_counter()
            try:
                comp = subprocess.run(
                    [*args, str(src_path), "-o", str(bin_path)],
                    capture_output=True,
                    text=True,
                    timeout=JUDGE_CPP_COMPILE_TIMEOUT_SEC,
                    cwd=str(tmpdir),
                )
            except FileNotFoundError:
                return JudgeRunResponse(
                    language=language,
                    status="CE",
                    compile_error=f"{args[0]} compiler not found",
                    passed_count=0,
                    total_count=len(cases_with_idx),
                    total_runtime_ms=0,
                    results=[],
                )
            except subprocess.TimeoutExpired:
                compile_ms = int(round((time.perf_counter() - compile_start) * 1000))
                return JudgeRunResponse(
                    language=language,
                    status="CE",
                    compile_error=f"Compilation timed out (> {JUDGE_CPP_COMPILE_TIMEOUT_SEC:.0f}s)",
                    passed_count=0,
                    total_count=len(cases_with_idx),
                    total_runtime_ms=compile_ms,
                    results=[],
                )

            if comp.returncode != 0:
                compile_ms = max(
                    1, int(round((time.perf_counter() - compile_start) * 1000))
                )
                return JudgeRunResponse(
                    language=language,
                    status="CE",
                    compile_error=_truncate(comp.stderr or comp.stdout or "Compilation failed"),
                    passed_count=0,
                    total_count=len(cases_with_idx),
                    total_runtime_ms=compile_ms,
                    results=[],
                )

            run_cmd = [str(bin_path)]
            timeout_sec = JUDGE_CPP_RUN_TIMEOUT_SEC
        else:
            raise ValueError(f"Unsupported language: {language}")

        results: list[JudgeTestResult] = []
        passed_count = 0
        total_runtime_ms = 0
        first_fail_status: JudgeStatus | None = None

        for orig_idx, tc in cases_with_idx:
            stdout, stderr, returncode, timed_out, runtime_ms = _run_single_process(
                run_cmd,
                stdin_text=tc.input,
                timeout_sec=timeout_sec,
                cwd=tmpdir,
            )
            total_runtime_ms += runtime_ms

            if timed_out:
                case_status: JudgeStatus = "TLE"
                passed = False
            elif returncode != 0:
                case_status = "RE"
                passed = False
            elif is_custom:
                case_status = "AC"
                passed = True
            else:
                if normalize_output(stdout) == normalize_output(tc.expected):
                    case_status = "AC"
                    passed = True
                else:
                    case_status = "WA"
                    passed = False

            if passed:
                passed_count += 1
            elif first_fail_status is None:
                first_fail_status = case_status

            results.append(
                JudgeTestResult(
                    index=orig_idx,
                    hidden=tc.hidden,
                    note=tc.note,
                    passed=passed,
                    status=case_status,
                    runtime_ms=runtime_ms,
                    input=tc.input,
                    expected=tc.expected,
                    actual=stdout,
                    stderr=stderr,
                )
            )

        overall_status: JudgeStatus = (
            "AC" if first_fail_status is None else first_fail_status
        )
        return JudgeRunResponse(
            language=language,
            status=overall_status,
            compile_error=None,
            passed_count=passed_count,
            total_count=len(cases_with_idx),
            total_runtime_ms=total_runtime_ms,
            results=results,
        )


# ---------------------------------------------------------------------------
# Lightweight local diagnostics for Python, Rust and C++
# ---------------------------------------------------------------------------


def _token_end_col(lines: list[str], line_1based: int, col_1based: int) -> int:
    if 1 <= line_1based <= len(lines):
        line_text = lines[line_1based - 1]
        idx = max(0, col_1based - 1)
        if idx < len(line_text):
            m = _IDENT_AT_RE.match(line_text, idx)
            if m:
                return col_1based + len(m.group(0))
        return max(col_1based + 1, len(line_text) + 1)
    return col_1based + 1


def _unavailable(source: str, message: str) -> list[LspDiagnostic]:
    return [LspDiagnostic(line=1, column=1, end_line=1, end_column=2,
                          severity="warning", message=message, source=source)]


def _python_diagnostics(code: str) -> list[LspDiagnostic]:
    try:
        proc = subprocess.run(
            [*command_for("python"), str(Path(__file__).with_name("python_diagnostics.py"))],
            input=code, capture_output=True, text=True, timeout=4, check=True,
        )
        return [LspDiagnostic(**item) for item in json.loads(proc.stdout)]
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        return _unavailable("python", f"Python diagnostics unavailable: {exc}")


def _rust_diagnostics(code: str) -> list[LspDiagnostic]:
    if not code.strip():
        return []
    try:
        with tempfile.TemporaryDirectory(prefix="practice_rust_check_") as tmp:
            proc = subprocess.run(
                [*command_for("rust"), "--emit=metadata", "--error-format=json", "--crate-name=solution", "-"],
                cwd=tmp, input=code, capture_output=True, text=True, timeout=5,
            )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return _unavailable("rustc", f"Rust diagnostics unavailable: {exc}")
    result = []
    for line in proc.stderr.splitlines():
        try:
            item = json.loads(line)
        except ValueError:
            continue
        if item.get("level") not in ("warning", "error"):
            continue
        span = next((s for s in item.get("spans", []) if s["is_primary"]), None)
        if not span:
            continue
        tag = (item.get("code") or {}).get("code")
        result.append(LspDiagnostic(
            line=span["line_start"], column=span["column_start"],
            end_line=span["line_end"], end_column=span["column_end"],
            severity=item["level"], source="rustc",
            message=(f"[{tag}] " if tag else "") + item["message"],
        ))
    if proc.returncode and not result:
        return _unavailable("rustc", proc.stderr[:300] or "Rust diagnostics failed")
    return result


def _cpp_diagnostics(code: str) -> list[LspDiagnostic]:
    if not code.strip():
        return []
    lines = code.splitlines()
    try:
        proc = subprocess.run(
            [
                *command_for("cpp"),
                "-fsyntax-only",
                "-Wall",
                "-Wextra",
                "-fdiagnostics-color=never",
                "-x",
                "c++",
                "-",
            ],
            input=code,
            capture_output=True,
            text=True,
            timeout=6.0,
        )
    except FileNotFoundError:
        return [
            LspDiagnostic(
                line=1,
                column=1,
                end_line=1,
                end_column=2,
                severity="warning",
                message="g++ not found in PATH; C++ diagnostics unavailable",
                source="g++",
            )
        ]
    except subprocess.TimeoutExpired:
        return [
            LspDiagnostic(
                line=1,
                column=1,
                end_line=1,
                end_column=2,
                severity="warning",
                message="g++ syntax check timed out",
                source="g++",
            )
        ]

    diagnostics: list[LspDiagnostic] = []
    seen: set[tuple[int, int, str, str]] = set()
    for raw_line in (proc.stderr or "").splitlines():
        m = _GCC_DIAG_RE.match(raw_line.strip())
        if not m:
            continue
        line_num = max(1, int(m.group(1)))
        col_num = max(1, int(m.group(2)))
        kind = m.group(3)
        msg = m.group(4).strip()
        severity: Literal["error", "warning"] = (
            "error" if "error" in kind else "warning"
        )
        end_col = _token_end_col(lines, line_num, col_num)
        key = (line_num, col_num, severity, msg)
        if key in seen:
            continue
        seen.add(key)
        diagnostics.append(
            LspDiagnostic(
                line=line_num,
                column=col_num,
                end_line=line_num,
                end_column=end_col,
                severity=severity,
                message=msg,
                source="g++",
            )
        )

    if proc.returncode and not diagnostics:
        return _unavailable("g++", proc.stderr[:300] or "C++23 diagnostics failed")
    diagnostics.sort(key=lambda d: (d.line, d.column, 0 if d.severity == "error" else 1))
    return diagnostics


def run_lsp_diagnostics(
    *, language: Literal["python", "cpp", "rust"], code: str
) -> LspDiagnosticsResponse:
    """Fast local syntax & static diagnostics for Python, Rust and C++."""
    try:
        if language == "python":
            diags = _python_diagnostics(code)
        elif language == "rust":
            diags = _rust_diagnostics(code)
        elif language == "cpp":
            diags = _cpp_diagnostics(code)
        else:
            raise ValueError(f"Unsupported language: {language}")
    except ToolchainError as exc:
        diags = _unavailable(language, str(exc))
    return LspDiagnosticsResponse(diagnostics=diags)
