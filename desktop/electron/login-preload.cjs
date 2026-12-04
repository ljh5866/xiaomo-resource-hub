// 登录窗口专用 preload：只暴露网盘登录相关的几个动作
const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, ...args) {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (!res) throw new Error('主进程无响应');
  if (!res.ok) throw new Error(res.error || '操作失败');
  return res.data;
}

contextBridge.exposeInMainWorld('netdiskLogin', {
  info: () => call('netdisk:info'),
  probe: () => call('netdisk:probe'),
  poll: () => call('netdisk:poll'),
  selfcheck: () => call('netdisk:selfcheck'),
  save: () => call('netdisk:save'),
  paste: (cookie) => call('netdisk:paste', cookie),
  reload: () => call('netdisk:reload'),
  clear: () => call('netdisk:clear'),
  close: () => call('netdisk:close'),
});
