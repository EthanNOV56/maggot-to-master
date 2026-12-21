from __future__ import annotations

import os
import random
import re
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from .bank_loader import (
    ContentStore,
    LoadedGuide,
    validate_bank_yaml,
    validate_exam_yaml,
    validate_guide_markdown,
)
from .config import (
    DEFAULT_CONTENT_DIR,
    DEFAULT_DB_PATH,
    DEFAULT_FRONTEND_DIST_DIR,
)
from .db import Database, utc_now_iso
from .judge import run_judge, run_lsp_diagnostics
from .schemas import (
    AdminImportRequest,
    AdminImportResponse,
    AdminReloadResponse,
    AttemptRequest,
    AttemptResponse,
    ChapterStats,
    ExamBlueprintSectionSummary,
    ExamBlueprintsResponse,
    ExamBlueprintSummary,
    ExamScoreSummary,
    ExamSessionDetail,
    ExamSessionItem,
    ExamSessionListResponse,
    ExamSessionPatch,
    ExamSessionSection,
    ExamSessionSummary,
    ExamStartRequest,
    ExamSubmitRequest,
    GuideDetail,
    GuideListResponse,
    GuideProgress,
    GuideProgressPatch,
    GuideSummary,
    JudgeRunRequest,
    JudgeRunResponse,
    LspDiagnosticsRequest,
    LspDiagnosticsResponse,
    ModulesListResponse,
    ModuleStats,
    OverviewResponse,
    OverviewStats,
    Question,
    QuestionListResponse,
    QuestionState,
    QuestionStatePatch,
    QuestionWithState,
    RelatedQuestionBrief,
    ShuffleConfig,
    TracksListResponse,
    WrongBookResponse,
)
from .shuffle_engine import (
    SHUFFLE_PRESETS,
    SHUFFLE_PRESETS_BY_ID,
    apply_option_map_to_question,
    build_paper_from_blueprint,
    build_paper_from_shuffle,
    count_answered_questions,
    evaluate_question_attempt,
    generate_seed,
    generate_session_id,
    grade_exam_session,
)

_SAFE_FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$")


def _sanitize_import_filename(kind: str, filename: str) -> str:
    cleaned = filename.strip()
    if (
        not cleaned
        or "/" in cleaned
        or "\\" in cleaned
        or ".." in cleaned
        or "\x00" in cleaned
        or Path(cleaned).name != cleaned
        or not _SAFE_FILENAME_RE.match(cleaned)
    ):
        raise HTTPException(
            status_code=400,
            detail="Invalid filename: must be a safe basename without path separators or '..'",
        )

    lower = cleaned.lower()
    if kind in ("bank", "exam"):
        if not (lower.endswith(".yaml") or lower.endswith(".yml")):
            raise HTTPException(
                status_code=400,
                detail=f"Filename for kind '{kind}' must end with .yaml or .yml",
            )
    elif kind == "guide":
        if not lower.endswith(".md"):
            raise HTTPException(
                status_code=400,
                detail="Filename for kind 'guide' must end with .md",
            )
    return cleaned


