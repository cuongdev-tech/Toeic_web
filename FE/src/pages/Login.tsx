import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, ArrowRight, Loader2, AlertCircle, Flame, BookOpen, BarChart3 } from 'lucide-react';
import { ApiError, fetchApi, setSession } from '../lib/api';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [requiresOtp, setRequiresOtp] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!email || !password) {
      setError('Nhập thiếu email hoặc mật khẩu rồi bạn ơi.');
      return;
    }

    try {
      setLoading(true);
      const res = await fetchApi('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password, otp: requiresOtp ? otp : undefined }),
      });

      const finalToken = res.token || res.data?.token;
      const finalUser = res.user || res.data?.user;

      if (res.success && finalToken) {
        setSession(
          { token: finalToken, refreshToken: res.refreshToken || res.data?.refreshToken || null, user: finalUser },
          remember,
        );
        const role = (finalUser as any)?.role;
        if ((finalUser as any)?.mustChangePassword) {
          navigate('/profile?mustChange=1');
        } else {
          navigate(role === 'ADMIN' ? '/dashboard' : '/tests');
        }
      } else {
        setError(res.message || 'Đăng nhập chưa được, kiểm tra lại giúp mình.');
      }
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'OTP_REQUIRED') {
        setRequiresOtp(true);
        setOtp('');
      }
      setError(err.message || 'Đăng nhập chưa được, thử lại sau chút nha.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page page-lg py-10">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <div className="hero hero-indigo flex-col justify-center hidden lg:flex !py-12">
          <div className="hero-ring -right-16 -top-20 h-64 w-64 border-[26px] border-white/10" />
          <div className="hero-ring -left-10 -bottom-16 h-52 w-52 border-[22px] border-amber-300/25" />
          <p className="badge bg-white/15 text-amber-200 border border-white/20 w-fit">Chào bạn quay lại</p>
          <h2 className="text-3xl font-semibold mt-4 leading-snug">Hôm nay học<br />một chút là được</h2>
          <p className="text-indigo-100 mt-3 leading-7">Streak vẫn đang chờ, đề với từ vựng vẫn ở đó. Đăng nhập rồi làm một bài ngắn cho nóng máy.</p>
          <div className="mt-6 space-y-3 text-sm">
            {[
              { icon: <Flame className="w-4 h-4" />, text: 'Giữ chuỗi ngày học, đừng để đứt lửa' },
              { icon: <BookOpen className="w-4 h-4" />, text: 'Từ đến hạn đã soạn sẵn trong sổ tay' },
              { icon: <BarChart3 className="w-4 h-4" />, text: 'Làm xong là biết ngay mình yếu Part nào' },
            ].map((r) => (
              <p key={r.text} className="flex items-center gap-2.5 text-indigo-50"><span className="inline-flex w-8 h-8 rounded-xl bg-white/15 items-center justify-center">{r.icon}</span>{r.text}</p>
            ))}
          </div>
        </div>

        <div className="card card-accent w-full p-8">
          <div className="text-center">
            <h2 className="text-3xl font-semibold text-slate-900 tracking-normal">Đăng nhập</h2>
            <p className="mt-2 text-sm text-slate-500">Vô học tiếp chỗ hôm qua còn dở nha</p>
          </div>

          {error && (
            <div className="mt-5 bg-danger-50 border border-danger-200 text-danger-600 px-4 py-3 rounded-inner flex items-start gap-3">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <p className="text-sm font-medium">{error}</p>
            </div>
          )}

          <form className="mt-6 space-y-5" onSubmit={handleLogin}>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="email">Email</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Mail className="h-5 w-5 text-slate-400" />
                  </div>
                  <input id="email" name="email" type="email" autoComplete="email" required value={email}
                    onChange={(e) => { setEmail(e.target.value); setRequiresOtp(false); setOtp(''); }} className="input pl-10" placeholder="ban@example.com" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="password">Mật khẩu</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-5 w-5 text-slate-400" />
                  </div>
                  <input id="password" name="password" type="password" autoComplete="current-password" required value={password}
                    onChange={(e) => setPassword(e.target.value)} className="input pl-10" placeholder="••••••••" />
                </div>
              </div>
            </div>

            {requiresOtp && <label className="block text-sm font-medium">Mã từ ứng dụng xác thực
              <input className="input mt-1" autoFocus value={otp} inputMode="numeric" autoComplete="one-time-code"
                onChange={event => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} pattern="[0-9]{6}" required />
            </label>}
            <div className="flex items-center justify-between">
              <label htmlFor="remember-me" className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input id="remember-me" type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)}
                  className="h-4 w-4 text-primary-600 border-slate-300 rounded" />
                Nhớ mình trên máy này
              </label>
              <Link to="/forgot-password" className="text-sm font-medium text-primary-600 hover:underline">Quên mật khẩu?</Link>
            </div>

            <button type="submit" disabled={loading} className="btn-primary w-full group !py-3">
              {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <>Đăng nhập<ArrowRight className="ml-1 w-5 h-5 group-hover:translate-x-1 transition-transform" /></>}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-slate-600">
            Chưa có tài khoản?{' '}
            <Link to="/register" className="font-semibold text-primary-600 hover:underline">Đăng ký 30 giây</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
