'use strict';
const tabs = Array.from(document.querySelectorAll('.choose [role="tab"]'));
const panelFor = tab => document.getElementById(tab.getAttribute('aria-controls'));
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const videos = [...document.querySelectorAll('video')];
const stopped = new WeakSet();
const inView = new WeakSet();
function playIfAllowed(v) {
  if (v.hasAttribute('src') && !reduced.matches && !stopped.has(v) && !document.hidden && inView.has(v) && !v.closest('[hidden]')) {
    v.play().catch(() => {});
  }
}

// Fetch each recording in full on page load, including the inactive radar tab.
// A native preload hint alone can stop after the first few seconds.
async function loadRecording(video) {
  const url = video.dataset.src;
  try {
    const response = await fetch(url);
    if (response.status !== 200) throw new Error('Incomplete recording');
    const recording = await response.blob();
    video.src = URL.createObjectURL(recording);
  } catch {
    // Keep native streaming available if this browser cannot buffer a full file.
    video.src = url;
  }
  playIfAllowed(video);
}
videos.forEach(loadRecording);

function chooseTab(tab) {
  for (const item of tabs) {
    const active = item === tab;
    const panel = panelFor(item);
    const video = panel.querySelector('video');
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
    panel.hidden = !active;
    if (!active) { inView.delete(video); video.pause(); }
    else playIfAllowed(video);
  }
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => chooseTab(tab));
  tab.addEventListener('keydown', e => {
    const next = {ArrowRight: (i+1)%tabs.length, ArrowLeft: (i+tabs.length-1)%tabs.length,
      Home: 0, End: tabs.length-1}[e.key];
    if (next === undefined) return;
    e.preventDefault();
    tabs[next].focus();
    chooseTab(tabs[next]);
  });
});
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const v = entry.target;
      if (entry.intersectionRatio > 0.15) {
        inView.add(v);
        playIfAllowed(v);
      } else {
        inView.delete(v);
        if (!document.fullscreenElement && !v.webkitDisplayingFullscreen) v.pause();
      }
    }
  }, {threshold: [0, 0.15, 0.18]});
  for (const v of videos) {
    v.addEventListener('pause', () => { if (inView.has(v) && !document.hidden && !v.closest('[hidden]')) stopped.add(v); });
    v.addEventListener('play', () => stopped.delete(v));
    observer.observe(v);
  }
  document.addEventListener('visibilitychange', () => videos.forEach(v => document.hidden ? v.pause() : playIfAllowed(v)));
}

// A direct link to a recording should reveal its tab before anchor scrolling.
function openRadarRecording() {
  const tab=tabs.find(item=>'#'+panelFor(item).id===window.location.hash);
  if(tab)chooseTab(tab);
}
openRadarRecording();
window.addEventListener('hashchange',openRadarRecording);
