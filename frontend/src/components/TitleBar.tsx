// 自绘标题栏：窗口隐藏了系统标题栏并使用 overlay 按钮，这里提供可拖动区域与品牌标识。
import { SafetyCertificateOutlined } from "@ant-design/icons";

export default function TitleBar() {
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
      <span className="titlebar-chip">
        <i aria-hidden="true" />
        LOCAL
      </span>
    </div>
  );
}
