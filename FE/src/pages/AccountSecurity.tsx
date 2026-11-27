import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { clearSession, fetchApi } from '../lib/api';
import type { ReminderPreference } from '../components/StudyReminder';

interface Session {
  id: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

export default function AccountSecurity() {
  const navigate = useNavigate();
  const [account, setAccount] = useState<{ email: string; emailVerifiedAt: string | null; admin: boolean; mfa: boolean }>();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [reminder, setReminder] = useState<ReminderPreference>({ enabled: false, time: '19:00', channel: 'IN_APP' });
  const [secret, setSecret] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = async () => {
    const [profile, active, reminders] = await Promise.all([
      fetchApi('/account'), fetchApi('/account/sessions'), fetchApi('/study/reminder'),
    ]);
    setAccount(profile.data);
    setSessions(active.data);
    if (reminders.data.preference) setReminder(reminders.data.preference);
  };
  useEffect(() => { void reload().catch(error => setMessage(error.message)); }, []);

  const perform = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try { await action(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Thao tác chưa thành công.'); }
    finally { setBusy(false); }
  };

  const manageMfa = () => perform(async () => {
    const operation = account?.mfa ? 'disable' : secret ? 'confirm' : 'setup';
    const result = await fetchApi(`/account/mfa/${operation}`, { method: 'POST', body: JSON.stringify({ password, code }) });
    setPassword('');
    setCode('');
    if (operation === 'setup') {
      setSecret(result.data.secret);
    } else {
      setSecret('');
      setMessage(result.message);
      await reload();
    }
  });

  return <div className="page max-w-3xl space-y-5">
    <header className="space-y-2"><Link className="btn-secondary" to="/profile">Hồ sơ</Link><h1 className="text-3xl font-semibold">Bảo mật và nhắc học</h1></header>
    {message && <p className="card" role="status">{message}</p>}
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">Xác minh email</h2>
      <p>{account?.email} {account?.emailVerifiedAt ? '· Đã xác minh' : ''}</p>
      {account && !account.emailVerifiedAt && <button className="btn-secondary" disabled={busy} onClick={() => void perform(async () => {
        const result = await fetchApi('/account/email/send', { method: 'POST' });
        setMessage(result.message);
      })}>Gửi liên kết xác minh</button>}
    </section>
    {account?.admin && <section className="card space-y-3">
      <h2 className="text-lg font-semibold">Xác thực hai bước {account.mfa ? '· Đã bật' : ''}</h2>
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); void manageMfa(); }}>
        {secret ? <div><p>Trong ứng dụng xác thực, thêm khóa bên dưới với kiểu dựa trên thời gian rồi nhập mã 6 số.</p>
          <code className="block break-all select-all py-2 font-semibold">{secret}</code></div>
          : <label className="block">Mật khẩu hiện tại<input className="input" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></label>}
        {(secret || account.mfa) && <label className="block">Mã xác thực<input className="input" value={code} inputMode="numeric" autoComplete="one-time-code"
          onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} pattern="[0-9]{6}" required /></label>}
        <button className="btn-primary" disabled={busy}>{account.mfa ? 'Tắt xác thực hai bước' : secret ? 'Xác nhận và bật' : 'Tạo khóa thiết lập'}</button>
        {secret && <button type="button" className="btn-secondary ml-2" onClick={() => { setSecret(''); setCode(''); }}>Bắt đầu lại</button>}
      </form>
    </section>}
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">Phiên đăng nhập</h2>
      {sessions.length === 0 && <p className="text-sm text-slate-500">Chưa tải được phiên đang hoạt động.</p>}
      {sessions.map(session => <div key={session.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 py-3">
        <div className="min-w-0 flex-1"><p className="break-words text-sm">{session.current ? 'Phiên hiện tại' : session.userAgent || 'Thiết bị khác'}</p>
          <p className="text-xs text-slate-500">{session.ip || 'IP không rõ'} · Hết hạn {new Date(session.expiresAt).toLocaleString('vi-VN')}</p></div>
        <button className="btn-secondary" disabled={busy} onClick={() => void perform(async () => {
          await fetchApi(`/account/sessions/${session.id}`, { method: 'DELETE' });
          if (session.current) { clearSession(); navigate('/login'); }
          else { setSessions(current => current.filter(item => item.id !== session.id)); setMessage('Đã thu hồi phiên.'); }
        })}>Kết thúc phiên</button>
      </div>)}
    </section>
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">Nhắc học hằng ngày</h2>
      <p className="text-sm text-slate-500">Thông báo được gửi khi trang web đang mở. Lịch dùng giờ Việt Nam.</p>
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); void perform(async () => {
        if (reminder.enabled && reminder.channel === 'BROWSER' && 'Notification' in window && Notification.permission === 'default') {
          await Notification.requestPermission().catch(() => 'denied');
        }
        await fetchApi('/study/reminder', { method: 'PUT', body: JSON.stringify(reminder) });
        window.dispatchEvent(new Event('toeic-reminder-changed'));
        setMessage(reminder.enabled && reminder.channel === 'BROWSER' && (!('Notification' in window) || Notification.permission !== 'granted')
          ? 'Đã lưu lịch. Trình duyệt chưa cấp quyền nên lời nhắc sẽ hiện trong trang.' : 'Đã lưu lịch nhắc.');
      }); }}>
        <label className="flex items-center gap-2"><input type="checkbox" checked={reminder.enabled} onChange={event => setReminder({ ...reminder, enabled: event.target.checked })} /> Bật lời nhắc</label>
        <label className="block">Giờ nhắc<input className="input" type="time" required value={reminder.time} onChange={event => setReminder({ ...reminder, time: event.target.value })} /></label>
        <label className="block">Nội dung<select className="input" value={reminder.kind ?? 'DAILY'} onChange={event => setReminder({ ...reminder, kind: event.target.value as ReminderPreference['kind'] })}><option value="DAILY">Lịch học</option><option value="VOCAB">Từ vựng đến hạn</option></select></label>
        <label className="block">Kênh nhắc<select className="input" value={reminder.channel} onChange={event => setReminder({ ...reminder, channel: event.target.value as ReminderPreference['channel'] })}><option value="IN_APP">Trong trang</option><option value="BROWSER">Thông báo trình duyệt</option></select></label>
        <button className="btn-primary" disabled={busy}>Lưu lịch nhắc</button>
      </form>
    </section>
  </div>;
}

export function VerifyEmail() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const token = hash.slice(1);
  return <div className="page max-w-lg"><section className="card space-y-4">
    <h1 className="text-2xl font-semibold">Xác minh email</h1>
    {message && <p role="status">{message}</p>}
    {token && <button className="btn-primary" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        const result = await fetchApi('/account/email/confirm', { method: 'POST', body: JSON.stringify({ token }) });
        setMessage(result.message);
        navigate('/verify-email', { replace: true });
      } catch (error) { setMessage(error instanceof Error ? error.message : 'Không xác minh được email.'); }
      finally { setBusy(false); }
    }}>Xác nhận địa chỉ email</button>}
    <Link className="btn-secondary ml-2" to="/account-security">Về quản lý tài khoản</Link>
  </section></div>;
}
