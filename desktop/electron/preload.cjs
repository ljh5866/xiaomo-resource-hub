const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

async function call(channel, ...args) {
  const res = await invoke(channel, ...args);
  if (!res) throw new Error('主进程无响应');
  if (!res.ok) throw new Error(res.error || '操作失败');
  return res.data;
}

const api = {
  bootstrap: () => call('app:bootstrap'),
  auth: {
    sendCode: (email, purpose) => call('auth:sendCode', { email, purpose }),
    login: (p) => call('auth:login', p),
    loginCode: (p) => call('auth:loginCode', p),
    register: (p) => call('auth:register', p),
    me: () => call('auth:me'),
    meAvatar: (dataUrl) => call('me:avatar', dataUrl),
    logout: () => call('auth:logout'),
    changePassword: (p) => call('auth:changePassword', p),
  },
  fav: {
    list: () => call('fav:list'),
    toggle: (id) => call('fav:toggle', id),
  },
  onAuthExpired: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('auth:expired', h);
    return () => ipcRenderer.removeListener('auth:expired', h);
  },
  books: {
    shelf: () => call('books:shelf'),
    search: (q) => call('books:search', q),
    add: (payload) => call('books:add', payload),
    remove: (aid) => call('books:remove', aid),
    book: (aid) => call('books:book', aid),
    chapter: (aid, idx) => call('books:chapter', { aid, idx }),
    configGet: () => call('books:config-get'),
    configSet: (patch) => call('books:config-set', patch),
  },
  reader: {
    open: (book) => call('reader:open', book),
    get: () => call('reader:get'),
    close: () => call('reader:close'),
    win: (action) => call('reader:win', action),
    resize: (p) => call('reader:resize', p),
    onReload: (cb) => {
      const h = () => cb();
      ipcRenderer.on('reader:reload', h);
      return () => ipcRenderer.removeListener('reader:reload', h);
    },
  },
  ann: {
    list: () => call('ann:list'),
    seen: (ids) => call('ann:seen', ids),
    seenIds: () => call('ann:seenIds'),
  },
  update: {
    check: () => call('update:check'),
    install: (file) => call('update:install', file),
    version: () => call('update:version'),
    onProgress: (cb) => {
      const h = (_e, p) => cb(p);
      ipcRenderer.on('update:progress', h);
      return () => ipcRenderer.removeListener('update:progress', h);
    },
  },
  res: {
    list: (p) => call('res:list', p || {}),
    detail: (slug) => call('res:detail', slug),
  },
  settings: {
    save: (patch) => call('settings:save', patch),
  },
  pan: {
    openLogin: (provider) => call('pan:openLogin', provider),
    check: (provider) => call('pan:check', provider),
    cookie: (provider) => call('pan:cookie', provider),
    logout: (provider) => call('pan:logout', provider),
  },
  parse: {
    share: (p) => call('parse:share', p),
    list: (p) => call('parse:list', p),
  },
  dl: {
    start: (p) => call('dl:start', p),
    addDirect: (p) => call('dl:addDirect', p),
    list: () => call('dl:list'),
    diag: (id) => call('dl:diag', id),
    pause: (id) => call('dl:pause', id),
    resume: (id) => call('dl:resume', id),
    cancel: (id) => call('dl:cancel', id),
    remove: (id, withFile = false) => call('dl:remove', { id, withFile }),
    reveal: (id) => call('dl:reveal', id),
  },
  openExternal: (url) => call('app:openExternal', url),
  chooseDir: () => call('app:chooseDir'),
  onTask(cb) {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('evt:task', handler);
    return () => ipcRenderer.removeListener('evt:task', handler);
  },
  onPanAccount(cb) {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('evt:pan-account', handler);
    return () => ipcRenderer.removeListener('evt:pan-account', handler);
  },
};

contextBridge.exposeInMainWorld('beatrice', api);
