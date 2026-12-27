(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const canvas = $('scene'), ctx = canvas.getContext('2d');
  const plots = [$('rd'), $('mv')].map(c => c.getContext('2d'));
  const seek = $('seek'), steps = Number(seek.max);
  const elevations = [10, 26, 46], views = 36;
  const wrap = i => (i % views + views) % views;
  const distance = (a,b) => Math.min(wrap(a-b), wrap(b-a));
  const clamp = (x,min,max) => Math.max(min, Math.min(max,x));
  const panels = [], cache = new Map(), pending = new Set();
  let frame = 0, angle = 0, target = 0, level = 1, zoom = 1;
  let drag, timer, hovering = false, queued = false;

  async function image(name) {
    const response = await fetch('assets/walk/' + name + '.webp');
    if (!response.ok) throw Error('Unable to load figure');
    const blob = await response.blob();
    if (window.createImageBitmap) return createImageBitmap(blob);
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    try { await img.decode(); return img; }
    finally { URL.revokeObjectURL(img.src); }
  }

  // A single azimuth sheet contains all 20 frames at all three elevations.
  // Scrubbing and tilting always use an already decoded image.
  function draw() {
    const sheet = cache.get(angle);
    if (!sheet) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
      canvas.width = Math.round(w*dpr);
      canvas.height = Math.round(h*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle = 'white';
    ctx.fillRect(0,0,w,h);
    const az = (angle+3) * 2*Math.PI/views, el = elevations[level]*Math.PI/180;
    const c = Math.cos(az), s = Math.sin(az), cp = Math.cos(el), sp = Math.sin(el);
    const compact = w < 480;
    const chartHeight = compact ? h-52 : h;
    const unit = Math.min((chartHeight-18)/(2*(cp+sp*.96)), (w-22)/2.16)*zoom;
    const cx = w/2, cy = chartHeight/2;
    const project = (x,y,z) => [cx + unit*(c*x+s*y), cy - unit*((c*y-s*x)*sp+z*cp)];
    const line = (a,b,color,width=1) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    };
    // A dimensionless orientation grid follows the selected camera.
    const r = .72, farX = s>0 ? -r : r, farY = c>0 ? r : -r;
    for (let i=0; i<=6; ++i) {
      const t = r*(i/3-1), z = i/3-1;
      const floor = (i===0 || i===6) ? '#a2b2bf' : '#d3dde5';
      const wall = (i===0 || i===6) ? '#c4d0da' : '#e4ebf0';
      line(project(t,-r,-1), project(t,r,-1), floor);
      line(project(-r,t,-1), project(r,t,-1), floor);
      line(project(t,farY,-1), project(t,farY,1), wall);
      line(project(farX,t,-1), project(farX,t,1), wall);
      if (i) {
        line(project(-r,farY,z),project(r,farY,z),wall);
        line(project(farX,-r,z),project(farX,r,z),wall);
      }
    }
    const idx = level*steps + frame, scale = unit/199.28;
    ctx.drawImage(sheet,(idx%10)*272,Math.floor(idx/10)*440,272,440,
                  cx-136*scale,cy-220*scale,272*scale,440*scale);

    // Orientation only. All displayed detections and the body are raster pixels.
    const origin = compact ? [34,h-29] : [60,h-54];
    const length = compact ? 14 : 27;
    ctx.fillStyle = '#fff';
    if (compact) ctx.fillRect(0,chartHeight,w,h-chartHeight);
    else ctx.fillRect(origin[0]-47,origin[1]-47,94,94);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = compact ? 'italic 13px Georgia, serif' : 'italic 15px Georgia, serif';
    for (const [label,u,v] of [['x',c,s*sp],['y',s,-c*sp],['z',0,-cp]]) {
      const at = d => [origin[0]+u*d,origin[1]+v*d];
      line(origin,at(length),'#526d80',1.45);
      ctx.fillStyle = '#2c4658';
      const [tx,ty] = at(length+10/Math.max(.32,Math.hypot(u,v)));
      const aligned = Math.abs(c)<.01 || Math.abs(s)<.01;
      ctx.fillText(label,tx+(aligned && label==='z' ? 10 : 0),ty);
    }
  }

  function drawMaps() {
    const page = panels[Math.floor(frame/5)];
    $('spectra-status').textContent = page ? '' : page===null ? 'Spectra unavailable. Reload to retry.' : 'Loading spectra…';
    plots.forEach((p,j) => {
      if (page) p.drawImage(page,960*j,(frame%5)*512,960,512,0,0,960,512);
      else p.clearRect(0,0,960,512);
    });
  }
  function select(k) {
    frame = clamp(k,0,steps-1);
    seek.value = frame+1;
    seek.style.setProperty('--played',100*frame/(steps-1)+'%');
    $('frame').textContent = frame+1;
    $('elapsed').textContent = (frame*.05).toFixed(2);
    $('prev').disabled = frame===0;
    $('next').disabled = frame===steps-1;
    draw(); drawMaps();
  }

  // Resolve only toward the latest requested view, even if responses arrive out of order.
  function request(a) {
    if (cache.has(a) || pending.has(a) || pending.size>=3) return;
    pending.add(a);
    image('angle-'+a).then(sheet => {
      cache.set(a,sheet);
      if (a===target || !cache.has(angle) || distance(a,target)<distance(angle,target)) {
        angle = a;
        draw();
      }
      while (cache.size>3) {
        const discard = [...cache.keys()].filter(k=>k!==angle)
          .sort((i,j)=>distance(j,target)-distance(i,target))[0];
        cache.get(discard).close?.();
        cache.delete(discard);
      }
      if (angle===target) {
        $('status').textContent = '';
        if (a===target) {
          clearTimeout(timer);
          timer = setTimeout(neighbors,230);
        }
      }
    }).catch(() => {
      if (a===target) {
        target = angle;
        $('status').textContent = 'View unavailable. Drag to retry.';
      }
    }).finally(() => {
      pending.delete(a);
      if (target!==angle) request(target);
    });
  }
  function neighbors() {
    if (hovering && target===angle && cache.has(angle) && !navigator.connection?.saveData) {
      request(wrap(angle+1)); request(wrap(angle-1));
    }
  }
  function orient(a,e) {
    target = wrap(a);
    level = clamp(e,0,2);
    if (cache.has(target)) angle = target;
    $('status').textContent = angle===target && cache.has(angle) ? '' : 'Loading view…';
    request(target);
    draw();
    clearTimeout(timer);
    timer = setTimeout(neighbors,230);
  }
  function magnify(next) {
    zoom = clamp(next,.75,2);
    $('zoom-in').disabled = zoom===2;
    $('zoom-out').disabled = zoom===.75;
    draw();
  }
  function reset() { magnify(1); orient(0,1); }
  $('prev').onclick = () => select(frame-1);
  $('next').onclick = () => select(frame+1);
  $('zoom-in').onclick = () => magnify(zoom+.25);
  $('zoom-out').onclick = () => magnify(zoom-.25);
  $('reset').onclick = reset;
  seek.oninput = () => select(Number(seek.value)-1);

  canvas.onpointerenter = () => {
    hovering = true;
    clearTimeout(timer);
    timer = setTimeout(neighbors,150);
  };
  canvas.onpointerleave = () => { hovering=false; };
  canvas.onpointerdown = event => {
    if (!event.isPrimary || event.button!==0) return;
    neighbors();
    canvas.setPointerCapture(event.pointerId);
    drag = {x:event.clientX, y:event.clientY, a:target, e:level, id:event.pointerId};
  };
  canvas.onpointermove = event => {
    if (!drag || drag.id!==event.pointerId) return;
    const perStep = clamp(canvas.clientWidth/22,18,32);
    const a = wrap(drag.a+Math.round((event.clientX-drag.x)/perStep));
    const e = clamp(drag.e+Math.round((drag.y-event.clientY)/68),0,2);
    if (a!==target || e!==level) orient(a,e);
  };
  canvas.onlostpointercapture = () => { drag=null; };
  canvas.onkeydown = event => {
    switch(event.key) {
      case 'ArrowLeft': orient(target-1,level); break;
      case 'ArrowRight': orient(target+1,level); break;
      case 'ArrowUp': orient(target,level+1); break;
      case 'ArrowDown': orient(target,level-1); break;
      case 'Home': reset(); break;
      case '+': case '=': magnify(zoom+.25); break;
      case '-': magnify(zoom-.25); break;
      default: return;
    }
    event.preventDefault();
  };
  new ResizeObserver(() => {
    if (!queued) {
      queued=true;
      requestAnimationFrame(() => { queued=false; draw(); });
    }
  }).observe(canvas);

  select(0);
  request(0);
  for (let i=0; i<4; ++i) {
    image('maps-'+(i+1)).then(sheet => { panels[i]=sheet; })
      .catch(() => { panels[i]=null; })
      .finally(() => { if (Math.floor(frame/5)===i) drawMaps(); });
  }
})();
