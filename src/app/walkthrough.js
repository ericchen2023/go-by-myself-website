import { el } from './dom.js';
import { icon } from './icon.js';

const film = '/media/huachuang.mp4';
const chapters = [
  { start: 0, title: '選擇站點與填寫資料' },
  { start: 27.5, title: '呼叫車輛與放入物品' },
  { start: 45, title: '追蹤車輛到側門' },
  { start: 55, title: '驗證取件碼與取件' }
];

export function walkthrough() {
  // A site catalogue or session update can redraw the home screen during playback.
  const current = document.getElementById('film');
  const button = document.querySelector('.film-trigger');
  if (current && button) return { section: current, trigger: button };

  const video = el('video', {
    controls: true, playsinline: true, preload: 'none', tabindex: 0,
    'aria-label': '花創展場寄件與取件操作影片'
  }, el('track', { kind: 'captions', srclang: 'zh-TW', label: '繁體中文', src: '/media/huachuang.vtt' }));
  const cover = el('button', { className: 'film-cover', type: 'button', 'aria-label': '播放流程影片，1 分 25 秒', onclick: () => play() },
    el('img', { src: '/media/huachuang.webp', alt: '', width: 1280, height: 720, loading: 'lazy' }),
    el('span', { className: 'film-play' }, icon('play'), '播放影片'),
    el('span', { className: 'film-duration' }, '01:25')
  );
  const screen = el('div', { className: 'film-screen' }, cover);
  const notice = el('p', { className: 'film-notice', role: 'status' });
  const cues = chapters.map(({ start, title }) => el('button', {
    type: 'button', onclick: () => play(start)
  }, el('span', {}, `00:${String(Math.floor(start)).padStart(2, '0')}`), title, icon('play')));

  function updateChapter() {
    const time = video.currentTime;
    cues.forEach((cue, i) => {
      const active = time >= chapters[i].start && time < (chapters[i + 1]?.start ?? Infinity);
      if (active && !video.ended) cue.setAttribute('aria-current', 'step');
      else cue.removeAttribute('aria-current');
    });
  }
  video.addEventListener('timeupdate', updateChapter);
  video.addEventListener('ended', updateChapter);
  video.addEventListener('error', () => {
    screen.replaceChildren(cover);
    notice.replaceChildren('影片暫時無法播放，請重試或', el('a', { href: film, download: true }, '下載影片'), '。');
  });

  /** @param {number} [start] */
  function play(start) {
    notice.replaceChildren();
    if (!video.isConnected) {
      screen.replaceChildren(video);
      video.src = film;
    }
    if (start !== undefined) video.currentTime = start;
    video.focus({ preventScroll: true });
    screen.scrollIntoView({ block: 'center' });
    video.play().catch((error) => {
      if (error.name === 'NotAllowedError') notice.textContent = '請按播放器中的播放鍵繼續。';
    });
  }

  const section = el('section', { id: 'film', className: 'film', 'aria-labelledby': 'film-title' },
    el('div', { className: 'film-intro' },
      el('span', { className: 'film-label' }, '花創展場', icon('arrow'), '流程影片'),
      el('h2', { id: 'film-title' }, '從大門寄件到側門取件'),
      el('p', {}, '用 85 秒看完寄件與取件的模擬操作。')
    ),
    el('div', { className: 'film-player' }, screen, notice),
    el('div', { className: 'film-chapters', role: 'group', 'aria-label': '選擇影片章節' }, ...cues)
  );
  const trigger = el('button', { className: 'button film-trigger', type: 'button', 'aria-controls': 'film', onclick: () => play() },
    icon('play'), '觀看影片', el('span', {}, '1:25'));
  // A README link can arrive before the app and its fonts have finished laying out.
  if (location.hash === '#film') {
    document.fonts.ready.then(() => requestAnimationFrame(() => {
      if (section.isConnected && location.hash === '#film') section.scrollIntoView({ behavior: 'instant', block: 'center' });
    }));
  }
  return { section, trigger };
}
