"""Standalone Python diagnostics. Read source from stdin, never execute it."""
from __future__ import annotations

import ast
import builtins
import json
import re
import shutil
import subprocess
import symtable
import sys
from typing import Literal

LspDiagnostic = dict

_BUILTIN_NAMES = set(dir(builtins)) | {
    "__name__",
    "__file__",
    "__doc__",
    "__package__",
    "__spec__",
    "__loader__",
    "__builtins__",
    "__annotations__",
    "__debug__",
}

_IDENT_AT_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*|\S")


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


def _python_diagnostics_ruff(code: str) -> list[LspDiagnostic] | None:
    ruff_bin = shutil.which("ruff")
    if not ruff_bin:
        return None
    try:
        proc = subprocess.run(
            [
                ruff_bin,
                "check",
                "--target-version",
                "py314",
                "--stdin-filename",
                "solution.py",
                "--output-format",
                "json",
                "-",
            ],
            input=code,
            capture_output=True,
            text=True,
            timeout=2.0,
        )
        if not proc.stdout.strip():
            return None
        raw_items = json.loads(proc.stdout)
    except Exception:
        return None

    diagnostics: list[LspDiagnostic] = []
    for item in raw_items:
        loc = item.get("location") or {}
        end_loc = item.get("end_location") or loc
        code_id = str(item.get("code") or "")
        severity: Literal["error", "warning"] = (
            "error"
            if code_id in {"F821", "F822", "F823", "E999"} or code_id.startswith("invalid-syntax")
            else "warning"
        )
        line = max(1, int(loc.get("row", 1)))
        col = max(1, int(loc.get("column", 1)))
        end_line = max(line, int(end_loc.get("row", line)))
        end_col = max(col + 1, int(end_loc.get("column", col + 1)))
        msg = item.get("message", "Lint issue")
        if code_id:
            msg = f"[{code_id}] {msg}"
        diagnostics.append(
            LspDiagnostic(
                line=line,
                column=col,
                end_line=end_line,
                end_column=end_col,
                severity=severity,
                message=msg,
                source="ruff",
            )
        )
    return diagnostics


