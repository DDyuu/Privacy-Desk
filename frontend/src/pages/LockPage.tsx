// 锁屏页：未初始化时引导设置主密码，已初始化时校验主密码解锁，成功后由上层切换到工作台
import { useState } from "react";
import { HddOutlined, LockOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import { Alert, App as AntApp, Button, Card, Form, Input, Modal, Typography } from "antd";
import type { SessionStatus } from "../types";

interface LockPageProps {
  status: SessionStatus;
  busy: boolean;
  error: string;
  reason: string;
  onSetup: (password: string) => Promise<void>;
  onUnlock: (password: string) => Promise<void>;
}

interface FormValues {
  password: string;
  confirm?: string;
}

export default function LockPage({
  status,
  busy,
  error,
  reason,
  onSetup,
  onUnlock,
}: LockPageProps) {
  const [form] = Form.useForm<FormValues>();
  const { message } = AntApp.useApp();
  const initialized = status.initialized;
  const [resetOpen, setResetOpen] = useState(false);
  const [resetWord, setResetWord] = useState("");
  const [resetting, setResetting] = useState(false);

  const handleFinish = async (values: FormValues) => {
    // 已初始化走解锁，否则走首次设置；设置成功后清空表单，避免密码残留在输入框
    if (initialized) {
      await onUnlock(values.password);
    } else {
      await onSetup(values.password);
      form.resetFields();
    }
  };

  /** 销毁式重置：主进程删除数据目录后会重启应用，因此成功后无需收尾 */
  const handleReset = async () => {
    const bridge = window.privacyDesk;
    if (!bridge?.resetData) {
      message.error("仅桌面版支持重置，请在应用中使用");
      return;
    }
    setResetting(true);
    try {
      const result = await bridge.resetData();
      if (!result.ok) {
        message.error(result.message || "重置未完成，请退出应用后手动删除数据目录");
        setResetting(false);
      }
    } catch (exc) {
      message.error(exc instanceof Error ? exc.message : String(exc));
      setResetting(false);
    }
  };

  const closeReset = () => {
    if (resetting) return;
    setResetOpen(false);
    setResetWord("");
  };

  return (
    <div className="lock-screen">
      {/* 窗口模式：锁屏层铺满整个窗口，卡片居中；解锁成功后由上层替换为工作台 */}
      <Card className="lock-card">
        <div className="lock-brand">
          <div className="lock-brand-icon" aria-hidden="true">
            <LockOutlined />
          </div>
          <div>
            <div className="lock-brand-title">隐盾 PrivacyDesk</div>
            <div className="lock-brand-sub">本地隐私脱敏工作台</div>
          </div>
        </div>

        <Typography.Title level={4} style={{ marginTop: 0, marginBottom: 6 }}>
          {initialized ? "解锁工作台" : "设置主密码"}
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, lineHeight: 1.8 }}>
          {initialized
            ? "请输入主密码以解密本地文档与类型配置。"
            : "主密码用于加密本地文档与配置；密码不存储，遗失将无法解密历史数据。"}
        </Typography.Paragraph>
        <div className="lock-badges">
          <span>
            <SafetyCertificateOutlined aria-hidden="true" />
            AES-256-GCM 加密
          </span>
          <span>
            <HddOutlined aria-hidden="true" />
            仅存本机
          </span>
        </div>

        {reason ? (
          <Alert type="warning" showIcon message={reason} style={{ marginBottom: 16 }} />
        ) : null}

        {/* 密码错误等失败原因由上层通过 error 传入，这里只负责展示，避免页面自己拼提示语 */}
        {error ? (
          <Alert
            type="error"
            showIcon
            message={initialized ? "解锁失败" : "设置失败"}
            description={error}
            style={{ marginBottom: 16 }}
          />
        ) : null}

        <Form form={form} layout="vertical" onFinish={handleFinish} requiredMark={false}>
          <Form.Item
            name="password"
            label="主密码"
            rules={[
              { required: true, message: "请输入主密码" },
              { min: 8, message: "主密码至少 8 位" },
            ]}
          >
            <Input.Password
              autoFocus
              autoComplete={initialized ? "current-password" : "new-password"}
              placeholder={initialized ? "输入主密码" : "至少 8 位，建议混合大小写与符号"}
            />
          </Form.Item>

          {!initialized ? (
            <Form.Item
              name="confirm"
              label="确认主密码"
              dependencies={["password"]}
              rules={[
                { required: true, message: "请再次输入主密码" },
                ({ getFieldValue }) => ({
                  validator(_, value: string) {
                    if (!value || getFieldValue("password") === value) {
                      return Promise.resolve();
                    }
                    return Promise.reject(new Error("两次输入的密码不一致"));
                  },
                }),
              ]}
            >
              {/* 确认框内按回车直接提交，省去再点一次按钮 */}
              <Input.Password
                autoComplete="new-password"
                placeholder="再次输入主密码"
                onPressEnter={() => form.submit()}
              />
            </Form.Item>
          ) : null}

          <Button type="primary" htmlType="submit" block size="large" loading={busy}>
            {initialized ? "解锁" : "设置并进入"}
          </Button>
        </Form>

        {/* 主密码不存储，只能提供销毁式重置，不能提供找回 */}
        {initialized ? (
          <div style={{ marginTop: 4, textAlign: "center" }}>
            <Button type="link" size="small" onClick={() => setResetOpen(true)}>
              忘记密码？
            </Button>
          </div>
        ) : null}

        <div className="lock-footer">
          数据仅保存在本机目录，退出后可随时锁定
          <br />
          按 Enter 可直接提交
        </div>
      </Card>

      <Modal
        open={resetOpen}
        title="重置并清空全部数据"
        width={360}
        okText="清空并重启"
        cancelText="取消"
        okButtonProps={{ danger: true, disabled: resetWord.trim() !== "重置" }}
        confirmLoading={resetting}
        maskClosable={!resetting}
        closable={!resetting}
        onCancel={closeReset}
        onOk={() => void handleReset()}
      >
        <Typography.Paragraph style={{ fontSize: 13, lineHeight: 1.8 }}>
          将删除本机全部数据：文档原文与脱敏结果、检测记录、报告、自定义类型、设置以及主密码本身。
        </Typography.Paragraph>
        <Typography.Paragraph type="danger" strong style={{ fontSize: 13 }}>
          数据删除后无法恢复，也无法找回。
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 6 }}>
          输入「重置」以确认：
        </Typography.Paragraph>
        <Input
          value={resetWord}
          disabled={resetting}
          placeholder="重置"
          onChange={(event) => setResetWord(event.target.value)}
        />
      </Modal>
    </div>
  );
}
