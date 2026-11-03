import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def test_full_document_flow(unlocked_client):
    client = unlocked_client
    content = "联系人张三，电话13800138000，身份证11010519491231002X。".encode("utf-8")
    upload = client.post(
        "/api/v1/documents",
        files={"file": ("sample.txt", content, "text/plain")},
    )
    assert upload.status_code == 200
    doc_id = upload.json()["id"]

    listing = client.get("/api/v1/documents")
    assert listing.status_code == 200
    assert listing.json()[0]["id"] == doc_id

    detected = client.post(
        f"/api/v1/documents/{doc_id}/detect", json={"use_llm": False}
    )
    assert detected.status_code == 200
    codes = {item["type_code"] for item in detected.json()["spans"]}
    assert {"PHONE_CN", "ID_CARD_CN"} <= codes
    assert detected.json()["mode"] == "rules"

    masked = client.post(
        f"/api/v1/documents/{doc_id}/mask", json={"actions": {}, "verify": True}
    )
    assert masked.status_code == 200
    body = masked.json()
    assert "13800138000" not in body["masked_text"]
    assert "11010519491231002X" not in body["masked_text"]
    assert body["verify"]["passed"] is True
    assert body["stats"]["detected"] >= 2

    compare = client.get(f"/api/v1/documents/{doc_id}/compare")
    assert "13800138000" in compare.json()["original"]
    assert "13800138000" not in compare.json()["masked"]

    no_password = client.get(
        f"/api/v1/documents/{doc_id}/export", params={"kind": "report", "fmt": "json"}
    )
    assert no_password.status_code == 401

    wrong_password = client.get(
        f"/api/v1/documents/{doc_id}/export",
        params={"kind": "report", "fmt": "json", "password": "wrong-pass"},
    )
    assert wrong_password.status_code == 403

    report = client.get(
        f"/api/v1/documents/{doc_id}/export",
        params={"kind": "report", "fmt": "json", "password": "password123"},
    )
    assert report.status_code == 200
    assert report.json()["summary"]["detected"] >= 2

    exported = client.get(
        f"/api/v1/documents/{doc_id}/export", params={"kind": "masked", "fmt": "txt"}
    )
    assert exported.status_code == 200
    assert "13800138000" not in exported.text


def test_reveal_encrypted_tokens_requires_password(unlocked_client):
    client = unlocked_client
    upload = client.post(
        "/api/v1/documents",
        files={"file": ("secret.txt", "电话13800138000".encode("utf-8"), "text/plain")},
    )
    doc_id = upload.json()["id"]
    client.post(f"/api/v1/documents/{doc_id}/detect", json={"use_llm": False})
    masked = client.post(
        f"/api/v1/documents/{doc_id}/mask",
        json={"actions": {"PHONE_CN": {"action": "encrypt"}}, "verify": True},
    )
    assert masked.status_code == 200
    assert "ENC:" in masked.json()["masked_text"]

    assert client.post(f"/api/v1/documents/{doc_id}/reveal", json={}).status_code == 401
    wrong = client.post(
        f"/api/v1/documents/{doc_id}/reveal", json={"password": "wrong-pass"}
    )
    assert wrong.status_code == 403

    ok = client.post(
        f"/api/v1/documents/{doc_id}/reveal", json={"password": "password123"}
    )
    assert ok.status_code == 200
    items = ok.json()["items"]
    assert [item["text"] for item in items] == ["13800138000"]
    assert items[0]["type_code"] == "PHONE_CN"
    assert "13800138000" not in items[0]["token"]


def test_mask_can_ignore_selected_span(unlocked_client):
    client = unlocked_client
    text = "电话13800138000，备用13900139000"
    upload = client.post(
        "/api/v1/documents",
        files={"file": ("phones.txt", text.encode("utf-8"), "text/plain")},
    )
    doc_id = upload.json()["id"]
    client.post(f"/api/v1/documents/{doc_id}/detect", json={"use_llm": False})
    detections = client.get(f"/api/v1/documents/{doc_id}").json()["detections"]
    phones = [item for item in detections if item["type_code"] == "PHONE_CN"]
    assert len(phones) == 2

    kept = phones[0]
    masked = client.post(
        f"/api/v1/documents/{doc_id}/mask",
        json={
            "actions": {},
            "verify": True,
            "ignored": [f"{kept['start']}-{kept['end']}-{kept['type_code']}"],
        },
    )
    assert masked.status_code == 200
    body = masked.json()
    assert kept["text"] in body["masked_text"]
    assert phones[1]["text"] not in body["masked_text"]
    assert body["stats"]["ignored"] == 1
    assert body["stats"]["applied"] == 1
    assert body["verify"]["passed"] is True

    again = client.post(f"/api/v1/documents/{doc_id}/verify")
    assert again.json()["passed"] is True


