import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Modal,
  Row,
  Skeleton,
  Space,
  Table,
  Tag,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  CloudDownloadOutlined,
  DownloadOutlined,
  ReloadOutlined,
  SaveOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import PageHeader from '../components/PageHeader';
import { ErrorBlock, LoadingBlock } from '../components/DataState';
import { api, type BackupPayload } from '../api';
import { ApiError } from '../api/http';
import { normalizeImportIssues } from '../api/normalize';
import {
  useBackups,
  useHealth,
  useInvalidateAll,
  usePublishes,
  useSchedules,
  useScripts,
  useTasks,
  useTopics,
} from '../api/hooks';
import { errorMessage, fmtBytes, fmtDateTime, fmtNumber } from '../utils/format';
import type { ImportCounts, ImportIssue } from '../types';

interface ImportPreview {
  file_name: string;
  payload: Record<string, unknown>;
  counts: ImportCounts;
  schema_version: number | string;
  exported_at: string;
}

const REQUIRED_TABLES = [
  'topics',
  'scripts',
  'schedules',
  'tasks',
  'publish_records',
  'metric_snapshots',
] as const;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function precheckImportFile(rawText: string): { preview?: ImportPreview; errors: string[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      errors: [`文件不是合法的 JSON：${err instanceof Error ? err.message : String(err)}`],
    };
  }
  if (!isPlainObject(parsed)) {
    return { errors: ['文件顶层必须是 JSON 对象（包含 schema_version 与 tables）'] };
  }
  const root = parsed;
  const errors: string[] = [];
  if (root.schema_version !== 1) {
    const received =
      root.schema_version === undefined ? '未提供' : JSON.stringify(root.schema_version);
    errors.push(`schema_version 不匹配：当前仅支持 1，收到 ${received}`);
  }
  const tablesRaw = root.tables;
  if (!isPlainObject(tablesRaw)) {
    errors.push('缺少 tables 对象');
    return { errors };
  }
  const tables = tablesRaw;
  const counts: ImportCounts = {
    topics: 0,
    scripts: 0,
    schedules: 0,
    tasks: 0,
    publish_records: 0,
    metric_snapshots: 0,
    app_meta: 0,
  };
  REQUIRED_TABLES.forEach((name) => {
    const val = tables[name];
    if (!Array.isArray(val)) {
      errors.push(`tables.${name} 必须是数组`);
      return;
    }
    counts[name] = val.length;
    const seen = new Set<string>();
    val.forEach((row, index) => {
      if (!isPlainObject(row)) {
        errors.push(`tables.${name}[${index}] 必须是对象`);
        return;
      }
      const id = row.id;
      if (typeof id !== 'string' || id.trim() === '') {
        errors.push(`tables.${name}[${index}] 缺少非空字符串 id`);
      } else if (seen.has(id)) {
        errors.push(`tables.${name} 存在重复 id：${id}`);
      } else {
        seen.add(id);
      }
    });
  });
  if (tables.app_meta !== undefined) {
    if (!Array.isArray(tables.app_meta)) {
      errors.push('tables.app_meta 若提供必须是数组');
    } else {
      counts.app_meta = tables.app_meta.length;
      tables.app_meta.forEach((row, index) => {
        if (!isPlainObject(row) || typeof row.key !== 'string') {
          errors.push(`tables.app_meta[${index}] 必须是 { key, value } 对象`);
        }
      });
    }
  }
  if (errors.length > 0) return { errors };
  return {
    errors: [],
    preview: {
      file_name: '',
      payload: root,
      counts,
      schema_version: typeof root.schema_version === 'number' ? root.schema_version : String(root.schema_version ?? ''),
      exported_at: typeof root.exported_at === 'string' ? root.exported_at : '',
    },
  };
}

function countEntries(counts: Partial<ImportCounts>): Array<[string, number]> {
  return [
    ['选题', counts.topics ?? 0],
    ['脚本', counts.scripts ?? 0],
    ['拍摄排期', counts.schedules ?? 0],
    ['待办', counts.tasks ?? 0],
    ['发布记录', counts.publish_records ?? 0],
    ['指标快照', counts.metric_snapshots ?? 0],
    ['app_meta', counts.app_meta ?? 0],
  ];
}

function CountChips({ counts }: { counts: Partial<ImportCounts> }) {
  return (
    <div className="import-counts">
      {countEntries(counts).map(([label, n]) => (
        <span key={label} className="import-count">
          <span>{label}</span>
          <b>{n}</b>
        </span>
      ))}
    </div>
  );
}

