import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App, Button, Card, Modal, Space, Steps, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ArrowLeftOutlined, CheckCircleOutlined, CloudUploadOutlined, FileTextOutlined, ImportOutlined } from '@ant-design/icons';
import { api } from '../api';
import { ApiError } from '../api/http';
import { normalizeImportIssues } from '../api/normalize';
import { errorMessage } from '../utils/format';
import {
  SCRIPT_IMPORT_EXAMPLE,
  parseScriptImportText,
  validateScriptImport,
  type ScriptImportPreviewRow,
  type ScriptImportValidation,
} from '../utils/scriptImport';
import type { ImportIssue, ScriptImportResult } from '../types';

interface Props {
  open: boolean;
  onCancel: () => void;
  onImported: (result: ScriptImportResult) => void;
}

interface IssueRow {
  key: string;
  index: number | null;
  path: string;
  message: string;
}

function toIssueRows(issues: ImportIssue[]): IssueRow[] {
  return issues.map((it, i) => ({
    key: `${i}-${it.table ?? ''}-${it.id ?? ''}-${it.index ?? ''}-${it.field}`,
    index: it.index,
    path: [it.table ? `[${it.table}]` : '', it.field].filter(Boolean).join(' '),
    message: it.message,
  }));
}

export default function ScriptImportWizard({ open, onCancel, onImported }: Props) {
  const { message } = App.useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<0 | 1>(0);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState('');
  const [validation, setValidation] = useState<ScriptImportValidation | null>(null);
  const [serverError, setServerError] = useState('');
  const [serverIssues, setServerIssues] = useState<ImportIssue[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(0);
      setText('');
      setFileName('');
      setParseError('');
      setValidation(null);
      setServerError('');
      setServerIssues([]);
      setSubmitting(false);
    }
  }, [open]);

  const runValidate = (raw: string, name?: string) => {
    setServerError('');
    setServerIssues([]);
    setParseError('');
    const parsed = parseScriptImportText(raw);
    if (parsed.error) {
      setParseError(parsed.error);
      setValidation(null);
      return;
    }
    const result = validateScriptImport(parsed.value);
    setValidation(result);
    if (name) setFileName(name);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      setParseError('文件超过 16 MB 限制，请拆分后再导入');
      return;
    }
    try {
      const content = await file.text();
      setFileName(file.name);
      setText(content);
      runValidate(content, file.name);
    } catch (err) {
      setParseError(`读取文件失败：${errorMessage(err)}`);
    }
  };

  const localIssues = validation?.issues ?? [];
  const allIssues = [...localIssues, ...serverIssues];
  const issueRows = useMemo(() => toIssueRows(allIssues), [allIssues]);
  const canImport = Boolean(validation) && localIssues.length === 0 && !submitting;

  const handleSubmit = async () => {
    if (!validation || localIssues.length > 0) return;
    setSubmitting(true);
    setServerError('');
    setServerIssues([]);
    try {
      const result = await api.importScripts(validation.normalizedPayload);
      onImported(result);
    } catch (err) {
      setServerError(errorMessage(err));
      if (err instanceof ApiError && Array.isArray(err.details)) {
        setServerIssues(normalizeImportIssues(err.details));
      } else if (err instanceof ApiError && err.details && typeof err.details === 'object') {
        const d = err.details as Record<string, unknown>;
        if (typeof d.message === 'string') {
          setServerIssues([{ index: null, field: String(d.path ?? ''), message: d.message }]);
        }
      }
      message.error(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const previewColumns: ColumnsType<ScriptImportPreviewRow> = [
    { title: '#', dataIndex: 'index', width: 50, render: (v: number) => v + 1 },
    {
      title: '脚本标题',
      dataIndex: 'title',
      render: (v: string, r) => (
        <div className="cell-main">
          <div className="cell-title">{v}</div>
          {r.status !== '草稿' ? <div className="cell-sub">状态：{r.status}</div> : null}
        </div>
      ),
    },
    {
      title: '所属选题',
      dataIndex: 'topic_title',
      width: 190,
      render: (v: string, r) => (
        <div className="cell-main">
          <div className="cell-title">{v}</div>
          <div className="cell-sub">
            <span className="type-chip">{r.topic_content_type}</span>
          </div>
        </div>
      ),
    },
    {
      title: '分镜',
      dataIndex: 'shot_count',
      width: 80,
      align: 'center',
      render: (v: number, r) => (
        <span>
          {v} 个{r.shot_count > 0 ? <span className="muted"> · {Math.round(r.shot_duration * 10) / 10}s</span> : null}
        </span>
      ),
    },
    {
      title: '建议时长',
      dataIndex: 'duration_sec',
      width: 90,
      align: 'right',
      render: (v: number) => `${v} 秒`,
    },
    {
      title: '话题',
      dataIndex: 'hashtags',
      width: 160,
      render: (tags: string[]) =>
        tags.length ? (
          <span className="tag-list">
            {tags.slice(0, 2).map((t) => (
              <Tag key={t} className="soft-tag">
                {t.startsWith('#') ? t : `#${t}`}
              </Tag>
            ))}
            {tags.length > 2 ? <Tag className="soft-tag">+{tags.length - 2}</Tag> : null}
          </span>
        ) : (
          <span className="muted">—</span>
        ),
    },
  ];

  const issueColumns: ColumnsType<IssueRow> = [
    {
      title: '条目',
      dataIndex: 'index',
      width: 76,
      render: (v: number | null) => (v === null || v === undefined ? <span className="muted">顶层</span> : `第 ${v + 1} 条`),
    },
    {
      title: '字段路径',
      dataIndex: 'path',
      width: 240,
      render: (v: string) => (v ? <code className="path-code">{v}</code> : <span className="muted">—</span>),
    },
    { title: '问题', dataIndex: 'message' },
  ];

  const footer = (
    <div className="modal-footer-row">
      {step === 0 ? (
        <Space>
          <Button onClick={onCancel}>取消</Button>
          <Button
            type="primary"
            icon={<FileTextOutlined />}
            disabled={!text.trim()}
            onClick={() => runValidate(text, fileName || undefined)}
          >
            校验并预览
          </Button>
        </Space>
      ) : (
        <Space>
          <Button icon={<ArrowLeftOutlined />} onClick={() => setStep(0)} disabled={submitting}>
            返回修改
          </Button>
          <Button
            type="primary"
            icon={<CloudUploadOutlined />}
            disabled={!canImport}
            loading={submitting}
            onClick={handleSubmit}
          >
            {`开始导入${validation ? `（${validation.summary.total} 条）` : ''}`}
          </Button>
        </Space>
      )}
    </div>
  );

  return (
    <Modal
      open={open}
      title="批量导入脚本"
      width={920}
      footer={footer}
      onCancel={() => {
        if (!submitting) onCancel();
      }}
      maskClosable={false}
      destroyOnClose
    >
      <Steps
        size="small"
        current={step}
        style={{ marginBottom: 16 }}
        items={[{ title: '准备 JSON 并本地校验' }, { title: '确认预览并导入' }]}
      />

      {step === 0 ? (
        <>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="JSON 结构：{ schema_version: 1, scripts: [...] }，每个脚本需包含 topic_title 与 title"
            description="按 topic_title 精确匹配已有选题（不修改已有选题），未匹配时自动新建选题（状态为「已立项」）；同批次相同选题会复用同一条。"
          />
          <div className="toolbar" style={{ marginBottom: 8 }}>
            <Space wrap>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <Button icon={<ImportOutlined />} onClick={() => fileRef.current?.click()}>
                选择 JSON 文件
              </Button>
              <Button
                onClick={() => {
                  const sample = JSON.stringify(SCRIPT_IMPORT_EXAMPLE, null, 2);
                  setText(sample);
                  setFileName('示例数据');
                  runValidate(sample, '示例数据');
                }}
              >
                载入示例
              </Button>
              {fileName ? (
                <span className="muted">
                  当前文件：{fileName}
                </span>
              ) : null}
            </Space>
            <Button
              onClick={() => {
                void navigator.clipboard?.writeText(JSON.stringify(SCRIPT_IMPORT_EXAMPLE, null, 2)).then(
                  () => message.success('示例 JSON 已复制'),
                  () => message.info('无法访问剪贴板，请使用「载入示例」'),
                );
              }}
            >
              复制示例 JSON
            </Button>
          </div>
          <textarea
            className="json-editor"
            rows={14}
            spellCheck={false}
            placeholder={`在此粘贴 JSON，例如：\n${JSON.stringify(SCRIPT_IMPORT_EXAMPLE, null, 2)}`}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setValidation(null);
              setParseError('');
            }}
          />
          {parseError ? <Alert type="error" showIcon style={{ marginTop: 10 }} message={parseError} /> : null}
          {validation ? (
            <div style={{ marginTop: 12 }}>
              {validation.summary.errorCount > 0 ? (
                <>
                  <Alert
                    type="error"
                    showIcon
                    message={`本地校验发现 ${validation.summary.errorCount} 处问题，请修正后再导入`}
                    style={{ marginBottom: 8 }}
                  />
                  <Table<IssueRow>
                    rowKey="key"
                    size="small"
                    columns={issueColumns}
                    dataSource={issueRows}
                    pagination={{ pageSize: 5, hideOnSinglePage: true }}
                    scroll={{ y: 220 }}
                  />
                </>
              ) : (
                <Alert
                  type="success"
                  showIcon
                  icon={<CheckCircleOutlined />}
                  message={`校验通过：共 ${validation.summary.total} 条脚本、${validation.summary.storyboards} 个分镜、涉及 ${validation.summary.topicCount} 个选题`}
                  action={
                    <Button type="primary" size="small" onClick={() => setStep(1)}>
                      下一步：预览
                    </Button>
                  }
                />
              )}
            </div>
          ) : null}
        </>
      ) : (
        <>
          {validation ? (
            <Card size="small" style={{ marginBottom: 12, background: '#f8f9ff' }} bordered={false}>
              <Space size={24} wrap>
                <span>
                  脚本 <strong>{validation.summary.total}</strong> 条
                </span>
                <span>
                  分镜 <strong>{validation.summary.storyboards}</strong> 个
                </span>
                <span>
                  涉及选题 <strong>{validation.summary.topicCount}</strong> 个
                </span>
                <span className="muted">
                  <Tag color="blue">预校验</Tag>Schema v1 · 导入失败不会写入任何数据
                </span>
              </Space>
            </Card>
          ) : null}

          {serverError ? (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: 10 }}
              message="导入失败"
              description={serverError}
            />
          ) : null}
          {issueRows.length > 0 ? (
            <div style={{ marginBottom: 12 }}>
              <div className="section-label">问题明细（共 {issueRows.length} 处）</div>
              <Table<IssueRow>
                rowKey="key"
                size="small"
                columns={issueColumns}
                dataSource={issueRows}
                pagination={{ pageSize: 5, hideOnSinglePage: true }}
                scroll={{ y: 200 }}
              />
            </div>
          ) : null}

          {validation ? (
            <Table<ScriptImportPreviewRow>
              rowKey="index"
              size="small"
              columns={previewColumns}
              dataSource={validation.preview}
              pagination={{ pageSize: 5, hideOnSinglePage: true }}
              scroll={{ x: 760, y: 260 }}
            />
          ) : null}
        </>
      )}
    </Modal>
  );
}
