/**
 * 拉仓库最近提交（后台「提交」页用）。
 * 公开仓库不需要令牌；配了 GITHUB_TOKEN 就带上，避免共享 IP 被限速。
 */
export type RepoCommit = {
  sha: string;
  short: string;
  message: string;
  author: string;
  date: string;
  url: string;
};

const REPO = process.env.COMMIT_REPO || "ljh5866/xiaomo-resource-hub";

export async function listCommits(limit = 30): Promise<{
  ok: boolean;
  repo: string;
  commits: RepoCommit[];
  error?: string;
}> {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "xiaomo-admin",
  };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/commits?per_page=${limit}`, {
      headers,
      // 后台不用每次打 API：5 分钟内复用
      next: { revalidate: 300 },
    });

    if (!res.ok) {
      return {
        ok: false,
        repo: REPO,
        commits: [],
        error: `GitHub ${res.status}${res.status === 403 ? "（限速，配 GITHUB_TOKEN 可解）" : ""}`,
      };
    }

    const rows = (await res.json()) as Array<{
      sha: string;
      html_url: string;
      commit: { message: string; author: { name?: string; date?: string } | null };
    }>;

    return {
      ok: true,
      repo: REPO,
      commits: rows.map((r) => ({
        sha: r.sha,
        short: r.sha.slice(0, 7),
        message: (r.commit.message || "").split("\n")[0],
        author: r.commit.author?.name || "未知",
        date: r.commit.author?.date || "",
        url: r.html_url,
      })),
    };
  } catch (e) {
    return { ...(await localCommits(limit)), error: String((e as Error).message || e) };
  }
}

/**
 * 兜底：GitHub 拉不到（限速/被墙/TLS 拦截）时，直接读服务器上的 git 历史。
 * 部署目录就是仓库本身，`git log` 一定有数据。
 */
async function localCommits(limit: number): Promise<{
  ok: boolean;
  repo: string;
  commits: RepoCommit[];
}> {
  try {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const run = promisify(execFile);
    const { stdout } = await run(
      "git",
      ["log", `-${limit}`, "--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%aI"],
      { cwd: process.cwd(), maxBuffer: 2 * 1024 * 1024 },
    );
    const commits = stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [sha, short, message, author, date] = line.split("\x1f");
        return {
          sha,
          short,
          message,
          author,
          date,
          url: `https://github.com/${REPO}/commit/${sha}`,
        };
      });
    return { ok: commits.length > 0, repo: REPO, commits };
  } catch {
    return { ok: false, repo: REPO, commits: [] };
  }
}
