import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, Mail, ShieldCheck } from 'lucide-react';
import type { User } from '../types';

type Mode = 'password' | 'code' | 'register';

export default function LoginPage({
  onDone,
  toast,
  siteBase,
}: {
  onDone: (u: User) => void | Promise<void>;
  toast: (text: string, kind?: 'ok' | 'bad') => void;
  siteBase?: string;
}) {
  const [mode, setMode] = useState<Mode>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState('');
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, []);

  function startCountdown(sec = 60) {
    setCountdown(sec);
    if (timer.current) window.clearInterval(timer.current);
    timer.current = window.setInterval(() => {
      setCountdown((n) => {
        if (n <= 1) {
          if (timer.current) window.clearInterval(timer.current);
          return 0;
        }
        return n - 1;
      });
    }, 1000);
  }

  async function sendCode() {
    setError('');
    if (!email.trim()) {
      setError('请先填邮箱');
      return;
    }
    setSending(true);
    try {
      const res = await window.beatrice.auth.sendCode(email.trim(), mode === 'register' ? 'register' : 'login');
      toast(res.message || '验证码已发送');
      startCountdown(60);
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setSending(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const auth = window.beatrice.auth;
      let user: User | undefined;
      if (mode === 'password') {
        const r = await auth.login({ email: email.trim(), password });
        user = r.user;
      } else if (mode === 'code') {
        const r = await auth.loginCode({ email: email.trim(), code: code.trim() });
        user = r.user;
      } else {
        const r = await auth.register({ email: email.trim(), password, code: code.trim(), name });
        user = r.user;
      }
      if (!user) throw new Error('登录成功但没拿到账号信息');
      toast(mode === 'register' ? '注册成功' : `欢迎回来，${user.name}`);
      await onDone(user);
    } catch (err) {
      setError(String((err as Error).message || err));
    } finally {
      setBusy(false);
    }
  }

  const canSend = !sending && countdown === 0 && Boolean(email.trim());
  const needCode = mode !== 'password';

  return (
    <div className="auth">
      <section className="auth-brand">
        <div className="auth-logo">
          <i>碧</i>
          <span style={{ fontWeight: 600 }}>碧翠丝资源</span>
        </div>

        <div>
          <h1 className="auth-headline">
            把网盘里的东西
            <br />
            直接拉到本机。
          </h1>
          <p className="auth-sub">
            粘贴分享链接即可浏览目录；登录网盘后由本机直连取链、分片并发下载。文件不经过任何中转服务器。
          </p>
          <div className="auth-feats">
            <span>站点账号通用</span>
            <span>分片并发 · 512 线程</span>
            <span>免转存直取</span>
            <span>收藏双向同步</span>
          </div>
        </div>

        <div className="small muted row" style={{ gap: 8 }}>
          <ShieldCheck size={15} />
          <span>账号由 {siteBase || 'ttals.com'} 统一认证，密码不落在本机</span>
        </div>
      </section>

      <section className="auth-panel">
        <form className="auth-form" onSubmit={submit}>
          <h2>
            {mode === 'password' ? '登录' : mode === 'code' ? '验证码登录' : '创建账号'}
          </h2>
          <p className="muted small" style={{ margin: 0 }}>
            {mode === 'register'
              ? '与网站共用同一套账号：注册后网页端也能直接登录'
              : '用网站账号登录，收藏与资料自动同步'}
          </p>

          <div className="row" style={{ gap: 6, marginTop: 2 }}>
            {(
              [
                ['password', '密码'],
                ['code', '验证码'],
                ['register', '注册'],
              ] as [Mode, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`btn sm${mode === key ? ' primary' : ' ghost'}`}
                onClick={() => {
                  setMode(key);
                  setError('');
                  setCode('');
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="field">
            <label>邮箱</label>
            <input
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="你在网站注册的邮箱"
              autoComplete="username"
            />
          </div>

          {mode === 'password' && (
            <div className="field">
              <label>密码</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="网站登录密码"
                autoComplete="current-password"
              />
            </div>
          )}

          {needCode && (
            <div className="field">
              <label>邮箱验证码</label>
              <div className="row" style={{ gap: 8 }}>
                <input
                  className="input"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6 位数字"
                  inputMode="numeric"
                />
                <button
                  type="button"
                  className="btn sm"
                  onClick={sendCode}
                  disabled={!canSend}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  {sending ? <Loader2 size={14} className="spin" /> : <Mail size={14} />}
                  {countdown > 0 ? `${countdown}s` : '发送验证码'}
                </button>
              </div>
            </div>
          )}

          {mode === 'register' && (
            <div className="field">
              <label>密码（至少 8 位，含字母与数字）</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="设置登录密码"
                autoComplete="new-password"
              />
            </div>
          )}

          {mode === 'register' && (
            <div className="field">
              <label>昵称（可选）</label>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="留空则自动生成"
              />
            </div>
          )}

          {error && <div className="error-box">{error}</div>}

          <button className="btn primary" type="submit" disabled={busy} style={{ height: 42, justifyContent: 'center' }}>
            {busy && <Loader2 size={16} className="spin" />}
            {mode === 'register' ? '注册并登录' : '登录'}
          </button>

          <div className="auth-switch">
            还没有网站账号？
            <button type="button" onClick={() => setMode('register')}>
              用邮箱注册一个
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
