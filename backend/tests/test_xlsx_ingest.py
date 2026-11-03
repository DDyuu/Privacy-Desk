from openpyxl import Workbook, load_workbook

from app.core.ingest.writer import write_xlsx
from app.core.ingest.xlsx_loader import load_xlsx


def test_load_xlsx_collects_non_empty_cells_and_skips_formulas(tmp_path):
    source = tmp_path / "sample.xlsx"
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "员工"
    sheet["A1"] = "姓名"
    sheet["B1"] = "电话"
    sheet["A2"] = "张三"
    sheet["B2"] = 13800138000
    sheet["C2"] = 1.0
    sheet["D2"] = "=B2*2"
    workbook.save(source)

    model = load_xlsx(source)
    assert model.text.split("\n") == ["姓名", "电话", "张三", "13800138000", "1"]
    # 公式单元格跳过，避免把公式串当敏感值替换
    assert "=B2*2" not in model.text


def test_write_xlsx_remaps_offsets_and_preserves_other_cells(tmp_path):
    source = tmp_path / "sample.xlsx"
    target = tmp_path / "masked.xlsx"
    workbook = Workbook()
    sheet = workbook.active
    sheet["A1"] = "姓名"
    sheet["B1"] = "电话"
    sheet["A2"] = "张三"
    sheet["B2"] = 13800138000
    workbook.save(source)

    model = load_xlsx(source)
    start = model.text.index("张三")
    end = start + len("张三")
    masked = model.text[:start] + "████" + model.text[end:]
    applied = [
        {
            "start": start,
            "end": end,
            "replacement": "████",
            "type_code": "NAME_CN",
            "action": "replace",
        }
    ]
    write_xlsx(model, masked, target, applied=applied)

    reloaded = load_workbook(target)
    sheet = reloaded["Sheet"]
    assert sheet["A2"].value == "████"
    # 变长替换后 B 列偏移仍正确，没有被误写
    assert sheet["B2"].value == 13800138000
