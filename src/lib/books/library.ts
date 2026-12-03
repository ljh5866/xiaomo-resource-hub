import { all, get, run } from "@/db/client";

export type LibBook = {
  aid: string;
  title: string;
  author: string;
  press: string;
  intro: string;
  cover: string;
  chapters: number;
  bytes: number;
  updatedAt: number;
};

export type LibChapterRef = { cid: string; title: string; ord: number };

export function listBooks(opts: { offset?: number; limit?: number; q?: string; press?: string }): {
  total: number;
  items: LibBook[];
  presses: { name: string; count: number }[];
} {
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.max(1, Math.min(200, opts.limit ?? 24));
  const q = (opts.q || "").trim();
  const press = (opts.press || "").trim();

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (q) {
    where.push("(title LIKE ? OR author LIKE ? OR press LIKE ? OR aid = ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, q);
  }
  if (press) {
    where.push("press = ?");
    params.push(press);
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const totalRow = get<{ n: number }>(`SELECT COUNT(*) AS n FROM lib_books ${clause}`, ...params);
  const rows = all<{
    aid: string;
    title: string;
    author: string;
    press: string;
    intro: string;
    cover: string;
    chapters: number;
    bytes: number;
    updatedAt: number;
  }>(
    `SELECT aid, title, author, press, intro, cover, chapters, bytes, updated_at AS updatedAt
     FROM lib_books ${clause}
     ORDER BY updated_at DESC
     LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset,
  );

  const presses = all<{ name: string; count: number }>(
    `SELECT press AS name, COUNT(*) AS count FROM lib_books WHERE press != '' GROUP BY press ORDER BY count DESC LIMIT 40`,
  );

  return { total: totalRow?.n ?? 0, items: rows, presses };
}

export function getBook(aid: string): { book: LibBook | null; chapters: LibChapterRef[] } {
  const book = get<LibBook>(
    `SELECT aid, title, author, press, intro, cover, chapters, bytes, updated_at AS updatedAt
     FROM lib_books WHERE aid = ?`,
    aid,
  );
  const chapters = all<LibChapterRef>(
    `SELECT cid, title, ord FROM lib_chapters WHERE aid = ? ORDER BY ord ASC, CAST(cid AS INTEGER) ASC`,
    aid,
  );
  return { book: book ?? null, chapters };
}

export function getChapter(aid: string, cid: string) {
  return get<{ title: string; text: string }>(`SELECT title, text FROM lib_chapters WHERE aid = ? AND cid = ?`, aid, cid);
}

export function upsertBook(input: {
  aid: string;
  title?: string;
  author?: string;
  press?: string;
  intro?: string;
  cover?: string;
  chapters: { cid: string; title: string; text: string }[];
}) {
  const aid = String(input.aid);
  let bytes = 0;
  run(
    `INSERT INTO lib_books (aid, title, author, press, intro, cover, chapters, bytes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, unixepoch())
     ON CONFLICT(aid) DO UPDATE SET
       title = excluded.title, author = excluded.author, press = excluded.press,
       intro = excluded.intro, cover = excluded.cover, updated_at = unixepoch()`,
    aid,
    input.title || "",
    input.author || "",
    input.press || "",
    input.intro || "",
    input.cover || "",
  );

  // 整本替换：先清掉旧章节，避免重采时残留
  run(`DELETE FROM lib_chapters WHERE aid = ?`, aid);

  input.chapters.forEach((c, i) => {
    const text = c.text || "";
    bytes += text.length;
    run(
      `INSERT INTO lib_chapters (aid, cid, ord, title, text) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(aid, cid) DO UPDATE SET ord = excluded.ord, title = excluded.title, text = excluded.text`,
      aid,
      String(c.cid),
      i,
      c.title || "",
      text,
    );
  });

  run(
    `UPDATE lib_books SET chapters = (SELECT COUNT(*) FROM lib_chapters WHERE aid = ?), bytes = ? WHERE aid = ?`,
    aid,
    bytes,
    aid,
  );

  return { aid, chapters: input.chapters.length, bytes };
}


export function deleteBook(aid: string) {
  run(`DELETE FROM lib_chapters WHERE aid = ?`, aid);
  run(`DELETE FROM lib_books WHERE aid = ?`, aid);
}
