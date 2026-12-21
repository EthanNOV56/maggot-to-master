from __future__ import annotations

import math
import random
import uuid
from typing import Any

from .db import Database, utc_now_iso
from .schemas import (
    ExamBlueprint,
    ExamPerQuestionScore,
    ExamScoreSummary,
    ExamSectionBreakdown,
    Question,
    QuestionOption,
    QuestionState,
    QuestionWithState,
    SelfRating,
    ShuffleConfig,
    ShuffleCounts,
    ShufflePreset,
)

SECTION_META: dict[str, tuple[str, str, float]] = {
    "single_choice": ("part1_single", "第一部分：单选题", 2.0),
    "multi_choice": ("part2_multi", "第二部分：多选题", 2.0),
    "short_answer": ("part3_short", "第三部分：简答题", 10.0),
    "coding": ("part4_coding", "第四部分：算法编码题", 14.0),
}

def _preset(
    key: str, title: str, description: str, minutes: int, counts: ShuffleCounts,
    *, wrong_only: bool = False,
) -> ShufflePreset:
    return ShufflePreset(
        id=key,
        title=title,
        description=description,
        duration_minutes=minutes,
        config=ShuffleConfig(
            preset_id=key, title=title, duration_minutes=minutes,
            counts=counts, wrong_only=wrong_only,
        ),
    )


SHUFFLE_PRESETS: list[ShufflePreset] = [
    _preset(
        "mixed", "综合练习", "3 道单选、2 道多选和 1 道简答", 15,
        ShuffleCounts(single_choice=3, multi_choice=2, short_answer=1),
    ),
    _preset(
        "quick", "快速自测", "2 道单选和 1 道多选", 5,
        ShuffleCounts(single_choice=2, multi_choice=1),
    ),
    _preset(
        "wrong_focus", "错题重练", "从错题本中抽取最多 10 道题", 20,
        ShuffleCounts(single_choice=4, multi_choice=2, short_answer=2, coding=2),
        wrong_only=True,
    ),
    _preset(
        "custom", "自定义试卷", "自由组合模块、题型和时间", 10,
        ShuffleCounts(single_choice=2, multi_choice=1, short_answer=1),
    ),
]

SHUFFLE_PRESETS_BY_ID: dict[str, ShufflePreset] = {p.id: p for p in SHUFFLE_PRESETS}


def generate_session_id() -> str:
    return f"sess_{uuid.uuid4().hex[:12]}"


def generate_seed(explicit_seed: int | None = None) -> int:
    if explicit_seed is not None:
        return int(explicit_seed)
    return random.SystemRandom().randint(100000, 999999)


def _display_keys_for_count(count: int) -> list[str]:
    if count <= 26:
        return [chr(ord("A") + i) for i in range(count)]
    return [str(i + 1) for i in range(count)]


def build_option_map(
    question: Question,
    *,
    shuffle_options: bool,
    seed: int,
    item_idx: int,
) -> dict[str, str]:
    """Return mapping display_key -> original_key for choice questions."""
    if question.type not in ("single_choice", "multi_choice") or not question.options:
        return {}
    orig_keys = [opt.key for opt in question.options]
    if not shuffle_options:
        return {k: k for k in orig_keys}

    display_keys = _display_keys_for_count(len(orig_keys))
    shuffled_orig = list(orig_keys)
    rng = random.Random(seed + item_idx)
    rng.shuffle(shuffled_orig)
    return {disp: orig for disp, orig in zip(display_keys, shuffled_orig)}


