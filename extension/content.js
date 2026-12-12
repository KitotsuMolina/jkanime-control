(() => {
  if (globalThis.__jkAnimeControlInjected) return;
  globalThis.__jkAnimeControlInjected = true;
  const ROOT = location.origin;
  let schedule = [];
  let searchResults = [];
  let query = '';
  let busy = false;
  let error = '';
  let fullscreen = false;

  const fullscreenStyle = document.createElement('style');
  fullscreenStyle.textContent = `
    html.jk-control-fullscreen, html.jk-control-fullscreen body { overflow: hidden !important; }
    html.jk-control-fullscreen #video_box {
      position: fixed !important; inset: 0 !important; z-index: 2147483647 !important;
      width: 100vw !important; height: 100vh !important; margin: 0 !important;
      padding: 0 !important; background: #000 !important; display: block !important;
    }
    html.jk-control-fullscreen #video_box iframe {
      position: absolute !important; inset: 0 !important; width: 100% !important;
      height: 100% !important; margin: 0 !important; border: 0 !important;
    }`;
  (document.head || document.documentElement).append(fullscreenStyle);
  const setFullscreen = enabled => {
    if (enabled && !document.querySelector('#video_box iframe'))
      throw new Error('Abre primero un reproductor de este episodio.');
    fullscreen = enabled;
    document.documentElement.classList.toggle('jk-control-fullscreen', enabled);
  };

  const text = node => (node?.textContent || '').trim().replace(/\s+/g, ' ');
  const safeUrl = raw => {
    try {
      const url = new URL(raw, ROOT);
      return url.origin === ROOT && /^https:$/.test(url.protocol) ? url.href : null;
    } catch (_) { return null; }
  };
  const safeImage = raw => {
    if (typeof raw !== 'string' || !raw.trim()) return '';
    try { const url = new URL(raw, ROOT); return url.protocol === 'https:' ? url.href : ''; }
    catch (_) { return ''; }
  };
  const imageFrom = node => {
    if (!node) return '';
    const image = node.matches?.('img') ? node : node.querySelector?.('img');
    const candidate = image?.getAttribute('data-src') || image?.getAttribute('data-setbg') ||
      image?.getAttribute('src') || node.getAttribute?.('data-setbg') ||
      node.querySelector?.('[data-setbg]')?.getAttribute('data-setbg');
    if (candidate) return safeImage(candidate);
    const background = node.style?.backgroundImage || node.querySelector?.('[style*="background-image"]')?.style.backgroundImage || '';
    return safeImage(background.match(/url\(["']?([^"')]+)/)?.[1]);
  };
  const route = () => {
    const parts = location.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && /^\d+$/.test(parts[1])) return 'episode';
    if (parts.length >= 1 && (parts.length === 1 || (parts.length === 2 && /^pag\d+$/.test(parts[1]))) &&
        !['horario', 'buscar', 'directorio', 'comunidad'].includes(parts[0])) return 'anime';
    return 'other';
  };
  const animeUrl = () => {
    const link = document.querySelector('.anime_slug a[href], .video-info a[href], .anime_pic a[href]');
    if (route() === 'episode') return ROOT + '/' + location.pathname.split('/').filter(Boolean)[0] + '/';
    return route() === 'anime' ? ROOT + '/' + location.pathname.split('/').filter(Boolean)[0] + '/' : safeUrl(link?.href);
  };
  const animeTitle = () => {
    if (route() === 'episode') {
      const h1 = text(document.querySelector('h1'));
      return h1.replace(/^Episodio\s+\d+\s*-\s*/i, '') || document.title.split(' - ')[0];
    }
    return text(document.querySelector('.anime_info h3, .anime__details__title h3, .anime__details__title h2, h1')) || document.title.split(' - ')[0];
  };
  const episodes = () => {
    const nodes = document.querySelectorAll('#episodes-content li a[href], #episodes-content .epcontent a[href]');
    const seen = new Set();
    return Array.from(nodes).map(link => {
      const href = safeUrl(link.href);
      const number = Number(link.closest('[data-num], [data-number]')?.getAttribute('data-num') ||
        link.closest('[data-number]')?.getAttribute('data-number') ||
        href?.match(/\/(\d+)\/?$/)?.[1]);
      return {number, url: href, image: imageFrom(link) || imageFrom(link.closest('li'))};
    }).filter(item => item.number > 0 && item.url && !seen.has(item.number) && seen.add(item.number));
  };
  const player = () => {
    let video = document.querySelector('video');
    if (!video) {
      try { video = document.querySelector('#video_box iframe')?.contentDocument?.querySelector('video'); }
      catch (_) {}
    }
    if (!video) return {available: false};
    return {available: true, paused: video.paused, time: Math.floor(video.currentTime || 0),
      duration: Math.floor(video.duration || 0), volume: video.volume};
  };
  const commentsLink = (title, currentEpisode) => {
    for (const script of document.scripts) {
      const source = script.textContent || '';
      const encodedTitle = source.match(/let page_title\s*=\s*["']([^"']+)["']/)?.[1];
      const encodedUrl = source.match(/let page_url\s*=\s*["']([^"']+)["']/)?.[1];
      if (encodedTitle && encodedUrl) return 'https://login.jkanime.net/api/comentarios?titulo=' + encodedTitle + '&url=' + encodedUrl;
    }
    return 'https://login.jkanime.net/api/comentarios?titulo=' +
      encodeURIComponent(title + (currentEpisode ? ' - ' + currentEpisode : '')) +
      '&url=' + encodeURIComponent(location.href.split('?')[0]);
  };
  const snapshot = () => {
    const kind = route();
    const currentEpisode = kind === 'episode' ? Number(location.pathname.split('/').filter(Boolean)[1]) : 0;
    const pageSelect = document.querySelector('select.anime__pagination');
    const page = Number(pageSelect?.value?.replace('#pag', '')) || 1;
    const servers = Array.from(document.querySelectorAll('#collapseServers .servers')).map((node, index) => ({
      id: node.dataset.id || String(index), name: text(node),
      active: node.classList.contains('active') || node.classList.contains('activo')
    })).filter(item => item.name);
    const currentUrl = animeUrl();
    const title = animeTitle();
    const animeImage = imageFrom(document.querySelector('.video_t, .anime_slug, .anime__details__pic, .anime_pic')) ||
      safeImage(document.querySelector('meta[property="og:image"]')?.content);
    const commentsUrl = currentUrl ? commentsLink(title, currentEpisode) : '';
    return {kind, pageUrl: location.href, animeUrl: currentUrl, animeTitle: title, animeImage, fullscreen,
      currentEpisode, servers, episodes: episodes(), episodePage: page,
      episodePages: pageSelect?.options.length || 1, commentsUrl,
      schedule, searchResults, query, busy, error, player: player(), updatedAt: Date.now()};
  };
  const heartbeat = () => {
    try { chrome.runtime.sendMessage({type: 'JK_STATE', state: snapshot()}).catch(() => {}); }
    catch (_) {}
  };
  const loadSchedule = async () => {
    const response = await fetch(ROOT + '/horario/', {credentials: 'include'});
    if (!response.ok) throw new Error('No se pudo cargar el horario.');
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    schedule = Array.from(doc.querySelectorAll('.box.semana')).map(section => ({
      day: text(section.querySelector('h2')).replace(/^[^\p{L}]*/u, ''),
      anime: Array.from(section.querySelectorAll('.cajas > .box.img')).map(card => ({
        title: card.getAttribute('title') || text(card.querySelector('h3')),
        url: safeUrl(card.querySelector('a[href]')?.href),
        latest: text(card.querySelector('.last')), image: imageFrom(card)
      })).filter(item => item.url)
    })).filter(item => item.day && item.anime.length);
  };
  const loadSearch = async value => {
    query = value.trim().slice(0, 100);
    if (!query) { searchResults = []; return; }
    const response = await fetch(ROOT + '/buscar?q=' + encodeURIComponent(query), {credentials: 'include'});
    if (!response.ok) throw new Error('No se pudo buscar el anime.');
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    searchResults = Array.from(doc.querySelectorAll('.anime__item h5 a[href]')).slice(0, 40)
      .map(link => ({title: text(link), url: safeUrl(link.href),
        image: imageFrom(link.closest('.anime__item'))})).filter(item => item.url);
  };
  const run = async command => {
    const type = command?.type;
    if (type === 'server') {
      const node = Array.from(document.querySelectorAll('#collapseServers .servers'))
        .find(item => item.dataset.id === String(command.id));
      if (!node) throw new Error('Servidor no disponible.');
      node.click();
    } else if (type === 'episode') {
      const number = Number(command.number);
      const base = animeUrl();
      if (!base || !Number.isInteger(number) || number < 1) throw new Error('Capítulo no válido.');
      location.href = base + number + '/';
    } else if (type === 'episodePage') {
      const select = document.querySelector('select.anime__pagination');
      const page = Number(command.page);
      if (!select || !Number.isInteger(page) || page < 1 || page > select.options.length) throw new Error('Página no disponible.');
      const option = Array.from(select.options).find(item => Number(item.value.replace('#pag', '')) === page);
      if (!option) throw new Error('Página no disponible.');
      select.value = option.value;
      select.dispatchEvent(new Event('change', {bubbles: true}));
    } else if (type === 'anime') {
      const url = safeUrl(command.url);
      if (!url || !/^\/[a-z0-9][a-z0-9-]*\/$/i.test(new URL(url).pathname)) throw new Error('Anime no válido.');
      location.href = url;
    } else if (type === 'navigate') {
      const allowed = ['/', '/directorio/', '/horario/', '/comunidad/', '/estrenos/', '/top/'];
      if (!allowed.includes(command.path)) throw new Error('Sección no válida.');
      location.href = ROOT + command.path;
    } else if (type === 'back') history.back();
    else if (type === 'reload') location.reload();
    else if (type === 'scroll') window.scrollBy({top: Number(command.y) || 0, behavior: 'smooth'});
    else if (type === 'search') await loadSearch(String(command.query || ''));
    else if (type === 'schedule') await loadSchedule();
    else if (type === 'player') {
      if (command.action === 'fullscreen') { setFullscreen(Boolean(command.value)); return; }
      let video = document.querySelector('video');
      if (!video) {
        try { video = document.querySelector('#video_box iframe')?.contentDocument?.querySelector('video'); }
        catch (_) {}
      }
      if (!video) throw new Error('Este servidor no permite controlar el reproductor desde la extensión.');
      if (command.action === 'play' || (command.action === 'toggle' && video.paused)) {
        let timer;
        try {
          await Promise.race([video.play(), new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('El vídeo aún no está listo.')), 4000);
          })]);
        } finally { clearTimeout(timer); }
      } else if (command.action === 'pause' || command.action === 'toggle') video.pause();
      else if (command.action === 'seek' && Number.isFinite(Number(command.value))) video.currentTime = Math.max(0, Math.min(video.duration || Infinity, Number(command.value)));
      else if (command.action === 'skip' && Number.isFinite(Number(command.value))) video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + Number(command.value)));
      else if (command.action === 'volume' && Number.isFinite(Number(command.value))) video.volume = Math.max(0, Math.min(1, Number(command.value)));
      else if (command.action === 'mute') video.muted = !video.muted;
      else if (command.action === 'rate' && Number.isFinite(Number(command.value))) video.playbackRate = Math.max(0.25, Math.min(4, Number(command.value)));
      else throw new Error('Acción del reproductor no válida.');
    }
  };
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type !== 'JK_COMMAND') return;
    busy = true; error = '';
    run(message.command).catch(e => { error = e.message || String(e); })
      .finally(() => { busy = false; heartbeat(); sendResponse({ok: !error, error}); });
    return true;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && fullscreen) {
      setFullscreen(false);
      heartbeat();
      chrome.runtime.sendMessage({type: 'JK_FULLSCREEN_EXIT'}).catch(() => {});
    }
  });
  heartbeat();
  setInterval(heartbeat, 1500);
})();
