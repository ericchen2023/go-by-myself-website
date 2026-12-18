import { el } from './dom.js';
import { icon } from './icon.js';

const films = [
  {
    hash: '#overview', source: '/media/overview', name: '專題介紹', duration: '03:58',
    title: '自走車怎麼完成一次投遞？',
    description: '跟著一份公文，看看網站如何派車、自走車怎麼認路，以及收件人如何驗證開鎖。',
    chapters: [
      { start: 0, title: '一份公文的旅程' },
      { start: 26, title: '網站叫車與雲端派車' },
      { start: 75, title: '花創接件與雙層後艙' },
      { start: 102, title: '自走車怎麼認路' },
      { start: 172, title: '地圖更新與開鎖取件' },
      { start: 221, title: '實測成果與展望' }
    ]
  },
  {
    hash: '#film', source: '/media/huachuang', name: '流程展示', duration: '01:25',
    title: '從大門寄件到側門取件',
    description: '在花創展場的模擬路線上，跟著寄件人選站、放件，再換收件人輸入取件碼。',
    chapters: [
      { start: 0, title: '選擇站點與填寫資料' },
      { start: 27.5, title: '呼叫車輛與放入物品' },
      { start: 45, title: '追蹤車輛到側門' },
      { start: 55, title: '驗證取件碼與取件' }
    ]
  }
];

/** @param {number} seconds */
function timestamp(seconds) {
  return [seconds / 60, seconds % 60].map((value) => String(Math.floor(value)).padStart(2, '0')).join(':');
}

/** @param {typeof films[number]} film */
function player(film) {
  const { name, title, duration, source, chapters } = film;
  const video = el('video', {
    controls: true, playsinline: true, preload: 'none', tabindex: 0, 'aria-label': title
  });
  const cover = el('button', { className: 'film-cover', type: 'button', 'aria-label': `播放${name}，${duration}`, onclick: () => play() },
    el('img', { src: source + '.webp', alt: '', width: 1280, height: 720, loading: 'lazy' }),
    el('span', { className: 'film-play' }, icon('play'), '播放影片'),
    el('span', { className: 'film-duration' }, duration)
  );
  const screen = el('div', { className: 'film-screen' }, cover);
  const notice = el('p', { className: 'film-notice', role: 'status' });
  const cues = chapters.map(({ start, title }) => el('button', {
    type: 'button', onclick: () => play(start)
  }, el('span', {}, timestamp(start)), title, icon('play')));

  function updateChapter() {
    const time = video.currentTime;
    cues.forEach((cue, i) => {
      const active = time >= chapters[i].start && time < (chapters[i + 1]?.start ?? Infinity);
      if (active && !video.ended && !video.error) cue.setAttribute('aria-current', 'step');
      else cue.removeAttribute('aria-current');
    });
  }
  video.addEventListener('timeupdate', updateChapter);
  video.addEventListener('ended', updateChapter);
  video.addEventListener('error', () => {
    if (!video.isConnected) return;
    const focused = document.activeElement === video;
    screen.replaceChildren(cover);
    if (focused) cover.focus({ preventScroll: true });
    updateChapter();
    notice.replaceChildren('影片暫時無法播放，請重試或', el('a', { href: source + '.mp4', download: true }, '下載影片'), '。');
  });

  /** @param {number} [start] */
  function play(start) {
    notice.replaceChildren();
    if (!video.isConnected) {
      video.replaceChildren(el('track', {
        kind: 'captions', srclang: 'zh-TW', label: '繁體中文', src: source + '.vtt', default: film.hash === '#overview'
      }));
      screen.replaceChildren(video);
      video.src = source + '.mp4';
    }
    if (start !== undefined) video.currentTime = start;
    video.focus({ preventScroll: true });
    screen.scrollIntoView({ block: 'center' });
    video.play().catch((error) => {
      if (error.name === 'NotAllowedError') notice.textContent = '請按播放器中的播放鍵繼續。';
    });
  }

  function stop() {
    if (!video.isConnected) return;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  const view = el('div', { className: 'film-view', id: 'film-view' },
    el('div', { className: 'film-player' }, screen, notice),
    el('div', { className: 'film-details' },
      el('div', { 'aria-live': 'polite' },
        el('h3', {}, title),
        el('p', {}, film.description)
      ),
      el('div', { className: 'film-chapters', role: 'group', 'aria-label': '選擇影片章節' }, ...cues)
    )
  );
  return { view, play, stop };
}

export function walkthrough() {
  const linked = films.find((film) => location.hash === film.hash);
  // Keep the same player when session or site data redraws the home screen.
  const current = document.getElementById('film');
  const button = document.querySelector('.film-trigger');
  if (current && button) {
    const choice = linked && current.querySelector(`button[data-film="${linked.hash}"][aria-pressed="false"]`);
    if (choice instanceof HTMLButtonElement) choice.click();
    return { section: current, trigger: button };
  }

  let selected = linked ?? films[0];
  let active = player(selected);
  const trigger = el('button', { className: 'button film-trigger', type: 'button', 'aria-controls': 'film', onclick: () => active.play() },
    icon('play'), '觀看影片', el('span', {}, `${films.length} 部`));
  const choices = films.map((film) => el('button', {
    type: 'button', 'data-film': film.hash, 'aria-pressed': String(film === selected), 'aria-controls': 'film-view',
    onclick: () => {
      if (film === selected) return;
      active.stop();
      selected = film;
      const next = player(film);
      active.view.replaceWith(next.view);
      active = next;
      choices.forEach((choice, index) => choice.setAttribute('aria-pressed', String(films[index] === film)));
      if (location.hash !== film.hash) history.replaceState(history.state, '', film.hash);
    }
  }, el('span', { className: 'film-thumb' },
    el('img', { src: film.source + '.webp', alt: '', loading: 'lazy', width: 1280, height: 720 })
  ),
  el('span', {}, film.name, el('small', {}, film.duration)), icon('check')));
  const section = el('section', { id: 'film', className: 'film', 'aria-labelledby': 'film-title' },
    el('div', { className: 'film-header' },
      el('h2', { id: 'film-title' }, '影片專區'),
      el('div', { className: 'film-choices', role: 'group', 'aria-label': '選擇影片' }, ...choices)
    ),
    active.view
  );
  if (linked) {
    document.fonts.ready.then(() => requestAnimationFrame(() => {
      if (section.isConnected && location.hash === linked.hash) section.scrollIntoView({ behavior: 'instant', block: 'center' });
    }));
  }
  return { section, trigger };
}
