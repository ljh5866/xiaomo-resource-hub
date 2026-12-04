export type Provider = {
  key: string;
  name: string;
  short: string;
  ready: boolean;
  host?: string;
};

/** 站点账号（与 ttals.com 的 users 表同一条记录） */
export type User = {
  id: number;
  email: string;
  name: string;
  role: string;
  avatarUrl: string | null;
  createdAt: number;
};

export type Settings = {
  threads: number;
  saveDir: string;
  maxTasks: number;
  speedLimitKBps: number;
  retry: number;
  skipTransfer: boolean;
  preventSleep: boolean;
  notify: boolean;
  theme: 'dark' | 'light' | 'system';
  autoUpdate: boolean;
  siteBase: string;
};

export type PanAccount = {
  provider: string;
  nickname: string;
  cookieHint: string;
  cookie?: string;
  updatedAt: number;
};

export type Entry = {
  fid: string;
  name: string;
  size: number;
  isDir: boolean;
  token: string;
  updatedAt: number;
};

export type Share = {
  pwdId: string;
  stoken: string;
  files: Entry[];
  total: number;
  title: string | null;
};

export type BookPayload = {
  id: string;
  title: string;
  author: string;
  coverTint: string;
  /** 网络封面（书源）；为空时用 coverTint 渐变色块 */
  cover?: string;
  tags: string[];
  meta: string[];
  intro: string;
  updated: string;
  chapters: { title: string; text: string }[];
  /** 有书源时：详情 / 目录 / 正文都按 sourceId + aid 现取 */
  sourceId?: 'wenku8';
  aid?: string;
};

export type Announcement = {
  id: number;
  title: string;
  body: string;
  level: 'info' | 'warn' | 'important' | string;
  pinned: boolean;
  updatedAt: number;
};

export type UpdateInfo = {
  current: string;
  latest: string;
  min: string;
  disabled: string[];
  notes: string[];
  sizeLabel: string;
  urls: { server?: string; github?: string };
  /** 强制更新：低于最低支持版本，或当前版本被停用 */
  force: boolean;
  /** 有更新可装 */
  available: boolean;
  reason: string;
};

export type TaskView = {
  id: string;
  name: string;
  size: number;
  received: number;
  speed: number;
  status: 'queued' | 'downloading' | 'paused' | 'done' | 'error' | 'canceled';
  conns?: number;
  baseConns?: number;
  throttled?: boolean;
  url?: string;
  source?: unknown;
  dir: string;
  path: string;
  error: string;
  createdAt: number;
};

export type ResourceCard = {
  code: string;
  slug: string;
  title: string;
  subtitle: string | null;
  categoryName?: string;
  platforms?: string[];
  sizeLabel?: string | null;
  provider?: string | null;
  status?: string;
  coverUrl: string | null;
  updatedAt?: number | null;
};

export type TagItem = { slug: string; name: string; count: number };

export type ResourceLink = {
  provider: string;
  url: string;
  extractCode: string | null;
  label: string | null;
  status: string;
};

export type ResourceDetail = {
  resource: {
    id: number;
    code: string;
    slug: string;
    title: string;
    subtitle: string | null;
    summary: string | null;
    kind: string;
    platforms: string;
    version: string | null;
    sizeLabel: string | null;
    language: string | null;
    licenseLabel: string | null;
    sourceUrl: string | null;
    coverUrl: string | null;
  };
  category: { slug: string; name: string };
  links: ResourceLink[];
  tags: { slug: string; name: string; kind: string }[];
};

export type FavoriteItem = {
  id: number;
  code: string;
  slug: string;
  title: string;
  summary: string | null;
  cover_url: string | null;
  category: string | null;
  created_at: number;
};

export type Bootstrap = {
  user: User | null;
  settings: Settings;
  accounts: Record<string, PanAccount>;
  providers: Provider[];
  tasks: TaskView[];
  appVersion: string;
  userData: string;
  siteBase: string;
};

type AuthPayload = { token?: string; user?: User; message?: string };