def apply_option_map_to_question(
    question: QuestionWithState, option_map: dict[str, str]
) -> QuestionWithState:
    """Return a copy of QuestionWithState whose options & answer match shuffled display keys."""
    if not option_map or not question.options:
        return question

    q_copy = question.model_copy(deep=True)
    orig_by_key = {opt.key: opt.text for opt in (q_copy.options or [])}
    reordered: list[QuestionOption] = []
    for disp_key, orig_key in option_map.items():
        if orig_key in orig_by_key:
            reordered.append(QuestionOption(key=disp_key, text=orig_by_key[orig_key]))
    if reordered:
        q_copy.options = reordered

    orig_to_disp = {orig: disp for disp, orig in option_map.items()}
    if q_copy.answer is not None:
        q_copy.answer = sorted(orig_to_disp.get(ans, ans) for ans in q_copy.answer)

    # Prose and code examples may refer to letters. Keep them verbatim.
    if q_copy.explanation and any(k != v for k, v in option_map.items()):
        legend = " · ".join(
            f"{key} → {orig_to_disp[key]}" for key in orig_by_key if key in orig_to_disp
        )
        q_copy.explanation = f"**解析原标号 → 本卷标号**　{legend}\n\n{q_copy.explanation}"

    return q_copy


def build_paper_from_blueprint(
    blueprint: ExamBlueprint,
    questions_by_id: dict[str, Question],
    *,
    shuffle_options: bool,
    seed: int,
) -> dict[str, Any]:
    sections_out: list[dict[str, Any]] = []
    item_idx = 0
    for sec in blueprint.sections:
        items_out: list[dict[str, Any]] = []
        for qid in sec.question_ids:
            q = questions_by_id.get(qid)
            if q is None:
                continue
            option_map = build_option_map(
                q, shuffle_options=shuffle_options, seed=seed, item_idx=item_idx
            )
            items_out.append({"question_id": q.id, "option_map": option_map})
            item_idx += 1
        if items_out:
            sections_out.append(
                {
                    "id": sec.id,
                    "title": sec.title,
                    "points_per_question": float(sec.points_per_question),
                    "items": items_out,
                }
            )
    if item_idx == 0:
        raise ValueError(f"Blueprint '{blueprint.id}' has no available questions")
    return {"sections": sections_out}


def _candidate_priority_weight(
    state: QuestionState,
) -> float:
    if state.in_wrong_book:
        base = 10.0 + min(state.wrong_count, 5) * 2.0
    elif state.attempts_count == 0:
        base = 6.0
    elif state.mastery <= 1:
        base = 5.0
    elif state.mastery == 2:
        base = 2.5
    else:
        base = 1.0
    return base


def _weighted_sample_without_replacement(
    candidates: list[Question],
    k: int,
    states_by_id: dict[str, QuestionState],
    rng: random.Random,
) -> list[Question]:
    """Deterministic Efraimidis-Spirakis weighted sampling without replacement."""
    if k >= len(candidates):
        selected = list(candidates)
        rng.shuffle(selected)
        return selected

    scored: list[tuple[float, Question]] = []
    for q in candidates:
        state = states_by_id.get(q.id, QuestionState())
        weight = _candidate_priority_weight(state)
        # Avoid log(0) by clamping u away from 0
        u = max(rng.random(), 1e-12)
        key = math.log(u) / weight
        scored.append((key, q))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [q for _, q in scored[:k]]


