import type { ThemeConfig } from 'antd';

export const themeConfig: ThemeConfig = {
  token: {
    colorPrimary: '#4f46e5',
    colorInfo: '#4f46e5',
    colorSuccess: '#16a34a',
    colorWarning: '#d97706',
    colorError: '#dc2626',
    colorTextBase: '#1f2430',
    colorBgLayout: '#f4f5fa',
    borderRadius: 8,
    fontFamily:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif",
  },
  components: {
    Layout: {
      siderBg: '#12162a',
      headerBg: '#ffffff',
      bodyBg: '#f4f5fa',
    },
    Menu: {
      darkItemBg: 'transparent',
      darkSubMenuItemBg: 'transparent',
      darkItemColor: 'rgba(255,255,255,0.68)',
      darkItemHoverColor: '#ffffff',
      darkItemHoverBg: 'rgba(255,255,255,0.06)',
      darkItemSelectedBg: 'rgba(99,102,241,0.32)',
      darkItemSelectedColor: '#ffffff',
      itemBorderRadius: 8,
      itemMarginInline: 10,
      itemHeight: 42,
      iconSize: 16,
      fontSize: 14,
    },
    Card: {
      paddingLG: 18,
      borderRadiusLG: 12,
    },
    Table: {
      headerBg: '#f7f8fc',
      headerColor: '#475069',
      cellPaddingBlock: 10,
      cellPaddingInline: 10,
    },
    Modal: {
      titleFontSize: 16,
    },
    Segmented: {
      itemSelectedBg: '#ffffff',
    },
  },
};
