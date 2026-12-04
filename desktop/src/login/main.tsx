import React from 'react';
import { createRoot } from 'react-dom/client';
import LoginShell from './LoginShell';
import './login.css';

// 登录窗是独立入口：主题跟随系统（主进程用 nativeTheme 把设置里的
// 深色/浅色/跟随系统同步成 prefers-color-scheme，这里只负责落到 data-theme）
const mq = window.matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => {
  const dark = mq.matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
};
applyTheme();
mq.addEventListener('change', applyTheme);

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LoginShell />
  </React.StrictMode>,
);
