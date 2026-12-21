from __future__ import annotations

import re
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

try:
    from yaml import CSafeLoader as SafeLoader
except ImportError:
    from yaml import SafeLoader

from .schemas import (
    ExamBlueprint,
    GuideFrontmatter,
    ModuleDef,
    Question,
    QuestionBankFile,
    ResolvedGuideRef,
    TocEntry,
    Track,
    TracksFile,
)

_FRONTMATTER_RE = re.compile(
    r"^\ufeff?---[ \t]*\r?\n(.*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)(.*)",
    re.DOTALL,
)
_HEADING_RE = re.compile(r"^(#{2,3})\s+(.+?)\s*#*\s*$")
_FENCE_RE = re.compile(r"^[ \t]{0,3}(`{3,}|~{3,})")


def slugify_heading(text: str) -> str:
    """Deterministic slug generator preserving Chinese/Unicode word chars and ASCII."""
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    cleaned = re.sub(r"<[^>]+>", "", cleaned)
    cleaned = cleaned.replace("`", "").replace("*", "").replace("~", "")
    cleaned = cleaned.strip().lower()
    cleaned = re.sub(r"[^\w\s-]", "", cleaned, flags=re.UNICODE)
    cleaned = re.sub(r"[\s_]+", "-", cleaned)
    cleaned = re.sub(r"-{2,}", "-", cleaned).strip("-")
    return cleaned or "section"


def extract_toc(markdown_body: str) -> list[TocEntry]:
    """Extract H2 and H3 headings from Markdown while ignoring fenced code blocks."""
    toc: list[TocEntry] = []
    seen_slugs: dict[str, int] = {}
    in_fence = False
    fence_char = ""
    fence_len = 0

    for line in markdown_body.splitlines():
        fence_match = _FENCE_RE.match(line)
        if fence_match:
            marker = fence_match.group(1)
            if not in_fence:
                in_fence = True
                fence_char = marker[0]
                fence_len = len(marker)
            elif marker[0] == fence_char and len(marker) >= fence_len:
                in_fence = False
                fence_char = ""
                fence_len = 0
            continue

        if in_fence:
            continue

        m = _HEADING_RE.match(line)
        if not m:
            continue

        level = len(m.group(1))
        raw_text = m.group(2).strip()
        base_slug = slugify_heading(raw_text)
        count = seen_slugs.get(base_slug, 0) + 1
        seen_slugs[base_slug] = count
        slug = base_slug if count == 1 else f"{base_slug}-{count}"
        toc.append(TocEntry(level=level, text=raw_text, slug=slug))

    return toc


def parse_guide_markdown(raw_text: str) -> tuple[GuideFrontmatter, str, list[TocEntry]]:
    """Parse YAML frontmatter and Markdown body from a study guide file."""
    m = _FRONTMATTER_RE.match(raw_text)
    if not m:
        raise ValueError("Guide markdown must begin with YAML frontmatter enclosed by '---'")
    yaml_part, body_part = m.group(1), m.group(2)
    try:
        parsed = yaml.safe_load(yaml_part)
    except yaml.YAMLError as exc:
        raise ValueError(f"Invalid YAML frontmatter: {exc}") from exc
    if not isinstance(parsed, dict):
        raise ValueError("Guide YAML frontmatter must be a mapping")
    meta = GuideFrontmatter.model_validate(parsed)
    body = body_part.lstrip("\r\n")
    toc = extract_toc(body)
    return meta, body, toc


def validate_bank_yaml(
    raw_text: str,
    valid_modules: set[str] | None = None,
    valid_tracks: set[str] | None = None,
) -> QuestionBankFile:
    """Strictly validate a question bank YAML payload."""
    try:
        parsed = yaml.safe_load(raw_text)
    except yaml.YAMLError as exc:
        raise ValueError(f"Invalid YAML syntax: {exc}") from exc
    if not isinstance(parsed, dict):
        raise ValueError("Bank YAML root must be a mapping")

    bank = QuestionBankFile.model_validate(parsed)

    seen_ids: set[str] = set()
    for q in bank.questions:
        if q.id in seen_ids:
            raise ValueError(f"Duplicate question id '{q.id}' within bank file")
        seen_ids.add(q.id)
        if valid_modules is not None and q.module not in valid_modules:
            raise ValueError(
                f"Question '{q.id}' has unknown module '{q.module}' (valid: {sorted(valid_modules)})"
            )
        if valid_tracks is not None:
            for tr in q.tracks:
                if tr not in valid_tracks:
                    raise ValueError(
                        f"Question '{q.id}' has unknown track '{tr}' (valid: {sorted(valid_tracks)})"
                    )
    return bank


