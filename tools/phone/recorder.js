// Runs inside the page on a real phone, before the game's own code. It writes down what the phone
// does (touches, sensors, frames, sound, permissions, errors, layout) and sends it to lab.mjs.
// Nothing here is part of the game: only pages opened through the lab get this script.
(() => {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const t0 = performance.now();
  const at = (time = performance.now()) => Math.round((time - t0) * 10) / 10;
  const n1 = (v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : null);
  const n2 = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : null);

  // --- Sending ---
  let batch = [];
  const log = (kind, data = {}, time) => {
    batch.push({ k: kind, t: at(time), ...data });
    if (batch.length > 4000) batch.splice(0, 1000);
  };
  const flush = (last = false) => {
    if (batch.length === 0) return;
    const body = JSON.stringify({ id, events: batch });
    batch = [];
    if (last && navigator.sendBeacon) navigator.sendBeacon('/__lab/log', body);
    else fetch('/__lab/log', { method: 'POST', body, keepalive: body.length < 60000 }).catch(() => {});
  };
  setInterval(flush, 1000);
  addEventListener('pagehide', () => flush(true));

  // --- The device ---
  const safeArea = () => {
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);height:100dvh;';
    document.documentElement.append(probe);
    const s = getComputedStyle(probe);
    const out = { top: s.paddingTop, right: s.paddingRight, bottom: s.paddingBottom, left: s.paddingLeft, dvh: probe.getBoundingClientRect().height };
    probe.remove();
    return out;
  };
  const sizes = () => ({
    inner: [innerWidth, innerHeight],
    client: [document.documentElement.clientWidth, document.documentElement.clientHeight],
    screen: [screen.width, screen.height],
    dpr: devicePixelRatio,
    vv: window.visualViewport ? [n1(visualViewport.width), n1(visualViewport.height), n2(visualViewport.scale), n1(visualViewport.offsetTop)] : null,
    angle: screen.orientation?.angle ?? null,
    orientation: window.orientation ?? null,
    safe: safeArea(),
  });
  const asks = (source) => typeof window[source]?.requestPermission;
  log('device', {
    ua: navigator.userAgent,
    langs: navigator.languages,
    touch: navigator.maxTouchPoints,
    secure: isSecureContext,
    standalone: navigator.standalone ?? null,
    calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
    asksOrientation: asks('DeviceOrientationEvent'),
    asksMotion: asks('DeviceMotionEvent'),
    audioSession: navigator.audioSession?.type ?? null,
    speech: 'speechSynthesis' in window,
    wakeLock: 'wakeLock' in navigator,
    vibrate: 'vibrate' in navigator,
    cores: navigator.hardwareConcurrency ?? null,
  });
  addEventListener('load', () => log('sizes', sizes()));
  for (const type of ['resize', 'orientationchange']) addEventListener(type, () => log('sizes', { why: type, ...sizes() }));
  window.visualViewport?.addEventListener('resize', () => log('sizes', { why: 'visualViewport', ...sizes() }));
  document.addEventListener('visibilitychange', () => log('visible', { state: document.visibilityState }));
  for (const type of ['pageshow', 'pagehide', 'blur', 'focus']) addEventListener(type, () => log('page', { type }));
  addEventListener('scroll', () => log('scroll', { x: scrollX, y: scrollY }), { passive: true, capture: true });

  // --- Things going wrong ---
  addEventListener('error', (e) => log('error', { message: String(e.message), where: `${e.filename}:${e.lineno}:${e.colno}`, stack: e.error?.stack?.slice(0, 900) }));
  addEventListener('unhandledrejection', (e) => log('rejection', { reason: String(e.reason?.stack ?? e.reason).slice(0, 900) }));
  for (const level of ['error', 'warn']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      log(`console.${level}`, { text: args.map(String).join(' ').slice(0, 600) });
      original(...args);
    };
  }

  // --- Fingers ---
  const describe = (node) => {
    const element = node instanceof Element ? node.closest('[data-card],button,input,.fan,.hand-map,.felt,.sheet,.me') ?? node : null;
    if (!element) return null;
    if (element.dataset?.card) return `card ${element.getAttribute('aria-label')}`;
    return `${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0]} ${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 14)}`.trim();
  };
  const lastMove = new Map();
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture']) {
    addEventListener(
      type,
      (e) => {
        if (type === 'pointermove') {
          if (e.pointerType === 'mouse' && e.buttons === 0) return;
          if (e.timeStamp - (lastMove.get(e.pointerId) ?? -99) < 15) return;
          lastMove.set(e.pointerId, e.timeStamp);
        }
        log(type, { id: e.pointerId, by: e.pointerType, x: n1(e.clientX), y: n1(e.clientY), on: type === 'pointermove' ? undefined : describe(e.target), late: n1(performance.now() - e.timeStamp) }, e.timeStamp);
      },
      { capture: true, passive: true },
    );
  }
  for (const type of ['touchstart', 'touchend', 'touchcancel', 'click', 'contextmenu', 'gesturestart', 'dblclick', 'selectstart']) {
    addEventListener(
      type,
      (e) =>
        log(type, {
          n: e.touches?.length,
          detail: type === 'click' ? e.detail : undefined,
          on: describe(e.target),
          trusted: e.isTrusted,
          active: navigator.userActivation?.isActive ?? null,
          prevented: e.defaultPrevented,
          cancelable: e.cancelable,
        }, e.timeStamp),
      { capture: true, passive: true },
    );
  }

  // --- What came of it: which cards are in the hand and which are picked, the moment that changes ---
  let lastHand = '';
  new MutationObserver(() => {
    const cards = [...document.querySelectorAll('.fan-card')];
    const picked = cards.filter((card) => card.getAttribute('aria-pressed') === 'true').map((card) => card.getAttribute('aria-label'));
    const hand = JSON.stringify([cards.length, picked]);
    if (hand === lastHand) return;
    lastHand = hand;
    log('hand', { cards: cards.length, picked });
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed'] });

  // --- Sensors ---
  let lastLean = -99;
  addEventListener('deviceorientation', (e) => {
    const now = performance.now();
    if (now - lastLean < 45) return;
    lastLean = now;
    log('lean', { a: n1(e.alpha), b: n1(e.beta), g: n1(e.gamma) });
  });
  addEventListener('devicemotion', (e) => {
    const a = e.acceleration;
    const g = e.accelerationIncludingGravity;
    const r = e.rotationRate;
    log('move', { a: a && [n2(a.x), n2(a.y), n2(a.z)], g: g && [n2(g.x), n2(g.y), n2(g.z)], r: r && [n1(r.alpha), n1(r.beta), n1(r.gamma)], i: n1(e.interval) });
  });
  for (const name of ['DeviceOrientationEvent', 'DeviceMotionEvent']) {
    const original = window[name]?.requestPermission;
    if (typeof original !== 'function') continue;
    window[name].requestPermission = function requestPermission() {
      const asked = performance.now();
      log('ask', { name, active: navigator.userActivation?.isActive ?? null });
      return original.call(window[name]).then(
        (answer) => (log('answer', { name, answer, after: n1(performance.now() - asked) }), answer),
        (problem) => {
          log('answer', { name, problem: `${problem?.name}: ${problem?.message}`, after: n1(performance.now() - asked) });
          throw problem;
        },
      );
    };
  }

  // --- Sound ---
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (Audio) {
    const Watched = class extends Audio {
      constructor(...args) {
        super(...args);
        log('audio', { made: true, state: this.state, rate: this.sampleRate });
        this.addEventListener('statechange', () => log('audio', { state: this.state }));
        window.__labAudio = this;
      }
      resume() {
        const before = this.state;
        return super.resume().then(
          () => log('audio', { resume: 'ok', before, state: this.state }),
          (problem) => {
            log('audio', { resume: String(problem), before, state: this.state });
            throw problem;
          },
        );
      }
    };
    if (window.AudioContext) window.AudioContext = Watched;
    else window.webkitAudioContext = Watched;
  }
  if ('speechSynthesis' in window) {
    const synth = window.speechSynthesis;
    const speak = synth.speak.bind(synth);
    synth.speak = (line) => {
      const said = performance.now();
      const text = line.text;
      log('speak', { text, lang: line.lang, voice: line.voice?.name ?? null, volume: line.volume, pending: synth.pending, speaking: synth.speaking, paused: synth.paused, active: navigator.userActivation?.isActive ?? null });
      for (const type of ['start', 'end', 'error']) line.addEventListener(type, (e) => log('spoke', { type, text, after: n1(performance.now() - said), why: e.error }));
      speak(line);
    };
    const voices = () => log('voices', { list: synth.getVoices().filter((v) => /^(zh|yue|cmn|en)/i.test(v.lang)).map((v) => `${v.name}|${v.lang}${v.default ? '|default' : ''}`).slice(0, 60) });
    synth.addEventListener?.('voiceschanged', voices);
    addEventListener('load', voices);
  }

  // --- What the server and the page said to each other ---
  const Socket = window.WebSocket;
  window.WebSocket = class extends Socket {
    constructor(url, ...rest) {
      super(url, ...rest);
      if (String(url).includes('/__lab/')) return;
      log('ws', { event: 'made' });
      this.addEventListener('open', () => log('ws', { event: 'open' }));
      this.addEventListener('close', (e) => log('ws', { event: 'close', code: e.code, reason: e.reason, clean: e.wasClean }));
      this.addEventListener('message', (e) => {
        const msg = JSON.parse(String(e.data));
        if (msg.token) msg.token = '(hidden)';
        log('in', { msg });
      });
    }
    send(data) {
      if (!String(this.url).includes('/__lab/')) {
        const msg = JSON.parse(String(data));
        if (msg.token) msg.token = '(hidden)';
        log('out', { msg });
      }
      super.send(data);
    }
  };

  // --- Frames ---
  let previous = 0;
  let frames = [];
  let second = performance.now();
  const frame = (now) => {
    if (previous) frames.push(now - previous);
    previous = now;
    if (now - second >= 1000) {
      const sorted = [...frames].sort((a, b) => a - b);
      log('frames', {
        n: frames.length,
        median: n1(sorted[Math.floor(sorted.length / 2)]),
        p95: n1(sorted[Math.floor(sorted.length * 0.95)]),
        worst: n1(sorted.at(-1)),
        over25: frames.filter((gap) => gap > 25).length,
        over50: frames.filter((gap) => gap > 50).length,
      });
      frames = [];
      second = now;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // --- What is on the screen, whenever it changes ---
  const box = (element) => {
    const r = element.getBoundingClientRect();
    return [n1(r.x), n1(r.y), n1(r.width), n1(r.height)];
  };
  const look = () => {
    const out = {};
    for (const name of ['bar', 'felt', 'me', 'status', 'hint', 'hand-map', 'fan', 'actions', 'trick-caption', 'sheet', 'toasts', 'page-body']) {
      const element = document.querySelector(`.${name}`);
      if (element) out[name] = box(element);
    }
    out.rivals = [...document.querySelectorAll('.rival')].map((e) => [e.dataset.place, ...box(e.querySelector('.rival-hand')), ...box(e.querySelector('.rival-tag'))]);
    out.cards = [...document.querySelectorAll('.fan-card')].map((e) => [Number(e.dataset.card), ...box(e), e.getAttribute('aria-pressed') === 'true' ? 1 : 0]);
    out.buttons = [...document.querySelectorAll('.actions button')].map((e) => [e.textContent, ...box(e), e.disabled ? 0 : 1]);
    out.says = ['status-text', 'hint', 'trick-caption', 'toast'].map((name) => document.querySelector(`.${name}`)?.textContent ?? null);
    out.focus = document.querySelector('.hand-map')?.style.getPropertyValue('--focus') ?? null;
    out.scroll = [scrollX, scrollY, document.documentElement.scrollWidth, document.documentElement.scrollHeight];
    return out;
  };
  let lastLook = '';
  setInterval(() => {
    if (document.visibilityState !== 'visible' || !document.body) return;
    const now = look();
    const text = JSON.stringify(now);
    if (text === lastLook) return;
    lastLook = text;
    log('look', now);
  }, 500);

  // --- Orders from the computer. They arrive over the lab's own connection and run as a script file. ---
  window.__lab = {
    id,
    log,
    look,
    sizes,
    pending: new Map(),
    async run(orderId, job) {
      let answer;
      try {
        answer = { ok: true, value: await job() };
      } catch (problem) {
        answer = { ok: false, value: String(problem?.stack ?? problem) };
      }
      orders?.send(JSON.stringify({ t: 'answer', orderId, ...answer }));
    },
  };
  let orders = null;
  const listen = () => {
    orders = new Socket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/__lab/ws?id=${id}`);
    orders.onmessage = (e) => {
      const { orderId } = JSON.parse(String(e.data));
      const script = document.createElement('script');
      script.src = `/__lab/order/${orderId}.js`;
      script.onload = script.onerror = () => script.remove();
      document.head.append(script);
    };
    orders.onclose = () => setTimeout(listen, 2000);
  };
  listen();
})();
