(() => {
  'use strict';
  const root = document.getElementById('alignment');
  const play = document.getElementById('play-traces');
  const seek = document.getElementById('trace-progress');
  const choices = root.querySelectorAll('[data-pose]');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const colors = ['#5744bd','#00897d'];
  const rad = Math.PI/180;
  const clamp = (v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const lerp = (a,b,t)=>a+(b-a)*t;
  // Walk segments are tilt and yaw. Wand segments connect consecutive
  // recorded optimiser poses and preserve all inter-point distances.
  function pose(rec,f) {
    const s=clamp(f,0,1)*rec.stages.length;
    const index=Math.min(rec.stages.length-1,Math.floor(s));
    const phase=rec.stages[index],t=s-index;
    const [a,b,c]=phase.axis, u=Math.cos(t*phase.angle), v=Math.sin(t*phase.angle);
    const [tx,ty,tz]=phase.start.map((x,i)=>lerp(x,phase.end[i],t));
    const [i,j,k]=phase.rotation;
    return p=>{
      if(!p)return null;
      const x=i[0]*p[0]+i[1]*p[1]+i[2]*p[2];
      const y=j[0]*p[0]+j[1]*p[1]+j[2]*p[2];
      const z=k[0]*p[0]+k[1]*p[1]+k[2]*p[2];
      const h=(a*x+b*y+c*z)*(1-u);
      return [tx+x*u+(b*z-c*y)*v+a*h,ty+y*u+(c*x-a*z)*v+b*h,tz+z*u+(a*y-b*x)*v+c*h];
    };
  }
  const resetters=[];
  function plot(canvas,rec,type,room,signal) {
    const ctx=canvas.getContext('2d'),wave=type==='wave';
    const defaults=room?[162,33]:wave?[-60,15]:[206,52];
    const [low,high]=room?[[-2.55,-2.9,0],[2.65,2.35,2.5]]:rec.bounds;
    const sample=[rec.fixed,...Array.from({length:21},(_,i)=>rec.moving.map(pose(rec,i/20)))].flat().filter(Boolean);
    if(room){
      for(let i=0;i<=20;i++){
        const p=pose(rec,i/20)(rec.sensor);
        sample.push(p,[p[0],p[1]+.45,0],[p[0],p[1],p[2]+.47]);
      }
      for(const x of [-2.18,2.35])for(const y of [-1.2,1.42])sample.push([x,y,0],[x,y,1.79]);
    }
    if(!room&&!wave){
      for(let j=0;j<=20;j++){
        const m=pose(rec,j/20);
        sample.push(m(rec.n1.map(v=>1.78*v)));
      }
      sample.push(rec.plane0.map((v,i)=>v+1.78*rec.n0[i]));
    }
    const fixed=rec.fixed;
    const moving=rec.moving;
    const spacing=room ? .5:wave ? .25:.5;
    let yaw=defaults[0]*rad,elevation=defaults[1]*rad,zoom=1;
    let width,height,scale,project,screen,base,drag,dirty;
    // Orthographic projection with depth retained for back-to-front drawing.
    // Fit the whole motion, so the fixed track does not move during playback.
    function camera() {
      const cos=Math.cos(yaw),sin=Math.sin(yaw),ce=Math.cos(elevation),se=Math.sin(elevation);
      project=([x,y,z])=>{
        const v=y*cos-x*sin;
        return [x*cos+y*sin,-v*se-z*ce,z*se-v*ce];
      };
      let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
      for(const p of sample){
        const [x,y]=project(p);
        left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
      }
      const targetW=width*(room ? .865:.81),targetH=height*(room ? .83:.75);
      scale=zoom*Math.min(targetW/(right-left),targetH/(bottom-top));
      let cx=(left+right)/2,cy=(top+bottom)/2;
      if(!room){
        // Centre the final pair, leaving space for every earlier position.
        const finalPair=[...fixed,...moving.map(pose(rec,1))].filter(Boolean).map(project);
        const fit=(dim,lo,hi,extent)=>{
          const coords=finalPair.map(p=>p[dim]);
          const mid=(Math.min(...coords)+Math.max(...coords))/2;
          const bound=extent/2;
          return clamp(mid,hi-bound,lo+bound);
        };
        cx=fit(0,left,right,.89*width*zoom/scale);
        cy=fit(1,top,bottom,.81*height*zoom/scale);
      }
      const ox=width/2-scale*cx,oy=height*(room ? .481:.463)-scale*cy;
      screen=p=>{const [x,y,z]=project(p);return [ox+x*scale,oy+y*scale,z];};
      const limits=low.map((l,i)=>{
        if(room)return [[-3,3],[-3,2.5],[0,2.5]][i];
        const size=high[i]-l,pad=i===2&&!wave ? .29 : .07;
        const n=Math.ceil((size+pad*2)/spacing);
        const mid=(l+high[i])/2;
        return [mid-n*spacing/2,mid+n*spacing/2];
      });
      base=limits[2][0];
      grid(limits,sin<0?0:1,cos<0?0:1);
    }
    function line(p,q,col,lw) {
      ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.lineTo(q[0],q[1]);
      ctx.lineWidth=lw;ctx.strokeStyle=col;ctx.stroke();
    }
    function dot([x,y],r,col,outline=0) {
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=col;ctx.fill();
      if(outline){ctx.strokeStyle='white';ctx.lineWidth=outline;ctx.stroke();}
    }
    const layer=document.createElement('canvas');
    const backdrop=layer.getContext('2d');
    function grid(limits,i,j) {
      // Lightly shaded rear walls and a floor. A single grid step has the
      // same metric length on all three axes for any camera orientation.
      const c=backdrop;
      c.clearRect(0,0,width,height);
      function plane(axis,side,fill){
        const a=(axis+1)%3,b=(axis+2)%3;
        function at(x,y){
          const p=[]; p[axis]=limits[axis][side];
          p[a]=lerp(...limits[a],x);p[b]=lerp(...limits[b],y);
          return screen(p);
        }
        c.beginPath();
        for(const p of [at(0,0),at(1,0),at(1,1),at(0,1)])c.lineTo(p[0],p[1]);
        c.closePath();c.fillStyle=fill;c.fill();
        for(const k of [a,b]){
          const n=Math.round((limits[k][1]-limits[k][0])/spacing);
          for(let l=0;l<=n;l++){
            const t=l/n;
            const [p,q]=k===a?[at(t,0),at(t,1)]:[at(0,t),at(1,t)];
            c.lineWidth=l===0||l===n?1.05:.8;
            c.strokeStyle=l===0||l===n?'#c9d3e4':'#d9e0ec';
            c.beginPath();c.moveTo(p[0],p[1]);c.lineTo(q[0],q[1]);c.stroke();
          }
        }
      }
      if(!room){plane(0,1-i,'#f4f7fc');plane(1,j,'#f8f9fe');}plane(2,0,room?'#f3f6fb':'#edf2f9');
      c.save();c.globalCompositeOperation='destination-in';
      for(const xy of [[width,0],[0,height]]){
        const grad=c.createLinearGradient(0,0,...xy);
        grad.addColorStop(0,'#0000');grad.addColorStop(.09,'#000');grad.addColorStop(.86,'#000');grad.addColorStop(1,'#0000');
        c.fillStyle=grad;c.fillRect(0,0,width,height);
      }
      c.restore();
    }
    function axes() {
      const small=width<360,arm=small?18:23;
      const origin=[arm+19,height-arm-17];
      ctx.font='700 '+(small?12:13)+'px DM, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      function text(str,x,y){
        ctx.lineWidth=3;ctx.strokeStyle='rgba(255,255,255,.94)';ctx.strokeText(str,x,y);
        ctx.fillStyle='#495378';ctx.fillText(str,x,y);
      }
      const placed=[];
      for(const k of [2,0,1]){
        const [dx,dy]=project([+(k===0),+(k===1),+(k===2)]);
        const norm=Math.hypot(dx,dy);
        if(norm<.15)continue;
        const x=origin[0]+dx*arm,y=origin[1]+dy*arm;
        line(origin,[x,y],'#8691af',1.5);
        const label=[x+dx*9/norm,y+dy*9/norm];
        for(const [px,py] of placed){
          if(Math.abs(label[0]-px)<13&&Math.abs(label[1]-py)<12){
            label[0]=px+(label[0]<px?-13:13);
          }
        }
        placed.push(label);
        text(['X','−Z','Y'][k],...label);
      }
      dot(origin,2,'#737f9f');
      if(room)return;
      let metres=spacing;
      while(metres*scale<width*.083)metres*=2;
      while(metres*scale>width*.29)metres/=2;
      const right=width-18,left=right-metres*scale,y=height-16;
      line([left,y],[right,y],'#737f9f',1.5);
      for(const x of [left,right])line([x,y-3],[x,y+3],'#737f9f',1.5);
      text(metres+' m',(left+right)/2,y-13);
    }
    // A z-up display of the Y-up world. Each sensor and its detections share
    // one rigid transform. Post height follows the measured radar centre.
    function layout(f,transform) {
      const add=(p,d,s=1)=>p.map((v,i)=>v+s*d[i]);
      const sub=(p,q)=>add(p,q,-1);
      const fixed=rec.radar0, moving=transform(rec.sensor);
      const devices=[fixed,moving].map((p,k)=>{
        const axes=k?rec.basis.map(axis=>sub(transform(add(rec.sensor,axis)),p)):rec.basis;
        const at=(x,y,z)=>add(add(add(p,axes[0],x),axes[1],y),axes[2],z);
        return {p,k,axes,at,foot:[p[0],p[1],0],col:colors[k]};
      });
      const d=Math.hypot(...sub(moving,fixed));
      const together=d<.22;
      const visible=together?devices.slice(0,1):devices;
      function polygon(points,fill,stroke,lw=1) {
        ctx.beginPath();
        for(const p of points){const q=screen(p);ctx.lineTo(q[0],q[1]);}
        ctx.closePath();ctx.fillStyle=fill;ctx.fill();
        if(stroke){ctx.lineWidth=lw;ctx.strokeStyle=stroke;ctx.stroke();}
      }
      function caption(t,p,color,size=14){
        ctx.font='700 '+size+'px DM, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
        const pad=ctx.measureText(t).width/2+5;
        const x=clamp(p[0],pad,width-pad),y=clamp(p[1],11,height-12);
        ctx.strokeStyle='#ffffffed';ctx.lineWidth=4.5;ctx.strokeText(t,x,y);
        ctx.fillStyle=color;ctx.fillText(t,x,y);
      }
      const thin=width<400;
      const units=clamp(78/scale,.74,1.3);
      for(const {col,foot,at,p} of visible){
        // Direction indicators, not calibrated FoV envelopes.
        const q=at(0,1.05,0);
        polygon([p,at(-.33,1.07,0),q,at(.33,1.07,0)],col+'1b');
        line(screen(p),screen(q),col,1.8);
        polygon([q,at(.065,.9,0),at(-.065,.9,0)],col,col,.7);
        const [x,y]=screen(foot);
        ctx.beginPath();ctx.ellipse(x,y,scale*.28,scale*.085,0,0,Math.PI*2);
        ctx.fillStyle='#3f52791c';ctx.fill();
      }
      if(d>.5){
        const edge=devices.map(r=>add(r.foot,[0,1,0],.25));
        ctx.setLineDash([4,4]);line(screen(edge[0]),screen(edge[1]),'#647492',1.2);ctx.setLineDash([]);
        for(const e of edge)dot(screen(e),2.4,'#687994');
        if(wave||f>.996){
          const mid=screen(add(edge[0],sub(edge[1],edge[0]),.5));
          caption(d.toFixed(2)+' m est.',[mid[0],mid[1]+12],'#475578',thin?12:14);
        }
      }
      function instrument({p,at,foot,col,k,axes}){
        const neck=[p[0],p[1],.48];
        for(let j=0;j<3;j++){
          const angle=j*Math.PI*2/3+.3;
          const end=screen(add(foot,[Math.cos(angle),Math.sin(angle),0],.22*units));
          line(screen(neck),end,'#43516d',thin?1.65:2.25);dot(end,1.75,'#313854');
        }
        line(screen(neck),screen(p),'#3c4761',thin?2.7:3.8);
        line(screen(neck),screen(p),'#a5b2cb',1);
        dot(screen(neck),2.9,'#354060');
        const sizes=[.162*units,.085*units,.19*units];
        const v=(x,y,z)=>at(x*sizes[0],y*sizes[1],z*sizes[2]);
        const faces=[];
        for(let j=0;j<3;j++)for(const side of [-1,1]) {
          const normal=project(axes[j])[2]*side;
          if(normal<0)continue;
          const face=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>{
            const coords=[];coords[j]=side;coords[(j+1)%3]=a;coords[(j+2)%3]=b;
            return v(...coords);
          });
          faces.push({j,side,face});
        }
        for(const {j,side,face} of faces){
          polygon(face,j===2?'#d7deef':j===0?'#52617d':col,'#303951',.85);
          if(j===1){
            polygon([v(-.74,side,-.71),v(.74,side,-.71),v(.74,side,.71),v(-.74,side,.71)],'#f5f8ff');
            polygon([v(-.43,side,-.4),v(.43,side,-.4),v(.43,side,.4),v(-.43,side,.4)],col);
            for(let m=-1;m<=1;m++)line(screen(v(-.32,side,m*.18)),screen(v(.32,side,m*.18)),'#e8f0ff',.85);
          }
        }
        const q=screen(p);
        if(together||d>.7||!k){
          const place=[q[0],q[1]-Math.max(22,scale*units*.37)];
          if(!wave||together){
            place[0]+=q[0]<width/2?-(thin?40:51):(thin?40:51);
            place[1]=q[1]+(thin?11:15);
          }
          caption(together?'Radar 0 + 1':'Radar '+k,place,together?'#333950':col,thin?12:14);
        }
      }
      visible.sort((a,b)=>project(a.p)[2]-project(b.p)[2]).forEach(instrument);
    }
    // The PCA planes come from the full walk. Their display patches are
    // centred on the fitted centroids, independently of the shown excerpt.
    function fittedPlanes(transform,f) {
      const minus=(p,q)=>p.map((v,j)=>v-q[j]);
      const plus=(p,q,s=1)=>p.map((v,j)=>v+s*q[j]);
      const unit=p=>p.map(v=>v/Math.hypot(...p));
      const cross=([x,y,z],[i,j,k])=>[y*k-z*j,z*i-x*k,x*j-y*i];
      const centre=transform(rec.plane1);
      const fixedN=rec.n0, movingN=unit(minus(transform(rec.n1),centre));
      const combined=f>=.5-1e-7;
      const faces=[[rec.plane0,fixedN,colors[0]],[centre,movingN,colors[1]]];
      function vector(start,tip,col,w){
        const dx=tip[0]-start[0],dy=tip[1]-start[1],len=Math.hypot(dx,dy);
        if(len<7){dot(start,4,col,1.2);return;}
        line(start,tip,col,w);
        const a=Math.atan2(dy,dx);
        for(const sign of [-1,1]){
          line(tip,[tip[0]-10*Math.cos(a+sign*.44),tip[1]-10*Math.sin(a+sign*.44)],col,w);
        }
      }
      function tag(p,text,c){
        ctx.font='700 '+(width<365?13:15)+'px DM, sans-serif';
        ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=4;ctx.strokeStyle='#fff';
        const x=clamp(p[0],20,width-20),y=clamp(p[1],10,height-11);
        ctx.strokeText(text,x,y);ctx.fillStyle=c;ctx.fillText(text,x,y);
      }
      for(let i=0;i<faces.length;i++){
        const [o,n,col]=faces[i];
        const u=unit(cross(n,[0,1,0])),v=cross(n,u);
        const radial=angle=>plus(plus(o,u,1.19*Math.cos(angle)),v,1.19*Math.sin(angle));
        ctx.beginPath();
        for(let h=0;h<=72;h++){
          const q=screen(radial(h*Math.PI/36));ctx.lineTo(q[0],q[1]);
        }
        ctx.closePath();
        ctx.fillStyle=col+(combined?'0e':'16');ctx.fill();
        ctx.setLineDash(i?[5,5]:[]);ctx.lineWidth=1.2;ctx.strokeStyle=col+'86';ctx.stroke();ctx.setLineDash([]);
        for(const off of [-.65,0,.65]){
          for(const [a,b] of [[u,v],[v,u]]){
            const d=Math.sqrt(1.19**2-off**2),c=plus(o,a,off);
            line(screen(plus(c,b,-d)),screen(plus(c,b,d)),col+'2e',.85);
          }
        }
      }
      const drawNormal=([o,n,col],i)=>{
        const q=screen(o),tip=screen(plus(o,n,1.46));
        vector(q,tip,'#ffffffcc',5.6);vector(q,tip,col,2.9);
        dot(q,4,col,1.4);
        tag([tip[0]+(combined?0:(i?15:-15)),tip[1]-12],combined?'n₀ = n₁':i?'n₁':'n₀',col);
      };
      if(combined){
        // A signed arc and heading spoke rotate about the common normal.
        const angle=rec.stages[1].angle;
        const n=rec.n0, u=unit(cross(n,[0,1,0])),v=cross(n,u);
        const radial=a=>screen(plus(plus(rec.plane0,u,.89*Math.cos(a)),v,.89*Math.sin(a)));
        const start=-.15,end=start+angle,at=start+(end-start)*(2*f-1);
        ctx.setLineDash([3,4]);line(screen(rec.plane0),radial(end),colors[0],1.7);ctx.setLineDash([]);
        for(let j=0;j<42;j++){
          const a=start+j*angle/42;
          line(radial(a),radial(a+angle/42),a<at?'#00897d':'#b9bdd0',2.1);
        }
        vector(screen(rec.plane0),radial(at),colors[1],2.5);
      }
      // Draw the normal labels above the tracks, even as the paths cross.
      return ()=>{
        if(combined)drawNormal([rec.plane0,rec.n0,'#464174'],0);
        else faces.forEach(drawNormal);
      };
    }
    function draw(f){
      if(!width||!height)return;
      ctx.clearRect(0,0,width,height);
      ctx.drawImage(layer,0,0,width,height);
      ctx.lineCap='round';ctx.lineJoin='round';
      const transform=pose(rec,f);
      const paths=[fixed,moving.map(transform)],items=[];
      const weight=room?(width<360?2.15:2.85):(width<360?3.05:3.85);
      if(room)layout(f,transform);
      const arrows=(!room&&!wave)?fittedPlanes(transform,f):null;
      paths.forEach((points,k)=>{
        const color=colors[k];
        let prev=null,last=-1;
        const valid=points.filter(Boolean);
        ctx.save();
        ctx.globalAlpha=wave ? .14 : .10;
        ctx.beginPath();
        for(let i=0;i<points.length;i++){
          const p=points[i];if(!p)continue;
          const q=screen(p),s=screen([p[0],p[1],base]);
          if(prev&&i-last<=4&&Math.hypot(...p.map((v,j)=>v-points[last][j]))<(wave ? .72:.4)){
            items.push({depth:(q[2]+prev[2])/2,p:prev,q,color,kind:'line',gap:wave&&i-last>1});
            ctx.lineTo(s[0],s[1]);
          }else ctx.moveTo(s[0],s[1]);
          if(wave&&!room)items.push({kind:'point',depth:q[2]+.01,pos:q,color});
          prev=q;last=i;
        }
        ctx.lineWidth=weight*.8;ctx.strokeStyle=color;ctx.stroke();
        ctx.restore();
        if(!room){
          [valid[0],valid.at(-1)].forEach((p,i)=>{
            const q=screen(p);
            ctx.setLineDash([3,4]);line(q,screen([p[0],p[1],base]),'#99a2b6',1);ctx.setLineDash([]);
            items.push({kind:'end',depth:q[2]+.03,pos:q,color,solid:i});
          });
        }
      });
      items.sort((a,b)=>a.depth-b.depth);
      for(const it of items)if(it.kind==='line')line(it.p,it.q,'rgba(255,255,255,.86)',weight+2.4);
      for(const it of items){
        if(it.kind==='line'){
          if(it.gap)ctx.setLineDash([3.5,4]);
          line(it.p,it.q,it.color,it.gap?weight*.7:weight);
          if(it.gap)ctx.setLineDash([]);
        }
        else if(it.kind==='point')dot(it.pos,weight*1.04,it.color,1.15);
        else{
          dot(it.pos,weight*1.55,it.color,1.5);
          if(!it.solid)dot(it.pos,weight*.77,'white');
        }
      }
      if(arrows)arrows();
      axes();
    }
    function repaint(){
      if(dirty||signal.aborted)return;
      dirty=requestAnimationFrame(()=>{dirty=0;camera();draw(fraction);});
    }
    function resize(){
      width=canvas.clientWidth;height=canvas.clientHeight;
      if(!height||!width)return;
      const ratio=clamp(window.devicePixelRatio||1,2,3);
      layer.width=canvas.width=Math.round(width*ratio);layer.height=canvas.height=Math.round(height*ratio);
      for(const c of [ctx,backdrop])c.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
      camera();draw(fraction);
    }
    function reset(){
      yaw=defaults[0]*rad;elevation=defaults[1]*rad;zoom=1;repaint();
    }
    resetters.push(reset);
    function orbit(dx,dy,k=1){
      yaw+=dx;elevation=clamp(elevation+dy,0,Math.PI/2);
      zoom=clamp(zoom*k,.6,2.6);repaint();
    }
    const listen=(name,cb,options={})=>canvas.addEventListener(name,cb,{...options,signal});
    listen('pointerdown',e=>{
      if(e.button!==0||!e.isPrimary)return;
      drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);
    });
    listen('pointermove',e=>{
      if(!drag||!canvas.hasPointerCapture(e.pointerId)||!e.isPrimary)return;
      orbit((e.clientX-drag[0])*.01,(e.clientY-drag[1])*.009);
      drag=[e.clientX,e.clientY];
    });
    listen('lostpointercapture',()=>{drag=null;});
    listen('dblclick',reset);
    listen('keydown',e=>{
      const delta={ArrowLeft:[-.14,0],ArrowRight:[.14,0],ArrowUp:[0,.1],ArrowDown:[0,-.1],
        '+':[0,0,1.14],'=':[0,0,1.14],'-':[0,0,1/1.14]}[e.key];
      if(delta){e.preventDefault();orbit(...delta);}
      if(e.key==='Home'){e.preventDefault();reset();}
    });
    listen('wheel',e=>{
      if(document.activeElement!==canvas||e.ctrlKey)return;
      e.preventDefault();orbit(0,0,Math.exp(-clamp(e.deltaY,-100,100)*.002));
    },{passive:false});
    resize();
    const observer=new ResizeObserver(resize);
    observer.observe(canvas);
    signal.addEventListener('abort',()=>{observer.disconnect();cancelAnimationFrame(dirty);},{once:true});
    return draw;
  }
  const byId=id=>document.getElementById(id);
  const lossSVG=byId('loss-curve');
  const walkPanel=byId('walk-status'),wavePanel=byId('wave-status');
  const fmtAngle=a=>(a/rad).toFixed(2)+'°';
  const arc=(t,angle)=>[50+32*Math.sin(t*angle),41-32*Math.cos(t*angle)];
  const count=()=>records.wave.loss.length-1;
  let chartPoints=[],probe=[],stepCursor,stepLine,highlight,chartInset;
  function drawChart(){
    const w=lossSVG.clientWidth,h=lossSVG.clientHeight;
    if(!w||!h||!records)return;
    const data=records.wave.loss,n=data.length-1;
    lossSVG.setAttribute('viewBox','0 0 '+w+' '+h);
    lossSVG.replaceChildren();probe=[];
    function el(tag,attrs,label){
      const item=document.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [k,v] of Object.entries(attrs))item.setAttribute(k,v);
      if(label!==undefined)item.textContent=label;
      lossSVG.append(item);return item;
    }
    const x0=37,x1=w-17,y0=11,y1=h-26;
    chartInset=[x0,x1];
    const label={'font-size':w<360?12.5:14,'fill':'#515870'};
    const y=v=>lerp(y1,y0,v);
    for(const v of [0,.5,1]){
      el('line',{x1:x0,x2:x1,y1:y(v),y2:y(v),stroke:v?'#d8ddeb':'#b7bfd6','stroke-dasharray':v?'3 4':'none'});
      el('text',{...label,x:x0-10,y:y(v)+4,'text-anchor':'end'},v.toFixed(1));
    }
    chartPoints=data.map((v,i)=>[lerp(x0,x1,i/n),y(v)]);
    const points=chartPoints.map(p=>p.join(',')).join(' ');
    el('polyline',{points,fill:'none',stroke:'#c5c8e3','stroke-width':2.3,'stroke-linejoin':'round'});
    highlight=el('polyline',{fill:'none',stroke:colors[0],'stroke-width':2.9,'stroke-linejoin':'round'});
    stepLine=el('line',{y2:y1,stroke:'#77719f','stroke-dasharray':'3 3'});
    chartPoints.forEach(([x,y],i)=>{
      if(w>400||i%2===0)el('text',{...label,x,y:y1+20,'text-anchor':'middle'},i);
      probe.push(el('circle',{cx:x,cy:y,r:4.3,stroke:'white','stroke-width':1.35}));
    });
    stepCursor=el('circle',{r:6.3,fill:colors[1],stroke:'white','stroke-width':2});
    updateChart(fraction);
  }
  function updateChart(f) {
    if(!records)return;
    const steps=count(),i=Math.min(steps,Math.floor(f*steps+1e-7));
    const label=i===0?'Walking pose':i===1?'Translation update':'Rotation update '+(i-1);
    byId('loss-value').textContent=records.wave.loss[i].toFixed(3);
    byId('step-label').textContent='Step '+i+' · '+label;
    if(!chartPoints.length)return;
    const [x,y]=chartPoints[i];
    stepLine.setAttribute('x1',x);stepLine.setAttribute('x2',x);stepLine.setAttribute('y1',y);
    stepCursor.setAttribute('cx',x);stepCursor.setAttribute('cy',y);
    probe.forEach((dot,k)=>dot.setAttribute('fill',k<=i?colors[0]:'#adb3d3'));
    highlight.setAttribute('points',chartPoints.slice(0,i+1).map(p=>p.join(',')).join(' '));
  }
  lossSVG.addEventListener('click',e=>{
    if(!chartInset)return;
    const [a,b]=chartInset;
    select(Math.round(clamp((e.clientX-lossSVG.getBoundingClientRect().left-a)/(b-a),0,1)*count())/count());
  });
  new ResizeObserver(drawChart).observe(lossSVG);
  function updateWalk(f){
    const tilt=records.walk.stages[0].angle*(1-Math.min(f*2,1));
    const yaw=records.walk.stages[1].angle;
    const part=Math.max(0,f*2-1),gap=(1-part)*yaw;
    byId('tilt-arrow').setAttribute('transform','rotate('+(tilt/rad)+' 50 68)');
    byId('yaw-arrow').setAttribute('transform','rotate('+(gap/rad)+' 50 41)');
    byId('yaw-sector').setAttribute('d','M50 41L'+arc(1,yaw).join(' ')+' A32 32 0 0 0 '+arc(1-part,yaw).join(' ')+'Z');
    byId('tilt-value').textContent=fmtAngle(tilt);
    byId('yaw-value').textContent=fmtAngle(yaw*part);
    walkPanel.classList.toggle('second',f>=.5);
    return 'Angle between normals '+fmtAngle(tilt)+', yaw adjustment '+fmtAngle(yaw*part);
  }
  let controller,records,active=window.location.hash==='#wand-alignment'?'wave':'walk';
  let plots=[],fraction=1,frame=0,touched=false;
  const trials=[...root.querySelectorAll('[data-trial]')];
  const detail=byId('detail-trace'),notes=byId('pose-note'),walkNote=notes.textContent;
  const waveNote='The replay starts from the pose estimated during walking. Hollow markers show the first pair of Wand detections. The curve shows the weighted fitting loss over 22 pairs, normalised to 1 at the start. A closer fit does not guarantee a more accurate radar pose.';
  const isWalk=()=>active==='walk';
  function show(f) {
    fraction=clamp(f,0,1);
    if(!records)return;
    plots.forEach(draw=>draw(fraction));
    const walk=isWalk();
    if(!walk)updateChart(fraction);
    seek.value=walk?Math.round(fraction*1000):Math.floor(fraction*count()+1e-7);
    seek.setAttribute('aria-valuetext',walk?updateWalk(fraction):byId('step-label').textContent+', relative loss '+byId('loss-value').textContent);
    for(const btn of choices)btn.setAttribute('aria-pressed',String(+btn.dataset.pose===fraction));
  }
  function button(running){
    const text=running?'Pause':fraction===1?'Replay':'Play';
    play.querySelector('span').textContent=text;
    play.setAttribute('aria-label',text+' alignment');
    play.querySelector('path').setAttribute('d',running?'M4 3H8V17H4ZM12 3H16V17H12Z':'M5 3l11 7-11 7z');
  }
  function stop(){
    cancelAnimationFrame(frame);frame=0;button(false);
  }
  function start() {
    if(!plots.length||frame)return;
    touched=true;
    if(fraction>=1)show(0);
    const startAt=fraction,walk=isWalk();
    const beginning=performance.now()+(startAt===0?850:0);
    // Pause at the common normal while retaining the measured tilt.
    // Slow down the early, larger changes in the Wand fit.
    const stops=walk?[[0,0],[2550,.5],[3550,.5],[7500,1]]:
      [[0,0],[1450,.1],[2470,.2],[3270,.3],...Array.from({length:count()-3},(_,i)=>[3270+435*(i+1),(i+4)/count()])];
    const n=stops.findIndex(row=>row[1]>startAt+1e-9);
    if(n<1){show(1);button(false);return;}
    const [a0,u0]=stops[n-1],[b0,v0]=stops[n];
    const offset=lerp(a0,b0,(startAt-u0)/(v0-u0));
    function tick(time){
      const elapsed=offset+Math.max(0,time-beginning);
      const next=stops.findIndex(row=>row[0]>elapsed);
      if(next<1){show(1);stop();return;}
      const [a,u]=stops[next-1],[b,v]=stops[next];
      const initial=next===n;
      const t=(elapsed-(initial?offset:a))/(b-(initial?offset:a));
      show(lerp(initial?startAt:u,v,t*t*(3-2*t)));
      frame=requestAnimationFrame(tick);
    }
    button(true);frame=requestAnimationFrame(tick);
  }
  function select(f){touched=true;show(f);stop();}
  choices.forEach(btn=>btn.addEventListener('click',()=>select(+btn.dataset.pose)));
  play.addEventListener('click',()=>frame?stop():start());
  seek.addEventListener('input',()=>select(+seek.value/+seek.max));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  reduce.addEventListener('change',()=>{if(reduce.matches)select(1);});
  byId('reset-views').addEventListener('click',()=>resetters.forEach(reset=>reset()));
  function selectTrial(key,replay=true) {
    active=key;
    trials.forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.trial===key)));
    if(!records)return;
    if(controller)controller.abort();
    controller=new AbortController();
    stop();resetters.length=0;plots=[];
    const walk=isWalk();
    walkPanel.hidden=!walk;wavePanel.hidden=walk;
    choices[0].textContent=walk?'Start':'Walking pose';
    choices[1].hidden=!walk;
    choices[2].textContent=walk?'Yaw aligned':'Refined pose';
    seek.max=walk?'1000':String(count());
    seek.setAttribute('aria-label',walk?'Walking alignment progress':'Wand optimisation step');
    byId('trajectory-title').textContent=walk?'Walking planes and paths':'Wand trajectory · 1.65 s';
    detail.setAttribute('aria-label',walk?'Fitted planes and walking paths. First align the plane normals, then rotate about the shared normal.':'Two views of a W-shaped stroke. Hollow markers show the first paired detection. Dashed line segments span missing detections.');
    notes.textContent=walk?walkNote:waveNote;
    const rec=records[key];
    if(!walk)drawChart();
    plots.push(plot(byId('setup-trace'),rec,key,true,controller.signal));
    plots.push(plot(detail,rec,key,false,controller.signal));
    if(replay){
      touched=true;show(reduce.matches?1:0);button(false);
      if(!reduce.matches)start();
    }
  }
  trials.forEach(btn=>btn.addEventListener('click',()=>{
    history.replaceState(null,'','#'+btn.id);
    selectTrial(btn.dataset.trial);
  }));
  function loadFragment(){
    const hash=window.location.hash;
    if(hash==='#wand-alignment')selectTrial('wave');
    if(hash==='#walking-alignment'||hash==='#alignment')selectTrial('walk');
  }
  window.addEventListener('hashchange',loadFragment);
  async function init(){
    const response=await fetch('media/recordings3d.json?v=steps');
    if(!response.ok)throw Error('Could not load recording geometry');
    records=await response.json();
    selectTrial(active,false);
    const auto='IntersectionObserver' in window && !reduce.matches;
    show(touched?fraction:auto?0:1);
    button(false);
    if(auto)new IntersectionObserver(([entry])=>{
      if(entry.intersectionRatio>=.43&&!touched&&!document.hidden&&!reduce.matches)start();
      if(!entry.isIntersecting&&frame&&!root.querySelector('.replay').matches(':focus-within'))select(1);
    },{threshold:[0,.43]}).observe(root.querySelector('.replay'));
  }
  init().catch(()=>{root.querySelector('.replay').textContent='Reload the page to view the trajectory comparison.';});
})();