def validate_exam_yaml(
    raw_text: str,
    known_question_ids: set[str] | None = None,
    valid_tracks: set[str] | None = None,
) -> ExamBlueprint:
    """Strictly validate an exam blueprint YAML payload."""
    try:
        parsed = yaml.safe_load(raw_text)
    except yaml.YAMLError as exc:
        raise ValueError(f"Invalid YAML syntax: {exc}") from exc
    if not isinstance(parsed, dict):
        raise ValueError("Exam blueprint YAML root must be a mapping")

    bp = ExamBlueprint.model_validate(parsed)
    if valid_tracks is not None and bp.track and bp.track not in valid_tracks:
        raise ValueError(
            f"Blueprint '{bp.id}' has unknown track '{bp.track}' (valid: {sorted(valid_tracks)})"
        )
    if known_question_ids is not None:
        missing: list[str] = []
        for sec in bp.sections:
            for qid in sec.question_ids:
                if qid not in known_question_ids:
                    missing.append(qid)
        if missing:
            raise ValueError(
                f"Blueprint '{bp.id}' references unknown question_ids: {missing[:10]}"
            )
    return bp


def validate_guide_markdown(
    raw_text: str,
    valid_modules: set[str] | None = None,
    valid_tracks: set[str] | None = None,
) -> tuple[GuideFrontmatter, str, list[TocEntry]]:
    """Strictly validate a study guide Markdown file with frontmatter."""
    meta, body, toc = parse_guide_markdown(raw_text)
    if valid_modules is not None:
        allowed_modules = valid_modules | {"general"}
        if meta.module not in allowed_modules:
            raise ValueError(
                f"Guide '{meta.id}' has unknown module '{meta.module}' (valid: {sorted(allowed_modules)})"
            )
    if valid_tracks is not None:
        for tr in meta.tracks:
            if tr not in valid_tracks:
                raise ValueError(
                    f"Guide '{meta.id}' has unknown track '{tr}' (valid: {sorted(valid_tracks)})"
                )
    return meta, body, toc


@dataclass
class LoadedGuide:
    meta: GuideFrontmatter
    content: str
    toc: list[TocEntry]
    source_path: Path


