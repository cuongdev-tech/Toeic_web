import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  BookX,
  Check,
  Compass,
  Copy,
  Flame,
  Layers,
  PenLine,
  Timer,
  TrendingUp,
  UserPlus,
} from 'lucide-react';

const FEATURES = [
  {
    icon: <Timer className="w-6 h-6" />,
    title: 'Thi thử bấm giờ như đi thi',
    desc: 'Hết giờ tự nộp. Lỡ chuyển tab cũng bị ghi lại nên khỏi gian lận với chính mình.',
    tint: { background: '#eef2ff', color: '#4f46e5' },
  },
  {
    icon: <BarChart3 className="w-6 h-6" />,
    title: 'Chấm điểm, chỉ rõ Part yếu',
    desc: 'Điểm Nghe / Đọc theo thang 990. Biết mình rớt ở Part mấy để ôn cho trúng.',
    tint: { background: '#eff6ff', color: '#2563eb' },
  },
  {
    icon: <BookX className="w-6 h-6" />,
    title: 'Sổ câu sai của riêng bạn',
    desc: 'Câu nào làm sai là gom lại một chỗ. Làm đúng ở đề sau thì tự gạch khỏi sổ.',
    tint: { background: '#fef2f2', color: '#dc2626' },
  },
  {
    icon: <Layers className="w-6 h-6" />,
    title: 'Học từ bằng flashcard',
    desc: 'Lật thẻ, nghe phát âm, app nhắc ôn đúng lúc để nhớ lâu chứ không học vẹt.',
    tint: { background: '#ecfdf5', color: '#059669' },
  },
  {
    icon: <Flame className="w-6 h-6" />,
    title: 'Chuỗi ngày học, xếp hạng, huy hiệu',
    desc: 'Học liền mấy ngày là có lửa. Có bảng xếp hạng để đua vui với bạn bè.',
    tint: { background: '#fffbeb', color: '#d97706' },
  },
  {
    icon: <Compass className="w-6 h-6" />,
    title: 'Mỗi ngày mở ra là biết học gì',
    desc: 'App chỉ thẳng 3 Part đang yếu nhất, bấm vào là luyện được ngay.',
    tint: { background: '#fff7ed', color: '#ea580c' },
  },
];

const SAMPLE_TESTS = [
  {
    title: 'Đề Sprint 30 phút',
    desc: 'Đề ngắn, đủ Part 2/3/5/6/7. Bận mấy cũng ráng được một đề mỗi ngày.',
    meta: '30 phút • 19 câu',
    tag: 'Đề ngắn',
    tagCls: 'border border-orange-200 bg-orange-50 text-orange-700',
  },
  {
    title: 'Tủ Nghe 45 phút',
    desc: 'Chỉ Part 2/3/4. Nghe xong có transcript để dò lại từng câu.',
    meta: '45 phút • 13 câu',
    tag: 'Luyện nghe',
    tagCls: 'border border-sky-200 bg-sky-50 text-sky-700',
  },
  {
    title: 'Tủ Đọc 60 phút',
    desc: 'Part 5/6/7, câu nào cũng có giải thích ngữ pháp dễ hiểu.',
    meta: '60 phút • 18 câu',
    tag: 'Luyện đọc',
    tagCls: 'border border-emerald-200 bg-emerald-50 text-emerald-700',
  },
];

