"""批量上传接口：先落库批次与条目，再由后台任务逐份识别与脱敏，前端轮询进度。"""

import re
import shutil
import tempfile
import zipfile
from pathlib import Path

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
)
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from app.api.deps import get_context, require_unlocked
from app.context import AppContext
from app.core import pipeline

router = APIRouter(prefix="/batches", tags=["batches"])

# 批量任务可统一覆盖所有类型的动作；default 表示沿用类型定义里的默认动作
BATCH_ACTIONS = {"default", "mask", "replace", "fuzz", "encrypt"}
_UNSAFE_FILENAME = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


def _build_actions(ctx: AppContext, action: str) -> dict[str, dict] | None:
    if action == "default":
        return None
    return {definition.code: {"action": action} for definition in ctx.types.list()}


def _unique_zip_name(name: str, used: dict[str, int]) -> str:
    """清理 Windows 非法字符并处理重名，避免解压失败或同名覆盖。"""
    path = Path(name)
    stem = _UNSAFE_FILENAME.sub("_", path.stem).strip() or "document"
    suffix = path.suffix
    key = f"{stem}{suffix}".lower()
    count = used.get(key, 0) + 1
    used[key] = count
    return f"{stem}{suffix}" if count == 1 else f"{stem} ({count}){suffix}"


@router.post("")
async def create_batch(
    background: BackgroundTasks,
    files: list[UploadFile] = File(...),
    action: str = Form("default"),
    ctx: AppContext = Depends(get_context),
) -> dict:
    """创建批次并立即返回；识别与脱敏在响应发送后由后台任务执行。"""
    require_unlocked(ctx)
    if not files:
        raise HTTPException(400, "请选择文件")
    if action not in BATCH_ACTIONS:
        raise HTTPException(400, f"不支持的批量动作：{action}")
    # 先检查总量再读文件，避免超限时仍把整批内容读进内存
    if ctx.repo.count_documents() + len(files) > ctx.settings.max_docs:
        raise HTTPException(
            409, f"文档数量将超过上限（{ctx.settings.max_docs}），请先清理历史文档"
        )
    # UploadFile 的生命周期只到本次请求结束，必须在请求内读完内容再交给后台任务
    payload = [(file.filename or "upload.txt", await file.read()) for file in files]
    batch_id = ctx.repo.create_batch(len(payload))
    item_ids = [ctx.repo.add_batch_item(batch_id) for _ in payload]
    actions = _build_actions(ctx, action)
    # 批量处理耗时远超一次 HTTP 请求，用 BackgroundTasks 先响应批次号；
    # 真正的并行在 pipeline.process_batch 的线程池里完成，状态已落库供轮询。
    background.add_task(
        pipeline.process_batch, ctx, batch_id, item_ids, payload, actions
    )
    return {"id": batch_id, "total": len(payload)}


@router.get("/{batch_id}")
def get_batch(batch_id: str, ctx: AppContext = Depends(get_context)) -> dict:
    require_unlocked(ctx)
    try:
        return ctx.repo.get_batch(batch_id)
    except KeyError as exc:
        raise HTTPException(404, "批量任务不存在") from exc


@router.get("/{batch_id}/export")
def export_batch(batch_id: str, ctx: AppContext = Depends(get_context)):
    """把批次内已完成文档的脱敏文件打包成 ZIP；失败项写入说明文件。"""
    require_unlocked(ctx)
    try:
        batch = ctx.repo.get_batch(batch_id)
    except KeyError as exc:
        raise HTTPException(404, "批量任务不存在") from exc
    doc_ids = [
        item["doc_id"]
        for item in batch["items"]
        if item["doc_id"] and item["status"] == "done"
    ]
    if not doc_ids:
        raise HTTPException(409, "批量任务中还没有可导出的脱敏文件")

    workdir = Path(tempfile.mkdtemp())
    zip_path = workdir / "masked-batch.zip"
    used: dict[str, int] = {}
    errors: list[str] = []
    exported = 0
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as archive:
        for doc_id in doc_ids:
            try:
                filename, data = pipeline.build_masked_export(ctx, doc_id)
            except Exception as exc:
                try:
                    label = ctx.repo.get_document(doc_id)["name"]
                except KeyError:
                    label = doc_id
                errors.append(f"{label}: {exc}")
                continue
            archive.writestr(_unique_zip_name(filename, used), data)
            exported += 1
        if errors:
            archive.writestr("导出失败.txt", "\n".join(errors))
    if exported == 0:
        shutil.rmtree(workdir, ignore_errors=True)
        raise HTTPException(409, "所有文档都导出失败：" + "；".join(errors[:3]))
    ctx.repo.audit("batch.export", {"batch_id": batch_id, "exported": exported})
    return FileResponse(
        zip_path,
        filename="masked-batch.zip",
        media_type="application/zip",
        background=BackgroundTask(shutil.rmtree, workdir, ignore_errors=True),
    )
