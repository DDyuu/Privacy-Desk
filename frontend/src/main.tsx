// 渲染进程入口：挂载 React 根节点，并统一注入 Ant Design 中文语言包与深色品牌主题。
import React from "react";
import ReactDOM from "react-dom/client";
import { App as AntApp, ConfigProvider, theme } from "antd";
import zhCN from "antd/locale/zh_CN";
import App from "./App";
import "./styles.css";

// 字体栈保持系统字体：桌面端离线运行，CSP 也不允许加载远程字体
const FONT_STACK =
  '"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif';

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {/* 深色主题与 Electron 窗口底色、标题栏覆盖层保持一致；AntApp 为 message 等静态方法提供上下文 */}
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: "#22C55E",
          colorInfo: "#60A5FA",
          colorSuccess: "#22C55E",
          colorWarning: "#F4B860",
          colorError: "#F87171",
          // 主色为亮绿，按钮文字必须用深色才能达到 4.5:1 对比度
          colorTextLightSolid: "#071018",
          colorBgBase: "#0B1220",
          colorBgLayout: "#080E1A",
          colorBgContainer: "#121C2E",
          colorBgElevated: "#16223A",
          colorBorder: "rgba(148, 163, 184, 0.18)",
          colorBorderSecondary: "rgba(148, 163, 184, 0.12)",
          colorText: "#E6EDF7",
          colorTextSecondary: "#A3B1C6",
          colorTextTertiary: "#7C8CA5",
          colorTextQuaternary: "#5B6B84",
          colorFillSecondary: "rgba(148, 163, 184, 0.10)",
          colorFillTertiary: "rgba(148, 163, 184, 0.06)",
          borderRadius: 10,
          borderRadiusLG: 14,
          borderRadiusSM: 7,
          fontFamily: FONT_STACK,
          fontSize: 13,
          controlHeight: 34,
          wireframe: false,
        },
        components: {
          Layout: {
            bodyBg: "transparent",
            headerBg: "transparent",
            siderBg: "transparent",
            headerHeight: 64,
            headerPadding: "0 24px",
          },
          Menu: {
            itemBg: "transparent",
            subMenuItemBg: "transparent",
            itemColor: "#A3B1C6",
            itemHoverColor: "#E6EDF7",
            itemHoverBg: "rgba(148, 163, 184, 0.08)",
            itemSelectedColor: "#8BEBB4",
            itemSelectedBg: "rgba(34, 197, 94, 0.13)",
            // 侧栏使用深色 Menu 主题，必须单独覆盖 dark* 令牌，否则选中项会落到默认亮绿实底
            darkItemBg: "transparent",
            darkSubMenuItemBg: "transparent",
            darkItemColor: "#A3B1C6",
            darkItemHoverColor: "#E6EDF7",
            darkItemHoverBg: "rgba(148, 163, 184, 0.08)",
            darkItemSelectedColor: "#8BEBB4",
            darkItemSelectedBg: "rgba(34, 197, 94, 0.13)",
            darkItemDisabledColor: "#5B6B84",
            darkPopupBg: "#16223A",
            itemHeight: 40,
            itemBorderRadius: 9,
            itemMarginInline: 10,
            itemMarginBlock: 2,
            iconSize: 16,
          },
          Card: {
            colorBgContainer: "#121C2E",
            headerBg: "transparent",
            headerFontSize: 12,
            headerHeight: 44,
            paddingLG: 16,
          },
          Table: {
            headerBg: "rgba(148, 163, 184, 0.06)",
            headerColor: "#8FA1BA",
            headerSplitColor: "transparent",
            rowHoverBg: "rgba(148, 163, 184, 0.06)",
            borderColor: "rgba(148, 163, 184, 0.10)",
            cellPaddingBlockSM: 8,
            cellPaddingInlineSM: 10,
          },
          Button: {
            primaryColor: "#071018",
            defaultBg: "rgba(148, 163, 184, 0.06)",
            defaultBorderColor: "rgba(148, 163, 184, 0.20)",
            defaultColor: "#DCE6F4",
            defaultHoverBg: "rgba(148, 163, 184, 0.12)",
            defaultHoverBorderColor: "rgba(148, 163, 184, 0.34)",
            defaultHoverColor: "#FFFFFF",
          },
          Input: {
            colorBgContainer: "#0E1728",
            activeBorderColor: "#22C55E",
            hoverBorderColor: "rgba(148, 163, 184, 0.34)",
            activeShadow: "0 0 0 3px rgba(34, 197, 94, 0.14)",
          },
          InputNumber: {
            colorBgContainer: "#0E1728",
            activeBorderColor: "#22C55E",
            hoverBorderColor: "rgba(148, 163, 184, 0.34)",
          },
          Select: {
            colorBgContainer: "#0E1728",
            optionSelectedBg: "rgba(34, 197, 94, 0.14)",
            optionSelectedColor: "#8BEBB4",
          },
          Tag: {
            defaultBg: "rgba(148, 163, 184, 0.10)",
            defaultColor: "#B9C6D8",
          },
          Steps: {
            colorPrimary: "#22C55E",
            colorTextDescription: "#7C8CA5",
            dotSize: 26,
          },
          Modal: {
            contentBg: "#141F33",
            headerBg: "transparent",
            titleFontSize: 15,
          },
          Tooltip: {
            colorBgSpotlight: "#1D2A42",
            colorTextLightSolid: "#E6EDF7",
          },
          Alert: {
            defaultPadding: "10px 12px",
          },
          Pagination: {
            itemBg: "transparent",
          },
          Upload: {
            colorFillAlter: "rgba(148, 163, 184, 0.04)",
          },
          Segmented: {
            itemSelectedBg: "rgba(34, 197, 94, 0.14)",
            itemSelectedColor: "#8BEBB4",
            trackBg: "rgba(148, 163, 184, 0.06)",
          },
          Tabs: {
            itemColor: "#A3B1C6",
            itemSelectedColor: "#8BEBB4",
            inkBarColor: "#22C55E",
          },
          Descriptions: {
            labelBg: "rgba(148, 163, 184, 0.04)",
          },
        },
      }}
    >
      <AntApp>
        <App />
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>,
);
