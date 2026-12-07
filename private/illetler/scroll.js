(() => {
  const header = document.querySelector('header');
  const hero = document.querySelector('.hero');
  const pageProgress = header.querySelector('.progress');
  const chapters = [...document.querySelectorAll('.chapter')];
  const links = [...header.querySelectorAll('nav a')];
  const sequences = [...document.querySelectorAll('[data-sequence]')].map(section => ({
    section,
    pin: section.querySelector('.pin'),
    video: section.querySelector('video'),
  }));
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  // The film eases toward the scroll position instead of jumping to it, so a
  // wheel notch or a fast flick plays through the frames in between.
  const easeMs = 110;
  const frameTime = 1 / 25;
  let queued = false;
  let lastTime = performance.now();

  function update(now = performance.now()) {
    queued = false;
    // After a pause the first step counts as one ordinary frame.
    const elapsed = now - lastTime > 100 ? 16 : now - lastTime;
    lastTime = now;
    const pageTravel = document.documentElement.scrollHeight - innerHeight;
    pageProgress.style.width = (pageTravel > 0 ? scrollY / pageTravel * 100 : 0) + '%';

    let active = -1;
    chapters.forEach((chapter, index) => {
      if (chapter.getBoundingClientRect().top < innerHeight * .4) active = index;
    });
    links.forEach((link, index) => {
      link.classList.toggle('active', index === active);
      if (index === active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });

    if (reducedMotion.matches) return;
    const heroFrame = hero.getBoundingClientRect();
    if (heroFrame.bottom > -100) {
      const coverScale = Math.max(heroFrame.width / 1600, heroFrame.height / 1086);
      // The lettering ends 205 px below the center of the original canvas.
      const travelToEdge = Math.max(0, heroFrame.height / 2 - 205 * coverScale);
      const approachDistance = 170;
      const exitSpeed = .09;
      const approachSpeed = Math.min(.9, (travelToEdge + 24) / approachDistance);
      const scrollDistance = Math.max(0, scrollY);
      const exitDistance = Math.max(0, scrollDistance - approachDistance);
      const slowdown = 18 * (1 - Math.exp(-exitDistance / 18));
      const titleOffset = approachSpeed * Math.min(scrollDistance, approachDistance) +
        exitSpeed * exitDistance + (approachSpeed - exitSpeed) * slowdown;
      hero.style.setProperty('--title-offset', `${titleOffset}px`);
    }

    for (const sequence of sequences) {
      const { section, pin, video } = sequence;
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !Number.isFinite(video.duration)) continue;
      const frame = section.getBoundingClientRect();
      const travel = frame.height - pin.getBoundingClientRect().height;
      if (travel <= 0) continue;

      const pinTop = parseFloat(getComputedStyle(pin).top);
      const progress = Math.max(0, Math.min(1, (pinTop - frame.top) / travel));
      const target = progress * Math.max(0, video.duration - .04);
      if (sequence.shown === undefined) sequence.shown = target;
      sequence.shown += (target - sequence.shown) * (1 - Math.exp(-elapsed / easeMs));
      if (Math.abs(target - sequence.shown) < frameTime / 4) sequence.shown = target;
      else schedule();
      // One seek at a time: the next frame is asked for once this one is shown.
      if (!video.seeking && Math.abs(video.currentTime - sequence.shown) > frameTime / 2) {
        video.currentTime = sequence.shown;
      }
    }
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  }

  function syncMotionPreference() {
    for (const { video } of sequences) {
      if (!reducedMotion.matches) video.pause();
      video.controls = reducedMotion.matches;
    }
    schedule();
  }

  for (const { pin, video } of sequences) {
    pin.style.setProperty('--poster', 'url(' + JSON.stringify(video.poster) + ')');
    video.preload = 'auto';
    video.addEventListener('loadeddata', schedule);
    video.addEventListener('seeked', schedule);
  }
  document.documentElement.classList.add('scroll-scrub');
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  reducedMotion.addEventListener('change', syncMotionPreference);
  syncMotionPreference();
})();
