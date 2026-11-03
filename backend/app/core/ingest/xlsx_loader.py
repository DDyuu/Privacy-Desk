"""XLSX 加载：逐单元格收集非空值，保留工作簿对象用于原位写回。"""

from datetime import date, datetime
from pathlib import Path

from openpyxl import load_workbook

from app.core.ingest.model import Block, DocumentModel, build_model

# 非空单元格与总扫描量上限，避免超大型表格把识别链路和内存拖垮
MAX_CELLS = 20000
MAX_SCANNED = 500000


def _cell_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        # Excel 布尔值在 str() 下是 True/False，这里保持与表格显示一致
        return "TRUE" if value else "FALSE"
    if isinstance(value, float) and value.is_integer():
        # 手机号、身份证等常被存成浮点；去掉 .0 才能被规则命中
        return str(int(value))
    if isinstance(value, datetime):
        return value.isoformat(sep=" ")
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def load_xlsx(path: Path) -> DocumentModel:
    ext = Path(path).suffix.lower()
    # xlsm 必须保留 VBA 工程，否则导出时会丢宏
    workbook = load_workbook(str(path), data_only=False, keep_vba=ext == ".xlsm")
    blocks: list[Block] = []
    scanned = 0
    for sheet in workbook.worksheets:
        for row in sheet.iter_rows():
            for cell in row:
                scanned += 1
                if scanned > MAX_SCANNED:
                    raise ValueError("表格扫描范围过大，请拆分后再上传")
                # 公式单元格以公式串参与识别会破坏公式，直接跳过
                if cell.data_type == "f":
                    continue
                text = _cell_text(cell.value)
                if not text:
                    continue
                blocks.append(
                    Block(
                        kind="excel_cell",
                        text=text,
                        ref=(sheet.title, cell.coordinate),
                    )
                )
                if len(blocks) > MAX_CELLS:
                    raise ValueError(f"表格非空单元格超过 {MAX_CELLS} 个，请拆分后再上传")
    model = build_model(blocks, "xlsx" if ext == ".xlsx" else "xlsm")
    # 写回时直接在原始工作簿上改单元格，保留样式、合并、列宽等结构
    model.meta["xlsx"] = workbook
    return model
