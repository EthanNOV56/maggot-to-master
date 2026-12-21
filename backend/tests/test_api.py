"""End-to-end tests against a temporary content tree and SQLite database."""

from collections import Counter
from pathlib import Path
from shutil import copytree

import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app
from backend.app.schemas import QuestionState, QuestionWithState
from backend.app.shuffle_engine import apply_option_map_to_question
from backend.app.toolchains import ToolchainError, command_for

CONTENT = Path(__file__).resolve().parents[2] / "content"


@pytest.fixture()
def client(tmp_path):
    content = copytree(CONTENT, tmp_path / "content")
    app = create_app(
        content_dir=content,
        db_path=tmp_path / "test.sqlite3",
        frontend_dist_dir=tmp_path / "dist",
        enable_judge=False,
    )
    with TestClient(app) as session:
        yield session


def test_samples_and_openapi(client):
    assert client.get("/api/health").json() == {"ok": True}
    paths = client.get("/openapi.json").json()["paths"]
    assert "/api/exams/start" in paths
    assert client.post("/api/admin/reload").json() == {
        "ok": True, "questions": 748, "guides": 2, "blueprints": 2, "warnings": [],
    }
    overview = client.get("/api/overview").json()
    assert overview["stats"]["practiced_count"] == 0
    assert sum(m["total_questions"] for m in overview["modules"]) == 748
    assert client.get("/api/tracks").json()["items"] == overview["tracks"]
    assert client.get("/api/modules?track=code").json()["total"] == 3
    assert client.get("/api/questions?module=numpy&type=multi_choice").json()["total"] == 16
    assert client.get("/api/questions?limit=0").status_code == 422
    assert client.get("/api/questions/unknown").status_code == 404


def test_distributed_banks(client):
    store = client.app.state.store
    assert len(store.modules) == 18
    assert len(store.tracks) == 4
    assert not store.duplicate_question_ids
    assert Counter(q.type for q in store.questions) == {
        "single_choice": 501, "multi_choice": 209, "short_answer": 29, "coding": 9,
    }
    chapters = {mod.id: {c.id for c in mod.syllabus} for mod in store.modules}
    for question in store.questions:
        module = store.modules_by_id[question.module]
        assert question.tracks and set(question.tracks) <= set(module.tracks)
        if question.chapter:
            assert question.chapter in chapters[module.id]
        if question.coding:
            languages = set(question.coding.languages)
            assert languages == {"python", "cpp", "rust"}
            assert languages <= question.coding.starter.keys()
            assert languages <= question.coding.solution.keys()
    for track in store.tracks:
        modules = client.get("/api/modules", params={"track": track.id}).json()["items"]
        total = sum(m["total_questions"] for m in modules)
        result = client.get("/api/questions", params={"track": track.id, "limit": 1})
        assert result.json()["total"] == total > 0


def test_shuffled_explanation_keeps_the_original_text(client):
    question = client.app.state.store.questions_by_id["python_001"]

    item = QuestionWithState(**question.model_dump(), state=QuestionState())
    mapped = apply_option_map_to_question(
        item, {"A": "C", "B": "B", "C": "A", "D": "D"}
    )
    assert mapped.answer == ["A"]
    assert "C → A" in mapped.explanation
    assert mapped.explanation.endswith(item.explanation)
    assert item.answer == ["C"]


def test_wrong_book_and_state_survive_restart(client, tmp_path):
    root = "/api/questions/python_001"
    attempt = client.post(root + "/attempt", json={"user_answer": ["A"]}).json()
    assert not attempt["is_correct"]
    assert attempt["correct_answer"] == ["C"]
    assert client.get("/api/wrong-book").json()["by_module"] == {"python": 1}
    client.patch(root + "/state", json={"bookmarked": True})
    app = create_app(content_dir=tmp_path / "content", db_path=tmp_path / "test.sqlite3")
    with TestClient(app) as reopened:
        state = reopened.get(root).json()["state"]
        assert state["bookmarked"] and state["in_wrong_book"]
        assert state["attempts_count"] == 1
        reopened.patch(root + "/state", json={"in_wrong_book": False})
        assert reopened.get("/api/wrong-book").json()["total"] == 0


@pytest.mark.parametrize("guide_id", ["python", "numpy"])
def test_guide_links_and_progress(client, guide_id):
    guide = client.get(f"/api/guides/{guide_id}").json()
    slugs = {entry["slug"] for entry in guide["toc"]}
    questions = client.get("/api/questions", params={"guide_id": guide_id}).json()["items"]
    assert questions
    assert set(guide["related_question_ids"]) == {q["id"] for q in questions}
    assert all(q["resolved_guides"][0]["anchor"] in slugs for q in questions)
    client.patch(f"/api/guides/{guide_id}/progress", json={"read_done": True, "recall_done": True})
    assert client.get("/api/overview").json()["stats"]["guides_recalled"] == 1


