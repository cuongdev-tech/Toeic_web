import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, User as UserIcon, ArrowRight, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { fetchApi, setSession } from '../lib/api';

export default function Register() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!fullName || !email || !password || !confirmPassword) {
      setError('Điền đủ họ tên, email với mật khẩu giúp mình nha.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Mật khẩu nhập lại chưa khớp, gõ lại thử.');
      return;
    }

    if (password.length < 8) {
      setError('Mật khẩu hơi ngắn, cho ít nhất 8 ký tự nha.');
      return;
    }

    try {
      setLoading(true);
      const trimmedEmail = email.trim();
      const trimmedName = fullName.trim();
      const res = await fetchApi('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ fullName: trimmedName, email: trimmedEmail, password }),
      });

      if (res.success) {
        const token = res.token || res.data?.token;
        const refreshToken = res.refreshToken || res.data?.refreshToken;
        const user = res.user || res.data?.user;
        if (!token || !user) throw new Error('Đăng ký xong mà thiếu phiên đăng nhập, thử đăng nhập tay giúp mình.');
        setSession({ token, refreshToken: refreshToken || null, user }, true);
        navigate('/tests');
      } else {
        setError(res.message || 'Đăng ký chưa được, thử lại sau chút nha.');
      }
    } catch (err: any) {
      setError(err.message || 'Đăng ký chưa được, thử lại sau chút nha.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page page-lg py-10">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <div className="hero hero-sunset flex-col justify-center hidden lg:flex !py-12">
          <div className="hero-ring -right-14 -top-16 h-60 w-60 border-[24px] border-white/15" />
          <p className="badge bg-white/15 text-white border border-white/25 w-fit">Bắt đầu miễn phí</p>
          <h2 className="text-3xl font-semibold mt-4 leading-snug">30 giây nữa<br />là có đề để làm</h2>
          <div className="mt-6 space-y-2.5 text-sm text-orange-50">
            {['Thi thử bấm giờ như đi thi', 'Sổ từ vựng nhắc ôn đúng lúc', 'Câu sai gom lại để ôn gọn'].map((t) => (
              <p key={t} className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4" /> {t}</p>
            ))}
          </div>
          <p className="text-xs text-orange-100/80 mt-6">Không cần thẻ, không ràng buộc. Không hợp thì nghỉ, đơn giản vậy thôi.</p>
        </div>

        <div className="card card-accent w-full p-8">
          <div className="text-center">
            <h2 className="text-3xl font-semibold text-slate-900 tracking-normal">Tạo tài khoản</h2>
            <p className="mt-2 text-sm text-slate-500">Điền 3 dòng là xong, vào học luôn</p>
          </div>

          {error && (
            <div className="mt-5 bg-danger-50 border border-danger-200 text-danger-600 px-4 py-3 rounded-inner flex items-start gap-3">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <p className="text-sm font-medium">{error}</p>
            </div>
          )}

          <form className="mt-6 space-y-4" onSubmit={handleRegister}>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="fullName">Bạn tên gì?</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <UserIcon className="h-5 w-5 text-slate-400" />
                </div>
                <input id="fullName" type="text" autoComplete="name" required value={fullName}
                  onChange={(e) => setFullName(e.target.value)} className="input pl-10" placeholder="Ví dụ: Minh Anh" />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="email">Email</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Mail className="h-5 w-5 text-slate-400" />
                </div>
                <input id="email" type="email" autoComplete="email" required value={email}
                  onChange={(e) => setEmail(e.target.value)} className="input pl-10" placeholder="ban@example.com" />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="password">Đặt mật khẩu</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-slate-400" />
                </div>
                <input id="password" type="password" autoComplete="new-password" required value={password}
                  onChange={(e) => setPassword(e.target.value)} className="input pl-10" placeholder="Ít nhất 8 ký tự" />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="confirmPassword">Gõ lại mật khẩu</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-slate-400" />
                </div>
                <input id="confirmPassword" type="password" autoComplete="new-password" required value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)} className="input pl-10" placeholder="Nhập lại cho chắc" />
              </div>
            </div>

            <button type="submit" disabled={loading} className="btn-primary w-full group !py-3">
              {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <>Tạo tài khoản<ArrowRight className="ml-1 w-5 h-5 group-hover:translate-x-1 transition-transform" /></>}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-slate-600">
            Có tài khoản rồi?{' '}
            <Link to="/login" className="font-semibold text-primary-600 hover:underline">Đăng nhập</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
