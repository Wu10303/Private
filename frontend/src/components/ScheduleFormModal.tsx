import { useEffect, useState } from 'react';
import { App, Col, DatePicker, Form, Input, Modal, Row, Select, TimePicker } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { api } from '../api';
import { errorMessage } from '../utils/format';
import type { Schedule, ScheduleInput, ScheduleStatus, Script } from '../types';
import { SCHEDULE_STATUSES } from '../types';

interface FormValues {
  title: string;
  script_id?: string;
  shoot_date: Dayjs;
  start_time?: Dayjs | null;
  end_time?: Dayjs | null;
  location: string;
  status: ScheduleStatus;
  notes: string;
}

function parseTimeStr(v: string): Dayjs | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(v ?? '');
  if (!m) return null;
  return dayjs().hour(Number(m[1])).minute(Number(m[2])).second(0).millisecond(0);
}

interface Props {
  open: boolean;
  schedule?: Schedule | null;
  scripts: Script[];
  defaultDate?: string;
  defaultScriptId?: string | null;
  onCancel: () => void;
  onSaved: (schedule: Schedule) => void;
}

export default function ScheduleFormModal({
  open,
  schedule,
  scripts,
  defaultDate,
  defaultScriptId,
  onCancel,
  onSaved,
}: Props) {
  const [form] = Form.useForm<FormValues>();
  const { message } = App.useApp();
  const [submitting, setSubmitting] = useState(false);
  const editing = Boolean(schedule);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (schedule) {
      form.setFieldsValue({
        title: schedule.title,
        script_id: schedule.script_id ?? undefined,
        shoot_date: dayjs(schedule.shoot_date),
        start_time: parseTimeStr(schedule.start_time),
        end_time: parseTimeStr(schedule.end_time),
        location: schedule.location,
        status: schedule.status,
        notes: schedule.notes,
      });
    } else {
      form.setFieldsValue({
        title: '',
        script_id: defaultScriptId ?? undefined,
        shoot_date: dayjs(defaultDate || dayjs().format('YYYY-MM-DD')),
        start_time: null,
        end_time: null,
        location: '',
        status: '计划中',
        notes: '',
      });
    }
  }, [open, schedule, defaultDate, defaultScriptId, form]);

  const handleOk = async () => {
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      const input: ScheduleInput = {
        script_id: values.script_id || null,
        title: values.title.trim(),
        shoot_date: values.shoot_date.format('YYYY-MM-DD'),
        start_time: values.start_time ? values.start_time.format('HH:mm') : null,
        end_time: values.end_time ? values.end_time.format('HH:mm') : null,
        location: values.location ?? '',
        status: values.status,
        notes: values.notes ?? '',
      };
      const saved = schedule ? await api.updateSchedule(schedule.id, input) : await api.createSchedule(input);
      message.success(editing ? '排期已更新' : '排期已创建');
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
      title={editing ? '编辑拍摄排期' : '新建拍摄排期'}
      okText={editing ? '保存修改' : '创建排期'}
      cancelText="取消"
      confirmLoading={submitting}
      onOk={handleOk}
      onCancel={() => {
        if (!submitting) onCancel();
      }}
      width={620}
      maskClosable={false}
    >
      <Form form={form} layout="vertical" preserve>
        <Form.Item
          name="title"
          label="排期标题"
          rules={[
            { required: true, whitespace: true, message: '请填写排期标题' },
            { max: 200, message: '标题最多 200 个字符' },
          ]}
        >
          <Input placeholder="例如：图书馆外景拍摄" maxLength={200} showCount />
        </Form.Item>
        <Form.Item name="script_id" label="关联脚本（可选）" extra="关联脚本后可在排期中查看对应脚本标题，删除脚本不会删除排期">
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="不关联脚本"
            options={scripts.map((s) => ({
              value: s.id,
              label: `${s.title}（${s.topic_title || '未关联选题'}）`,
            }))}
          />
        </Form.Item>
        <Row gutter={16}>
          <Col span={8}>
            <Form.Item name="shoot_date" label="拍摄日期" rules={[{ required: true, message: '请选择拍摄日期' }]}>
              <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" allowClear={false} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="start_time" label="开始时间（可选）">
              <TimePicker style={{ width: '100%' }} format="HH:mm" minuteStep={5} placeholder="HH:mm" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item
              name="end_time"
              label="结束时间（可选）"
              dependencies={['start_time']}
              rules={[
                ({ getFieldValue }) => ({
                  validator: (_, value: Dayjs | null | undefined) => {
                    const start = getFieldValue('start_time') as Dayjs | null | undefined;
                    if (start && value && value.format('HH:mm') <= start.format('HH:mm')) {
                      return Promise.reject(new Error('结束时间必须晚于开始时间'));
                    }
                    return Promise.resolve();
                  },
                }),
              ]}
            >
              <TimePicker style={{ width: '100%' }} format="HH:mm" minuteStep={5} placeholder="HH:mm" />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={14}>
            <Form.Item name="location" label="拍摄地点">
              <Input placeholder="如：校图书馆三层" maxLength={10000} />
            </Form.Item>
          </Col>
          <Col span={10}>
            <Form.Item name="status" label="状态" rules={[{ required: true, message: '请选择状态' }]}>
              <Select options={SCHEDULE_STATUSES.map((v) => ({ value: v, label: v }))} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="notes" label="备注">
          <Input.TextArea rows={2} placeholder="机位、演员、道具等提醒" maxLength={10000} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