def test_clear_documents_removes_history(unlocked_client):
    client = unlocked_client
    upload = client.post(
        "/api/v1/documents",
        files={"file": ("a.txt", "电话13800138000".encode("utf-8"), "text/plain")},
    )
    doc_id = upload.json()["id"]
    client.post(f"/api/v1/documents/{doc_id}/detect", json={"use_llm": False})

    cleared = client.delete("/api/v1/documents")
    assert cleared.status_code == 200
    assert cleared.json()["deleted"] == 1
    assert client.get("/api/v1/documents").json() == []
    assert client.get(f"/api/v1/documents/{doc_id}").status_code == 404

    ctx = client.app.state.ctx
    assert ctx.repo.get_detections(doc_id) == []
    with pytest.raises(KeyError):
        ctx.repo.get_text(doc_id, "original")


def test_manual_span_crud_invalidates_masked_result(unlocked_client):
    client = unlocked_client
    text = "订单 A12345，电话 13800138000。"
    upload = client.post(
        "/api/v1/documents",
        files={"file": ("manual.txt", text.encode("utf-8"), "text/plain")},
    )
    doc_id = upload.json()["id"]
    detected = client.post(f"/api/v1/documents/{doc_id}/detect", json={"use_llm": False})
    assert detected.status_code == 200
    assert all("id" in span for span in detected.json()["spans"])

    start = text.index("A12345")
    end = start + len("A12345")
    added = client.post(
        f"/api/v1/documents/{doc_id}/detections",
        json={"type_code": "EMPLOYEE_ID", "start": start, "end": end},
    )
    assert added.status_code == 200
    manual = [
        span for span in added.json()["spans"] if span["type_code"] == "EMPLOYEE_ID"
    ]
    assert len(manual) == 1
    assert manual[0]["source"] == "manual"
    assert manual[0]["confidence"] == 1.0
    assert manual[0]["text"] == "A12345"

    masked = client.post(
        f"/api/v1/documents/{doc_id}/mask", json={"actions": {}, "verify": True}
    )
    assert masked.status_code == 200
    assert "A12345" not in masked.json()["masked_text"]

    updated = client.patch(
        f"/api/v1/documents/{doc_id}/detections/{manual[0]['id']}",
        json={"type_code": "SUSPECTED", "start": start, "end": end},
    )
    assert updated.status_code == 200
    assert client.get(f"/api/v1/documents/{doc_id}").json()["status"] == "detected"
    # 识别结果变化后旧脱敏结果作废，未重新脱敏前禁止导出
    assert (
        client.get(
            f"/api/v1/documents/{doc_id}/export", params={"kind": "masked", "fmt": "txt"}
        ).status_code
        == 409
    )

    patched = [span for span in updated.json()["spans"] if span["type_code"] == "SUSPECTED"]
    removed = client.delete(
        f"/api/v1/documents/{doc_id}/detections/{patched[0]['id']}"
    )
    assert removed.status_code == 200
    assert all(span["text"] != "A12345" for span in removed.json()["spans"])


def test_manual_span_rejects_overlap(unlocked_client):
    client = unlocked_client
    text = "电话13800138000"
    doc_id = client.post(
        "/api/v1/documents",
        files={"file": ("overlap.txt", text.encode("utf-8"), "text/plain")},
    ).json()["id"]
    client.post(f"/api/v1/documents/{doc_id}/detect", json={"use_llm": False})
    detected = client.get(f"/api/v1/documents/{doc_id}").json()["detections"]
    phone = next(item for item in detected if item["type_code"] == "PHONE_CN")
    overlap = client.post(
        f"/api/v1/documents/{doc_id}/detections",
        json={"type_code": "SUSPECTED", "start": phone["start"], "end": phone["end"] - 1},
    )
    assert overlap.status_code == 400
    assert "重叠" in overlap.json()["detail"]


def test_delete_single_document(unlocked_client):
    client = unlocked_client
    first = client.post(
        "/api/v1/documents",
        files={"file": ("a.txt", "电话13800138000".encode("utf-8"), "text/plain")},
    ).json()["id"]
    second = client.post(
        "/api/v1/documents",
        files={"file": ("b.txt", "普通文本".encode("utf-8"), "text/plain")},
    ).json()["id"]
    deleted = client.delete(f"/api/v1/documents/{first}")
    assert deleted.status_code == 200
    assert [item["id"] for item in client.get("/api/v1/documents").json()] == [second]
    assert client.get(f"/api/v1/documents/{first}").status_code == 404
    assert client.delete(f"/api/v1/documents/{first}").status_code == 404


