import { useEffect, useState } from 'react';
import { accountKey } from '../lib/account-storage';

export default function VoicePicker() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selected, setSelected] = useState(() => {
    try { return localStorage.getItem(accountKey('toeic-voice')) ?? ''; } catch { return ''; }
  });
  useEffect(() => {
    if (!window.speechSynthesis) return;
    const load = () => setVoices(window.speechSynthesis.getVoices().filter((voice) => voice.lang.toLowerCase().startsWith('en')));
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);
  if (!voices.length) return null;
  return <label className="flex flex-wrap items-center gap-2 text-sm">
    Giọng đọc tiếng Anh
    <select className="input w-auto max-w-full" value={selected} onChange={(event) => {
      setSelected(event.target.value);
      try { localStorage.setItem(accountKey('toeic-voice'), event.target.value); } catch { /* Device storage is unavailable. */ }
    }}>
      <option value="">Mặc định của trình duyệt</option>
      {voices.map((voice) => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} · {voice.lang}</option>)}
    </select>
  </label>;
}
