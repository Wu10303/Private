import { useEffect, useState } from 'react';
import { Alert, App, Col, DatePicker, Form, Input, Modal, Radio, Row, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { api } from '../api';
import { errorMessage } from '../utils/format';
import type { PublishInput, PublishRecord, PublishStatus, Script } from '../types';

interface FormValues {
  script_id: string;
  title: string;
  status: PublishStatus;
  publish_at: Dayjs | null;
  video_url: string;
  cover_text: string;
  caption: string;
  hashtags: string[];
  review_good: string;
  review_improve: string;
  review_reusable: string;
}

const DEFAULTS: FormValues = {
  script_id: '',
  title: '',
  status: '待发布',
  publish_at: null,
  video_url: '',
  cover_text: '',
  caption: '',
  hashtags: [],
  review_good: '',
  review_improve: '',
  review_reusable: '',
};

interface Props {
  open: boolean;
  publish?: PublishRecord | null;
  scripts: Script[];
  defaultScriptId?: string | null;
  onCancel: () => void;
  onSaved: (record: PublishRecord) => void;
}

export default function PublishFormModal({ open, publish, scripts, defaultScriptId, onCancel, onSaved }: Props) {
  const [form] = Form.useForm<FormValues>();
  const { message } = App.useApp();
  const [submitting, setSubmitting] = useState(false);
  const editing = Boolean(publish);
  const statusValue = Form.useWatch('status', form);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (publish) {
      form.setFieldsValue({
        script_id: publish.script_id,
        title: publish.title,
        status: publish.status,
        publish_at: publish.publish_at ? dayjs(publish.publish_at) : null,
        video_url: publish.video_url,
        cover_text: publish.cover_text,
        caption: publish.caption,
        hashtags: publish.hashtags,
        review_good: publish.review_good,
        review_improve: publish.review_improve,
        review_reusable: publish.review_reusable,
      });
    } else {
      const script = scripts.find((s) => s.id === defaultScriptId);
      form.setFieldsValue({
        ...DEFAULTS,
        script_id: script?.id ?? '',
        title: script?.title ?? '',
        cover_text: script?.cover_text ?? '',
        caption: script?.caption ?? '',
        hashtags: script?.hashtags ?? [],
      });
    }
  }, [open, publish, defaultScriptId, scripts, form]);

  const handleScriptChange = (scriptId: string) => {
    if (editing) return;
    const script = scripts.find((s) => s.id === scriptId);
    if (!script) return;
    const values = form.getFieldsValue();
    const patch: Partial<FormValues> = {};
    if (!(values.title ?? '').trim()) patch.title = script.title;
    if (!(values.cover_text ?? '').trim() && script.cover_text) patch.cover_text = script.cover_text;
    if (!(values.caption ?? '').trim() && script.caption) patch.caption = script.caption;
    if (!(values.hashtags ?? []).length && script.hashtags.length) patch.hashtags = script.hashtags;
    if (Object.keys(patch).length > 0) form.setFieldsValue(patch);
  };

  const handleOk = async () => {
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      const input: PublishInput = {
        script_id: values.script_id,
        title: values.title.trim(),
        status: values.status,
        publish_at: values.publish_at ? values.publish_at.toISOString() : null,
        video_url: values.video_url ?? '',
        cover_text: values.cover_text ?? '',
        caption: values.caption ?? '',
        hashtags: (values.hashtags ?? []).map((t) => t.trim()).filter(Boolean),
        review_good: values.review_good ?? '',
        review_improve: values.review_improve ?? '',
        review_reusable: values.review_reusable ?? '',
      };
      const saved = publish ? await api.updatePublish(publish.id, input) : await api.createPublish(input);
      message.success(editing ? '发布记录已更新' : '发布记录已创建');
      onSaved(saved);
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={editing ? '编辑发布记录' : '新建发布记录'}
      okText={editing ? '保存修改' : '创建发布记录'}
      cancelText="取消"
      confirmLoading={submitting}
      onOk={handleOk}
      onCancel={() => {
        if (!submitting) onCancel();
      }}
      width={700}
      maskClosable={false}
    >
      <Form form={form} layout="vertical" initialValues={DEFAULTS} preserve>
        <Row gutter={16}>
          <Col span={14}>
            <Form.Item name="script_id" label="关联脚本" rules={[{ required: true, message: '请选择关联脚本' }]}>
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择要发布的脚本"
                onChange={handleScriptChange}
                options={scripts.map((s) => ({
                  value: s.id,
                  label: `${s.title}（选题：${s.topic_title || '未知'}）`,
                }))}
              />
            </Form.Item>
          </Col>
          <Col span={10}>
            <Form.Item name="status" label="发布状态" rules={[{ required: true, message: '请选择发布状态' }]}>
              <Radio.Group optionType="button" buttonStyle="solid" options={['待发布', '已发布']} />
            </Form.Item>
          </Col>
        </Row>
        {statusValue === '已发布' ? (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="状态为「已发布」时必须填写发布日期；保存后关联脚本的状态会自动更新为「已发布」。"
          />
        ) : null}
        <Form.Item
          name="title"
          label="发布标题"
          rules={[
            { required: true, whitespace: true, message: '请填写发布标题' },
            { max: 200, message: '标题最多 200 个字符' },
          ]}
        >
          <Input placeholder="例如：凌晨六点的图书馆" maxLength={200} showCount />
        </Form.Item>
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item
              name="publish_at"
              label="发布日期时间"
              dependencies={['status']}
              rules={[
                ({ getFieldValue }) => ({
                  validator: (_, value: Dayjs | null | undefined) => {
                    if (getFieldValue('status') === '已发布' && !value) {
                      return Promise.reject(new Error('状态为「已发布」时必须填写发布日期时间'));
                    }
                    return Promise.resolve();
                  },
                }),
              ]}
              extra="状态为待发布时可预先填写，也可留空"
            >
              <DatePicker showTime={{ format: 'HH:mm' }} format="YYYY-MM-DD HH:mm" style={{ width: '100%' }} placeholder="选择发布日期时间" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="video_url" label="视频链接">
              <Input placeholder="https://www.douyin.com/video/..." maxLength={10000} />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={10}>
            <Form.Item name="cover_text" label="封面文案">
              <Input placeholder="封面大字文案" maxLength={10000} />
            </Form.Item>
          </Col>
          <Col span={14}>
            <Form.Item
              name="hashtags"
              label="话题标签"
              rules={[
                {
                  validator: (_, value: string[] | undefined) => {
                    const list = value ?? [];
                    if (list.length > 30) return Promise.reject(new Error('话题最多 30 个'));
                    if (list.some((t) => t.trim().length > 50)) return Promise.reject(new Error('单个话题最多 50 个字符'));
                    return Promise.resolve();
                  },
                },
              ]}
            >
              <Select mode="tags" open={false} suffixIcon={null} tokenSeparators={[',', '，']} placeholder="输入后按回车添加" maxCount={30} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="caption" label="发布文案">
          <Input.TextArea rows={2} placeholder="发布时配的文案" maxLength={10000} showCount />
        </Form.Item>
        <div className="section-label">复盘内容（可稍后补充）</div>
        <Form.Item name="review_good" label="做得好">
          <Input.TextArea rows={2} placeholder="这条内容哪些地方做得好？" maxLength={10000} autoSize />
        </Form.Item>
        <Form.Item name="review_improve" label="待改进">
          <Input.TextArea rows={2} placeholder="哪些地方还可以更好？" maxLength={10000} autoSize />
        </Form.Item>
        <Form.Item name="review_reusable" label="可复用钩子 / 经验">
          <Input.TextArea rows={2} placeholder="下次可以复用的开头、结构或拍摄手法" maxLength={10000} autoSize />
        </Form.Item>
      </Form>
    </Modal>
  );
}
