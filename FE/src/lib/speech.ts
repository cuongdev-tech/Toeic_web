import { accountKey } from './account-storage';
/**
 * Phát âm tiếng Anh dùng chung (Đợt D) — gom từ Vocab/VocabQuiz/VocabMatch/
 * ListeningPractice/WordContextPanel/TopicExplorer (6 bản copy).
 * Luôn cancel câu đang đọc dở (tránh chồng tiếng) và ép giọng en-US.
 */

export function speakEnglish(text: string, rate = 1): void {
  try {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    try {
      const uri = localStorage.getItem(accountKey('toeic-voice'));
      const voice = window.speechSynthesis.getVoices().find((item) => item.voiceURI === uri);
      if (voice) { u.voice = voice; u.lang = voice.lang; }
    } catch { /* Keep browser default. */ }
    u.rate = rate;
    window.speechSynthesis.speak(u);
  } catch { /* bỏ qua */ }
}

export function stopSpeaking(): void {
  try {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  } catch { /* bỏ qua */ }
}