def test_seeded_shuffle_and_wrong_filter(client):
    def start(preset):
        return client.post("/api/exams/start", json={
            "source_type": "shuffle",
            "shuffle_config": {"preset_id": preset, "seed": 42},
        })

    first = start("mixed").json()
    assert start("mixed").json()["sections"] == first["sections"]
    ids = [i["question_id"] for s in first["sections"] for i in s["items"]]
    assert len(ids) == len(set(ids)) == 6
    assert start("wrong_focus").status_code == 400
    client.post("/api/questions/python_001/attempt", json={"user_answer": ["A"]})
    sections = start("wrong_focus").json()["sections"]
    assert [i["question_id"] for s in sections for i in s["items"]] == ["python_001"]


def test_save_resume_and_grade_shuffled_options_once(client):
    exam = client.post("/api/exams/start", json={
        "source_type": "blueprint", "blueprint_id": "numpy_basics", "shuffle_options": True,
    }).json()
    path = "/api/exams/sessions/" + exam["id"]
    answers = {}
    for section in exam["sections"]:
        for item in section["items"]:
            qid = item["question_id"]
            original = client.get("/api/questions/" + qid).json()
            if original["type"] == "short_answer":
                answers[qid] = {"self_rating": "good"}
            else:
                displayed = item["question"]["answer"]
                assert {item["option_map"][k] for k in displayed} == set(original["answer"])
                answers[qid] = {"value": displayed}
    saved = client.patch(path, json={"answers": answers, "elapsed_sec": 31})
    assert saved.status_code == 200
    assert client.get(path).json()["answers"] == answers
    result = client.post(path + "/submit").json()
    assert result["score_summary"]["total_score"] == 100
    assert client.post(path + "/submit").json()["score_summary"] == result["score_summary"]
    assert client.get("/api/questions/numpy_007").json()["state"]["attempts_count"] == 1
    assert client.patch(path, json={"elapsed_sec": 10}).status_code == 400


@pytest.mark.parametrize(("draft", "points"), [("", 0), ("旧均值 6，新均值 8，平方和从 8 增至 32。", 50)])
def test_review_requires_a_draft(client, draft, points):
    exam = client.post("/api/exams/start", json={
        "source_type": "blueprint", "blueprint_id": "python_numerics",
    }).json()
    answer = {"draft": draft, "checked_rubric": ["r1", "r2", "r3"]}
    result = client.post("/api/exams/sessions/" + exam["id"] + "/submit",
                         json={"answers": {"python_003": {"value": answer}}})
    assert result.json()["score_summary"]["per_question"]["python_003"]["earned"] == points


def test_import_validation_and_reload(client):
    url = "/api/admin/import"
    bank = {"kind": "bank", "filename": "extra.yaml", "content": "module: python\nquestions: []"}
    assert client.post(url, json={**bank, "filename": "../extra.yaml"}).status_code == 400
    assert client.post(url, json={**bank, "content": "questions: ["}).status_code == 422
    assert client.post(url, json=bank).status_code == 200
    assert client.post(url, json=bank).status_code == 409
    assert client.post(url, json={**bank, "content": (CONTENT / "banks/python.yaml").read_text()}).status_code == 422
    assert client.post("/api/admin/reload").json()["warnings"] == []


def test_local_defaults(client):
    assert client.get("/api/health", headers={"host": "example.invalid"}).status_code == 400
    assert "access-control-allow-origin" not in client.get(
        "/api/health", headers={"origin": "https://example.invalid"}
    ).headers
    assert not client.get("/api/questions/algorithms_006").json()["judge_enabled"]
    for endpoint in ("/api/judge/run", "/api/lsp/diagnostics"):
        assert client.post(endpoint, json={"language": "python", "code": "print(1)"}).status_code == 403


def test_opt_in_python_example(tmp_path):
    try:
        command_for("python")
    except ToolchainError as exc:
        pytest.skip(str(exc))
    app = create_app(content_dir=CONTENT, db_path=tmp_path / "test.db", enable_judge=True)
    with TestClient(app) as client:
        q = client.get("/api/questions/algorithms_006").json()
        response = client.post("/api/judge/run", json={
            "question_id": q["id"], "language": "python",
            "code": """import sys
n, target, *coins = map(int, sys.stdin.read().split())
dp = [0] + [target + 1] * target
for coin in coins:
    for j in range(coin, target + 1):
        dp[j] = min(dp[j], dp[j - coin] + 1)
print(dp[target] if dp[target] <= target else -1)
""",
        })
        assert response.json()["status"] == "AC"