declare global {
  interface Window {
    beatrice: {
      bootstrap(): Promise<Bootstrap>;
      onAuthExpired(cb: (p: { message?: string }) => void): () => void;
      auth: {
        sendCode(email: string, purpose: 'register' | 'login'): Promise<{ ok: boolean; message: string }>;
        login(p: { email: string; password: string }): Promise<AuthPayload>;
        loginCode(p: { email: string; code: string }): Promise<AuthPayload>;
        register(p: { email: string; password: string; code: string; name?: string }): Promise<AuthPayload>;
        me(): Promise<User | null>;
        meAvatar(dataUrl: string): Promise<{ ok: boolean; avatarUrl: string } | null>;
        logout(): Promise<boolean>;
        changePassword(p: { oldPassword: string; newPassword: string }): Promise<{ ok: boolean; message: string }>;
      };
      fav: {
        list(): Promise<{ ok: boolean; total: number; items: FavoriteItem[] }>;
        toggle(id: number): Promise<{ ok: boolean; favorited: boolean; count: number }>;
      };
      books: {
        shelf(): Promise<{ aid: string; title: string; author: string; chapters: number; bytes: number; addedAt: number }[]>;
        search(q: string): Promise<{ aid: string; title: string; author: string; chapters: number; bytes: number }[]>;
        add(p: { aid: string; title?: string; author?: string }): Promise<{ aid: string; title: string; chapters: number; bytes: number }>;
        remove(aid: string): Promise<boolean>;
        book(aid: string): Promise<{ aid: string; title: string; author: string; chapters: { idx: number; title: string }[]; bytes: number }>;
        chapter(aid: string, idx: number): Promise<{ idx: number; text: string }>;
        configGet(): Promise<{ relay: string }>;
        configSet(patch: { relay?: string }): Promise<{ relay: string }>;
      };
      reader: {
        open(book: BookPayload): Promise<boolean>;
        get(): Promise<BookPayload | null>;
        close(): Promise<boolean>;
        win(action: 'minimize' | 'maximize' | 'close'): Promise<boolean>;
        resize(p: { preset?: 's' | 'm' | 'l' | 'xl'; w?: number; h?: number }): Promise<boolean>;
        onReload(cb: () => void): () => void;
      };
      ann: {
        list(): Promise<{ ok: boolean; serverTime: number; items: Announcement[] }>;
        seen(ids: number[]): Promise<boolean>;
        seenIds(): Promise<number[]>;
      };
      update: {
        check(): Promise<UpdateInfo>;
        download(urls: { server?: string; github?: string }): Promise<{ file: string }>;
        install(file: string): Promise<boolean>;
        version(): Promise<string>;
        onProgress(cb: (p: { got: number; total: number }) => void): () => void;
      };
      res: {
        list(p?: { q?: string; category?: string; tag?: string; offset?: number; limit?: number }): Promise<{
          ok: boolean;
          total: number;
          q: string;
          category: string;
          tag: string;
          nextOffset: number | null;
          items: ResourceCard[];
        }>;
        detail(slug: string): Promise<ResourceDetail>;
        tags(category: string): Promise<{ ok: boolean; category: string; tags: TagItem[] }>;
      };
      settings: { save(patch: Partial<Settings>): Promise<Settings> };
      pan: {
        openLogin(provider: string): Promise<{ ok: boolean; reused: boolean }>;
        check(provider: string): Promise<{
          saved: boolean;
          probe: {
            ok: boolean;
            nickname: string;
            status: number;
            cookieCount: number;
            hasPus: boolean;
            bodySnippet: string;
            error?: string;
          };
          account?: PanAccount;
        }>;
        cookie(provider: string): Promise<{ cookie: string; nickname: string }>;
        logout(provider: string): Promise<boolean>;
      };
      parse: {
        share(p: { url: string; passcode: string }): Promise<Share>;
        list(p: { pwdId: string; stoken: string; pdirFid: string }): Promise<{
          files: Entry[];
          total: number;
          title: string | null;
        }>;
      };
      dl: {
        start(p: { pwdId: string; stoken: string; file: Entry }): Promise<TaskView>;
        addDirect(p: { name: string; url: string; size?: number }): Promise<TaskView>;
        list(): Promise<TaskView[]>;
        diag(id: string): Promise<{
          status: number;
          total: number;
          single: { conns: number; mbps: number; seconds: number };
          multi: { conns: number; mbps: number; seconds: number };
          verdict: string;
        }>;
        pause(id: string): Promise<TaskView>;
        resume(id: string): Promise<TaskView>;
        cancel(id: string): Promise<TaskView>;
        remove(id: string, withFile?: boolean): Promise<boolean>;
        reveal(id: string): Promise<boolean>;
      };
      openExternal(url: string): Promise<boolean>;
      chooseDir(): Promise<string | null>;
      onTask(cb: (t: TaskView) => void): () => void;
      onPanAccount(cb: (a: PanAccount) => void): () => void;
    };
  }
}
