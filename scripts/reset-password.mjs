#!/usr/bin/env node
/**
 * 重置某个账号的密码（服务器上用 root/有权限的账号跑）
 *
 *   node scripts/reset-password.mjs <email> <新密码>
 *
 * 做的事：
 *   1. 用与 src/lib/password.ts 相同的格式写新哈希（scrypt$16384$salt$hash）
 *   2. token_version + 1 → 该用户已有的登录态全部失效
 *   3. 打印结果，不打印密码
 */
import path from 'node:path';
import { randomBytes, scryptSync } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.error('用法: node scripts/reset-password.mjs <email> <新密码>');
  process.exit(1);
}
if (password.length < 8) {
  console.error('密码至少 8 位');
  process.exit(1);
}

const dbPath = process.env.DATABASE_URL ?? path.join(process.cwd(), 'data', 'app.db');
const db = new DatabaseSync(dbPath);

const N = 16384;
const KEYLEN = 64;
const salt = randomBytes(16);
const hash = scryptSync(password, salt, KEYLEN, { N });
const stored = `scrypt$${N}$${salt.toString('hex')}$${hash.toString('hex')}`;

const row = db.prepare('SELECT id, email, role FROM users WHERE lower(email) = lower(?)').get(email);
if (!row) {
  console.error('找不到用户:', email);
  process.exit(2);
}

db.prepare('UPDATE users SET password_hash = ?, token_version = COALESCE(token_version, 0) + 1 WHERE id = ?').run(
  stored,
  row.id,
);

console.log('已重置:', row.email, '角色:', row.role || 'user', '（登录态已全部失效，请重新登录）');
db.close();