export default function SettingsPage() {
  const { message, modal } = App.useApp();
  const invalidate = useInvalidateAll();
  const healthQ = useHealth();
  const backupsQ = useBackups();
  const topicsQ = useTopics();
  const scriptsQ = useScripts();
  const schedulesQ = useSchedules();
  const tasksQ = useTasks();
  const publishesQ = usePublishes();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [backingUp, setBackingUp] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [rowDownloading, setRowDownloading] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importConfirmed, setImportConfirmed] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [importIssues, setImportIssues] = useState<ImportIssue[]>([]);

  const health = healthQ.data;
  const backups = backupsQ.data?.items ?? [];
  const retention = backupsQ.data?.retention ?? 14;

  const topics = topicsQ.data ?? [];
  const scripts = scriptsQ.data ?? [];
  const schedules = schedulesQ.data ?? [];
  const tasks = tasksQ.data ?? [];
  const publishes = publishesQ.data ?? [];
  const listsReady = Boolean(
    topicsQ.data && scriptsQ.data && schedulesQ.data && tasksQ.data && publishesQ.data,
  );
  const listsLoading =
    topicsQ.isLoading || scriptsQ.isLoading || schedulesQ.isLoading || tasksQ.isLoading || publishesQ.isLoading;
  const listsError =
    topicsQ.error ?? scriptsQ.error ?? schedulesQ.error ?? tasksQ.error ?? publishesQ.error;

  const snapshotCount = publishes.reduce((sum, p) => sum + (Number(p.snapshot_count) || 0), 0);
  const shotCount = scripts.reduce((sum, s) => sum + (s.shot_list?.length ?? 0), 0);
  const taskTodo = tasks.filter((t) => t.status === '待办').length;
  const taskDone = tasks.filter((t) => t.status === '已完成').length;
  const publishDone = publishes.filter((p) => p.status === '已发布').length;

  const handleCreateBackup = async () => {
    setBackingUp(true);
    try {
      const created = await api.createBackup();
      invalidate();
      const pruned = created.pruned_count ? `，已清理 ${created.pruned_count} 份旧备份` : '';
      message.success(`备份已创建：${created.file_name}${pruned}`);
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setBackingUp(false);
    }
  };

  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    try {
      const res = await api.downloadBackup();
      invalidate();
      message.success(`备份已创建并开始下载：${res.filename}`);
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleRowDownload = async (b: BackupPayload) => {
    setRowDownloading(b.file_name);
    try {
      await api.downloadBackupFile(b.file_name);
      message.success(`已开始下载 ${b.file_name}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'BACKUP_NOT_FOUND') {
        void backupsQ.refetch();
        message.error(`备份文件不存在或已被清理：${b.file_name}`);
      } else {
        message.error(errorMessage(err));
      }
    } finally {
      setRowDownloading(null);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const filename = await api.exportJson();
      message.success(`已导出数据文件：${filename}`);
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      modal.error({
        title: '文件过大',
        content: '导入文件超过 16 MB 限制，请拆分数据后再导入。',
      });
      return;
    }
    setImportError('');
    setImportIssues([]);
    setImportConfirmed(false);
    try {
      const text = await file.text();
      const res = precheckImportFile(text);
      if (res.errors.length > 0 || !res.preview) {
        modal.error({
          title: '导入文件预检未通过',
          width: 640,
          content: (
            <div>
              <p>请修正以下问题后再导入：</p>
              <ul className="import-error-list">
                {res.errors.slice(0, 8).map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
              {res.errors.length > 8 ? (
                <p className="muted">另有 {res.errors.length - 8} 项问题，请检查文件内容。</p>
              ) : null}
            </div>
          ),
        });
        return;
      }
      setImportPreview({ ...res.preview, file_name: file.name });
    } catch (err) {
      modal.error({ title: '读取文件失败', content: errorMessage(err) });
    }
  };

  const runImport = async () => {
    if (!importPreview) return;
    setImporting(true);
    setImportError('');
    setImportIssues([]);
    try {
      const result = await api.importJson(importPreview.payload);
      const backupPath = result.backup_file?.relative_path || '';
      setImportPreview(null);
      setImportConfirmed(false);
      invalidate();
      modal.success({
        title: '导入完成',
        width: 560,
        content: (
          <div>
            <p>已按导入文件全量替换当前数据。</p>
            <div className="import-result">
              <div className="section-label">导入数量</div>
              <CountChips counts={result.counts} />
            </div>
            {backupPath ? (
              <p style={{ marginTop: 12 }}>
                导入前已自动备份原数据库：
                <code className="path-code">{backupPath}</code>
              </p>
            ) : null}
          </div>
        ),
      });
    } catch (err) {
      setImportError(errorMessage(err));
      if (err instanceof ApiError && Array.isArray(err.details)) {
        setImportIssues(normalizeImportIssues(err.details));
      } else if (err instanceof ApiError && isPlainObject(err.details)) {
        const d = err.details;
        if ('expected' in d || 'received' in d) {
          setImportIssues([
            {
              table: '',
              index: null,
              id: '',
              field: 'schema_version',
              message: `期望 ${String(d.expected ?? '')}，收到 ${String(d.received ?? '')}`,
            },
          ]);
        }
      }
      message.error(errorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmImport = () => {
    if (!importPreview || !importConfirmed) return;
    modal.confirm({
      title: '再次确认全量导入',
      content: '此操作会清空并覆盖当前全部业务数据，确认继续导入吗？（导入前会自动备份当前数据库）',
      okText: '确认导入',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => runImport(),
    });
  };

  const closeImportModal = () => {
    if (importing) return;
    setImportPreview(null);
    setImportConfirmed(false);
    setImportError('');
    setImportIssues([]);
  };

  const backupColumns: ColumnsType<BackupPayload> = [
    {
      title: '备份文件',
      dataIndex: 'file_name',
      key: 'file_name',
      width: 210,
      render: (v: string) => <code className="path-code">{v}</code>,
    },
    {
      title: '大小',
      dataIndex: 'size_bytes',
      key: 'size_bytes',
      width: 96,
      align: 'right',
      render: (v: number) => fmtBytes(v),
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 150,
      render: (v: string) => fmtDateTime(v),
    },
    {
      title: '保存路径',
      dataIndex: 'relative_path',
      key: 'relative_path',
      render: (v: string) => <span className="backup-path">{v}</span>,
    },
    {
      title: '操作',
      key: 'actions',
      width: 84,
      align: 'center',
      render: (_, b) => (
        <Button
          type="link"
          size="small"
          icon={<DownloadOutlined />}
          loading={rowDownloading === b.file_name}
          onClick={() => handleRowDownload(b)}
        >
          下载
        </Button>
      ),
    },
  ];

  const issueColumns: ColumnsType<ImportIssue> = [
    {
      title: '数据表',
      dataIndex: 'table',
      key: 'table',
      width: 120,
      render: (v?: string) => (v ? <code className="path-code">{v}</code> : <span className="muted">—</span>),
    },
    {
      title: '行号',
      dataIndex: 'index',
      key: 'index',
      width: 76,
      render: (v: number | null) =>
        v === null || v === undefined ? <span className="muted">—</span> : `第 ${v + 1} 条`,
    },
    {
      title: 'ID',
      dataIndex: 'id',
      key: 'id',
      width: 110,
      render: (v?: string) => (v ? <code className="path-code">{v}</code> : <span className="muted">—</span>),
    },
    {
      title: '字段',
      dataIndex: 'field',
      key: 'field',
      width: 110,
      render: (v: string) =>
        v ? <code className="path-code">{v}</code> : <span className="muted">—</span>,
    },
    {
      title: '错误信息',
      dataIndex: 'message',
      key: 'message',
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title="设置与数据"
        subtitle="查看本地服务与数据库状态，管理 SQLite 备份、全量导出与导入"
        extra={
          <Button
            icon={<ReloadOutlined />}
            loading={healthQ.isFetching || backupsQ.isFetching}
            onClick={() => {
              void healthQ.refetch();
              void backupsQ.refetch();
            }}
          >
            刷新状态
          </Button>
        }
      />

      {healthQ.isLoading && !health ? (
        <LoadingBlock rows={8} />
      ) : healthQ.isError && !health ? (
        <ErrorBlock error={healthQ.error} onRetry={() => healthQ.refetch()} />
      ) : health ? (
        <Card
          className="table-card"
          title="系统状态"
          style={{ marginBottom: 16 }}
          extra={
            <Tag color={health.status === 'ok' ? 'green' : 'red'}>
              {health.status === 'ok' ? '服务正常' : health.status || '状态未知'}
            </Tag>
          }
        >
          <Descriptions column={{ xs: 1, sm: 2, xl: 3 }} size="small" labelStyle={{ color: '#6b7280' }}>
            <Descriptions.Item label="应用 / 版本">
              {health.app || '—'} · v{health.version || '—'}
            </Descriptions.Item>
            <Descriptions.Item label="契约版本">
              schema_version {health.schema_version || '—'}
            </Descriptions.Item>
            <Descriptions.Item label="服务器时间">{fmtDateTime(health.server_time)}</Descriptions.Item>
            <Descriptions.Item label="数据库状态">
              <Tag color={health.db_ready ? 'green' : 'red'}>
                {health.db_ready ? '就绪' : '不可用'}
              </Tag>
              <code className="path-code">{health.db_relative_path || '—'}</code>
            </Descriptions.Item>
            <Descriptions.Item label="日志模式 / 外键">
              {health.db_journal_mode || '—'} · 外键 {health.db_foreign_keys ? '开启' : '关闭'}
            </Descriptions.Item>
            <Descriptions.Item label="前端产物">
              <Tag color={health.frontend_available ? 'green' : 'orange'}>
                {health.frontend_available ? '已检测到' : '未检测到'}
              </Tag>
              <code className="path-code">{health.frontend_dist_relative_path || '—'}</code>
            </Descriptions.Item>
          </Descriptions>
          {!health.frontend_available ? (
            <Alert
              style={{ marginTop: 12 }}
              type="info"
              showIcon
              message="后端尚未检测到 frontend/dist/index.html；请先在前端目录执行 npm run build 并重启后端服务（开发模式下可忽略）。"
            />
          ) : null}
        </Card>
      ) : null}

      <Card
        className="table-card"
        title="本地数据概览"
        style={{ marginBottom: 16 }}
        extra={
          listsLoading ? (
            <span className="muted" style={{ fontSize: 12 }}>
              正在统计…
            </span>
          ) : listsError ? (
            <Button
              size="small"
              type="link"
              onClick={() => {
                void topicsQ.refetch();
                void scriptsQ.refetch();
                void schedulesQ.refetch();
                void tasksQ.refetch();
                void publishesQ.refetch();
              }}
            >
              重新加载统计
            </Button>
          ) : null
        }
      >
        {listsError && !listsReady ? (
          <Alert type="error" showIcon message="统计数据加载失败" description={errorMessage(listsError)} />
        ) : (
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">选题</div>
              <div className="kpi-value">{listsReady ? fmtNumber(topics.length) : '—'}</div>
              <div className="kpi-sub">全部选题记录</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">脚本</div>
              <div className="kpi-value">{listsReady ? fmtNumber(scripts.length) : '—'}</div>
              <div className="kpi-sub">分镜 {listsReady ? fmtNumber(shotCount) : '—'} 个</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">拍摄排期</div>
              <div className="kpi-value">{listsReady ? fmtNumber(schedules.length) : '—'}</div>
              <div className="kpi-sub">含已拍摄与已取消</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">待办</div>
              <div className="kpi-value">{listsReady ? fmtNumber(tasks.length) : '—'}</div>
              <div className="kpi-sub">
                待办 {listsReady ? taskTodo : '—'} · 已完成 {listsReady ? taskDone : '—'}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">发布记录</div>
              <div className="kpi-value">{listsReady ? fmtNumber(publishes.length) : '—'}</div>
              <div className="kpi-sub">已发布 {listsReady ? publishDone : '—'} 条</div>
            </div>
            <div className="kpi-card accent">
              <div className="kpi-label">指标快照</div>
              <div className="kpi-value">{listsReady ? fmtNumber(snapshotCount) : '—'}</div>
              <div className="kpi-sub">归属各发布记录的节点快照</div>
            </div>
          </div>
        )}
        <div className="hint-text" style={{ marginTop: 12 }}>
          数据存储在后端本地 SQLite（data/workbench.db），不依赖任何外部网络服务。
        </div>
      </Card>

      <Card
        className="table-card"
        title={
          <span>
            SQLite 备份
            <span className="muted" style={{ fontWeight: 400, fontSize: 13, marginLeft: 8 }}>
              保留最近 {retention} 份，新备份会自动清理更旧文件
            </span>
          </span>
        }
        style={{ marginBottom: 16 }}
        extra={
          <Space wrap>
            <Button icon={<SaveOutlined />} loading={backingUp} onClick={handleCreateBackup}>
              立即备份
            </Button>
            <Button
              type="primary"
              icon={<CloudDownloadOutlined />}
              loading={downloadingBackup}
              onClick={handleDownloadBackup}
            >
              下载 SQLite 备份
            </Button>
          </Space>
        }
      >
        {backupsQ.isLoading ? (
          <Skeleton active title={false} paragraph={{ rows: 3 }} />
        ) : backupsQ.isError ? (
          <Alert
            type="error"
            showIcon
            message="备份列表加载失败"
            description={errorMessage(backupsQ.error)}
            action={
              <Button size="small" onClick={() => backupsQ.refetch()}>
                重试
              </Button>
            }
          />
        ) : backups.length === 0 ? (
          <Alert
            type="info"
            showIcon
            message="还没有备份文件"
            description="点击「立即备份」或「下载 SQLite 备份」可立即创建一份当前数据库的完整备份。"
          />
        ) : (
          <Table<BackupPayload>
            rowKey="file_name"
            size="small"
            columns={backupColumns}
            dataSource={backups}
            pagination={false}
            scroll={{ x: 720 }}
          />
        )}
        <div className="hint-text" style={{ marginTop: 12 }}>
          备份通过 SQLite VACUUM INTO 生成于后端 data/backups/ 目录；点击「下载 SQLite 备份」会先创建一份新备份，再通过 GET /api/backup/:file_name/download 下载 .db 文件；列表中的「下载」可直接下载已有备份（文件不存在时返回 BACKUP_NOT_FOUND）。
        </div>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card className="table-card" title="导出 JSON 数据">
            <p className="muted" style={{ marginTop: 0 }}>
              导出包含 schema_version 与全部业务表（选题、脚本、排期、待办、发布记录、指标快照、app_meta）的完整 JSON 文件，同时在后端 data/exports/ 目录生成副本。
            </p>
            <Button icon={<DownloadOutlined />} loading={exporting} onClick={handleExport}>
              导出 JSON
            </Button>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card className="table-card" title="导入 JSON 数据（全量替换）">
            <p className="muted" style={{ marginTop: 0 }}>
              选择由「导出 JSON」生成的文件进行全量导入。导入前会先自动备份当前数据库，随后校验文件内容；校验失败不会修改任何数据。
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            <Button danger icon={<UploadOutlined />} onClick={() => fileInputRef.current?.click()}>
              选择 JSON 文件并导入
            </Button>
          </Card>
        </Col>
      </Row>

      <Modal
        open={Boolean(importPreview)}
        title="确认导入 JSON 数据"
        width={720}
        onCancel={closeImportModal}
        maskClosable={!importing}
        footer={[
          <Button key="cancel" disabled={importing} onClick={closeImportModal}>
            取消
          </Button>,
          <Button
            key="submit"
            danger
            type="primary"
            disabled={!importConfirmed || importing}
            loading={importing}
            onClick={handleConfirmImport}
          >
            确认导入
          </Button>,
        ]}
      >
        {importPreview ? (
          <div>
            <Alert
              type="warning"
              showIcon
              message="导入为全量替换操作"
              description="将清空当前全部业务数据并写入导入文件中的内容（ID 原样保留）；导入前系统会自动创建一份当前数据库的备份，若校验或写入失败将保持原数据不变。"
            />
            <Descriptions
              column={1}
              size="small"
              style={{ marginTop: 14 }}
              labelStyle={{ width: 96, color: '#6b7280' }}
            >
              <Descriptions.Item label="文件名">
                <code className="path-code">{importPreview.file_name}</code>
              </Descriptions.Item>
              <Descriptions.Item label="schema 版本">{String(importPreview.schema_version)}</Descriptions.Item>
              <Descriptions.Item label="导出时间">
                {importPreview.exported_at ? fmtDateTime(importPreview.exported_at) : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="数据数量">
                <CountChips counts={importPreview.counts} />
              </Descriptions.Item>
            </Descriptions>

            {importError ? (
              <Alert
                type="error"
                showIcon
                style={{ marginTop: 12 }}
                message="导入失败，未修改当前数据"
                description={
                  <div>
                    <div>{importError}</div>
                    {importIssues.length > 0 ? (
                      <Table<ImportIssue>
                        style={{ marginTop: 10 }}
                        rowKey={(_, i) => String(i)}
                        size="small"
                        columns={issueColumns}
                        dataSource={importIssues}
                        pagination={importIssues.length > 8 ? { pageSize: 8, size: 'small' } : false}
                        scroll={{ x: 560 }}
                      />
                    ) : null}
                  </div>
                }
              />
            ) : null}

            <div style={{ marginTop: 14 }}>
              <Checkbox
                checked={importConfirmed}
                disabled={importing}
                onChange={(e) => setImportConfirmed(e.target.checked)}
              >
                我已知晓导入会全量覆盖当前全部数据（导入前会自动备份），确认继续导入
              </Checkbox>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
