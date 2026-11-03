// 文档列表：固定每页 3 条展示历史文档，支持搜索、切换、单条删除与清空入口。
import { useEffect, useMemo, useState } from "react";
import { DeleteOutlined, SearchOutlined } from "@ant-design/icons";
import {
  Button,
  Card,
  Empty,
  Input,
  Pagination,
  Popconfirm,
  Spin,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { DocumentMeta } from "../types";
import StatusTag from "./StatusTag";

/** 文档列表固定每页 3 条，列表区域高度保持不变 */
const PAGE_SIZE = 3;

const STATUS_LABELS: Record<DocumentMeta["status"], string> = {
  uploaded: "待识别",
  detected: "已识别",
  masked: "已脱敏",
  verified: "已校验",
};

interface DocumentListProps {
  documents: DocumentMeta[];
  selectedId: string | null;
  loading?: boolean;
  maxDocs?: number;
  clearing?: boolean;
  onClear?: () => void;
  onDelete?: (doc: DocumentMeta) => void;
  onSelect: (id: string) => void;
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export default function DocumentList({
  documents,
  selectedId,
  loading = false,
  maxDocs,
  clearing = false,
  onClear,
  onDelete,
  onSelect,
}: DocumentListProps) {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");

  // 文档数量或搜索词变化后回到第 1 页，防止当前页码超出新的总页数
  useEffect(() => {
    setPage(1);
  }, [documents.length, query]);

  // 文档总数有上限，直接在已解密的列表上过滤即可，无需后端搜索接口
  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return documents;
    return documents.filter(
      (doc) =>
        doc.name.toLowerCase().includes(keyword) ||
        doc.ext.toLowerCase().includes(keyword) ||
        STATUS_LABELS[doc.status].includes(keyword),
    );
  }, [documents, query]);

  // 文档状态变化可能让过滤结果变少，页码超出时回落到最后一页
  const totalPages = Math.max(Math.ceil(filtered.length / PAGE_SIZE), 1);
  const safePage = Math.min(page, totalPages);
  // 配合 CSS 中 .doc-item 固定 64px 行高，3 条一页让列表区域高度稳定，翻页时不抖动
  const visible = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  return (
    <Card
      size="small"
      className="doc-list-card"
      title="文档列表"
      extra={
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {/* 展示“已存数量 / 后端容量上限”，maxDocs 为空时只显示数量 */}
          <span className="list-count">
            {documents.length}
            {maxDocs ? ` / ${maxDocs}` : ""}
          </span>
          {/* 清空会连同原文与结果一起删除，属不可恢复操作，先由 Popconfirm 二次确认 */}
          {documents.length > 0 && onClear ? (
            <Popconfirm
              title="清空全部文档？"
              description="原文、识别结果、脱敏结果和报告都会被删除，且无法恢复。"
              okText="清空"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={onClear}
            >
              <Button size="small" icon={<DeleteOutlined />} loading={clearing}>
                清空历史
              </Button>
            </Popconfirm>
          ) : null}
        </div>
      }
    >
      <Input
        allowClear
        size="small"
        prefix={<SearchOutlined />}
        placeholder="搜索文档名、格式或状态"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        style={{ marginBottom: 8 }}
      />
      <div className="doc-list">
        {filtered.length === 0 ? (
          <div className="doc-empty">
            {loading ? (
              <Spin size="small" />
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={query ? "没有匹配的文档" : "暂无文档"}
              />
            )}
          </div>
        ) : (
          visible.map((doc) => (
            <div
              key={doc.id}
              role="button"
              tabIndex={0}
              className={`doc-item${doc.id === selectedId ? " active" : ""}`}
              onClick={() => onSelect(doc.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(doc.id);
                }
              }}
            >
              <Tooltip title={doc.name}>
                <div className="doc-item-name">{doc.name}</div>
              </Tooltip>
              <div className="doc-item-meta">
                <Tag color="blue">{doc.ext}</Tag>
                <StatusTag status={doc.status} />
                <Typography.Text type="secondary" className="doc-item-time">
                  {formatTime(doc.updated_at)}
                </Typography.Text>
              </div>
              {onDelete ? (
                // 阻止冒泡，避免点删除时顺带选中该文档
                <span className="doc-item-delete" onClick={(event) => event.stopPropagation()}>
                  <Popconfirm
                    title="删除该文档？"
                    description="原文、识别结果、脱敏结果和报告都会被删除。"
                    okText="删除"
                    cancelText="取消"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => onDelete(doc)}
                  >
                    <Tooltip title="删除该文档">
                      <Button size="small" type="text" danger icon={<DeleteOutlined />} />
                    </Tooltip>
                  </Popconfirm>
                </span>
              ) : null}
            </div>
          ))
        )}
      </div>
      {filtered.length > PAGE_SIZE ? (
        <Pagination
          className="doc-pagination"
          size="small"
          current={safePage}
          pageSize={PAGE_SIZE}
          total={filtered.length}
          showSizeChanger={false}
          onChange={setPage}
        />
      ) : null}
    </Card>
  );
}
