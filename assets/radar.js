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

  const colors = ['#0067b2','#d74a0b'];
  const pick = document.createElement('canvas');
  pick.width=272; pick.height=440;
  const source = pick.getContext('2d',{willReadFrequently:true});
  let tile, pixels, pinned=false;
  function clearPoint() {
    pinned=false;
    $('probe').hidden=true;
    canvas.removeAttribute('data-source');
  }

  // Pick the visible dot from its rendered color. Raw detections never leave the renderer.
  function identify(event) {
    if (!tile) return;
    const box = canvas.getBoundingClientRect();
    const x = event.clientX-box.left, y = event.clientY-box.top;
    const u = (x-tile.x)/tile.scale, v = (y-tile.y)/tile.scale;
    const finger = event.pointerType==='touch';
    const reach = finger ? 10 : 2;
    if (u<0 || v<0 || u>=pick.width || v>=pick.height || y>=tile.h) return clearPoint();
    if (!pixels) {
      source.clearRect(0,0,pick.width,pick.height);
      source.drawImage(tile.sheet,tile.sx,tile.sy,272,440,0,0,272,440);
      pixels = source.getImageData(0,0,272,440).data;
    }
    let best = reach*reach, id = -1, px, py;
    const radius = Math.ceil(reach/tile.scale);
    for (let j=Math.max(0,Math.floor(v)-radius); j<=Math.min(439,Math.floor(v)+radius); j++) {
      for (let i=Math.max(0,Math.floor(u)-radius); i<=Math.min(271,Math.floor(u)+radius); i++) {
        const n = (j*272+i)*4, hue = pixels[n+2]-pixels[n];
        if (pixels[n+3]<200 || Math.abs(hue)<65) continue;
        const d = ((i+.5-u)**2+(j+.5-v)**2)*tile.scale**2;
        if (d>=best) continue;
        best=d; id=hue>0 ? 0 : 1;
        px=tile.x+(i+.5)*tile.scale;
        py=tile.y+(j+.5)*tile.scale;
      }
    }
    if (id<0) return clearPoint();
    const probe = $('probe');
    canvas.dataset.source = id+1;
    probe.style.left = px+'px'; probe.style.top = py+'px';
    probe.firstElementChild.style.marginLeft = (clamp(px,47,box.width-47)-px)+'px';
    probe.style.setProperty('--source',colors[id]);
    probe.classList.toggle('below',py<54);
    const label = 'Radar '+(id+1);
    if (probe.firstElementChild.textContent!==label) probe.firstElementChild.textContent=label;
    probe.hidden=false;
  }

  // Schematic, dimensionless placement. Keep the opposing sensors legible
  // when the view is end-on or the user magnifies the point cloud.
  function instruments(w,h,project,c,s,sp,cp,unit,extent,line) {
    const small = w<520;
    const width = small ? 66 : 86;
    const center = w/2;
    const size = small ? 12 : 16;
    const dx = w<380 ? 36 : small ? 42 : 58;
    const margin = Math.min(center-dx, Math.max(unit*.92+size*1.2,center*.34));
    const side = c>=-1e-7 ? 1 : -1;
    const outward = extent-.18;
    const floor = -1;
    function polygon(points,color,outline) {
      ctx.beginPath();
      for (const p of points) ctx.lineTo(...p);
      ctx.closePath();
      ctx.fillStyle=color;
      ctx.fill();
      if (outline) { ctx.strokeStyle=outline; ctx.lineWidth=.9; ctx.stroke(); }
    }
    function device(id) {
      const dir = id ? 1 : -1, sign=dir*side;
      const color = colors[id], edge = id ? '#a23508' : '#064f84';
      const foot = project(dir*outward,-.24, floor);
      const x = center+sign*clamp(sign*(foot[0]-center),margin,center-dx);
      const maxY = h-(w<480 ? 16 : x<126 ? 116 : x>w-164 ? 54 : 23);
      const minY = small ? 50 : 56;
      const mount = clamp((id ? 1.14 : 1.6)*unit*cp,74,maxY-minY);
      const bottom = clamp(foot[1],minY+mount,maxY);
      const top = bottom-mount;
      const base = bottom-size*1.6;
      const pole = '#607589';
      if (zoom<=1.01 && Math.abs(foot[0]-x)>size*2) {
        ctx.setLineDash([4,4]);
        line([x,bottom],[clamp(foot[0],22,w-22),clamp(foot[1],12,h-12)],'#a9b7c3');
        ctx.setLineDash([]);
      }
      line([x,top],[x,base],pole,2);
      for(let j=0;j<3;j++) {
        const a = j*2*Math.PI/3+dir*Math.PI/2;
        const u = Math.cos(a), v=Math.sin(a);
        const footX = x+size*1.13*(u*c+v*s), footY=bottom+size*sp*(u*s-v*c);
        line([x,base-3],[footX,footY],pole,1.6);
        line([footX-1.5,footY],[footX+1.5,footY],'#384b60',2);
      }
      const vtx = (u,v,z) => [x+size*(u*c+v*s),top+size*((u*s-v*c)*sp-z*cp)];
      const face=(axis,sign,color)=>{
        const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>{
          const xyz=[a,b]; xyz.splice(axis,0,sign);
          return vtx(.56*xyz[0],1.04*xyz[1],.83*xyz[2]);
        });
        polygon(corners,color,edge);
      };
      face(0,s>0 ? 1 : -1,s*dir<0 ? color : (id ? '#f3ad87':'#89bfdf'));
      face(1,c>0 ? -1 : 1,color);
      face(2,1,id ? '#ffe1cb' : '#c6e5fa');
      // Short wavefronts mark the inward-facing antenna side.
      const ax = -dir*c, ay=-dir*s*sp+(id ? .14 : .28)*cp;
      const strength=Math.hypot(ax,ay);
      if (strength>.39) {
        const angle=Math.atan2(ay,ax);
        for (const distance of [1.24,1.61]) {
          ctx.beginPath(); ctx.arc(x,top,size*distance,angle-.43,angle+.43);
          ctx.strokeStyle=color; ctx.lineWidth=1.5; ctx.stroke();
        }
      }
      const y=top-size-18;
      ctx.fillStyle='#fff';
      ctx.fillRect(x-width/2,y-11,width,22);
      ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillStyle=edge;
      ctx.font='600 '+(small?12:14)+'px Arial, sans-serif';
      ctx.fillText('Radar '+(id+1),x+8,y+.5);
      ctx.fillStyle=color; ctx.beginPath(); ctx.arc(x-(small?23:29),y,small?4:5,0,Math.PI*2); ctx.fill();
    }
    device(0); device(1);
  }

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
    clearPoint();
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
    const extent = clamp((w-96)/412,1.22,1.8);
    const halfDepth = Math.max(1.05,Math.abs(s)*extent + Math.abs(c)*.72);
    const unit = Math.min((chartHeight-24)/(2*(cp+sp*halfDepth)), (w-24)/(2*(Math.abs(c)*extent+Math.abs(s)*.72)))*zoom;
    const cx = w/2, cy = chartHeight/2;
    const project = (x,y,z) => [cx + unit*(c*x+s*y), cy - unit*((c*y-s*x)*sp+z*cp)];
    const line = (a,b,color,width=1) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    };
    // A dimensionless orientation grid follows the selected camera.
    const r = .72, farX = s>0 ? -extent : extent, farY = c>0 ? r : -r;
    const plane = (corners,color) => {
      ctx.beginPath();
      for (const point of corners) ctx.lineTo(...project(...point));
      ctx.closePath();
      ctx.fillStyle=color;
      ctx.fill();
    };
    plane([[farX,-r,-1],[farX,r,-1],[farX,r,1],[farX,-r,1]],'#f2f6f9');
    plane([[-extent,farY,-1],[extent,farY,-1],[extent,farY,1],[-extent,farY,1]],'#f9fbfc');
    plane([[-extent,-r,-1],[-extent,r,-1],[extent,r,-1],[extent,-r,-1]],'#e9f0f5');
    for (let i=0; i<=6; ++i) {
      const t = r*(i/3-1), z = i/3-1;
      const floor = (i===0 || i===6) ? '#a2b2bf' : '#d3dde5';
      const wall = (i===0 || i===6) ? '#c4d0da' : '#e4ebf0';

      line(project(-extent,t,-1), project(extent,t,-1), floor);
      line(project(farX,t,-1), project(farX,t,1), wall);
      if (i) {
        line(project(-extent,farY,z),project(extent,farY,z),wall);
        line(project(farX,-r,z),project(farX,r,z),wall);
      }
    }
    const divisions = 2*Math.round(extent/.24);
    for(let i=0;i<=divisions;++i) {
      const x = extent*(2*i/divisions-1);
      const edge = i===0 || i===divisions;
      line(project(x,-r,-1),project(x,r,-1),edge ? '#a2b2bf' : '#d3dde5');
      line(project(x,farY,-1),project(x,farY,1),edge ? '#c4d0da' : '#e4ebf0');
    }
    instruments(w,chartHeight,project,c,s,sp,cp,unit,extent,line);
    const idx = level*steps + frame, scale = unit/199.28;
    // Illustrative motion only. No room measurements or tracking data.
    const progress = frame/(steps-1)-.5;
    const [walkX,walkY] = project(-.78*progress,0,0);
    tile={sheet,sx:(idx%10)*272,sy:Math.floor(idx/10)*440,x:walkX-136*scale,y:walkY-220*scale,scale,h:chartHeight};
    pixels=null;
    ctx.drawImage(sheet,tile.sx,tile.sy,272,440,tile.x,tile.y,272*scale,440*scale);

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
  canvas.onpointerleave = () => { hovering=false; if (!pinned) clearPoint(); };
  canvas.onpointerdown = event => {
    if (!event.isPrimary || event.button!==0) return;
    neighbors();
    canvas.setPointerCapture(event.pointerId);
    drag = {x:event.clientX, y:event.clientY, a:target, e:level, id:event.pointerId};
  };
  canvas.onpointermove = event => {
    if (!drag) {
      if (event.pointerType==='mouse' && !pinned) identify(event);
      return;
    }
    if (drag.id!==event.pointerId) return;
    if (Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>6) drag.moved=true;
    const perStep = clamp(canvas.clientWidth/22,18,32);
    const a = wrap(drag.a+Math.round((event.clientX-drag.x)/perStep));
    const e = clamp(drag.e+Math.round((drag.y-event.clientY)/68),0,2);
    if (a!==target || e!==level) orient(a,e);
  };
  canvas.onpointerup = event => {
    if (drag && drag.id===event.pointerId && !drag.moved) {
      identify(event);
      pinned = !$('probe').hidden;
    }
    drag=null;
  };
  canvas.onlostpointercapture = () => { drag=null; };
  canvas.onkeydown = event => {
    switch(event.key) {
      case 'ArrowLeft': orient(target-1,level); break;
      case 'ArrowRight': orient(target+1,level); break;
      case 'ArrowUp': orient(target,level+1); break;
      case 'ArrowDown': orient(target,level-1); break;
      case 'Escape': clearPoint(); break;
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

  // Use the native 50 ms interval. A slow display advances one frame at a time.
  const play = $('play');
  let playback = null, deadline = 0;
  function setPlaying(active) {
    if (playback !== null) cancelAnimationFrame(playback);
    if (active && frame===steps-1) select(0);
    play.classList.toggle('playing',active);
    play.querySelector('span').textContent = active ? 'Pause' : 'Start';
    play.title = active ? 'Pause playback' : 'Start playback';
    deadline = 0;
    playback = active ? requestAnimationFrame(advance) : null;
  }
  function advance(now) {
    if (!cache.has(angle) || panels.includes(undefined) || panels.length < 4) {
      deadline = 0;
    } else if (!deadline) {
      deadline = now+50;
    } else if (now>=deadline) {
      select(frame+1);
      if (frame===steps-1) return setPlaying(false);
      deadline = Math.max(deadline+50,now);
    }
    playback = requestAnimationFrame(advance);
  }
  function pausePlayback() {
    if (playback !== null) setPlaying(false);
  }
  play.onclick = () => setPlaying(playback === null);
  seek.addEventListener('pointerdown',pausePlayback);
  seek.addEventListener('input',pausePlayback);
  $('prev').addEventListener('click',pausePlayback);
  $('next').addEventListener('click',pausePlayback);
  canvas.addEventListener('pointerup',() => { if (pinned) pausePlayback(); });
  document.addEventListener('visibilitychange',() => { if (document.hidden) pausePlayback(); });
  window.addEventListener('pagehide',pausePlayback);

  select(0);
  request(0);
  for (let i=0; i<4; ++i) {
    image('maps-'+(i+1)).then(sheet => { panels[i]=sheet; })
      .catch(() => { panels[i]=null; })
      .finally(() => { if (Math.floor(frame/5)===i) drawMaps(); });
  }
})();