def _python_diagnostics_builtin(code: str) -> list[LspDiagnostic]:
    lines = code.splitlines()
    try:
        tree = ast.parse(code, filename="<solution.py>")
        compile(tree, "<solution.py>", "exec")
    except SyntaxError as exc:
        line = max(1, int(exc.lineno or 1))
        col = max(1, int(exc.offset or 1))
        end_line = max(line, int(getattr(exc, "end_lineno", None) or line))
        raw_end_col = getattr(exc, "end_offset", None)
        if raw_end_col and raw_end_col > col:
            end_col = int(raw_end_col)
        else:
            end_col = _token_end_col(lines, line, col)
        return [
            LspDiagnostic(
                line=line,
                column=col,
                end_line=end_line,
                end_column=end_col,
                severity="error",
                message=exc.msg or str(exc),
                source="python",
            )
        ]

    # Prefer ruff if available in PATH; otherwise use built-in symtable + AST analyzer.
    ruff_diags = _python_diagnostics_ruff(code)
    if ruff_diags is not None and not any("invalid-syntax" in d["message"] for d in ruff_diags):
        return ruff_diags

    diagnostics: list[LspDiagnostic] = []
    has_star_import = any(
        isinstance(node, ast.ImportFrom)
        and any(alias.name == "*" for alias in node.names)
        for node in ast.walk(tree)
    )

    try:
        top_table = symtable.symtable(code, "<solution.py>", "exec")
    except Exception:
        return diagnostics

    module_defined: set[str] = set(_BUILTIN_NAMES)
    for sym in top_table.get_symbols():
        if sym.is_assigned() or sym.is_imported() or sym.is_namespace():
            module_defined.add(sym.get_name())

    undefined_names: set[str] = set()
    unused_locals: list[tuple[str, int]] = []

    def inspect_table(tbl: symtable.SymbolTable, is_module: bool) -> None:
        for sym in tbl.get_symbols():
            name = sym.get_name()
            if (
                not has_star_import
                and sym.is_referenced()
                and not sym.is_local()
                and not sym.is_parameter()
                and not sym.is_imported()
                and not sym.is_free()
                and not sym.is_assigned()
                and name not in module_defined
            ):
                undefined_names.add(name)

            if (
                not is_module
                and tbl.get_type() == "function"
                and sym.is_local()
                and sym.is_assigned()
                and not sym.is_referenced()
                and not sym.is_parameter()
                and not sym.is_imported()
                and not name.startswith("_")
            ):
                unused_locals.append((name, tbl.get_lineno()))

        for child in tbl.get_children():
            inspect_table(child, is_module=False)

    inspect_table(top_table, is_module=True)

    # Locate AST nodes for undefined names (skip annotations to avoid false positives)
    annotation_nodes: set[int] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.arg) and node.annotation is not None:
            for sub in ast.walk(node.annotation):
                annotation_nodes.add(id(sub))
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.returns is not None:
            for sub in ast.walk(node.returns):
                annotation_nodes.add(id(sub))
        elif isinstance(node, ast.AnnAssign) and node.annotation is not None:
            for sub in ast.walk(node.annotation):
                annotation_nodes.add(id(sub))

    if undefined_names:
        seen_undef_pos: set[tuple[int, int, str]] = set()
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Name)
                and isinstance(node.ctx, ast.Load)
                and node.id in undefined_names
                and id(node) not in annotation_nodes
            ):
                line = max(1, int(getattr(node, "lineno", 1)))
                col = max(1, int(getattr(node, "col_offset", 0)) + 1)
                end_line = max(line, int(getattr(node, "end_lineno", line) or line))
                end_col = max(
                    col + len(node.id),
                    int(getattr(node, "end_col_offset", col + len(node.id) - 1) or (col + len(node.id) - 1)) + 1,
                )
                key = (line, col, node.id)
                if key not in seen_undef_pos:
                    seen_undef_pos.add(key)
                    diagnostics.append(
                        LspDiagnostic(
                            line=line,
                            column=col,
                            end_line=end_line,
                            end_column=end_col,
                            severity="error",
                            message=f"Undefined name '{node.id}'",
                            source="python",
                        )
                    )

    if unused_locals:
        unused_name_set = {name for name, _ in unused_locals}
        reported_unused: set[tuple[int, str]] = set()
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                fn_unused = {
                    name for name, fn_line in unused_locals if fn_line == node.lineno
                }
                if not fn_unused:
                    continue
                for sub in ast.walk(node):
                    if (
                        isinstance(sub, ast.Name)
                        and isinstance(sub.ctx, ast.Store)
                        and sub.id in fn_unused
                        and sub.id in unused_name_set
                    ):
                        key = (node.lineno, sub.id)
                        if key in reported_unused:
                            continue
                        reported_unused.add(key)
                        line = max(1, int(getattr(sub, "lineno", 1)))
                        col = max(1, int(getattr(sub, "col_offset", 0)) + 1)
                        end_line = max(line, int(getattr(sub, "end_lineno", line) or line))
                        end_col = max(
                            col + len(sub.id),
                            int(getattr(sub, "end_col_offset", col + len(sub.id) - 1) or (col + len(sub.id) - 1)) + 1,
                        )
                        diagnostics.append(
                            LspDiagnostic(
                                line=line,
                                column=col,
                                end_line=end_line,
                                end_column=end_col,
                                severity="warning",
                                message=f"Local variable '{sub.id}' is assigned to but never used",
                                source="python",
                            )
                        )

    diagnostics.sort(key=lambda d: (d["line"], d["column"], 0 if d["severity"] == "error" else 1))
    return diagnostics


if __name__ == "__main__":
    print(json.dumps(_python_diagnostics_builtin(sys.stdin.read())))
