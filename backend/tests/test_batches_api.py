from io import BytesIO
import zipfile


def _batch_files():
    return [
        ("files", ("a.txt", "电话13800138000".encode("utf-8"), "text/plain")),
        ("files", ("b.txt", "电话13900139000".encode("utf-8"), "text/plain")),
    ]


def test_batch_mask_action_and_zip_export(unlocked_client):
    created = unlocked_client.post(
        "/api/v1/batches", files=_batch_files(), data={"action": "mask"}
    )
    assert created.status_code == 200
    batch_id = created.json()["id"]
    status = unlocked_client.get(f"/api/v1/batches/{batch_id}")
    assert status.status_code == 200
    assert status.json()["status"] == "done"
    assert all(item["status"] == "done" for item in status.json()["items"])

    exported = unlocked_client.get(f"/api/v1/batches/{batch_id}/export")
    assert exported.status_code == 200
    archive = zipfile.ZipFile(BytesIO(exported.content))
    names = archive.namelist()
    assert "a_masked.txt" in names
    assert "b_masked.txt" in names
    assert "13800138000" not in archive.read("a_masked.txt").decode("utf-8")
    assert "13900139000" not in archive.read("b_masked.txt").decode("utf-8")


def test_batch_rejects_unknown_action(unlocked_client):
    created = unlocked_client.post(
        "/api/v1/batches", files=_batch_files(), data={"action": "unknown"}
    )
    assert created.status_code == 400
    assert "不支持的批量动作" in created.json()["detail"]