def build_paper_from_shuffle(
    config: ShuffleConfig,
    questions: list[Question],
    states_by_id: dict[str, QuestionState],
    *,
    seed: int,
    shuffle_options_override: bool | None = None,
) -> tuple[str, int, dict[str, Any]]:
    """Generate a shuffled exam paper and return (title, duration_minutes, paper_dict)."""
    preset = SHUFFLE_PRESETS_BY_ID.get(config.preset_id) if config.preset_id else None
    title = (config.title or "").strip() or (preset.title if preset else "自定义随机卷")
    duration_minutes = int(config.duration_minutes)
    do_shuffle_options = (
        shuffle_options_override
        if shuffle_options_override is not None
        else config.shuffle_options
    )

    track_filter = set(config.tracks)
    module_filter = set(config.modules)
    pool: list[Question] = []
    for q in questions:
        if track_filter and not (set(q.tracks) & track_filter):
            continue
        if module_filter and q.module not in module_filter:
            continue
        if config.wrong_only:
            st = states_by_id.get(q.id)
            if not st or not st.in_wrong_book:
                continue
        pool.append(q)

    # Sort deterministically before RNG operations
    by_type: dict[str, list[Question]] = {
        "single_choice": [],
        "multi_choice": [],
        "short_answer": [],
        "coding": [],
    }
    for q in sorted(pool, key=lambda item: item.id):
        by_type.setdefault(q.type, []).append(q)

    rng = random.Random(seed)
    counts_map = {
        "single_choice": config.counts.single_choice,
        "multi_choice": config.counts.multi_choice,
        "short_answer": config.counts.short_answer,
        "coding": config.counts.coding,
    }

    sections_out: list[dict[str, Any]] = []
    item_idx = 0
    for qtype in ("single_choice", "multi_choice", "short_answer", "coding"):
        requested = int(counts_map.get(qtype, 0))
        candidates = by_type.get(qtype, [])
        if requested <= 0 or not candidates:
            continue

        take = min(requested, len(candidates))
        if config.prefer_wrong_or_unseen:
            chosen = _weighted_sample_without_replacement(
                candidates,
                take,
                states_by_id,
                rng,
            )
        else:
            chosen = rng.sample(candidates, take)

        sec_id, sec_title, points = SECTION_META[qtype]
        items_out: list[dict[str, Any]] = []
        for q in chosen:
            option_map = build_option_map(
                q,
                shuffle_options=do_shuffle_options,
                seed=seed,
                item_idx=item_idx,
            )
            items_out.append({"question_id": q.id, "option_map": option_map})
            item_idx += 1

        sections_out.append(
            {
                "id": sec_id,
                "title": f"{sec_title}（{len(items_out)}题）",
                "points_per_question": points,
                "items": items_out,
            }
        )

    if item_idx == 0:
        raise ValueError("No questions match the selected shuffle exam criteria")

    return title, duration_minutes, {"sections": sections_out}


def normalize_choice_keys(raw: Any) -> list[str]:
    if raw is None:
        return []
    if isinstance(raw, str):
        val = raw.strip()
        return [val] if val else []
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()]
    return []


def evaluate_question_attempt(
    question: Question,
    current_state: QuestionState,
    *,
    user_answer: Any,
    self_rating: SelfRating | None,
    now_iso: str,
) -> tuple[bool | None, QuestionState]:
    """Evaluate a single attempt and compute the updated QuestionState."""
    state = current_state.model_copy(deep=True)
    state.attempts_count += 1
    state.last_practiced_at = now_iso

    if question.type in ("single_choice", "multi_choice"):
        selected = normalize_choice_keys(user_answer)
        expected = sorted(set(question.answer or []))
        is_correct = bool(selected) and sorted(set(selected)) == expected
        if is_correct:
            state.correct_count += 1
            state.streak += 1
            state.mastery = 3 if (state.streak >= 2 or state.mastery >= 2) else 2
            state.last_result = "correct"
        else:
            state.wrong_count += 1
            state.streak = 0
            state.in_wrong_book = True
            state.last_wrong_answer = selected
            state.mastery = max(0, state.mastery - 1)
            state.last_result = "wrong"
        return is_correct, state

    # short_answer / coding
    passed_all: bool | None = None
    if isinstance(user_answer, dict) and "passed_all" in user_answer:
        if isinstance(user_answer["passed_all"], bool):
            passed_all = user_answer["passed_all"]

    if self_rating == "good":
        state.correct_count += 1
        state.streak += 1
        state.mastery = 3
        state.last_result = "correct"
        return True, state
    if self_rating == "hard":
        state.wrong_count += 1
        state.streak = 0
        state.in_wrong_book = True
        state.last_wrong_answer = user_answer
        state.mastery = 1
        state.last_result = "partial"
        return False, state
    if self_rating == "again":
        state.wrong_count += 1
        state.streak = 0
        state.in_wrong_book = True
        state.last_wrong_answer = user_answer
        state.mastery = 0
        state.last_result = "wrong"
        return False, state

    if passed_all is True:
        state.correct_count += 1
        state.streak += 1
        state.mastery = 3
        state.last_result = "correct"
        return True, state
    if passed_all is False:
        state.wrong_count += 1
        state.streak = 0
        state.in_wrong_book = True
        state.last_wrong_answer = user_answer
        state.mastery = max(0, state.mastery - 1)
        state.last_result = "wrong"
        return False, state

    return None, state


