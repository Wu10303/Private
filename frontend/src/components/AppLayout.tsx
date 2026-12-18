import { useMemo, useState } from 'react';
import { Button, Layout, Menu, Tooltip } from 'antd';
import {
  BarChartOutlined,
  BulbOutlined,
  CalendarOutlined,
  DashboardOutlined,
  FileTextOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  SendOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { Link, Outlet, useLocation } from 'react-router-dom';
import dayjs from 'dayjs';

const { Sider, Content } = Layout;

const NAV_ITEMS = [
  { key: '/', label: '总览', icon: <DashboardOutlined /> },
  { key: '/topics', label: '选题库', icon: <BulbOutlined /> },
  { key: '/scripts', label: '脚本库', icon: <FileTextOutlined /> },
  { key: '/planner', label: '拍摄排期', icon: <CalendarOutlined /> },
  { key: '/publishes', label: '发布复盘', icon: <SendOutlined /> },
  { key: '/analytics', label: '数据看板', icon: <BarChartOutlined /> },
  { key: '/settings', label: '设置与数据', icon: <SettingOutlined /> },
];

function resolveNav(pathname: string) {
  const matched = NAV_ITEMS.find((item) =>
    item.key === '/' ? pathname === '/' : pathname === item.key || pathname.startsWith(`${item.key}/`),
  );
  if (!matched) return { key: '/', title: '总览' };
  let title = matched.label;
  if (matched.key === '/scripts' && pathname !== '/scripts') title = '脚本详情';
  if (matched.key === '/publishes' && pathname !== '/publishes') title = '发布记录详情';
  return { key: matched.key, title };
}

export default function AppLayout() {
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const nav = useMemo(() => resolveNav(location.pathname), [location.pathname]);
  const today = useMemo(() => dayjs().format('YYYY年M月D日 dddd'), []);

  return (
    <Layout className="app-shell">
      <Sider
        className="app-sider"
        width={212}
        collapsedWidth={64}
        collapsed={collapsed}
        breakpoint="lg"
        onBreakpoint={(broken) => setCollapsed(broken)}
        trigger={null}
        theme="dark"
      >
        <div className="brand">
          <div className="brand-logo">抖</div>
          {!collapsed ? (
            <div className="brand-text">
              <div className="brand-title">抖音创作工作台</div>
              <div className="brand-sub">个人创作者 · 本地版</div>
            </div>
          ) : null}
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[nav.key]}
          className="app-menu"
          items={NAV_ITEMS.map((item) => ({
            key: item.key,
            icon: item.icon,
            label: <Link to={item.key}>{item.label}</Link>,
          }))}
        />
        {!collapsed ? (
          <div className="sider-footer">
            <div className="sider-footer-dot" />
            本地数据 · 无外网请求
          </div>
        ) : null}
      </Sider>
      <Layout className="app-main">
        <div className="app-topbar">
          <div className="topbar-left">
            <Tooltip title={collapsed ? '展开导航' : '收起导航'}>
              <Button
                type="text"
                className="collapse-btn"
                icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                onClick={() => setCollapsed((v) => !v)}
              />
            </Tooltip>
            <span className="topbar-crumb">
              工作台 <span className="crumb-sep">/</span> <strong>{nav.title}</strong>
            </span>
          </div>
          <div className="topbar-right">
            <span className="topbar-date">{today}</span>
          </div>
        </div>
        <Content className="app-content">
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}
