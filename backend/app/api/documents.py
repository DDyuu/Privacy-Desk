"""文档接口：上传、识别、脱敏、对比、导出与 ENC 令牌解密。"""

import mimetypes

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel

from app.api.deps import get_context, require_unlocked, verify_password
from app.context import AppContext
from app.core import pipeline

router = APIRouter(prefix="/documents", tags=["documents"])


class DetectIn(BaseModel):
    use_llm: bool = True


class SpanEditIn(BaseModel):
    type_code: str
    start: int
    end: int


class MaskIn(BaseModel):
    actions: dict[str, dict] = {}
    verify: bool = True
    ignored: list[str] = []


class EditIn(BaseModel):
    text: str


class RevealIn(BaseModel):
    password: str | None = None


def _not_found() -> HTTPException:
    return HTTPException(404, "文档不存在")


@router.post("")
async def upload(
    file: UploadFile = File(...), ctx: AppContext = Depends(get_context)
) -> dict:
    require_unlocked(ctx)
    # 单机数据库会随文档增长，先用总数限制挡住无限上传，再谈单文件大小
    if ctx.repo.count_documents() >= ctx.settings.max_docs:
        raise HTTPException(
            409, f"文档数量已达上限（{ctx.settings.max_docs}），请先清理历史文档"
        )
    raw = await file.read()
    try:
        doc_id = pipeline.create_document_from_bytes(ctx, file.filename or "upload.txt", raw)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return ctx.repo.get_document(doc_id)


@router.delete("")
def clear_documents(ctx: AppContext = Depends(get_context)) -> dict:
    """清空全部历史文档及其识别、脱敏和报告数据。"""
    require_unlocked(ctx)
    deleted = ctx.repo.delete_all_documents()
    ctx.repo.audit("document.clear", {"deleted": deleted})
    return {"deleted": deleted}


@router.delete("/{doc_id}")
def delete_document(doc_id: str, ctx: AppContext = Depends(get_context)) -> dict:
    """删除单份文档及其全部派生数据。"""
    require_unlocked(ctx)
    deleted = ctx.repo.delete_document(doc_id)
    if deleted == 0:
        raise _not_found()
    ctx.repo.audit("document.delete", {"doc_id": doc_id})
    return {"deleted": doc_id}


@router.get("")
def list_documents(ctx: AppContext = Depends(get_context)) -> list[dict]:
    require_unlocked(ctx)
    return ctx.repo.list_documents()


@router.get("/{doc_id}")
def get_document(doc_id: str, ctx: AppContext = Depends(get_context)) -> dict:
    require_unlocked(ctx)
    try:
        document = ctx.repo.get_document(doc_id)
        document["text"] = ctx.repo.get_text(doc_id, "original")
        document["detections"] = ctx.repo.get_detections(doc_id)
        return document
    except KeyError as exc:
        raise _not_found() from exc


@router.put("/{doc_id}/content")
def edit_content(
    doc_id: str, payload: EditIn, ctx: AppContext = Depends(get_context)
) -> dict:
    require_unlocked(ctx)
    try:
        ctx.repo.get_document(doc_id)
    except KeyError as exc:
        raise _not_found() from exc
    ctx.repo.save_version(doc_id, "original", payload.text)
    ctx.repo.clear_detections(doc_id)
    ctx.repo.update_status(doc_id, "uploaded")
    return {"id": doc_id, "length": len(payload.text)}


@router.post("/{doc_id}/detect")
def detect(
    doc_id: str, payload: DetectIn, ctx: AppContext = Depends(get_context)
) -> dict:
    require_unlocked(ctx)
    try:
        result = pipeline.detect_document(ctx, doc_id, payload.use_llm)
    except KeyError as exc:
        raise _not_found() from exc
    # 把落库后生成的 detection id 一并带回，前端才能编辑/删除单条结果；
    # suggest 只存在于本次识别结果里，所以不能直接用 get_detections 覆盖
    stored = ctx.repo.get_detections(doc_id)
    ids = {
        (row["start"], row["end"], row["type_code"]): row["id"] for row in stored
    }
    spans = []
    for span in result["spans"]:
        item = span.to_dict()
        item["id"] = ids.get((span.start, span.end, span.type_code))
        spans.append(item)
    return {
        "spans": spans,
        "mode": result["mode"],
        "text_length": result["text_length"],
    }


@router.post("/{doc_id}/detections")
def add_detection(
    doc_id: str, payload: SpanEditIn, ctx: AppContext = Depends(get_context)
) -> dict:
    """人工补标：把原文指定区间标记为某个隐私类型。"""
    require_unlocked(ctx)
    try:
        spans = pipeline.save_manual_span(
            ctx, doc_id, payload.type_code, payload.start, payload.end
        )
    except KeyError as exc:
        raise _not_found() from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"spans": spans}


