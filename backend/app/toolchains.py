"""Resolve judge and editor commands only when local execution is requested."""

import os
import shutil
import subprocess
import sys
from functools import cache
from pathlib import Path


class ToolchainError(RuntimeError):
    """The requested language toolchain is missing or incompatible."""


def _rustc() -> str:
    if override := os.getenv("PRACTICE_RUSTC"):
        return override
    # Select an installed compiler without changing the user's rustup default.
    if rustup := shutil.which("rustup"):
        try:
            return subprocess.check_output(
                [rustup, "which", "--toolchain", "1.95.0", "rustc"],
                text=True, stderr=subprocess.DEVNULL, timeout=3,
            ).strip()
        except (OSError, subprocess.SubprocessError):
            pass
    return "rustc"


@cache
def command_for(language: str) -> tuple[str, ...]:
    """Share the same executable and flags between judging and diagnostics."""
    if language == "python":
        default = sys.executable if sys.version_info[:2] == (3, 14) else "python3.14"
        binary = os.getenv("PRACTICE_PYTHON") or default
        flags = ("-I",)
        required = "Python 3.14"
    elif language == "rust":
        binary = _rustc()
        flags = ("--edition=2024",)
        required = "rustc 1.95"
    elif language == "cpp":
        binary = os.getenv("PRACTICE_CXX") or "g++"
        flags = ("-std=c++23",)
        required = "C++23"
    else:
        raise ValueError(f"Unsupported language: {language}")

    path = shutil.which(binary)
    if not path:
        raise ToolchainError(f"{required} required. Executable not found: {binary}")
    # Keep virtualenv and toolchain symlinks intact when switching to a temporary cwd.
    command = (str(Path(path).absolute()), *flags)
    if language != "cpp":
        try:
            version = subprocess.check_output(
                [*command, "--version"], text=True, stderr=subprocess.STDOUT, timeout=3,
            ).strip()
        except (OSError, subprocess.SubprocessError) as exc:
            raise ToolchainError(f"Cannot verify {required} using {binary}") from exc
        if not version.startswith(required + "."):
            raise ToolchainError(f"{required} required. Found {version} using {binary}")
    return command
