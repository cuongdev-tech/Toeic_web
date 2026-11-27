import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { accountKey, currentAccountId } from '../lib/account-storage';
import { fetchApi } from '../lib/api';
import { vnDateKey } from '../lib/daily';

export interface ReminderPreference {
  enabled: boolean;
  time: string;
  channel: 'IN_APP' | 'BROWSER';
  kind?: 'DAILY' | 'VOCAB';
}

const vietnamTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export default function StudyReminder() {
  const { pathname } = useLocation();
  const account = currentAccountId();
  const inExam = /^\/tests\/[^/]+\/room$/.test(pathname);
  const [banner, setBanner] = useState<{ account: string; title: string; href: string } | null>(null);

  useEffect(() => {
    if (!account || inExam) return;
    let active = true;
    let checking = false;
    const check = async () => {
      if (checking || !active || navigator.onLine === false) return;
      const today = vnDateKey();
      const key = accountKey('toeicStudyReminderShown');
      try { if (localStorage.getItem(key) === today) return; } catch { /* browser storage can be unavailable */ }
      checking = true;
      try {
        const { data } = await fetchApi('/study/reminder');
        const preference: ReminderPreference | null = data.preference;
        if (!active || currentAccountId() !== account || !preference?.enabled ||
            vietnamTime.format(new Date()) < preference.time) return;
        const vocab = preference.kind === 'VOCAB';
        if (vocab ? !data.dueVocabs : data.dailyDone) return;
        const title = vocab ? `Có ${data.dueVocabs} từ đến hạn ôn.` : 'Đến giờ luyện TOEIC.';
        const href = vocab ? '/vocab' : '/study-plan';
        try { localStorage.setItem(key, today); } catch { /* banner stays available this page */ }
        if (preference.channel === 'BROWSER' && 'Notification' in window && Notification.permission === 'granted') {
          try {
            const notification = new Notification(title, { body: vocab ? 'Mở sổ từ để ôn tập.' : 'Mở lộ trình để xem việc cần làm hôm nay.' });
            notification.onclick = () => { window.focus(); window.location.assign(href); };
            return;
          } catch { /* use banner */ }
        }
        setBanner({ account, title, href });
      } catch { /* retry at next interval */ }
      finally { checking = false; }
    };
    void check();
    const interval = window.setInterval(check, 60_000);
    window.addEventListener('toeic-reminder-changed', check);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('toeic-reminder-changed', check);
    };
  }, [account, inExam]);

  if (!account || !banner || banner.account !== account || inExam) return null;
  return <div className="sticky top-0 z-30 flex flex-wrap items-center justify-center gap-3 bg-amber-100 p-3 text-sm text-amber-950" role="status">
    <span>{banner.title}</span>
    <Link className="font-semibold underline" to={banner.href} onClick={() => setBanner(null)}>{banner.href === '/vocab' ? 'Mở sổ từ' : 'Mở lộ trình'}</Link>
    <button type="button" className="underline" onClick={() => setBanner(null)}>Đóng</button>
  </div>;
}
