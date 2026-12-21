from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from .schemas import (
    GuideProgress,
    GuideProgressPatch,
    QuestionState,
    QuestionStatePatch,
)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _json_dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


def _json_loads(raw: str | None, default: Any = None) -> Any:
    if raw is None or raw == "":
        return default
    return json.loads(raw)


class Database:
    """SQLite persistence layer for user progress, attempts, guide status, and exam sessions."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.init_db()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=NORMAL")
            conn.execute("PRAGMA foreign_keys=ON")
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_db(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS question_state (
                    question_id TEXT PRIMARY KEY,
                    mastery INTEGER NOT NULL DEFAULT 0,
                    attempts_count INTEGER NOT NULL DEFAULT 0,
                    correct_count INTEGER NOT NULL DEFAULT 0,
                    wrong_count INTEGER NOT NULL DEFAULT 0,
                    streak INTEGER NOT NULL DEFAULT 0,
                    in_wrong_book INTEGER NOT NULL DEFAULT 0,
                    bookmarked INTEGER NOT NULL DEFAULT 0,
                    last_wrong_answer_json TEXT,
                    last_result TEXT,
                    personal_note TEXT NOT NULL DEFAULT '',
                    last_practiced_at TEXT,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS attempts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    question_id TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    user_answer_json TEXT,
                    is_correct INTEGER,
                    self_rating TEXT,
                    time_spent_sec INTEGER NOT NULL DEFAULT 0,
                    exam_session_id TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_attempts_question
                    ON attempts(question_id);
                CREATE INDEX IF NOT EXISTS idx_attempts_session
                    ON attempts(exam_session_id);

                CREATE TABLE IF NOT EXISTS guide_progress (
                    guide_id TEXT PRIMARY KEY,
                    read_done INTEGER NOT NULL DEFAULT 0,
                    recall_done INTEGER NOT NULL DEFAULT 0,
                    note TEXT NOT NULL DEFAULT '',
                    updated_at TEXT
                );

                CREATE TABLE IF NOT EXISTS exam_sessions (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    source_type TEXT NOT NULL,
                    blueprint_id TEXT,
                    seed INTEGER NOT NULL,
                    status TEXT NOT NULL DEFAULT 'in_progress',
                    duration_minutes INTEGER NOT NULL,
                    elapsed_sec INTEGER NOT NULL DEFAULT 0,
                    paper_json TEXT NOT NULL,
                    answers_json TEXT NOT NULL DEFAULT '{}',
                    score_summary_json TEXT,
                    created_at TEXT NOT NULL,
                    submitted_at TEXT,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_exam_sessions_status
                    ON exam_sessions(status);
                """
            )

    # ------------------------------------------------------------------
    # Question State & Attempts
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_question_state(row: sqlite3.Row) -> QuestionState:
        return QuestionState(
            mastery=int(row["mastery"]),
            attempts_count=int(row["attempts_count"]),
            correct_count=int(row["correct_count"]),
            wrong_count=int(row["wrong_count"]),
            streak=int(row["streak"]),
            in_wrong_book=bool(row["in_wrong_book"]),
            bookmarked=bool(row["bookmarked"]),
            last_wrong_answer=_json_loads(row["last_wrong_answer_json"], None),
            last_result=row["last_result"],
            personal_note=row["personal_note"] or "",
            last_practiced_at=row["last_practiced_at"],
        )

    def get_question_state(self, question_id: str) -> QuestionState:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM question_state WHERE question_id = ?", (question_id,)
            ).fetchone()
        if row is None:
            return QuestionState()
        return self._row_to_question_state(row)

    def get_all_question_states(self) -> dict[str, QuestionState]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM question_state").fetchall()
        return {row["question_id"]: self._row_to_question_state(row) for row in rows}

    def _upsert_question_state_tx(
        self, conn: sqlite3.Connection, question_id: str, state: QuestionState, now: str
    ) -> None:
        conn.execute(
            """
            INSERT INTO question_state (
                question_id, mastery, attempts_count, correct_count, wrong_count,
                streak, in_wrong_book, bookmarked, last_wrong_answer_json,
                last_result, personal_note, last_practiced_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(question_id) DO UPDATE SET
                mastery = excluded.mastery,
                attempts_count = excluded.attempts_count,
                correct_count = excluded.correct_count,
                wrong_count = excluded.wrong_count,
                streak = excluded.streak,
                in_wrong_book = excluded.in_wrong_book,
                bookmarked = excluded.bookmarked,
                last_wrong_answer_json = excluded.last_wrong_answer_json,
                last_result = excluded.last_result,
                personal_note = excluded.personal_note,
                last_practiced_at = excluded.last_practiced_at,
                updated_at = excluded.updated_at
            """,
            (
                question_id,
                state.mastery,
                state.attempts_count,
                state.correct_count,
                state.wrong_count,
                state.streak,
                1 if state.in_wrong_book else 0,
                1 if state.bookmarked else 0,
                _json_dumps(state.last_wrong_answer)
                if state.last_wrong_answer is not None
                else None,
                state.last_result,
                state.personal_note,
                state.last_practiced_at,
                now,
            ),
        )

    def patch_question_state(
        self, question_id: str, patch: QuestionStatePatch
    ) -> QuestionState:
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM question_state WHERE question_id = ?", (question_id,)
            ).fetchone()
            state = self._row_to_question_state(row) if row else QuestionState()

            updates = patch.model_dump(exclude_unset=True)
            if "in_wrong_book" in updates and updates["in_wrong_book"] is not None:
                state.in_wrong_book = bool(updates["in_wrong_book"])
            if "bookmarked" in updates and updates["bookmarked"] is not None:
                state.bookmarked = bool(updates["bookmarked"])
            if "personal_note" in updates and updates["personal_note"] is not None:
                state.personal_note = updates["personal_note"]
            if "mastery" in updates and updates["mastery"] is not None:
                state.mastery = int(updates["mastery"])

            self._upsert_question_state_tx(conn, question_id, state, now)
        return state

    def record_attempt(
        self,
        *,
        question_id: str,
        mode: str,
        user_answer: Any,
        is_correct: bool | None,
        self_rating: str | None,
        time_spent_sec: int,
        exam_session_id: str | None,
        updated_state: QuestionState,
    ) -> QuestionState:
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            self._upsert_question_state_tx(conn, question_id, updated_state, now)
            conn.execute(
                """
                INSERT INTO attempts (
                    question_id, mode, user_answer_json, is_correct,
                    self_rating, time_spent_sec, exam_session_id, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    question_id,
                    mode,
                    _json_dumps(user_answer) if user_answer is not None else None,
                    None if is_correct is None else (1 if is_correct else 0),
                    self_rating,
                    int(time_spent_sec),
                    exam_session_id,
                    now,
                ),
            )
        return updated_state

    def list_attempts(self, question_id: str | None = None) -> list[dict[str, Any]]:
        with self._connect() as conn:
            if question_id is not None:
                rows = conn.execute(
                    "SELECT * FROM attempts WHERE question_id = ? ORDER BY id DESC",
                    (question_id,),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM attempts ORDER BY id DESC").fetchall()
        return [
            {
                "id": row["id"],
                "question_id": row["question_id"],
                "mode": row["mode"],
                "user_answer": _json_loads(row["user_answer_json"], None),
                "is_correct": None
                if row["is_correct"] is None
                else bool(row["is_correct"]),
                "self_rating": row["self_rating"],
                "time_spent_sec": row["time_spent_sec"],
                "exam_session_id": row["exam_session_id"],
                "created_at": row["created_at"],
            }
            for row in rows
        ]

    # ------------------------------------------------------------------
    # Guide Progress
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_guide_progress(row: sqlite3.Row) -> GuideProgress:
        return GuideProgress(
            read_done=bool(row["read_done"]),
            recall_done=bool(row["recall_done"]),
            note=row["note"] or "",
            updated_at=row["updated_at"],
        )

    def get_guide_progress(self, guide_id: str) -> GuideProgress:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM guide_progress WHERE guide_id = ?", (guide_id,)
            ).fetchone()
        if row is None:
            return GuideProgress()
        return self._row_to_guide_progress(row)

    def get_all_guide_progress(self) -> dict[str, GuideProgress]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM guide_progress").fetchall()
        return {row["guide_id"]: self._row_to_guide_progress(row) for row in rows}

    def patch_guide_progress(
        self, guide_id: str, patch: GuideProgressPatch
    ) -> GuideProgress:
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM guide_progress WHERE guide_id = ?", (guide_id,)
            ).fetchone()
            prog = self._row_to_guide_progress(row) if row else GuideProgress()

            updates = patch.model_dump(exclude_unset=True)
            if "read_done" in updates and updates["read_done"] is not None:
                prog.read_done = bool(updates["read_done"])
            if "recall_done" in updates and updates["recall_done"] is not None:
                prog.recall_done = bool(updates["recall_done"])
            if "note" in updates and updates["note"] is not None:
                prog.note = updates["note"]
            prog.updated_at = now

            conn.execute(
                """
                INSERT INTO guide_progress (guide_id, read_done, recall_done, note, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(guide_id) DO UPDATE SET
                    read_done = excluded.read_done,
                    recall_done = excluded.recall_done,
                    note = excluded.note,
                    updated_at = excluded.updated_at
                """,
                (
                    guide_id,
                    1 if prog.read_done else 0,
                    1 if prog.recall_done else 0,
                    prog.note,
                    prog.updated_at,
                ),
            )
        return prog

    # ------------------------------------------------------------------
    # Exam Sessions
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_exam_session(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "title": row["title"],
            "source_type": row["source_type"],
            "blueprint_id": row["blueprint_id"],
            "seed": int(row["seed"]),
            "status": row["status"],
            "duration_minutes": int(row["duration_minutes"]),
            "elapsed_sec": int(row["elapsed_sec"]),
            "paper": _json_loads(row["paper_json"], {"sections": []}),
            "answers": _json_loads(row["answers_json"], {}),
            "score_summary": _json_loads(row["score_summary_json"], None),
            "created_at": row["created_at"],
            "submitted_at": row["submitted_at"],
            "updated_at": row["updated_at"],
        }

    def create_exam_session(
        self,
        *,
        session_id: str,
        title: str,
        source_type: str,
        blueprint_id: str | None,
        seed: int,
        duration_minutes: int,
        paper: dict[str, Any],
    ) -> dict[str, Any]:
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO exam_sessions (
                    id, title, source_type, blueprint_id, seed, status,
                    duration_minutes, elapsed_sec, paper_json, answers_json,
                    score_summary_json, created_at, submitted_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 'in_progress', ?, 0, ?, '{}', NULL, ?, NULL, ?)
                """,
                (
                    session_id,
                    title,
                    source_type,
                    blueprint_id,
                    int(seed),
                    int(duration_minutes),
                    _json_dumps(paper),
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM exam_sessions WHERE id = ?", (session_id,)
            ).fetchone()
        assert row is not None
        return self._row_to_exam_session(row)

    def get_exam_session(self, session_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM exam_sessions WHERE id = ?", (session_id,)
            ).fetchone()
        return self._row_to_exam_session(row) if row else None

    def list_exam_sessions(self, status: str | None = None) -> list[dict[str, Any]]:
        with self._connect() as conn:
            if status is not None:
                rows = conn.execute(
                    "SELECT * FROM exam_sessions WHERE status = ? ORDER BY created_at DESC, rowid DESC",
                    (status,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM exam_sessions ORDER BY created_at DESC, rowid DESC"
                ).fetchall()
        return [self._row_to_exam_session(r) for r in rows]

    def update_exam_session(
        self,
        session_id: str,
        *,
        answers: dict[str, Any] | None = None,
        elapsed_sec: int | None = None,
    ) -> dict[str, Any] | None:
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM exam_sessions WHERE id = ?", (session_id,)
            ).fetchone()
            if row is None:
                return None

            existing_answers = _json_loads(row["answers_json"], {})
            new_answers = (
                {**existing_answers, **answers}
                if answers is not None
                else existing_answers
            )
            new_elapsed = (
                int(elapsed_sec) if elapsed_sec is not None else int(row["elapsed_sec"])
            )

            conn.execute(
                """
                UPDATE exam_sessions
                SET answers_json = ?, elapsed_sec = ?, updated_at = ?
                WHERE id = ?
                """,
                (_json_dumps(new_answers), new_elapsed, now, session_id),
            )
            updated = conn.execute(
                "SELECT * FROM exam_sessions WHERE id = ?", (session_id,)
            ).fetchone()
        assert updated is not None
        return self._row_to_exam_session(updated)

    def submit_exam_session(
        self,
        session_id: str,
        *,
        answers: dict[str, Any],
        elapsed_sec: int,
        score_summary: dict[str, Any],
        submitted_at: str,
    ) -> dict[str, Any] | None:
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM exam_sessions WHERE id = ?", (session_id,)
            ).fetchone()
            if row is None:
                return None
            conn.execute(
                """
                UPDATE exam_sessions
                SET status = 'submitted',
                    answers_json = ?,
                    elapsed_sec = ?,
                    score_summary_json = ?,
                    submitted_at = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    _json_dumps(answers),
                    int(elapsed_sec),
                    _json_dumps(score_summary),
                    submitted_at,
                    now,
                    session_id,
                ),
            )
            updated = conn.execute(
                "SELECT * FROM exam_sessions WHERE id = ?", (session_id,)
            ).fetchone()
        assert updated is not None
        return self._row_to_exam_session(updated)

    def delete_exam_session(self, session_id: str) -> bool:
        with self._lock, self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM exam_sessions WHERE id = ?", (session_id,)
            )
        return cur.rowcount > 0

    def count_completed_exams(self) -> int:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM exam_sessions WHERE status = 'submitted'"
            ).fetchone()
        return int(row["cnt"]) if row else 0