const DEMO_ACCOUNTS = [
  { label: 'Tài khoản bạn học', email: 'an@toeic.local', password: 'Student123!' },
  { label: 'Tài khoản quản trị', email: 'admin@toeic.local', password: 'Admin123!' },
];

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Sao chép ${text}`}
      className="p-1.5 rounded-md text-slate-400 hover:text-primary-600 hover:bg-primary-50 transition-colors"
    >
      {copied ? <Check className="w-3.5 h-3.5 text-success-600" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

export default function Landing() {
  return (
    <div className="w-full">
      {/* HERO */}
      <section className="relative overflow-hidden text-white" style={{ background: 'linear-gradient(125deg,#1e1b4b 0%,#4f46e5 42%,#7c3aed 68%,#f97316 115%)' }}>
        <div className="absolute -left-24 -top-32 h-80 w-80 rounded-full border-[36px] border-white/10" />
        <div className="absolute -right-20 -bottom-28 h-72 w-72 rounded-full border-[28px] border-amber-300/25" />
        <div className="absolute left-1/2 top-10 h-40 w-[36rem] -translate-x-1/2 rounded-full bg-orange-400/20 blur-3xl" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24 text-center">
          <span className="badge bg-white/10 text-amber-100/90 border border-white/20 font-medium">
            Miễn phí, học mỗi ngày một ít
          </span>
          <h1 className="mt-5 text-4xl sm:text-5xl font-semibold tracking-normal leading-[1.15]">
            Luyện TOEIC mỗi ngày,<br className="hidden sm:block" /> tăng điểm từ từ
          </h1>
          <p className="mt-5 max-w-2xl mx-auto text-base sm:text-lg leading-8 text-indigo-100/85 font-normal">
            Thi thử bấm giờ, chữa chi tiết tới từng Part, sổ câu sai và thẻ từ nhắc ôn —
            gom hết vào một chỗ để bạn chỉ việc mở ra học.
          </p>
          <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              to="/register"
              className="inline-flex items-center justify-center gap-2 rounded-inner bg-amber-400 px-8 py-3.5 font-semibold text-slate-950 hover:bg-amber-300 transition-colors shadow-lg shadow-orange-900/30"
            >
              Học thử miễn phí <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/login"
              className="inline-flex items-center justify-center gap-2 rounded-inner border border-white/30 px-8 py-3.5 font-semibold text-white hover:bg-white/10 transition-colors"
            >
              Mình đã có tài khoản
            </Link>
          </div>
          <div className="mt-10 flex flex-wrap justify-center gap-x-8 gap-y-3 text-sm text-indigo-100">
            {[['7', 'đề để luyện ngay'], ['130+', 'câu có giải thích'], ['7', 'part Nghe — Đọc'], ['990', 'thang điểm thi thật']].map(([num, label]) => (
              <div key={label} className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-white">{num}</span>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>
        <svg viewBox="0 0 1440 70" className="block w-full text-[#fdf6ee]" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0,40 C360,80 1080,0 1440,40 L1440,70 L0,70 Z" fill="currentColor" />
        </svg>
      </section>

      {/* TÍNH NĂNG */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
        <p className="section-label text-center">Có gì trong này?</p>
        <h2 className="mt-2 text-2xl sm:text-3xl font-semibold text-slate-900 text-center">Đủ đồ nghề để bạn tăng điểm</h2>
        <p className="text-center text-slate-500 mt-2">Không màu mè. Cái nào cũng dùng được ngay sau khi đăng ký.</p>
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map((f) => (
            <div key={f.title} className="card card-accent p-6 transition-all hover:-translate-y-1 hover:shadow-card-hover">
              <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl mb-4 shadow-sm" style={f.tint}>
                {f.icon}
              </span>
              <h3 className="font-semibold text-slate-900 text-lg">{f.title}</h3>
              <p className="text-sm text-slate-500 mt-1.5 leading-6">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 3 BƯỚC */}
      <section className="border-y border-orange-100" style={{ background: 'linear-gradient(180deg,#fff4e6,#fdf6ee)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
          <h2 className="text-2xl sm:text-3xl font-semibold text-slate-900 text-center">Mất 3 bước là học được</h2>
          <p className="text-center text-slate-500 mt-2">Đừng loay hoay setup, vào là học luôn.</p>
          <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              { icon: <UserPlus className="w-6 h-6" />, title: 'Đăng ký 30 giây', desc: 'Chỉ cần email với tên, không cần thẻ gì hết.' },
              { icon: <PenLine className="w-6 h-6" />, title: 'Làm 1 đề ngắn', desc: '30 phút là app biết bạn đang yếu Part nào.' },
              { icon: <TrendingUp className="w-6 h-6" />, title: 'Học theo gợi ý', desc: 'Mỗi ngày mở “Hôm nay học gì” là có việc sẵn.' },
            ].map((s, i) => (
              <div key={s.title} className="bg-white rounded-card border border-orange-100 p-6 text-center shadow-[0_8px_24px_rgba(120,72,20,0.08)]">
                <span className="badge mx-auto" style={{ background: i === 1 ? '#ea580c' : '#4f46e5', color: '#fff' }}>Bước {i + 1}</span>
                <span className={`mx-auto mt-4 inline-flex items-center justify-center w-12 h-12 rounded-2xl ${i === 1 ? 'bg-orange-50 text-orange-600' : i === 2 ? 'bg-emerald-50 text-emerald-600' : 'bg-indigo-50 text-indigo-600'}`}>{s.icon}</span>
                <h3 className="font-semibold text-slate-900 mt-3">{s.title}</h3>
                <p className="text-sm text-slate-500 mt-1">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ĐỀ MẪU */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
        <p className="section-label text-center">Kho đề</p>
        <h2 className="mt-2 text-2xl sm:text-3xl font-semibold text-slate-900 text-center">Đăng ký xong là có đề để làm</h2>
        <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-5">
          {SAMPLE_TESTS.map((t) => (
            <div key={t.title} className="card card-accent p-6 flex flex-col">
              <span className={`badge w-fit ${t.tagCls}`}>{t.tag}</span>
              <h3 className="font-semibold text-slate-900 text-lg mt-3">{t.title}</h3>
              <p className="text-sm text-slate-500 mt-1.5 flex-1">{t.desc}</p>
              <p className="text-xs font-semibold text-slate-400 mt-3">{t.meta}</p>
              <Link to="/register" className="btn-primary w-full mt-4">
                Đăng ký để làm bài <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* DÙNG THỬ NHANH */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-14">
        <div className="card card-peach md:p-8">
          <h2 className="font-semibold text-slate-900 text-lg">Muốn ngó trước bên trong?</h2>
          <p className="text-sm text-slate-500 mt-1">Lấy tài khoản dùng thử này đăng nhập luôn, khỏi đăng ký:</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
            {DEMO_ACCOUNTS.map((a) => (
              <div key={a.email} className="bg-white rounded-inner border border-orange-100 p-4 text-sm shadow-sm">
                <p className="font-semibold text-slate-900">{a.label}</p>
                <p className="flex items-center gap-1.5 text-slate-600 mt-1.5 font-mono text-[13px]">
                  {a.email} <CopyButton text={a.email} />
                </p>
                <p className="flex items-center gap-1.5 text-slate-600 font-mono text-[13px]">
                  {a.password} <CopyButton text={a.password} />
                </p>
              </div>
            ))}
          </div>
          <Link to="/login" className="btn-secondary mt-4">
            Qua trang đăng nhập <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* CTA CUỐI */}
      <section style={{ background: 'linear-gradient(120deg,#312e81,#6d28d9 55%,#ea580c 130%)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 text-center text-white">
          <h2 className="text-2xl sm:text-3xl font-semibold">Bắt đầu chuỗi ngày học đầu tiên hôm nay</h2>
          <p className="mt-2 text-indigo-100">Miễn phí • Không cần thẻ • Đăng ký chưa tới 1 phút</p>
          <Link
            to="/register"
            className="mt-6 inline-flex items-center justify-center gap-2 rounded-inner bg-amber-400 px-10 py-3.5 font-semibold text-slate-950 hover:bg-amber-300 transition-colors shadow-lg"
          >
            Tạo tài khoản ngay <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>
    </div>
  );
}