def count_answered_questions(answers: dict[str, Any]) -> int:
    count = 0
    for entry in answers.values():
        if isinstance(entry, dict):
            val = entry.get("value")
            rating = entry.get("self_rating")
            passed_all = entry.get("passed_all")
            if rating is not None or passed_all is not None:
                count += 1
            elif isinstance(val, list) and len(val) > 0:
                count += 1
            elif isinstance(val, str) and val.strip():
                count += 1
            elif isinstance(val, dict) and any(
                bool(v) for k, v in val.items() if k != "flagged"
            ):
                count += 1
        elif isinstance(entry, list) and len(entry) > 0:
            count += 1
        elif isinstance(entry, str) and entry.strip():
            count += 1
    return count


def grade_exam_session(
    *,
    session_id: str,
    paper: dict[str, Any],
    answers: dict[str, Any],
    questions_by_id: dict[str, Question],
    db: Database,
) -> ExamScoreSummary:
    """Grade all questions in an exam session, record attempts, and update wrong-book."""
    now_iso = utc_now_iso()
    total_score = 0.0
    max_score = 0.0
    objective_correct = 0
    objective_total = 0
    added_to_wrong_book: list[str] = []
    section_breakdown: list[ExamSectionBreakdown] = []
    per_question: dict[str, ExamPerQuestionScore] = {}

    for sec in paper.get("sections", []):
        sec_id = sec["id"]
        sec_title = sec["title"]
        pts = float(sec.get("points_per_question", 2.0))
        sec_earned = 0.0
        sec_max = 0.0
        sec_correct = 0
        sec_total = 0

        for item in sec.get("items", []):
            qid = item["question_id"]
            option_map: dict[str, str] = item.get("option_map") or {}
            question = questions_by_id.get(qid)
            if question is None:
                continue

            sec_total += 1
            sec_max += pts
            max_score += pts

            raw_entry = answers.get(qid)
            if isinstance(raw_entry, dict):
                raw_val = raw_entry.get("value")
                self_rating: SelfRating | None = raw_entry.get("self_rating")
                entry_passed_all = raw_entry.get("passed_all")
            else:
                raw_val = raw_entry
                self_rating = None
                entry_passed_all = None

            current_state = db.get_question_state(qid)

            if question.type in ("single_choice", "multi_choice"):
                objective_total += 1
                user_display_keys = normalize_choice_keys(raw_val)
                user_orig_keys = [option_map.get(k, k) for k in user_display_keys]
                orig_to_disp = {orig: disp for disp, orig in option_map.items()}
                correct_display = sorted(
                    orig_to_disp.get(k, k) for k in (question.answer or [])
                )

                is_correct, updated_state = evaluate_question_attempt(
                    question,
                    current_state,
                    user_answer=user_orig_keys,
                    self_rating=None,
                    now_iso=now_iso,
                )
                assert is_correct is not None
                db.record_attempt(
                    question_id=qid,
                    mode="exam",
                    user_answer=user_orig_keys,
                    is_correct=is_correct,
                    self_rating=None,
                    time_spent_sec=0,
                    exam_session_id=session_id,
                    updated_state=updated_state,
                )
                earned = pts if is_correct else 0.0
                if is_correct:
                    objective_correct += 1
                    sec_correct += 1
                else:
                    added_to_wrong_book.append(qid)

                sec_earned += earned
                total_score += earned
                per_question[qid] = ExamPerQuestionScore(
                    is_correct=is_correct,
                    earned=round(earned, 2),
                    max=round(pts, 2),
                    correct_display_answer=correct_display,
                    user_display_answer=user_display_keys,
                )
            else:
                # short_answer or coding
                effective_answer = raw_val
                if entry_passed_all is not None:
                    if isinstance(effective_answer, dict):
                        effective_answer = {
                            **effective_answer,
                            "passed_all": entry_passed_all,
                        }
                    else:
                        effective_answer = {"passed_all": entry_passed_all}

                passed_all_flag = (
                    effective_answer.get("passed_all")
                    if isinstance(effective_answer, dict)
                    else None
                )

                effective_rating = self_rating
                if question.type == "coding" and sec_id == "implementation":
                    effective_rating = "good" if passed_all_flag is True else "again"

                course_answer = question.type == "short_answer" and "academy" in question.tags
                if course_answer:
                    effective_rating = None
                    valid_draft = (
                        isinstance(effective_answer, dict)
                        and isinstance(effective_answer.get("draft"), str)
                        and effective_answer["draft"].strip()
                    )
                    if not valid_draft:
                        effective_answer = {"checked_rubric": []}

                # Determine rubric fallback for short_answer if no self_rating provided
                rubric_earned_ratio: float | None = None
                if (
                    question.type == "short_answer"
                    and effective_rating is None
                    and isinstance(effective_answer, dict)
                    and isinstance(effective_answer.get("checked_rubric"), list)
                    and question.rubric_points
                ):
                    checked = set(effective_answer["checked_rubric"])
                    total_w = sum(rp.weight for rp in question.rubric_points) or len(
                        question.rubric_points
                    )
                    got_w = sum(
                        (rp.weight if rp.weight > 0 else 1)
                        for rp in question.rubric_points
                        if rp.id in checked
                    )
                    rubric_earned_ratio = min(1.0, max(0.0, got_w / total_w))
                    if rubric_earned_ratio >= (1.0 if course_answer else 0.8):
                        effective_rating = "good"
                    elif rubric_earned_ratio >= 0.4:
                        effective_rating = "hard"
                    else:
                        effective_rating = "again"

                # If totally unanswered on submit, treat as "again" so it enters wrong_book
                if effective_rating is None and passed_all_flag is None:
                    effective_rating = "again"

                is_correct_opt, updated_state = evaluate_question_attempt(
                    question,
                    current_state,
                    user_answer=effective_answer,
                    self_rating=effective_rating,
                    now_iso=now_iso,
                )
                is_correct = bool(is_correct_opt)
                db.record_attempt(
                    question_id=qid,
                    mode="exam",
                    user_answer=effective_answer,
                    is_correct=is_correct,
                    self_rating=effective_rating,
                    time_spent_sec=0,
                    exam_session_id=session_id,
                    updated_state=updated_state,
                )

                if is_correct:
                    earned = pts
                    sec_correct += 1
                elif rubric_earned_ratio is not None:
                    earned = round(pts * rubric_earned_ratio, 2)
                    added_to_wrong_book.append(qid)
                elif effective_rating == "hard":
                    earned = round(pts * 0.5, 2)
                    added_to_wrong_book.append(qid)
                else:
                    earned = 0.0
                    added_to_wrong_book.append(qid)

                sec_earned += earned
                total_score += earned
                per_question[qid] = ExamPerQuestionScore(
                    is_correct=is_correct,
                    earned=round(earned, 2),
                    max=round(pts, 2),
                    correct_display_answer=None,
                    user_display_answer=raw_val,
                )

        section_breakdown.append(
            ExamSectionBreakdown(
                id=sec_id,
                title=sec_title,
                earned=round(sec_earned, 2),
                max=round(sec_max, 2),
                correct=sec_correct,
                total=sec_total,
            )
        )

    return ExamScoreSummary(
        total_score=round(total_score, 2),
        max_score=round(max_score, 2),
        objective_correct=objective_correct,
        objective_total=objective_total,
        added_to_wrong_book=added_to_wrong_book,
        section_breakdown=section_breakdown,
        per_question=per_question,
    )
