// 自绘标题栏：窗口隐藏了系统标题栏并使用 overlay 按钮，这里提供可拖动区域与品牌标识。
import { SafetyCertificateOutlined } from "@ant-design/icons";
import type { SessionStatus } from "../types";

// 顶栏模式标识：在线显示模型名，本地 Ollama 显示本地模型，规则模式只写规则
const MODE_CHIP: Record<
  SessionStatus["llm_mode"],
  { text: string; tone: string; tip: string }
> = {
  online: { text: "ONLINE", tone: "online", tip: "在线模型" },
  ollama: { text: "LOCAL", tone: "ollama", tip: "本机 Ollama 推理，不联网" },
  rules: { text: "RULES", tone: "rules", tip: "未启用大模型，仅使用本地规则" },
};

interface TitleBarProps {
  status: SessionStatus;
}

export default function TitleBar({ status }: TitleBarProps) {
  const chip = MODE_CHIP[status.llm_mode];
  const model = (status.llm_model ?? "").trim();
  return (
    <div className="titlebar">
      {/* 除文字外整条留白都可拖动窗口，窗口按钮由系统绘制在右上角覆盖层 */}
      <span className="titlebar-mark">
        <SafetyCertificateOutlined aria-hidden="true" />
        隐盾 PrivacyDesk
      </span>
      <span className="titlebar-divider" aria-hidden="true" />
      <span className="titlebar-slogan">本地运行 · 数据不出设备</span>
      <span className="titlebar-spacer" />
      <span className={`titlebar-chip ${chip.tone}`} title={chip.tip}>
        <i aria-hidden="true" />
        {chip.text}
        {model ? <b className="titlebar-model">{model}</b> : null}
      </span>
    </div>
  );
}
