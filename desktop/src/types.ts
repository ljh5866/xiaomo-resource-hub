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

/** 书目索引里的一本书（只含元数据，正文点开才取） */
export type CatalogBook = {
  id: string;
  title: string;
  author: string;
  tags: string[];
  category: string;
  status: string;
  updated: string;
  cover: string;
  intro: string;
  origin?: string;
};

export type Catalog = {
  total: number;
  books: CatalogBook[];
  tags: { name: string; count: number }[];
};

export type BookChapter = {
  index: number;
  total: number;
  title: string;
  text: string;
  chars: number;
};

export type ReaderPayload = {
  id: string;
  title: string;
  chapter?: number;
  /** 书源：'linovelib' 轻小说 / 'wodushu' 国产 */
  source?: 'linovelib' | 'wodushu';
};

/** 国产小说（wodushu） */
export type CnBook = {
  id: string;
  source: 'wodushu';
  title: string;
  author: string;
  category: string;
  status: string;
  cover: string;
  intro: string;
  chapters: { cid: string; title: string }[];
  pageCount: number;
  cached?: boolean;
};

/** 频道 · 帖子 */
export type ChAuthor = { id: number; name: string; avatarUrl: string | null; official: boolean };
export type ChPost = {
  id: number;
  title: string | null;
  content: string;
  coverUrl: string | null;
  isTop: boolean;
  likeCount: number;
  commentCount: number;
  createdAt: number;
  author: ChAuthor;
  liked: boolean;
};
export type ChComment = { id?: number; content: string; createdAt: number; author: ChAuthor };
export type ChMessage = {
  id: number;
  type: string;
  content: string;
  payload: unknown;
  createdAt: number;
  sender: ChAuthor;
};
export type ChGroup = {
  group: { id: string; name: string; notice: string; memberCount: number };
  members: { id: number; name: string; avatarUrl: string | null; official: boolean; mutedUntil: number | null }[];
  me: { id: number; name: string; official: boolean; mutedMs: number } | null;
};

/** 书库收藏（本地） */export type FavBook = {
  key: string;
  source: 'linovelib' | 'wodushu';
  id: string;
  title: string;
  author: string;
  cover: string;
  cat: string;
  at: number;
};

/** 漫画（MangaDex） */
export type MangaItem = {
  id: string;
  source: 'mangadex';
  title: string;
  alt?: string;
  cover: string;
  author: string;
  status: string;
  year: number;
  updated: string;
  tags: string[];
};

export type MangaChapter = {
  id: string;
  title: string;
  chapter: string;
  volume: string;
  pages: number;
  group?: string;
};

export type MangaDetail = MangaItem & {
  desc: string;
  chapterCount: number;
  chapters: MangaChapter[];
};

/** 拷贝漫画（copy4000） */
export type C4Item = {
  id: string;
  source: 'copy4000';
  title: string;
  cover: string;
  author: string;
  updated: string;
  popular: number;
  tag: string;
};

export type C4Chapter = { id: string; title: string };

export type C4Detail = {
  id: string;
  source: 'copy4000';
  title: string;
  cover: string;
  author: string;
  desc: string;
  status: string;
  chapters: C4Chapter[];
  blocked: boolean;
};

export type CnCatalog = {
  total: number;
  books: {
    id: string;
    title: string;
    author: string;
    tags: string[];
    category: string;
    status: string;
    cover: string;
    intro: string;
  }[];
  tags: { name: string; count: number }[];
  cats: { slug: string; name: string }[];
};

export type OnlineBook = {
  id: string;
  source: 'linovelib';
  title: string;
  author: string;
  tags: string[];
  category: string;
  status: string;
  updated: string;
  intro: string;
  cover: string;
  chapters: { index: number; cid: string; title: string; vol: string }[];
  cached?: boolean;
  catalogError?: boolean;
};

export type OnlineSearch = {
  needCode?: boolean;
  bad?: boolean;
  keyword?: string;
  challenge?: string;
  captchaUrl?: string;
  results?: { id: string; title: string; cover: string; author?: string }[];
  cached?: boolean;
};

