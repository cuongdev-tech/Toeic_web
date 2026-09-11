import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchApi } from '../lib/api';

export default function PasswordReset() {
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');

  // Link email dạng /forgot-password?token=... -> đổ sẵn vào ô token.
  useEffect(() => {
    const t = params.get('token');
    if (t) setToken(t);
  }, [params]);

  const request = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      // BE không bao giờ trả resetToken (đúng bảo mật) — chỉ hiện message chung.
      const response = await fetchApi('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
      setMessage(response.message || 'Nếu email tồn tại, link đặt lại đã được gửi. Kiểm tra hộp thư (kể cả spam).');
    } catch (error: any) { setMessage(error.message || 'Không thể xử lý yêu cầu.'); }
  };

  const reset = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const response = await fetchApi('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: token.trim(), newPassword }) });
      setMessage(response.message || 'Đã đặt lại mật khẩu. Hãy đăng nhập lại.');
      setToken('');
      setNewPassword('');
    } catch (error: any) { setMessage(error.message || 'Token không hợp lệ hoặc đã hết hạn.'); }
  };

  return <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-background p-6"><div className="w-full page-sm card space-y-6 p-8"><div><h1 className="text-2xl font-bold text-slate-900">Khôi phục mật khẩu</h1><p className="text-sm text-slate-500 mt-1">Token có hiệu lực trong 30 phút. Dán token từ email nếu bạn mở trang này thủ công.</p></div><form onSubmit={request} className="space-y-3"><input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email tài khoản" className="input" /><button className="btn-primary w-full">Gửi yêu cầu</button></form><form onSubmit={reset} className="border-t border-slate-100 pt-5 space-y-3"><input required value={token} onChange={(event) => setToken(event.target.value)} placeholder="Dán reset token từ email" className="input text-xs" /><input required minLength={8} maxLength={72} type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="Mật khẩu mới (8-72 ký tự)" className="input" /><button className="btn-primary w-full">Đặt lại mật khẩu</button></form>{message && <p className="text-sm text-slate-600">{message}</p>}<Link to="/login" className="block text-center text-sm text-primary-600">Quay lại đăng nhập</Link></div></div>;
}