@router.patch("/{doc_id}/detections/{det_id}")
def update_detection(
    doc_id: str,
    det_id: str,
    payload: SpanEditIn,
    ctx: AppContext = Depends(get_context),
) -> dict:
    """改标：调整已有片段的类型或起止位置。"""
    require_unlocked(ctx)
    try:
        spans = pipeline.save_manual_span(
            ctx, doc_id, payload.type_code, payload.start, payload.end, det_id=det_id
        )
    except KeyError as exc:
        raise HTTPException(404, "识别结果不存在") from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"spans": spans}


@router.delete("/{doc_id}/detections/{det_id}")
def delete_detection(
    doc_id: str, det_id: str, ctx: AppContext = Depends(get_context)
) -> dict:
    """删除误检片段。"""
    require_unlocked(ctx)
    try:
        spans = pipeline.delete_manual_span(ctx, doc_id, det_id)
    except KeyError as exc:
        raise HTTPException(404, "识别结果不存在") from exc
    return {"spans": spans}


@router.post("/{doc_id}/mask")
def mask(
    doc_id: str, payload: MaskIn, ctx: AppContext = Depends(get_context)
) -> dict:
    require_unlocked(ctx)
    try:
        result = pipeline.mask_document(
            ctx, doc_id, payload.actions, payload.verify, set(payload.ignored)
        )
    except KeyError as exc:
        raise _not_found() from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {
        "masked_text": result["masked_text"],
        "applied": result["applied"],
        "stats": result["stats"],
        "verify": result["verify"],
        "job_id": result["job_id"],
        "summary": result["report"]["summary"],
    }


@router.post("/{doc_id}/verify")
def verify(doc_id: str, ctx: AppContext = Depends(get_context)) -> dict:
    require_unlocked(ctx)
    try:
        return pipeline.verify_document(ctx, doc_id)
    except KeyError as exc:
        raise HTTPException(404, "文档或脱敏结果不存在") from exc


@router.get("/{doc_id}/compare")
def compare(doc_id: str, ctx: AppContext = Depends(get_context)) -> dict:
    require_unlocked(ctx)
    try:
        return pipeline.compare_document(ctx, doc_id)
    except KeyError as exc:
        raise HTTPException(404, "文档或脱敏结果不存在") from exc


@router.post("/{doc_id}/reveal")
def reveal(
    doc_id: str, payload: RevealIn, ctx: AppContext = Depends(get_context)
) -> dict:
    """解密该文档中以“加密”方式处理的 ENC 令牌，需再次校验主密码。"""
    require_unlocked(ctx)
    # ENC 令牌能还原出原始隐私值，敏感度等同明文，因此即使会话已解锁也要重新验密
    verify_password(ctx, payload.password, "解密 ENC 令牌")
    try:
        document = ctx.repo.get_document(doc_id)
    except KeyError as exc:
        raise _not_found() from exc
    if document["status"] in {"uploaded", "detected"}:
        raise HTTPException(409, "尚未完成脱敏")
    items = pipeline.reveal_encrypted(ctx, doc_id)
    ctx.repo.audit("document.reveal", {"doc_id": doc_id, "count": len(items)})
    return {"items": items}


@router.get("/{doc_id}/export")
def export(
    doc_id: str,
    kind: str = "masked",
    fmt: str = "auto",
    password: str | None = None,
    ctx: AppContext = Depends(get_context),
):
    require_unlocked(ctx)
    try:
        document = ctx.repo.get_document(doc_id)
        if kind not in {"masked", "report"}:
            raise HTTPException(400, "不支持的导出类型")
        if kind == "report":
            if document["status"] == "uploaded":
                raise HTTPException(409, "报告已过期，请重新识别并脱敏")
            # 报告包含识别与替换明细，导出前需再次校验主密码
            verify_password(ctx, password)
            report_format = "pdf" if fmt == "pdf" else "json"
            payload = ctx.repo.latest_report(doc_id, report_format)
            media = "application/pdf" if report_format == "pdf" else "application/json"
            return Response(
                payload,
                media_type=media,
                headers={
                    "Content-Disposition": f'attachment; filename="report.{report_format}"'
                },
            )
        # 脱敏文本里只剩掩码或 ENC 令牌，不含原文，因此导出掩码文件不再二次验密
        if fmt not in {"auto", document["ext"]}:
            raise HTTPException(400, "仅支持按原格式导出")
        try:
            _, payload = pipeline.build_masked_export(ctx, doc_id)
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from exc
        media_type = mimetypes.guess_type(f"masked.{document['ext']}")[0] or "application/octet-stream"
        return Response(
            payload,
            media_type=media_type,
            headers={
                "Content-Disposition": f'attachment; filename="masked.{document["ext"]}"'
            },
        )
    except KeyError as exc:
        raise HTTPException(404, "文档或导出结果不存在") from exc
