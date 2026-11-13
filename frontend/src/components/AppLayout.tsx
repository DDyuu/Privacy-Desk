// 应用外壳：品牌侧栏 + 顶栏（页面标题/安全状态/锁定），内容区由 App 按 page 注入。
import { useMemo } from "react";
import {
  FileProtectOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  TagsOutlined,
  ThunderboltOutlined,
  UnlockOutlined,
} from "@ant-design/icons";
import { Button, Layout, Menu, Tooltip } from "antd";
import type { SessionStatus } from "../types";

// 菜单页标识；未引入路由库，页面切换完全由 App 的 state 驱动
export type PageKey = "workbench" | "batch" | "types" | "reveal" | "settings";

// 页面标题与副标题成对维护，顶栏据此建立两级信息层级
const PAGE_META: Record<PageKey, { title: string; hint: string }> = {
  workbench: { title: "文档脱敏", hint: "识别、配置、脱敏与导出" },
  batch: { title: "批量处理", hint: "多文件统一脱敏与打包下载" },
  types: { title: "类型库", hint: "管理识别规则与敏感类型" },
  reveal: { title: "解密 ENC", hint: "还原已加密的敏感令牌" },
  settings: { title: "设置", hint: "模型、安全与本地数据" },
};

// 三种推理模式的说明集中维护，侧栏底部据此展示数据流向
const LLM_META: Record<
  SessionStatus["llm_mode"],
  { label: string; short: string; tip: string }
> = {
  online: {
    label: "在线模型",
    short: "敏感片段先本地遮蔽，再调用在线模型",
    tip: "敏感片段先在本地遮蔽，再调用在线大模型",
  },
  ollama: {
    label: "本地 Ollama",
    short: "本机推理，不联网",
    tip: "使用本机 Ollama 推理，不联网",
  },
  rules: {
    label: "离线规则模式",
    short: "仅本地规则与字典",
    tip: "未启用大模型，仅使用本地规则与字典识别",
  },
};

interface AppLayoutProps {
  status: SessionStatus;
  page: PageKey;
  onPageChange: (page: PageKey) => void;
  onLock: () => void;
  children: React.ReactNode;
}

export default function AppLayout({ status, page, onPageChange, onLock, children }: AppLayoutProps) {
  const llm = LLM_META[status.llm_mode];
  const meta = PAGE_META[page];

  // 菜单结构固定，只构建一次；选中态由 selectedKeys 跟随 page
  const menuItems = useMemo(
    () => [
      { key: "workbench", icon: <FileProtectOutlined />, label: "文档脱敏" },
      { key: "batch", icon: <ThunderboltOutlined />, label: "批量处理" },
      { key: "types", icon: <TagsOutlined />, label: "类型库" },
      { key: "reveal", icon: <UnlockOutlined />, label: "解密 ENC" },
      { key: "settings", icon: <SettingOutlined />, label: "设置" },
    ],
    [],
  );

  return (
    <Layout className="app-shell">
      {/* 侧栏固定 224px，页面滚动只发生在内容区 */}
      <Layout.Sider width={224} className="app-sider" theme="dark">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <SafetyCertificateOutlined />
          </div>
          <div className="brand-text">
            隐盾
            <small>PRIVACY DESK</small>
          </div>
        </div>
        <div className="nav-caption">工作区</div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[page]}
          items={menuItems}
          onClick={({ key }) => onPageChange(key as PageKey)}
        />
        <div className="sider-footer">
          {/* 模式卡说明当前数据是否会离开本机 */}
          <Tooltip title={llm.tip} placement="right">
            <div className="mode-card">
              <span className={`mode-dot ${status.llm_mode}`} aria-hidden="true" />
              <div>
                <div className="mode-title">{llm.label}</div>
                <div className="mode-desc">{llm.short}</div>
              </div>
            </div>
          </Tooltip>
          <div className="local-badge">
            <SafetyCertificateOutlined aria-hidden="true" />
            本地运行 · 数据不出设备
          </div>
        </div>
      </Layout.Sider>
      <Layout>
        <Layout.Header className="app-header">
          <div className="header-heading">
            <span className="header-eyebrow">PRIVACY DESK</span>
            <span className="header-title">{meta.title}</span>
            <span className="header-hint">{meta.hint}</span>
          </div>
          <div className="header-actions">
            {/* 安全状态常驻，提醒本地加密存储能力 */}
            <span className="security-pill">
              <SafetyCertificateOutlined aria-hidden="true" />
              AES-256-GCM
            </span>
            {/* 未解锁时禁用，避免无意义地调用锁定接口 */}
            <Button icon={<LockOutlined />} onClick={onLock} disabled={!status.unlocked}>
              锁定
            </Button>
          </div>
        </Layout.Header>
        <Layout.Content className="page">{children}</Layout.Content>
      </Layout>
    </Layout>
  );
}
