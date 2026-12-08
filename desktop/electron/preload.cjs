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
  reader: {
    open: (book) => call('reader:open', book),
    get: () => call('reader:get'),
    close: () => call('reader:close'),
    win: (action) => call('reader:win', action),
    resize: (p) => call('reader:resize', p),
    drag: () => call('reader:dragMove'),
    dragStart: () => call('reader:dragStart'),
    dragEnd: () => call('reader:dragEnd'),
    onReload: (cb) => {
      const h = () => cb();
      ipcRenderer.on('reader:reload', h);
      return () => ipcRenderer.removeListener('reader:reload', h);
    },
  },
  books: {
    progress: (id) => call('books:progress', id),
    setProgress: (id, index, ratio) => call('books:setProgress', { id, index, ratio }),
  },
  bs: {
    catalog: () => call('bs:catalog'),
    grow: (n) => call('bs:grow', n),
    home: (force) => call('bs:home', Boolean(force)),
    meta: (id, force) => call('bs:meta', id, Boolean(force)),
    chapter: (id, cid) => call('bs:chapter', { id, cid }),
    prefetch: (id, cids) => call('bs:prefetch', { id, cids }),
    search: (q) => call('bs:search', q),
    searchCode: (q, challenge, code) => call('bs:searchCode', { q, challenge, code }),
    captcha: (url) => call('bs:captcha', url),
    stats: () => call('bs:stats'),
  },
  cn: {
    catalog: () => call('cn:catalog'),
    meta: (id) => call('cn:meta', id),
    toc: (id, page) => call('cn:toc', { id, page }),
    chapter: (id, cid) => call('cn:chapter', { id, cid }),
    prefetch: (id, cids) => call('cn:prefetch', { id, cids }),
    stats: () => call('cn:stats'),
    cover: (id) => call('cn:cover', id),
  },
  mangaFav: {
    list: () => call('mangaFav:list'),
    toggle: (key, item) => call('mangaFav:toggle', { key, item }),
  },
  bookFav: {
    list: () => call('bookFav:list'),
    toggle: (key, book) => call('bookFav:toggle', { key, book }),
  },
  ch: {
    posts: (p) => call('ch:posts', p),
    create: (p) => call('ch:create', p),
    post: (id) => call('ch:post', { id }),
    like: (id) => call('ch:like', { id }),
    comments: (id) => call('ch:comments', { id }),
    comment: (id, content) => call('ch:comment', { id, content }),
    remove: (id) => call('ch:remove', { id }),
    group: () => call('ch:group'),
    messages: (p) => call('ch:messages', p),
    send: (content) => call('ch:send', { content }),
    pickImage: () => call('ch:pickImage'),
    sendImageData: (base64, mime) => call('ch:sendImageData', { base64, mime }),
    startStream: () => call('ch:stream:start'),
    stopStream: () => call('ch:stream:stop'),
    onEvent: (cb) => {
      const h = (_e, evt) => cb(evt);
      ipcRenderer.on('ch:event', h);
      return () => ipcRenderer.removeListener('ch:event', h);
    },
  },
  manga: {
    list: (p) => call('manga:list', p || {}),
    search: (q, page) => call('manga:search', { q, page }),
    detail: (id) => call('manga:detail', id),
    chapters: (id) => call('manga:chapters', id),
    pages: (id) => call('manga:pages', id),
    resolve: (q) => call('manga:resolve', q),
  },
  win: {
    openReader: (src, mid, ci) => call('win:openReader', { src, mid, ci }),
  },
  pill: {
    search: (q) => call('pill:search', q),
    detail: (id) => call('pill:detail', id),
    chapters: (id) => call('pill:chapters', id),
    pages: (id) => call('pill:pages', { id }),
  },
  c4: {
    list: (p) => call('c4:list', p || {}),
    search: (q, page) => call('c4:search', { q, page }),
    detail: (id, fb) => call('c4:detail', { id, fb }),
    probe: (u) => call('c4:probe', u),
    diag: (id) => call('c4:diag', { id }),
    chapters: (id, fb) => call('c4:chapters', { id, fb }),
    pages: (id, chapter) => call('c4:pages', { id, chapter }),
    proxy: (rule, relay) => call('c4:proxy', { rule, relay }),
    token: (t) => call('c4:token', t),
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
    tags: (category) => call('res:tags', category),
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
