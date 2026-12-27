(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const video = get('walk'), viewer = get('viewer'), play = get('play');
  const seek = get('seek'), speed = get('speed');
  const fps = 20, count = Number(seek.max);
  const frameAt = t => Math.max(0,Math.min(count-1, Math.floor(t*fps + 0.0001)));
  let tick;
  function showPosition() {
    const k = frameAt(video.currentTime);
    get('frame').textContent = seek.value = k + 1;
    get('elapsed').textContent = (k/fps).toFixed(2);
    seek.style.setProperty('--played', (100*k/(count-1))+'%');
    seek.setAttribute('aria-valuetext','Frame '+(k+1)+' of '+count);
    get('prev').disabled = k === 0;
    get('next').disabled = k === count-1;
  }
  function update() {
    showPosition();
    if (!video.paused) tick = requestAnimationFrame(update);
  }
  function playbackChanged() {
    const paused = video.paused;
    play.title = paused ? 'Play' : 'Pause';
    play.setAttribute('aria-label',play.title);
    get('play-icon').setAttribute('d',paused ? 'M5 2.4 17 10 5 17.6Z' : 'M4 3h4v14H4zM12 3h4v14h-4z');
    cancelAnimationFrame(tick);
    update();
  }
  function toggle() {
    if (video.paused) video.play().catch(playbackChanged);
    else video.pause();
  }
  function jump(k) {
    video.pause();
    video.currentTime = Math.min(count-1,Math.max(0,k))/fps;
    showPosition();
  }
  function chooseView(button) {
    viewer.dataset.view = button.dataset.panel;
    for (const tab of viewer.querySelectorAll('[data-panel]')) {
      tab.setAttribute('aria-pressed', tab === button);
    }
  }
  function enable() {
    video.controls = false;
    video.muted = true;
    viewer.classList.add('ready');
    play.disabled = seek.disabled = false;
    play.onclick = video.onclick = toggle;
    get('prev').onclick = () => jump(frameAt(video.currentTime)-1);
    get('next').onclick = () => jump(frameAt(video.currentTime)+1);
    seek.onpointerdown = () => video.pause();
    seek.oninput = () => jump(Number(seek.value)-1);
    for (const tab of viewer.querySelectorAll('[data-panel]')) {
      tab.onclick = () => chooseView(tab);
    }
    speed.onchange = () => { video.playbackRate = Number(speed.value); };
    video.onplay = video.onpause = playbackChanged;
    video.onseeked = showPosition;
    showPosition();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) toggle();
  }
  if (video.readyState >= 1) enable();
  else video.addEventListener('loadedmetadata',enable,{once:true});
})();