class ContentStore:
    """In-memory indexed store of tracks, modules, question banks, guides, and exam blueprints."""

    def __init__(self, content_dir: Path) -> None:
        self.content_dir = Path(content_dir)
        self._lock = threading.RLock()

        self.tracks: list[Track] = []
        self.tracks_by_id: dict[str, Track] = {}
        self.modules: list[ModuleDef] = []
        self.modules_by_id: dict[str, ModuleDef] = {}

        self.questions: list[Question] = []
        self.questions_by_id: dict[str, Question] = {}
        self.question_source_file: dict[str, Path] = {}

        self.guides: list[LoadedGuide] = []
        self.guides_by_id: dict[str, LoadedGuide] = {}

        self.blueprints: list[ExamBlueprint] = []
        self.blueprints_by_id: dict[str, ExamBlueprint] = {}

        self.guide_to_question_ids: dict[str, list[str]] = {}
        self.question_resolved_guides: dict[str, list[ResolvedGuideRef]] = {}

        self.warnings: list[str] = []
        self.duplicate_question_ids: list[str] = []

        self.reload()

    def reload(self) -> list[str]:
        """Reload all YAML/Markdown content from disk atomically."""
        warnings: list[str] = []
        duplicate_qids: list[str] = []

        # 1. Load tracks.yaml
        tracks_path = self.content_dir / "tracks.yaml"
        if not tracks_path.is_file():
            raise FileNotFoundError(f"Missing required config file: {tracks_path}")

        raw_tracks = yaml.safe_load(tracks_path.read_text(encoding="utf-8"))
        tracks_file = TracksFile.model_validate(raw_tracks)
        tracks = list(tracks_file.tracks)
        tracks_by_id = {t.id: t for t in tracks}
        modules = sorted(tracks_file.modules, key=lambda m: (m.order, m.id))
        modules_by_id = {m.id: m for m in modules}
        valid_module_ids = set(modules_by_id.keys())
        valid_track_ids = set(tracks_by_id.keys())

        # 2. Load guides/*.md
        guides: list[LoadedGuide] = []
        guides_by_id: dict[str, LoadedGuide] = {}
        guides_dir = self.content_dir / "guides"
        if guides_dir.is_dir():
            for md_path in sorted(guides_dir.glob("*.md")):
                try:
                    raw_md = md_path.read_text(encoding="utf-8")
                    meta, body, toc = parse_guide_markdown(raw_md)
                except Exception as exc:
                    warnings.append(f"Failed to load guide '{md_path.name}': {exc}")
                    continue

                if meta.id in guides_by_id:
                    warnings.append(
                        f"Duplicate guide id '{meta.id}' in '{md_path.name}'"
                    )
                    continue

                if meta.module not in (valid_module_ids | {"general"}):
                    warnings.append(
                        f"Guide '{meta.id}' ({md_path.name}) references unknown module '{meta.module}'"
                    )
                for tr in meta.tracks:
                    if tr not in valid_track_ids:
                        warnings.append(
                            f"Guide '{meta.id}' ({md_path.name}) references unknown track '{tr}'"
                        )

                loaded = LoadedGuide(
                    meta=meta, content=body, toc=toc, source_path=md_path
                )
                guides.append(loaded)
                guides_by_id[meta.id] = loaded

        guides.sort(key=lambda g: (g.meta.order, g.meta.id))

        # 3. Load banks/*.yaml
        questions: list[Question] = []
        questions_by_id: dict[str, Question] = {}
        question_source_file: dict[str, Path] = {}
        banks_dir = self.content_dir / "banks"
        if banks_dir.is_dir():
            bank_files = sorted(
                list(banks_dir.glob("*.yaml")) + list(banks_dir.glob("*.yml"))
            )
            for bank_path in bank_files:
                try:
                    raw_bank = yaml.load(
                        bank_path.read_text(encoding="utf-8"), Loader=SafeLoader
                    )
                    if raw_bank is None:
                        warnings.append(f"Bank file '{bank_path.name}' is empty")
                        continue
                    bank = QuestionBankFile.model_validate(raw_bank)
                except Exception as exc:
                    warnings.append(f"Failed to load bank '{bank_path.name}': {exc}")
                    continue

                for q in bank.questions:
                    if q.id in questions_by_id:
                        duplicate_qids.append(q.id)
                        warnings.append(
                            f"Duplicate question id '{q.id}' in '{bank_path.name}' "
                            f"(already loaded from '{question_source_file[q.id].name}')"
                        )
                        continue
                    if q.module not in valid_module_ids:
                        warnings.append(
                            f"Question '{q.id}' ({bank_path.name}) references unknown module '{q.module}'"
                        )
                    for tr in q.tracks:
                        if tr not in valid_track_ids:
                            warnings.append(
                                f"Question '{q.id}' ({bank_path.name}) references unknown track '{tr}'"
                            )
                    questions.append(q)
                    questions_by_id[q.id] = q
                    question_source_file[q.id] = bank_path

        # Use the same module order as the dashboard, independent of filenames.
        module_order = {mod.id: index for index, mod in enumerate(modules)}
        questions.sort(key=lambda q: module_order.get(q.module, len(modules)))

        # 4. Build bidirectional guide <-> question index
        guide_to_question_ids: dict[str, list[str]] = {g.meta.id: [] for g in guides}
        guide_to_qset: dict[str, set[str]] = {g.meta.id: set() for g in guides}
        question_resolved_guides: dict[str, list[ResolvedGuideRef]] = {}

        guides_by_module: dict[str, list[LoadedGuide]] = {}
        for g in guides:
            guides_by_module.setdefault(g.meta.module, []).append(g)

        for q in questions:
            resolved_list: list[ResolvedGuideRef] = []
            if q.guide_refs:
                for ref in q.guide_refs:
                    if "#" in ref:
                        gid, anchor = ref.split("#", 1)
                        anchor = anchor or None
                    else:
                        gid, anchor = ref, None

                    guide_obj = guides_by_id.get(gid)
                    if guide_obj is None:
                        warnings.append(
                            f"Question '{q.id}' references unknown guide '{gid}' (ref='{ref}')"
                        )
                        continue
                    resolved_list.append(
                        ResolvedGuideRef(
                            id=gid, title=guide_obj.meta.title, anchor=anchor
                        )
                    )
                    if q.id not in guide_to_qset[gid]:
                        guide_to_qset[gid].add(q.id)
                        guide_to_question_ids[gid].append(q.id)
            else:
                # Fallback: link questions without explicit guide_refs to guides in the same module
                for g in guides_by_module.get(q.module, []):
                    gid = g.meta.id
                    if q.id not in guide_to_qset[gid]:
                        guide_to_qset[gid].add(q.id)
                        guide_to_question_ids[gid].append(q.id)

            question_resolved_guides[q.id] = resolved_list

        # 5. Load exams/*.yaml
        blueprints: list[ExamBlueprint] = []
        blueprints_by_id: dict[str, ExamBlueprint] = {}
        exams_dir = self.content_dir / "exams"
        if exams_dir.is_dir():
            exam_files = sorted(
                list(exams_dir.glob("*.yaml")) + list(exams_dir.glob("*.yml"))
            )
            for exam_path in exam_files:
                try:
                    raw_exam = yaml.safe_load(exam_path.read_text(encoding="utf-8"))
                    if raw_exam is None:
                        warnings.append(f"Exam file '{exam_path.name}' is empty")
                        continue
                    bp = ExamBlueprint.model_validate(raw_exam)
                except Exception as exc:
                    warnings.append(f"Failed to load exam '{exam_path.name}': {exc}")
                    continue

                if bp.id in blueprints_by_id:
                    warnings.append(
                        f"Duplicate exam blueprint id '{bp.id}' in '{exam_path.name}'"
                    )
                    continue
                if bp.track and bp.track not in valid_track_ids:
                    warnings.append(
                        f"Blueprint '{bp.id}' ({exam_path.name}) references unknown track '{bp.track}'"
                    )
                for sec in bp.sections:
                    for qid in sec.question_ids:
                        if qid not in questions_by_id:
                            warnings.append(
                                f"Blueprint '{bp.id}' ({exam_path.name}) section '{sec.id}' "
                                f"references missing question '{qid}'"
                            )
                blueprints.append(bp)
                blueprints_by_id[bp.id] = bp

        # 6. Validate references to guides and sections
        guide_toc_slugs: dict[str, set[str]] = {
            g.meta.id: {entry.slug for entry in g.toc} for g in guides
        }

        def _resolve_guide_ref_checked(
            ref: str, owner: str
        ) -> ResolvedGuideRef | None:
            if "#" in ref:
                gid, anchor = ref.split("#", 1)
                anchor = anchor or None
            else:
                gid, anchor = ref, None
            guide_obj = guides_by_id.get(gid)
            if guide_obj is None:
                warnings.append(
                    f"{owner} references unknown guide '{gid}' (ref='{ref}')"
                )
                return None
            if anchor is not None and anchor not in guide_toc_slugs.get(gid, set()):
                warnings.append(
                    f"{owner} references unknown anchor '{anchor}' in guide '{gid}' (ref='{ref}')"
                )
            return ResolvedGuideRef(
                id=gid, title=guide_obj.meta.title, anchor=anchor
            )

        for q in questions:
            for ref in q.guide_refs:
                if "#" in ref and ref.split("#", 1)[0] in guides_by_id:
                    _resolve_guide_ref_checked(ref, f"Question '{q.id}'")

        for bp in blueprints:
            if bp.guide_ref:
                _resolve_guide_ref_checked(bp.guide_ref, f"Blueprint '{bp.id}'")

        with self._lock:
            self.tracks = tracks
            self.tracks_by_id = tracks_by_id
            self.modules = modules
            self.modules_by_id = modules_by_id
            self.questions = questions
            self.questions_by_id = questions_by_id
            self.question_source_file = question_source_file
            self.guides = guides
            self.guides_by_id = guides_by_id
            self.blueprints = blueprints
            self.blueprints_by_id = blueprints_by_id
            self.guide_to_question_ids = guide_to_question_ids
            self.question_resolved_guides = question_resolved_guides
            self.warnings = warnings
            self.duplicate_question_ids = duplicate_qids

        return warnings

    def get_guide_question_ids(self, guide_id: str) -> list[str]:
        with self._lock:
            return list(self.guide_to_question_ids.get(guide_id, []))

    def get_resolved_guides(self, question_id: str) -> list[ResolvedGuideRef]:
        with self._lock:
            return list(self.question_resolved_guides.get(question_id, []))

    def get_other_question_ids_excluding_file(self, target_path: Path) -> set[str]:
        resolved_target = target_path.resolve()
        with self._lock:
            return {
                qid
                for qid, src in self.question_source_file.items()
                if src.resolve() != resolved_target
            }

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return {
                "tracks": list(self.tracks),
                "tracks_by_id": dict(self.tracks_by_id),
                "modules": list(self.modules),
                "modules_by_id": dict(self.modules_by_id),
                "questions": list(self.questions),
                "questions_by_id": dict(self.questions_by_id),
                "guides": list(self.guides),
                "guides_by_id": dict(self.guides_by_id),
                "blueprints": list(self.blueprints),
                "blueprints_by_id": dict(self.blueprints_by_id),
                "guide_to_question_ids": {
                    k: list(v) for k, v in self.guide_to_question_ids.items()
                },
                "question_resolved_guides": {
                    k: list(v) for k, v in self.question_resolved_guides.items()
                },
                "warnings": list(self.warnings),
            }