def create_app(
    *,
    content_dir: Path | str | None = None,
    db_path: Path | str | None = None,
    frontend_dist_dir: Path | str | None = None,
    enable_judge: bool | None = None,
) -> FastAPI:
    resolved_content_dir = Path(content_dir) if content_dir is not None else DEFAULT_CONTENT_DIR
    resolved_db_path = Path(db_path) if db_path is not None else DEFAULT_DB_PATH
    resolved_frontend_dir = (
        Path(frontend_dist_dir)
        if frontend_dist_dir is not None
        else DEFAULT_FRONTEND_DIST_DIR
    )

    if enable_judge is None:
        enable_judge = os.environ.get("PRACTICE_ENABLE_JUDGE") == "1"

    store = ContentStore(resolved_content_dir)
    db = Database(resolved_db_path)

    app = FastAPI(
        title="Maggot to Master",
        version="0.1.0",
        description="Practice questions, review mistakes and run reproducible exams locally.",
    )
    app.state.store = store
    app.state.db = db
    app.state.content_dir = resolved_content_dir
    app.state.frontend_dist_dir = resolved_frontend_dir

    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
    )
    app.add_middleware(GZipMiddleware, minimum_size=512, compresslevel=6)

    @app.middleware("http")
    async def add_cache_headers(request: Any, call_next: Any) -> Any:
        response = await call_next(request)
        path = request.url.path
        if path.startswith("/assets/"):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif path in ("/manifest.webmanifest", "/icon.svg"):
            response.headers["Cache-Control"] = "public, max-age=86400"
        return response

    # ------------------------------------------------------------------
    # Internal Helpers
    # ------------------------------------------------------------------

    def _hydrate_question(
        question: Question,
        states_by_id: dict[str, QuestionState],
        snap: dict[str, Any],
    ) -> QuestionWithState:
        state = states_by_id.get(question.id, QuestionState())
        resolved_guides = snap["question_resolved_guides"].get(question.id, [])
        return QuestionWithState(
            **question.model_dump(),
            state=state,
            judge_enabled=enable_judge,
            resolved_guides=resolved_guides,
        )

    def _build_module_stats(
        snap: dict[str, Any],
        states_by_id: dict[str, QuestionState],
        track_filter: str | None = None,
    ) -> list[ModuleStats]:
        qs_by_mod: dict[str, list[Question]] = {}
        for q in snap["questions"]:
            qs_by_mod.setdefault(q.module, []).append(q)

        guides_by_mod: dict[str, int] = {}
        for g in snap["guides"]:
            guides_by_mod[g.meta.module] = guides_by_mod.get(g.meta.module, 0) + 1

        result: list[ModuleStats] = []
        for mod in snap["modules"]:
            if track_filter and track_filter not in mod.tracks:
                continue
            mod_qs = qs_by_mod.get(mod.id, [])
            total_q = len(mod_qs)
            practiced = 0
            mastered = 0
            wrong = 0
            mastery_sum = 0
            for q in mod_qs:
                st = states_by_id.get(q.id)
                if st:
                    if st.attempts_count > 0:
                        practiced += 1
                    if st.mastery >= 3:
                        mastered += 1
                    if st.in_wrong_book:
                        wrong += 1
                    mastery_sum += st.mastery
            mastery_pct = (
                int(round((mastery_sum / (total_q * 3)) * 100)) if total_q > 0 else 0
            )
            chap_stats: list[ChapterStats] = []
            if mod.syllabus:
                qs_by_chap: dict[str, list[Question]] = {}
                for q in mod_qs:
                    if q.chapter:
                        qs_by_chap.setdefault(q.chapter, []).append(q)
                for ch in mod.syllabus:
                    c_qs = qs_by_chap.get(ch.id, [])
                    c_prac = 0
                    c_mast = 0
                    c_wrong = 0
                    for q in c_qs:
                        st = states_by_id.get(q.id)
                        if st:
                            if st.attempts_count > 0:
                                c_prac += 1
                            if st.mastery >= 3:
                                c_mast += 1
                            if st.in_wrong_book:
                                c_wrong += 1
                    chap_stats.append(
                        ChapterStats(
                            id=ch.id,
                            title=ch.title,
                            summary=ch.summary,
                            total_questions=len(c_qs),
                            practiced_count=c_prac,
                            mastered_count=c_mast,
                            wrong_count=c_wrong,
                        )
                    )
            result.append(
                ModuleStats(
                    **mod.model_dump(),
                    total_questions=total_q,
                    practiced_count=practiced,
                    mastered_count=mastered,
                    wrong_count=wrong,
                    guide_count=guides_by_mod.get(mod.id, 0),
                    mastery_pct=mastery_pct,
                    chapter_stats=chap_stats,
                )
            )
        return result

    def _build_guide_summary(
        guide: LoadedGuide,
        snap: dict[str, Any],
        states_by_id: dict[str, QuestionState],
        progress_by_id: dict[str, GuideProgress],
    ) -> GuideSummary:
        related_ids = snap["guide_to_question_ids"].get(guide.meta.id, [])
        mastered_count = sum(
            1
            for qid in related_ids
            if states_by_id.get(qid, QuestionState()).mastery >= 3
        )
        prog = progress_by_id.get(guide.meta.id, GuideProgress())
        return GuideSummary(
            id=guide.meta.id,
            order=guide.meta.order,
            title=guide.meta.title,
            priority=guide.meta.priority,
            module=guide.meta.module,
            tracks=guide.meta.tracks,
            tags=guide.meta.tags,
            summary=guide.meta.summary,
            read_minutes=guide.meta.read_minutes,
            related_question_count=len(related_ids),
            related_mastered_count=mastered_count,
            progress=prog,
        )

    def _build_related_questions(
        question_ids: list[str],
        snap: dict[str, Any],
        states_by_id: dict[str, QuestionState],
    ) -> list[RelatedQuestionBrief]:
        related_questions: list[RelatedQuestionBrief] = []
        questions_by_id: dict[str, Question] = snap["questions_by_id"]
        for qid in question_ids:
            q = questions_by_id.get(qid)
            if q is None:
                continue
            st = states_by_id.get(qid, QuestionState())
            related_questions.append(
                RelatedQuestionBrief(
                    id=q.id,
                    title=q.title,
                    type=q.type,
                    difficulty=q.difficulty,
                    mastery=st.mastery,
                    in_wrong_book=st.in_wrong_book,
                )
            )
        return related_questions

    def _build_session_summary(record: dict[str, Any]) -> ExamSessionSummary:
        paper = record.get("paper") or {"sections": []}
        total_q = sum(len(sec.get("items", [])) for sec in paper.get("sections", []))
        max_pts = sum(
            float(sec.get("points_per_question", 2.0)) * len(sec.get("items", []))
            for sec in paper.get("sections", [])
        )
        score_summary = record.get("score_summary")
        total_score = (
            float(score_summary["total_score"])
            if isinstance(score_summary, dict) and "total_score" in score_summary
            else None
        )
        summary_max = (
            float(score_summary["max_score"])
            if isinstance(score_summary, dict) and "max_score" in score_summary
            else round(max_pts, 2)
        )
        return ExamSessionSummary(
            id=record["id"],
            title=record["title"],
            source_type=record["source_type"],
            blueprint_id=record["blueprint_id"],
            status=record["status"],
            answered_count=count_answered_questions(record.get("answers") or {}),
            total_questions=total_q,
            duration_minutes=record["duration_minutes"],
            elapsed_sec=record["elapsed_sec"],
            created_at=record["created_at"],
            submitted_at=record["submitted_at"],
            total_score=total_score,
            max_score=summary_max,
        )

    def _rehydrate_session_detail(record: dict[str, Any]) -> ExamSessionDetail:
        snap = store.snapshot()
        states_by_id = db.get_all_question_states()
        questions_by_id: dict[str, Question] = snap["questions_by_id"]

        sections_out: list[ExamSessionSection] = []
        for sec in (record.get("paper") or {}).get("sections", []):
            items_out: list[ExamSessionItem] = []
            for item in sec.get("items", []):
                qid = item["question_id"]
                q = questions_by_id.get(qid)
                if q is None:
                    continue
                option_map: dict[str, str] = item.get("option_map") or {}
                hydrated = _hydrate_question(q, states_by_id, snap)
                if option_map:
                    hydrated = apply_option_map_to_question(hydrated, option_map)
                items_out.append(
                    ExamSessionItem(
                        question_id=qid,
                        question=hydrated,
                        option_map=option_map,
                    )
                )
            sections_out.append(
                ExamSessionSection(
                    id=sec["id"],
                    title=sec["title"],
                    points_per_question=float(sec.get("points_per_question", 2.0)),
                    items=items_out,
                )
            )

        raw_score = record.get("score_summary")
        score_summary = (
            ExamScoreSummary.model_validate(raw_score)
            if isinstance(raw_score, dict)
            else None
        )

        return ExamSessionDetail(
            id=record["id"],
            title=record["title"],
            source_type=record["source_type"],
            blueprint_id=record["blueprint_id"],
            seed=record["seed"],
            status=record["status"],
            duration_minutes=record["duration_minutes"],
            elapsed_sec=record["elapsed_sec"],
            created_at=record["created_at"],
            submitted_at=record["submitted_at"],
            sections=sections_out,
            answers=record.get("answers") or {},
            score_summary=score_summary,
        )

    def _weak_sort_key(q_item: QuestionWithState) -> tuple[Any, ...]:
        st = q_item.state
        return (
            0 if st.in_wrong_book else 1,
            st.mastery,
            -st.wrong_count,
            0 if st.last_practiced_at is None else 1,
            st.last_practiced_at or "",
            q_item.id,
        )

    # ------------------------------------------------------------------
    # Overview & Metadata
    # ------------------------------------------------------------------

    @app.get("/api/health", tags=["Overview"])
    def health() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/api/overview", tags=["Overview"], response_model=OverviewResponse)
    def get_overview() -> OverviewResponse:
        snap = store.snapshot()
        states_by_id = db.get_all_question_states()
        guide_progress_by_id = db.get_all_guide_progress()

        questions: list[Question] = snap["questions"]
        guides: list[LoadedGuide] = snap["guides"]

        practiced_count = 0
        mastered_count = 0
        wrong_book_count = 0
        bookmarked_count = 0
        for q in questions:
            st = states_by_id.get(q.id)
            if not st:
                continue
            if st.attempts_count > 0:
                practiced_count += 1
            if st.mastery >= 3:
                mastered_count += 1
            if st.in_wrong_book:
                wrong_book_count += 1
            if st.bookmarked:
                bookmarked_count += 1

        guides_recalled = sum(
            1
            for g in guides
            if guide_progress_by_id.get(g.meta.id, GuideProgress()).recall_done
        )
        modules_stats = _build_module_stats(snap, states_by_id)
        active_records = db.list_exam_sessions(status="in_progress")
        active_sessions = [_build_session_summary(rec) for rec in active_records]

        return OverviewResponse(
            tracks=snap["tracks"],
            stats=OverviewStats(
                total_questions=len(questions),
                practiced_count=practiced_count,
                mastered_count=mastered_count,
                wrong_book_count=wrong_book_count,
                bookmarked_count=bookmarked_count,
                total_guides=len(guides),
                guides_recalled=guides_recalled,
                exams_completed=db.count_completed_exams(),
            ),
            modules=modules_stats,
            active_sessions=active_sessions,
        )

    @app.get("/api/tracks", tags=["Overview"], response_model=TracksListResponse)
    def get_tracks() -> TracksListResponse:
        snap = store.snapshot()
        tracks = snap["tracks"]
        return TracksListResponse(
            total=len(tracks),
            items=tracks,
        )

    @app.get("/api/modules", tags=["Overview"], response_model=ModulesListResponse)
    def get_modules(track: str | None = Query(default=None)) -> ModulesListResponse:
        snap = store.snapshot()
        states_by_id = db.get_all_question_states()
        mods = _build_module_stats(snap, states_by_id, track_filter=track)
        return ModulesListResponse(total=len(mods), items=mods)

    # Practice and review
    @app.get("/api/questions", tags=["Practice"], response_model=QuestionListResponse)
    def list_questions(
        module: str | None = Query(default=None),
        chapter: str | None = Query(default=None),
        track: str | None = Query(default=None),
        type: str | None = Query(default=None),  # noqa: A002
        tag: str | None = Query(default=None),
        difficulty: int | None = Query(default=None, ge=1, le=3),
        wrong_only: bool = Query(default=False),
        bookmarked_only: bool = Query(default=False),
        weak_sort: bool = Query(default=False),
        guide_id: str | None = Query(default=None),
        ids: str | None = Query(default=None),
        search: str | None = Query(default=None),
        shuffle: bool = Query(default=False),
        limit: int | None = Query(default=None, ge=1),
    ) -> QuestionListResponse:
        snap = store.snapshot()
        states_by_id = db.get_all_question_states()

        guide_qids: set[str] | None = None
        if guide_id is not None:
            guide_qids = set(snap["guide_to_question_ids"].get(guide_id, []))

        ordered_ids: list[str] | None = None
        id_order_rank: dict[str, int] | None = None
        if ids is not None and ids.strip():
            seen_ids: set[str] = set()
            ordered_ids = []
            for raw_id in ids.split(","):
                cid = raw_id.strip()
                if cid and cid not in seen_ids:
                    seen_ids.add(cid)
                    ordered_ids.append(cid)
            id_order_rank = {cid: idx for idx, cid in enumerate(ordered_ids)}

        search_lower = search.strip().lower() if search and search.strip() else None
        tag_lower = tag.strip().lower() if tag and tag.strip() else None

        matched: list[QuestionWithState] = []
        for q in snap["questions"]:
            if id_order_rank is not None and q.id not in id_order_rank:
                continue
            if module and q.module != module:
                continue
            if chapter and q.chapter != chapter:
                continue
            if track and track not in q.tracks:
                continue
            if type and q.type != type:
                continue
            if difficulty is not None and q.difficulty != difficulty:
                continue
            if tag_lower and not any(t.lower() == tag_lower for t in q.tags):
                continue
            if guide_qids is not None and q.id not in guide_qids:
                continue

            hydrated = _hydrate_question(q, states_by_id, snap)
            if wrong_only and not hydrated.state.in_wrong_book:
                continue
            if bookmarked_only and not hydrated.state.bookmarked:
                continue
            if search_lower:
                haystack = "\n".join(
                    [
                        q.id,
                        q.title,
                        q.prompt,
                        q.explanation,
                        " ".join(q.tags),
                        hydrated.state.personal_note,
                    ]
                ).lower()
                if search_lower not in haystack:
                    continue

            matched.append(hydrated)

        if weak_sort:
            matched.sort(key=_weak_sort_key)
        elif shuffle:
            random.shuffle(matched)
        elif id_order_rank is not None:
            matched.sort(key=lambda item: id_order_rank[item.id])

        total = len(matched)
        if limit is not None:
            matched = matched[:limit]

        return QuestionListResponse(total=total, items=matched)

    @app.get("/api/questions/{question_id}", tags=["Practice"], response_model=QuestionWithState)
    def get_question(question_id: str) -> QuestionWithState:
        snap = store.snapshot()
        q = snap["questions_by_id"].get(question_id)
        if q is None:
            raise HTTPException(
                status_code=404, detail=f"Question '{question_id}' not found"
            )
        state = db.get_question_state(question_id)
        return _hydrate_question(q, {question_id: state}, snap)

    @app.post("/api/questions/{question_id}/attempt", tags=["Practice"], response_model=AttemptResponse)
    def submit_attempt(question_id: str, req: AttemptRequest) -> AttemptResponse:
        snap = store.snapshot()
        q: Question | None = snap["questions_by_id"].get(question_id)
        if q is None:
            raise HTTPException(
                status_code=404, detail=f"Question '{question_id}' not found"
            )

        current_state = db.get_question_state(question_id)
        now_iso = utc_now_iso()
        is_correct, updated_state = evaluate_question_attempt(
            q,
            current_state,
            user_answer=req.user_answer,
            self_rating=req.self_rating,
            now_iso=now_iso,
        )
        saved_state = db.record_attempt(
            question_id=question_id,
            mode=req.mode,
            user_answer=req.user_answer,
            is_correct=is_correct,
            self_rating=req.self_rating,
            time_spent_sec=req.time_spent_sec,
            exam_session_id=req.exam_session_id,
            updated_state=updated_state,
        )
        return AttemptResponse(
            is_correct=is_correct,
            correct_answer=q.answer,
            state=saved_state,
        )

    @app.patch("/api/questions/{question_id}/state", tags=["Practice"], response_model=QuestionState)
    def patch_question_state(
        question_id: str, patch: QuestionStatePatch
    ) -> QuestionState:
        snap = store.snapshot()
        if question_id not in snap["questions_by_id"]:
            raise HTTPException(
                status_code=404, detail=f"Question '{question_id}' not found"
            )
        return db.patch_question_state(question_id, patch)

    # ------------------------------------------------------------------
    # Wrong Book
    # ------------------------------------------------------------------

    @app.get("/api/wrong-book", tags=["Practice"], response_model=WrongBookResponse)
    def get_wrong_book(
        module: str | None = Query(default=None),
        type: str | None = Query(default=None),  # noqa: A002
        track: str | None = Query(default=None),
        search: str | None = Query(default=None),
    ) -> WrongBookResponse:
        snap = store.snapshot()
        states_by_id = db.get_all_question_states()
        search_lower = search.strip().lower() if search and search.strip() else None

        items: list[QuestionWithState] = []
        by_module: dict[str, int] = {}
        by_type: dict[str, int] = {}

        for q in snap["questions"]:
            st = states_by_id.get(q.id)
            if not st or not st.in_wrong_book:
                continue
            if module and q.module != module:
                continue
            if type and q.type != type:
                continue
            if track and track not in q.tracks:
                continue
            hydrated = _hydrate_question(q, states_by_id, snap)
            if search_lower:
                haystack = "\n".join(
                    [
                        q.id,
                        q.title,
                        q.prompt,
                        q.explanation,
                        " ".join(q.tags),
                        hydrated.state.personal_note,
                    ]
                ).lower()
                if search_lower not in haystack:
                    continue
            items.append(hydrated)
            by_module[q.module] = by_module.get(q.module, 0) + 1
            by_type[q.type] = by_type.get(q.type, 0) + 1

        items.sort(key=_weak_sort_key)
        return WrongBookResponse(
            total=len(items),
            by_module=by_module,
            by_type=by_type,
            items=items,
        )

    # ------------------------------------------------------------------
    # Study Guides
    # ------------------------------------------------------------------

    @app.get("/api/guides", tags=["Guides"], response_model=GuideListResponse)
    def list_guides(
        module: str | None = Query(default=None),
        track: str | None = Query(default=None),
        priority: str | None = Query(default=None),
        search: str | None = Query(default=None),
    ) -> GuideListResponse:
        snap = store.snapshot()
        states_by_id = db.get_all_question_states()
        progress_by_id = db.get_all_guide_progress()
        search_lower = search.strip().lower() if search and search.strip() else None

        items: list[GuideSummary] = []
        for g in snap["guides"]:
            if module and g.meta.module != module:
                continue
            if track and track not in g.meta.tracks:
                continue
            if priority and g.meta.priority != priority:
                continue
            if search_lower:
                haystack = "\n".join(
                    [
                        g.meta.id,
                        g.meta.title,
                        g.meta.summary,
                        " ".join(g.meta.tags),
                        g.content,
                    ]
                ).lower()
                if search_lower not in haystack:
                    continue
            items.append(
                _build_guide_summary(g, snap, states_by_id, progress_by_id)
            )

        return GuideListResponse(total=len(items), items=items)

    @app.get("/api/guides/{guide_id}", tags=["Guides"], response_model=GuideDetail)
    def get_guide(guide_id: str) -> GuideDetail:
        snap = store.snapshot()
        guide: LoadedGuide | None = snap["guides_by_id"].get(guide_id)
        if guide is None:
            raise HTTPException(status_code=404, detail=f"Guide '{guide_id}' not found")

        states_by_id = db.get_all_question_states()
        prog = db.get_guide_progress(guide_id)
        summary = _build_guide_summary(guide, snap, states_by_id, {guide_id: prog})

        related_ids: list[str] = snap["guide_to_question_ids"].get(guide_id, [])
        related_questions = _build_related_questions(related_ids, snap, states_by_id)

        return GuideDetail(
            **summary.model_dump(),
            content=guide.content,
            toc=guide.toc,
            recall_prompts=guide.meta.recall_prompts,
            related_question_ids=related_ids,
            related_questions=related_questions,
        )

    @app.patch("/api/guides/{guide_id}/progress", tags=["Guides"], response_model=GuideProgress)
    def patch_guide_progress(
        guide_id: str, patch: GuideProgressPatch
    ) -> GuideProgress:
        snap = store.snapshot()
        if guide_id not in snap["guides_by_id"]:
            raise HTTPException(status_code=404, detail=f"Guide '{guide_id}' not found")
        return db.patch_guide_progress(guide_id, patch)

    # ------------------------------------------------------------------
    # Exams & One-Click Shuffle Generator
    # ------------------------------------------------------------------

    @app.get("/api/exams/blueprints", tags=["Exams"], response_model=ExamBlueprintsResponse)
    def get_exam_blueprints() -> ExamBlueprintsResponse:
        snap = store.snapshot()
        bp_summaries: list[ExamBlueprintSummary] = []
        for bp in snap["blueprints"]:
            sec_summaries = [
                ExamBlueprintSectionSummary(
                    id=sec.id,
                    title=sec.title,
                    count=len(sec.question_ids),
                    points_per_question=sec.points_per_question,
                )
                for sec in bp.sections
            ]
            bp_summaries.append(
                ExamBlueprintSummary(
                    id=bp.id,
                    title=bp.title,
                    description=bp.description,
                    course_unit=bp.course_unit,
                    guide_ref=bp.guide_ref,
                    track=bp.track,
                    duration_minutes=bp.duration_minutes,
                    total_questions=sum(s.count for s in sec_summaries),
                    sections=sec_summaries,
                )
            )
        return ExamBlueprintsResponse(
            blueprints=bp_summaries,
            shuffle_presets=SHUFFLE_PRESETS,
        )

    @app.post("/api/exams/start", tags=["Exams"], response_model=ExamSessionDetail)
    def start_exam(req: ExamStartRequest) -> ExamSessionDetail:
        snap = store.snapshot()
        states_by_id = db.get_all_question_states()
        session_id = generate_session_id()

        if req.source_type == "blueprint":
            if not req.blueprint_id:
                raise HTTPException(
                    status_code=400,
                    detail="blueprint_id is required when source_type is 'blueprint'",
                )
            bp = snap["blueprints_by_id"].get(req.blueprint_id)
            if bp is None:
                raise HTTPException(
                    status_code=404,
                    detail=f"Blueprint '{req.blueprint_id}' not found",
                )
            seed = generate_seed(
                req.shuffle_config.seed if req.shuffle_config else None
            )
            do_shuffle_opts = (
                req.shuffle_options
                if req.shuffle_options is not None
                else bp.shuffle_options_default
            )
            try:
                paper = build_paper_from_blueprint(
                    bp,
                    snap["questions_by_id"],
                    shuffle_options=do_shuffle_opts,
                    seed=seed,
                )
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc

            record = db.create_exam_session(
                session_id=session_id,
                title=bp.title,
                source_type="blueprint",
                blueprint_id=bp.id,
                seed=seed,
                duration_minutes=bp.duration_minutes,
                paper=paper,
            )
            return _rehydrate_session_detail(record)

        # source_type == "shuffle"
        if req.shuffle_config is None:
            effective_cfg = SHUFFLE_PRESETS_BY_ID["mixed"].config.model_copy(
                deep=True
            )
        else:
            preset_id = req.shuffle_config.preset_id
            if preset_id and preset_id in SHUFFLE_PRESETS_BY_ID:
                base_data = SHUFFLE_PRESETS_BY_ID[preset_id].config.model_dump()
                explicit_data = req.shuffle_config.model_dump(exclude_unset=True)
                base_data.update(explicit_data)
                effective_cfg = ShuffleConfig.model_validate(base_data)
            else:
                effective_cfg = req.shuffle_config

        seed = generate_seed(effective_cfg.seed)
        try:
            title, duration_minutes, paper = build_paper_from_shuffle(
                effective_cfg,
                snap["questions"],
                states_by_id,
                seed=seed,
                shuffle_options_override=req.shuffle_options,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        record = db.create_exam_session(
            session_id=session_id,
            title=title,
            source_type="shuffle",
            blueprint_id=None,
            seed=seed,
            duration_minutes=duration_minutes,
            paper=paper,
        )
        return _rehydrate_session_detail(record)

    @app.get("/api/exams/sessions", tags=["Exams"], response_model=ExamSessionListResponse)
    def list_exam_sessions(
        status: str | None = Query(default=None),
    ) -> ExamSessionListResponse:
        records = db.list_exam_sessions(status=status)
        return ExamSessionListResponse(
            items=[_build_session_summary(rec) for rec in records]
        )

    @app.get("/api/exams/sessions/{session_id}", tags=["Exams"], response_model=ExamSessionDetail)
    def get_exam_session(session_id: str) -> ExamSessionDetail:
        record = db.get_exam_session(session_id)
        if record is None:
            raise HTTPException(
                status_code=404, detail=f"Exam session '{session_id}' not found"
            )
        return _rehydrate_session_detail(record)

    @app.patch("/api/exams/sessions/{session_id}", tags=["Exams"])
    def patch_exam_session(
        session_id: str, patch: ExamSessionPatch
    ) -> dict[str, Any]:
        existing = db.get_exam_session(session_id)
        if existing is None:
            raise HTTPException(
                status_code=404, detail=f"Exam session '{session_id}' not found"
            )
        if existing["status"] == "submitted":
            raise HTTPException(
                status_code=400, detail="Cannot modify an already submitted exam session"
            )
        updated = db.update_exam_session(
            session_id,
            answers=patch.answers,
            elapsed_sec=patch.elapsed_sec,
        )
        assert updated is not None
        return {"ok": True, "elapsed_sec": updated["elapsed_sec"]}

    @app.post(
        "/api/exams/sessions/{session_id}/submit", tags=["Exams"], response_model=ExamSessionDetail
    )
    def submit_exam_session(
        session_id: str, req: ExamSubmitRequest | None = None
    ) -> ExamSessionDetail:
        record = db.get_exam_session(session_id)
        if record is None:
            raise HTTPException(
                status_code=404, detail=f"Exam session '{session_id}' not found"
            )
        if record["status"] == "submitted":
            return _rehydrate_session_detail(record)

        merged_answers = dict(record.get("answers") or {})
        if req and req.answers is not None:
            merged_answers.update(req.answers)
        final_elapsed = (
            req.elapsed_sec
            if (req is not None and req.elapsed_sec is not None)
            else record["elapsed_sec"]
        )

        snap = store.snapshot()
        score_summary = grade_exam_session(
            session_id=session_id,
            paper=record["paper"],
            answers=merged_answers,
            questions_by_id=snap["questions_by_id"],
            db=db,
        )
        submitted_record = db.submit_exam_session(
            session_id,
            answers=merged_answers,
            elapsed_sec=final_elapsed,
            score_summary=score_summary.model_dump(),
            submitted_at=utc_now_iso(),
        )
        assert submitted_record is not None
        return _rehydrate_session_detail(submitted_record)

    @app.delete("/api/exams/sessions/{session_id}", tags=["Exams"])
    def delete_exam_session(session_id: str) -> dict[str, bool]:
        deleted = db.delete_exam_session(session_id)
        if not deleted:
            raise HTTPException(
                status_code=404, detail=f"Exam session '{session_id}' not found"
            )
        return {"ok": True}

    # ------------------------------------------------------------------
    # Code Judge & Lightweight Local LSP Diagnostics
    # ------------------------------------------------------------------

    def require_local_judge() -> None:
        # This runner executes submitted programs with the server's permissions.
        if not enable_judge:
            raise HTTPException(status_code=403, detail="Local code execution is disabled")

    @app.post(
        "/api/judge/run", tags=["Local runner"], response_model=JudgeRunResponse,
        dependencies=[Depends(require_local_judge)],
    )
    def judge_run(req: JudgeRunRequest) -> JudgeRunResponse:
        if req.custom_input is not None:
            return run_judge(
                language=req.language,
                code=req.code,
                test_cases=[],
                include_hidden=False,
                custom_input=req.custom_input,
            )

        if not req.question_id:
            raise HTTPException(
                status_code=400,
                detail="question_id is required when custom_input is not provided",
            )
        snap = store.snapshot()
        q: Question | None = snap["questions_by_id"].get(req.question_id)
        if q is None:
            raise HTTPException(
                status_code=404, detail=f"Question '{req.question_id}' not found"
            )
        if q.type != "coding" or q.coding is None or not q.coding.test_cases:
            raise HTTPException(
                status_code=400,
                detail=f"Question '{req.question_id}' is not a runnable coding question",
            )
        return run_judge(
            language=req.language,
            code=req.code,
            test_cases=q.coding.test_cases,
            include_hidden=req.include_hidden,
            custom_input=None,
        )

    @app.post(
        "/api/lsp/diagnostics", tags=["Local runner"], response_model=LspDiagnosticsResponse,
        dependencies=[Depends(require_local_judge)],
    )
    def lsp_diagnostics(req: LspDiagnosticsRequest) -> LspDiagnosticsResponse:
        return run_lsp_diagnostics(language=req.language, code=req.code)

    # ------------------------------------------------------------------
    # Admin: Hot Reload & Quick Import
    # ------------------------------------------------------------------

    @app.post("/api/admin/reload", tags=["Content"], response_model=AdminReloadResponse)
    def admin_reload() -> AdminReloadResponse:
        warnings = store.reload()
        snap = store.snapshot()
        return AdminReloadResponse(
            ok=True,
            questions=len(snap["questions"]),
            guides=len(snap["guides"]),
            blueprints=len(snap["blueprints"]),
            warnings=warnings,
        )

    @app.post("/api/admin/import", tags=["Content"], response_model=AdminImportResponse)
    def admin_import(req: AdminImportRequest) -> AdminImportResponse:
        safe_name = _sanitize_import_filename(req.kind, req.filename)
        subdir_name = {"bank": "banks", "guide": "guides", "exam": "exams"}[req.kind]
        target_dir = resolved_content_dir / subdir_name
        target_path = target_dir / safe_name

        if target_path.resolve().parent != target_dir.resolve():
            raise HTTPException(status_code=400, detail="Invalid target path")

        snap = store.snapshot()
        valid_modules = set(snap["modules_by_id"].keys())
        valid_tracks = set(snap["tracks_by_id"].keys())

        try:
            if req.kind == "bank":
                bank = validate_bank_yaml(
                    req.content,
                    valid_modules=valid_modules,
                    valid_tracks=valid_tracks,
                )
                other_qids = store.get_other_question_ids_excluding_file(target_path)
                collisions = [q.id for q in bank.questions if q.id in other_qids]
                if collisions:
                    raise ValueError(
                        f"Question IDs already exist in other bank files: {collisions[:10]}"
                    )
                summary = (
                    f"Imported bank '{safe_name}' (module={bank.module}, "
                    f"{len(bank.questions)} questions)"
                )
            elif req.kind == "exam":
                bp = validate_exam_yaml(
                    req.content,
                    known_question_ids=set(snap["questions_by_id"].keys()),
                    valid_tracks=valid_tracks,
                )
                total_q = sum(len(s.question_ids) for s in bp.sections)
                summary = f"Imported exam blueprint '{bp.id}' ({total_q} questions)"
            else:
                meta, _body, toc = validate_guide_markdown(
                    req.content,
                    valid_modules=valid_modules,
                    valid_tracks=valid_tracks,
                )
                summary = f"Imported guide '{meta.id}' ({len(toc)} TOC headings)"
        except (ValueError, ValidationError) as exc:
            raise HTTPException(
                status_code=422, detail=f"Validation failed: {exc}"
            ) from exc

        target_dir.mkdir(parents=True, exist_ok=True)
        try:
            with target_path.open("x", encoding="utf-8") as file:
                file.write(req.content)
        except FileExistsError as exc:
            raise HTTPException(status_code=409, detail="File already exists. Choose a new filename.") from exc
        store.reload()

        rel_path = f"content/{subdir_name}/{safe_name}"
        return AdminImportResponse(ok=True, path=rel_path, summary=summary)

    # ------------------------------------------------------------------
    # Static Frontend Serving (SPA Fallback)
    # ------------------------------------------------------------------

    assets_dir = resolved_frontend_dir / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/", include_in_schema=False)
    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str = "") -> Any:
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")

        dist_root = resolved_frontend_dir.resolve()
        index_file = dist_root / "index.html"
        if not index_file.is_file():
            raise HTTPException(
                status_code=404,
                detail="Frontend build not found (run frontend build to create frontend/dist)",
            )

        if full_path:
            candidate = (dist_root / full_path).resolve()
            if (
                str(candidate).startswith(str(dist_root) + "/")
                and candidate.is_file()
            ):
                return FileResponse(str(candidate))

        return FileResponse(str(index_file))

    return app


app = create_app()