export type BookProgress = { chapter: number; ratio: number; at: number };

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

      reader: {
        open(book: ReaderPayload): Promise<boolean>;
        get(): Promise<ReaderPayload | null>;
        close(): Promise<boolean>;
        win(action: 'minimize' | 'maximize' | 'close'): Promise<boolean>;
        resize(p: { preset?: 's' | 'm' | 'l' | 'xl'; w?: number; h?: number }): Promise<boolean>;
        drag(): Promise<boolean>;
        dragStart(): Promise<boolean>;
        dragEnd(): Promise<boolean>;
        onReload(cb: () => void): () => void;
      };
      books: {
        progress(id: string): Promise<BookProgress | null>;
        setProgress(id: string, index: number, ratio: number): Promise<BookProgress>;
      };
      bs: {
        catalog(): Promise<Catalog>;
        grow(n?: number): Promise<{ added: number; total: number }>;
        home(force?: boolean): Promise<{ at: number; featured: { id: string; title: string; cover: string }[]; items: { id: string; title: string; cover: string }[]; cached: boolean }>;
        meta(id: string, force?: boolean): Promise<OnlineBook>;
        chapter(id: string, cid: string): Promise<{ text: string; cached: boolean }>;
        prefetch(id: string, cids: string[]): Promise<{ fetched: number }>;
        search(q: string): Promise<OnlineSearch>;
        searchCode(q: string, challenge: string, code: string): Promise<OnlineSearch>;
        captcha(url: string): Promise<string>;
        stats(): Promise<{ chapters: number; bytes: number }>;
      };
      cn: {
        catalog(): Promise<CnCatalog>;
        meta(id: string): Promise<CnBook>;
        toc(id: string, page: number): Promise<{ page: number; pageCount: number; chapters: { cid: string; title: string }[]; title?: string }>;
        chapter(id: string, cid: string): Promise<{ text: string; cached: boolean }>;
        prefetch(id: string, cids: string[]): Promise<{ fetched: number }>;
        stats(): Promise<{ chapters: number; bytes: number }>;
        cover(id: string): Promise<string>;
      };
      mangaFav: {
        list(): Promise<{ key: string; source: 'mdx' | 'pill'; id: string; title: string; cover: string; at: number }[]>;
        toggle(key: string, item: { source: 'mdx' | 'pill'; id: string; title: string; cover: string }): Promise<{ fav: boolean; list: unknown[] }>;
      };
      bookFav: {
        list(): Promise<FavBook[]>;
        toggle(key: string, book?: Partial<FavBook>): Promise<{ fav: boolean; list: FavBook[] }>;
      };
      ch: {
        posts(p?: { sort?: 'latest' | 'official'; cursor?: number }): Promise<{ items: ChPost[]; nextCursor: number | null; sort: string }>;
        create(p: { title?: string; content: string }): Promise<{ post: ChPost }>;
        post(id: number): Promise<{ post: ChPost; comments: ChComment[] }>;
        like(id: number): Promise<{ liked: boolean; post: ChPost }>;
        comments(id: number): Promise<{ items: ChComment[] }>;
        comment(id: number, content: string): Promise<{ comment: ChComment }>;
        remove(id: number): Promise<{ ok: boolean }>;
        group(): Promise<ChGroup>;
        messages(p?: { before?: number; limit?: number }): Promise<{ items: ChMessage[] }>;
        send(content: string): Promise<{ item: ChMessage | null }>;
        pickImage(): Promise<{ item: ChMessage | null } | { canceled: true }>;
        sendImageData(base64: string, mime: string): Promise<{ item: ChMessage | null }>;
        startStream(): Promise<{ started: boolean }>;
        stopStream(): Promise<{ stopped: boolean }>;
        onEvent(cb: (evt: { type: string; data?: unknown }) => void): () => void;
      };
      manga: {
        list(p?: { page?: number; order?: 'updated' | 'popular'; limit?: number }): Promise<{
          total: number;
          items: MangaItem[];
          next: number | null;
        }>;
        search(q: string, page?: number): Promise<{ total: number; items: MangaItem[]; next: number | null }>;
        detail(id: string): Promise<MangaDetail>;
        chapters(id: string): Promise<{ chapters: MangaChapter[]; total: number }>;
        pages(chapterId: string): Promise<{ pages: string[]; hash: string }>;
        resolve(q: string): Promise<{ en: string; ro: string; zh: string; id?: string }>;
      };
      win: {
        openReader(src: 'mdx' | 'pill', mid: string, ci: number): Promise<{ ok: boolean }>;
      };
      pill: {
        search(q: string, page?: number): Promise<{ total: number; items: { id: string; title: string; cover: string }[]; next: number | null }>;
        detail(id: string): Promise<{ id: string; title: string; cover: string; desc: string; chapters: { id: string; title: string }[] }>;
        chapters(id: string): Promise<{ chapters: { id: string; title: string }[]; total: number }>;
        pages(id: string): Promise<{ pages: string[]; referer: string }>;
      };
      c4: {
        list(p?: { page?: number; order?: 'updated' | 'popular'; limit?: number }): Promise<{
          total: number;
          items: C4Item[];
          next: number | null;
        }>;
        search(q: string, page?: number): Promise<{ total: number; items: C4Item[]; next: number | null }>;
        detail(id: string, fb?: Partial<C4Item>): Promise<C4Detail>;
        chapters(id: string, fb?: Partial<C4Item>): Promise<{ chapters: C4Chapter[]; blocked: boolean; diag?: Record<string, unknown> }>;
        pages(id: string, chapter: string): Promise<{ pages: string[]; fromHtml: boolean }>;
        proxy(rule?: string, relay?: boolean): Promise<{ rule: string; relay: boolean; loggedIn: boolean }>;
        token(t: string): Promise<{ token: boolean }>;
        probe(u: string): Promise<Record<string, unknown>>;
        diag(id: string): Promise<Record<string, unknown>>;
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
