import { accountKey } from '../lib/account-storage';
import React, { useEffect, useState } from 'react';
import { Lock, Loader2, User, Target, Save } from 'lucide-react';
import { fetchApi } from '../lib/api';
import { Link } from 'react-router-dom';

export default function Profile() {
  const [profile, setProfile] = useState<any>(null);
  const [fullName, setFullName] = useState('');
  const [leaderboardVisible, setLeaderboardVisible] = useState(true);
  const [targetScore, setTargetScore] = useState('700');
  const [profileMessage, setProfileMessage] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [privacyMessage, setPrivacyMessage] = useState('');
  const [privacyBusy, setPrivacyBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchApi('/auth/profile')
      .then((response) => {
        if (cancelled) return;
        const user = response.data?.user || response.user;
        if (!user) throw new Error('Không tải được hồ sơ.');
        setProfile(user);
        setFullName(user.fullName || '');
        setLeaderboardVisible(user.leaderboardVisible !== false);
        setTargetScore(String(user.targetScore || 700));
      })
      .catch((error: any) => {
        if (!cancelled) setProfileMessage(error?.message || 'Không thể tải hồ sơ.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const submitProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingProfile(true);
    setProfileMessage('');
    try {
      const target = Math.min(990, Math.max(10, Number(targetScore) || 700));
      const response = await fetchApi('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName: fullName.trim(), targetScore: target, leaderboardVisible }),
      });
      const user = response.data?.user || response.user;
      if (!user) throw new Error('Máy chủ không trả hồ sơ.');
      setProfile(user);
      setFullName(user.fullName || '');
      setTargetScore(String(user.targetScore || 700));
      try {
        localStorage.setItem(accountKey('toeicTargetScore'), String(user.targetScore || 700));
      } catch { /* quota đầy: server đã lưu, lần sau load lại từ server */ }
      setProfileMessage(response.message || 'Cập nhật hồ sơ thành công.');
    } catch (error: any) {
      setProfileMessage(error.message || 'Không thể cập nhật hồ sơ.');
    } finally {
      setSavingProfile(false);
    }
  };

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const response = await fetchApi('/auth/password', { method: 'PATCH', body: JSON.stringify({ currentPassword, newPassword }) });
      setMessage(response.message || 'Đổi mật khẩu thành công.');
      setCurrentPassword('');
      setNewPassword('');
      // Đổi xong thì mustChangePassword đã tắt ở server — tải lại để ẩn banner.
      try {
        const refreshed = await fetchApi('/auth/profile');
        const user = refreshed.data?.user || refreshed.user;
        if (user) setProfile(user);
      } catch { /* banner cũ tự hết khi reload trang */ }
    } catch (error: any) {
      setMessage(error.message || 'Không thể đổi mật khẩu.');
    }
  };

  const exportData = async () => {
    setPrivacyBusy(true);
    setPrivacyMessage('');
    try {
      const response = await fetchApi('/auth/profile/export');
      const url = URL.createObjectURL(new Blob([JSON.stringify(response.data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'toeic-du-lieu-ca-nhan.json';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPrivacyMessage('Đã chuẩn bị tệp dữ liệu.');
    } catch (error) {
      setPrivacyMessage(error instanceof Error ? error.message : 'Không thể xuất dữ liệu.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const requestDeletion = async () => {
    if (!window.confirm('Gửi yêu cầu xóa dữ liệu tài khoản đến quản trị viên?')) return;
    setPrivacyBusy(true);
    try {
      const response = await fetchApi('/auth/profile/deletion-request', {
        method: 'POST', body: JSON.stringify({ confirm: true }),
      });
      setPrivacyMessage(response.message);
    } catch (error) {
      setPrivacyMessage(error instanceof Error ? error.message : 'Chưa gửi được yêu cầu.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  if (loading) return <div className="p-10 text-center"><Loader2 className="animate-spin mx-auto text-primary-600" /></div>;

  return <div className="page max-w-2xl space-y-6">
    <div className="hero hero-indigo !py-7">
      <div className="relative">
      <p className="hero-eyebrow">Thông tin tài khoản</p>
      <h1 className="hero-title">Hồ sơ</h1>
      <p className="hero-sub">Đổi tên, điểm muốn đạt và mật khẩu ở đây.</p>
      </div>
    </div>
    {profile?.mustChangePassword && (
      <div className="card p-4 text-sm text-warning-800 bg-warning-50 border-warning-200" role="alert">
        Quản trị viên vừa đặt lại mật khẩu cho bạn — hãy đổi mật khẩu mới ngay bên dưới trước khi học tiếp.
      </div>
    )}
    <section className="card space-y-4"><div className="flex items-center gap-3"><User className="text-primary-600" /><h2 className="font-semibold">Thông tin cá nhân</h2></div><div><p className="text-xs text-slate-500">Họ tên</p><p className="font-medium">{profile?.fullName}</p></div><div><p className="text-xs text-slate-500">Email</p><p className="font-medium">{profile?.email}</p></div><div><p className="text-xs text-slate-500">Vai trò</p><p className="font-medium">{profile?.role}</p></div></section>
    {profile && !profile.mustChangePassword && <div className="flex flex-wrap gap-2">
      <Link className="btn-secondary" to="/account-security">Bảo mật và nhắc học</Link>
      {(profile.role === 'ADMIN' || profile.contentRole) && <Link className="btn-secondary" to="/content-studio">Biên tập đề thi</Link>}
    </div>}
    <form onSubmit={submitProfile} className="card space-y-4">
      <div className="flex items-center gap-3"><Target className="text-primary-600" /><h2 className="font-semibold">Hồ sơ & mục tiêu TOEIC</h2></div>
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="profile-fullname">Họ tên hiển thị</label>
        <input id="profile-fullname" value={fullName} onChange={(event) => setFullName(event.target.value)} minLength={2} required className="input" />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="profile-target">Mục tiêu điểm (10–990)</label>
        <input id="profile-target" type="number" min={10} max={990} step={5} value={targetScore} onChange={(event) => setTargetScore(event.target.value)} required className="input" />
        <p className="text-xs text-slate-500 mt-1">Đồng bộ đa thiết bị — Dashboard và Analytics cùng dùng mục tiêu này.</p>
      </div>
      <label className="flex gap-2 items-center text-sm">
        <input type="checkbox" checked={leaderboardVisible} onChange={(event) => setLeaderboardVisible(event.target.checked)} />
        Hiển thị tôi trên bảng xếp hạng
      </label>
      <button disabled={savingProfile} className="btn-primary">{savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Lưu thay đổi</button>
      {profileMessage && <p className="text-sm text-slate-600">{profileMessage}</p>}
    </form>
    <section className="card space-y-3">
      <h2 className="font-semibold">Dữ liệu cá nhân</h2>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn-secondary" disabled={privacyBusy} onClick={exportData}>Tải dữ liệu</button>
        <button type="button" className="btn-secondary" disabled={privacyBusy} onClick={requestDeletion}>Yêu cầu xóa dữ liệu</button>
      </div>
      {privacyMessage && <p role="status" className="text-sm text-slate-600">{privacyMessage}</p>}
    </section>
    <form onSubmit={submitPassword} className="card space-y-4"><div className="flex items-center gap-3"><Lock className="text-primary-600" /><h2 className="font-semibold">Đổi mật khẩu</h2></div><input type="password" required minLength={8} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} placeholder="Mật khẩu hiện tại" className="input" /><input type="password" required minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="Mật khẩu mới, ít nhất 8 ký tự" className="input" /><button className="btn-primary">Cập nhật mật khẩu</button>{message && <p className="text-sm text-slate-600">{message}</p>}</form>
  </div>;
}