def test_xlsx_upload_mask_and_export(unlocked_client):
    from io import BytesIO

    from openpyxl import Workbook, load_workbook

    workbook = Workbook()
    sheet = workbook.active
    sheet["A1"] = "姓名"
    sheet["B1"] = "电话"
    sheet["A2"] = "张三"
    sheet["B2"] = "电话13800138000"
    buffer = BytesIO()
    workbook.save(buffer)

    upload = unlocked_client.post(
        "/api/v1/documents",
        files={
            "file": (
                "contacts.xlsx",
                buffer.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert upload.status_code == 200
    doc_id = upload.json()["id"]
    detected = unlocked_client.post(
        f"/api/v1/documents/{doc_id}/detect", json={"use_llm": False}
    )
    assert detected.status_code == 200
    assert any(item["type_code"] == "PHONE_CN" for item in detected.json()["spans"])

    masked = unlocked_client.post(
        f"/api/v1/documents/{doc_id}/mask",
        json={"actions": {"PHONE_CN": {"action": "mask"}}, "verify": True},
    )
    assert masked.status_code == 200
    assert "13800138000" not in masked.json()["masked_text"]

    exported = unlocked_client.get(
        f"/api/v1/documents/{doc_id}/export", params={"kind": "masked", "fmt": "xlsx"}
    )
    assert exported.status_code == 200
    reloaded = load_workbook(BytesIO(exported.content))
    assert reloaded["Sheet"]["A2"].value == "张三"
    assert "13800138000" not in str(reloaded["Sheet"]["B2"].value)


def test_document_limit_rejects_upload(tmp_path):
    app = create_app(Settings(data_dir=tmp_path, llm_api_key=None, max_docs=1))
    client = TestClient(app)
    setup = client.post("/api/v1/session/setup", json={"password": "password123"})
    assert setup.status_code == 200

    first = client.post(
        "/api/v1/documents", files={"file": ("a.txt", b"hello", "text/plain")}
    )
    assert first.status_code == 200
    second = client.post(
        "/api/v1/documents", files={"file": ("b.txt", b"world", "text/plain")}
    )
    assert second.status_code == 409
    assert "上限" in second.json()["detail"]


def test_edit_content_and_reject_unsupported(unlocked_client):
    client = unlocked_client
    upload = client.post(
        "/api/v1/documents",
        files={"file": ("a.txt", "电话13800138000".encode("utf-8"), "text/plain")},
    )
    doc_id = upload.json()["id"]
    edited = client.put(
        f"/api/v1/documents/{doc_id}/content",
        json={"text": "新的正文 13800138000"},
    )
    assert edited.status_code == 200
    assert "新的正文" in client.get(f"/api/v1/documents/{doc_id}").json()["text"]

    bad = client.post(
        "/api/v1/documents",
        files={"file": ("a.exe", b"MZ", "application/octet-stream")},
    )
    assert bad.status_code == 400


def test_docx_export_uses_applied_mapping(unlocked_client, tmp_path):
    from docx import Document
    from io import BytesIO

    doc = Document()
    doc.add_paragraph("姓名张三")
    doc.add_paragraph("电话13800138000")
    buffer = BytesIO()
    doc.save(buffer)
    upload = unlocked_client.post(
        "/api/v1/documents",
        files={
            "file": (
                "sample.docx",
                buffer.getvalue(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert upload.status_code == 200
    doc_id = upload.json()["id"]
    unlocked_client.post(f"/api/v1/documents/{doc_id}/detect", json={"use_llm": False})
    unlocked_client.post(
        f"/api/v1/documents/{doc_id}/mask",
        json={"actions": {"PHONE_CN": {"action": "replace"}}, "verify": True},
    )
    exported = unlocked_client.get(
        f"/api/v1/documents/{doc_id}/export", params={"kind": "masked", "fmt": "docx"}
    )
    assert exported.status_code == 200
    reloaded = Document(BytesIO(exported.content))
    assert "13800138000" not in reloaded.paragraphs[1].text
    assert "电话" in reloaded.paragraphs[1].text


def test_report_keeps_raw_llm_calls(unlocked_client, monkeypatch):
    client = unlocked_client
    ctx = client.app.state.ctx
    raw = '[{"type":"NAME_CN","text":"张三","confidence":0.9}]'

    def fake_detect(text, high_spans, types):
        return [], "online", [
            {
                "index": 0,
                "start": 0,
                "end": len(text),
                "chars": len(text),
                "items": 1,
                "cached": False,
                "elapsed_ms": 12,
                "model": "fake-model",
                "raw": raw,
                "provider": "online",
            }
        ]

    monkeypatch.setattr(ctx.llm_service, "detect", fake_detect)

    upload = client.post(
        "/api/v1/documents",
        files={"file": ("raw.txt", "联系人张三，电话13800138000。".encode("utf-8"), "text/plain")},
    )
    doc_id = upload.json()["id"]
    assert client.post(
        f"/api/v1/documents/{doc_id}/detect", json={"use_llm": True}
    ).status_code == 200
    assert client.post(
        f"/api/v1/documents/{doc_id}/mask", json={"actions": {}, "verify": True}
    ).status_code == 200

    exported = client.get(
        f"/api/v1/documents/{doc_id}/export",
        params={"kind": "report", "fmt": "json", "password": "password123"},
    )
    assert exported.status_code == 200
    payload = exported.json()
    assert payload["llm"]["mode"] == "online"
    assert payload["llm"]["calls"][0]["raw"] == raw
    assert payload["llm"]["calls"][0]["provider"] == "online"
