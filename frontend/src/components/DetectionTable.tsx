// 识别结果表：按类型筛选命中片段，可勾选忽略，也可人工补标、改标或删除误检片段。
import { useEffect, useMemo, useState, type SyntheticEvent } from "react";
import { DeleteOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";
import {
  Alert,
  Button,
  Checkbox,
  Empty,
  Input,
  InputNumber,
  Modal,
  Pagination,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import type { Action, Level, Span, TypeDefinition } from "../types";

const LEVEL_META: Record<Level, { label: string; color: string }> = {
  high: { label: "高", color: "red" },
  medium: { label: "中", color: "orange" },
  low: { label: "低", color: "blue" },
};

// 与脱敏配置页的动作选项保持一致的展示文案；ignore 表示建议不脱敏
const SUGGEST_META: Record<Action | "ignore", string> = {
  mask: "屏蔽",
  replace: "替换",
  fuzz: "模糊化",
  encrypt: "加密",
  ignore: "忽略",
};

// 人工补标/改标统一标记为 manual，便于和规则、模型结果区分
const SOURCE_META: Record<Span["source"], { label: string; color: string }> = {
  rule: { label: "规则", color: "geekblue" },
  llm: { label: "LLM", color: "purple" },
  manual: { label: "手动", color: "gold" },
};

interface SpanDraft {
  type_code: string;
  start: number;
  end: number;
}

// 同一文本可能出现相同内容，靠起止位置与类型组合保证每行唯一；rowKey 与忽略集合共用该值
const spanKey = (span: Span) => `${span.start}-${span.end}-${span.type_code}`;

interface DetectionTableProps {
  spans: Span[];
  byCode: Record<string, TypeDefinition>;
  text: string;
  loading?: boolean;
  ignoredKeys?: string[];
  onToggleIgnore?: (span: Span) => void;
  onCreate?: (draft: SpanDraft) => Promise<boolean>;
  onUpdate?: (detId: string, draft: SpanDraft) => Promise<boolean>;
  onDelete?: (detId: string) => Promise<boolean>;
}

export default function DetectionTable({
  spans,
  byCode,
  text,
  loading = false,
  ignoredKeys = [],
  onToggleIgnore,
  onCreate,
  onUpdate,
  onDelete,
}: DetectionTableProps) {
  const [filterCode, setFilterCode] = useState("all");
  // 分页改为自己控制，才能把分页器放到筛选同一行；表格本身不再渲染底部分页
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 8;

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Span | null>(null);
  const [draftType, setDraftType] = useState("");
  const [draftStart, setDraftStart] = useState(0);
  const [draftEnd, setDraftEnd] = useState(0);
  const [saving, setSaving] = useState(false);
  const [editorError, setEditorError] = useState("");

  // 只有启用中的类型才能用于人工补标，避免标记出后续不会被处理的类型
  const enabledTypes = useMemo(
    () =>
      Object.values(byCode)
        .filter((item) => item.enabled)
        .sort((a, b) => a.code.localeCompare(b.code)),
    [byCode],
  );

  const openCreate = () => {
    setEditing(null);
    setDraftType(enabledTypes[0]?.code ?? "");
    setDraftStart(0);
    setDraftEnd(0);
    setEditorError("");
    setEditorOpen(true);
  };

  const openEdit = (span: Span) => {
    setEditing(span);
    setDraftType(span.type_code);
    setDraftStart(span.start);
    setDraftEnd(span.end);
    setEditorError("");
    setEditorOpen(true);
  };

  const draftPreview =
    draftStart >= 0 && draftEnd > draftStart && draftEnd <= text.length
      ? text.slice(draftStart, draftEnd)
      : "";

  // textarea 选区使用 UTF-16 下标，后端偏移是 Python 码点下标，需要换算后再写入
  const handleSelectOriginal = (event: SyntheticEvent<HTMLTextAreaElement>) => {
    const target = event.currentTarget;
    if (target.selectionStart === target.selectionEnd) return;
    setDraftStart(Array.from(text.slice(0, target.selectionStart)).length);
    setDraftEnd(Array.from(text.slice(0, target.selectionEnd)).length);
  };

  const handleSave = async () => {
    if (!draftType) {
      setEditorError("请选择类型");
      return;
    }
    if (draftStart < 0 || draftEnd <= draftStart || draftEnd > text.length) {
      setEditorError("起止位置无效，end 必须大于 start 且不超过原文长度");
      return;
    }
    if (!draftPreview.trim()) {
      setEditorError("片段不能为空");
      return;
    }
    setSaving(true);
    setEditorError("");
    try {
      const payload = { type_code: draftType, start: draftStart, end: draftEnd };
      const ok = editing?.id
        ? await onUpdate?.(editing.id, payload)
        : await onCreate?.(payload);
      if (ok) setEditorOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (span: Span) => {
    if (!span.id) return;
    await onDelete?.(span.id);
  };

  const codes = useMemo(
    () => Array.from(new Set(spans.map((span) => span.type_code))),
    [spans],
  );

  // 若当前筛选的类型在新结果里已不存在，回落到“全部”，避免筛选出空表
  const activeFilter = filterCode === "all" || codes.includes(filterCode) ? filterCode : "all";

  const rows = useMemo(() => {
    const filtered =
      activeFilter === "all" ? spans : spans.filter((span) => span.type_code === activeFilter);
    return [...filtered].sort((a, b) => a.start - b.start);
  }, [spans, activeFilter]);

  // 筛选条件或识别结果变化后回到第一页，避免停在超出范围的页码
  useEffect(() => {
    setPage(1);
  }, [activeFilter, spans]);

  const totalPages = Math.max(Math.ceil(rows.length / PAGE_SIZE), 1);
  const safePage = Math.min(page, totalPages);
  const pagedRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const columns: ColumnsType<Span> = [
    {
      title: "忽略",
      width: 56,
      render: (_, span) => (
        <Tooltip title="勾选后该片段不参与脱敏">
          <Checkbox
            checked={ignoredKeys.includes(spanKey(span))}
            disabled={!onToggleIgnore}
            onChange={() => onToggleIgnore?.(span)}
          />
        </Tooltip>
      ),
    },
    {
      title: "类型",
      dataIndex: "type_code",
      width: 104,
      render: (code: string) => {
        const name = byCode[code]?.name ?? code;
        return (
          <Tooltip title={name === code ? code : `${name}（${code}）`}>
            <span className="ellipsis">{name}</span>
          </Tooltip>
        );
      },
    },
    {
      title: "片段",
      dataIndex: "text",
      width: 140,
      render: (text: string) => (
        <Tooltip title={text}>
          <span className="mono ellipsis">{text.length > 14 ? `${text.slice(0, 14)}…` : text}</span>
        </Tooltip>
      ),
    },
    {
      title: "位置",
      width: 96,
      render: (_, span) => (
        <span className="mono text-muted">
          {span.start}-{span.end}
        </span>
      ),
    },
    {
      title: "置信度",
      width: 70,
      render: (_, span) => `${Math.round(span.confidence * 100)}%`,
    },
    {
      title: "来源",
      dataIndex: "source",
      width: 64,
      render: (source: Span["source"]) => {
        const meta = SOURCE_META[source] ?? SOURCE_META.manual;
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    {
      title: "建议",
      width: 76,
      render: (_, span) =>
        span.suggest ? (
          <Tag color="cyan">{SUGGEST_META[span.suggest]}</Tag>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      title: "等级",
      dataIndex: "level",
      width: 58,
      render: (level: Level) => <Tag color={LEVEL_META[level].color}>{LEVEL_META[level].label}</Tag>,
    },
    {
      title: "操作",
      key: "actions",
      width: 84,
      render: (_, span) => (
        <Space size={0}>
          <Tooltip title="编辑类型或起止位置">
            <Button
              type="link"
              size="small"
              icon={<EditOutlined />}
              disabled={!onUpdate || !span.id || loading}
              onClick={() => openEdit(span)}
            />
          </Tooltip>
          <Popconfirm
            title="删除该片段？"
            description="删除后该片段不再参与脱敏"
            okText="删除"
            cancelText="取消"
            disabled={!onDelete || !span.id || loading}
            onConfirm={() => void handleDelete(span)}
          >
            <Tooltip title="删除误检片段">
              <Button
                type="link"
                size="small"
                danger
                icon={<DeleteOutlined />}
                disabled={!onDelete || !span.id || loading}
              />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="detection-table">
      <div className="detection-toolbar">
        <Space wrap>
          <Select
            size="small"
            style={{ width: 168 }}
            value={activeFilter}
            onChange={setFilterCode}
            options={[
              { value: "all", label: "全部类型" },
              ...codes.map((code) => ({ value: code, label: byCode[code]?.name ?? code })),
            ]}
          />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            共 {rows.length} 处
          </Typography.Text>
          <Tooltip title={onCreate ? undefined : "当前文档不可编辑"}>
            <span>
              <Button
                size="small"
                icon={<PlusOutlined />}
                disabled={!onCreate || loading}
                onClick={openCreate}
              >
                新增片段
              </Button>
            </span>
          </Tooltip>
        </Space>
        <Pagination
          size="small"
          current={safePage}
          pageSize={PAGE_SIZE}
          total={rows.length}
          showSizeChanger={false}
          hideOnSinglePage
          onChange={setPage}
        />
      </div>
      <Table<Span>
        size="small"
        rowKey={spanKey}
        rowClassName={(span) =>
          // 已忽略的行整体降透明度，保留在表格中以便随时取消忽略
          ignoredKeys.includes(spanKey(span)) ? "det-ignored" : ""
        }
        loading={loading}
        columns={columns}
        dataSource={pagedRows}
        pagination={false}
        // 横向滚动宽度等于各列固定宽度之和（56+104+140+96+70+64+76+58+84）
        scroll={{ x: 748 }}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={loading ? "正在识别…" : "未识别到敏感信息，可手动新增片段"}
            />
          ),
        }}
      />

      <Modal
        open={editorOpen}
        title={editing ? "编辑敏感片段" : "新增敏感片段"}
        width={560}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        onOk={() => void handleSave()}
        onCancel={() => {
          if (!saving) setEditorOpen(false);
        }}
      >
        {editorError ? (
          <Alert
            type="error"
            showIcon
            message={editorError}
            style={{ marginBottom: 12 }}
          />
        ) : null}
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Space size={8} wrap>
            <span>类型</span>
            <Select
              style={{ width: 280 }}
              value={draftType || undefined}
              placeholder="选择隐私类型"
              options={enabledTypes.map((item) => ({
                value: item.code,
                label: `${item.name}（${item.code}）`,
              }))}
              onChange={setDraftType}
            />
          </Space>
          <Space size={8} wrap>
            <span>起始</span>
            <InputNumber
              min={0}
              max={Math.max(text.length - 1, 0)}
              precision={0}
              value={draftStart}
              onChange={(value) => setDraftStart(value ?? 0)}
            />
            <span>结束</span>
            <InputNumber
              min={1}
              max={text.length}
              precision={0}
              value={draftEnd}
              onChange={(value) => setDraftEnd(value ?? 0)}
            />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              0 基偏移，end 不含
            </Typography.Text>
          </Space>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              片段预览
            </Typography.Text>
            <div className="span-preview mono">{draftPreview || "—"}</div>
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              从原文选择（在下方选中文字会自动填入起止位置）
            </Typography.Text>
            <Input.TextArea
              className="mono"
              readOnly
              rows={5}
              value={text}
              onSelect={handleSelectOriginal}
              style={{ marginTop: 4 }}
            />
          </div>
        </Space>
      </Modal>
    </div>
  );
}
