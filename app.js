'use strict';
/* Canary Transit Web (beta) — misma cara que Android Beta 7.
   Datos GTFS oficiales TITSA + Metropolitano de Tenerife (CC-BY, Cabildo).
   Sin tiempo real: horarios programados y tranvía por frecuencia. */
const $=s=>document.querySelector(s);
let D=null, porParada=new Map(), vista='inicio', pestana='inicio', paradaActual=null, rutaActual=null;
let historial=[]; /* volver como Android: pantalla anterior, salir solo desde Inicio */
let favs=JSON.parse(localStorage.getItem('ct-favs')||'[]');
let avisos=JSON.parse(localStorage.getItem('ct-avisos')||'[]');
let horaMarcada=null, minutosAviso=15, miPos=null;
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const esc=s=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function ahoraCanarias(){
  const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Atlantic/Canary',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,weekday:'short'}).formatToParts(new Date());
  const g=t=>p.find(x=>x.type===t).value;
  const fecha=new Date(Date.UTC(+g('year'),+g('month')-1,+g('day')));
  const base=new Date(D.meta.base+'T00:00:00Z');
  const dia=Math.round((fecha-base)/864e5);
  const min=(+g('hour')%24)*60+(+g('minute'));
  const wd=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(g('weekday'));
  return {dia,min,wd,abs:dia*1440+min,fecha};
}
const hhmm=m=>String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
function espera(m){ if(m<=0)return 'ahora'; if(m<60)return m+(m===1?' minuto':' minutos');
  const h=Math.floor(m/60),r=m%60; if(h>=24){const d=Math.floor(h/24);return d+(d===1?' día':' días')+(h%24?' y '+(h%24)+' h':'');}
  return h+(h===1?' hora':' horas')+(r?' y '+r+' min':''); }
function servicioActivo(sidx,dia){ const a=D.servicios[sidx]; let lo=0,hi=a.length-1;
  while(lo<=hi){const m=(lo+hi)>>1; if(a[m]===dia)return true; a[m]<dia?lo=m+1:hi=m-1;} return false; }
/* Salidas absolutas (min desde base) de una parada, días ayer..mañana */
function salidasParada(pi){
  const out=[], a=ahoraCanarias();
  for(const [pat,pos] of (porParada.get(pi)||[])){
    const p=D.patrones[pat], off=p[3][pos];
    for(const [sidx,b] of p[4]) for(let d=a.dia-1;d<=a.dia+1;d++)
      if(servicioActivo(sidx,d)) out.push({abs:d*1440+b+off,min:b+off,dia:d,ruta:p[0],dest:p[1]});
  }
  return out.sort((x,y)=>x.abs-y.abs);
}
function tranviaParada(pi){
  const a=ahoraCanarias(), out=[];
  for(const t of D.tranvia){ const pos=t[3].indexOf(pi); if(pos<0)continue;
    if(!(t[2]&(1<<a.wd)))continue;
    out.push({ruta:t[0],dest:t[1],off:t[4][pos],franjas:t[5]}); }
  return out;
}
function chipRuta(ri){ const r=D.rutas[ri];
  return `<span class="chip" style="background:#${r[2]}">${esc(r[0])}</span>`; }
function guardar(){ localStorage.setItem('ct-favs',JSON.stringify(favs));
  localStorage.setItem('ct-avisos',JSON.stringify(avisos)); }

/* ---------- Inicio ---------- */
function tarjetaParada(pi,extra=''){
  const p=D.paradas[pi], a=ahoraCanarias();
  let detalle='';
  if(p[3]===1){ const t=tranviaParada(pi)[0];
    if(t){ const f=t.franjas.find(f=>a.min>=f[0]+t.off&&a.min<f[1]+t.off);
      detalle=f?`cada ${f[2]} min · por frecuencia`:'sin servicio ahora · por frecuencia'; }
  } else { const s=salidasParada(pi).find(s=>s.abs>=a.abs);
    if(s) detalle=`${D.rutas[s.ruta][0]} → ${esc(D.destinos[s.dest])} · ${hhmm(s.min)} · en ${espera(s.abs-a.abs)}`; }
  return `<button class="tarjeta" onclick="abrirParada(${pi})">
    <span class="t-nombre">${p[3]===1?'🚊':'🚍'} ${esc(p[0])} ${favs.includes(pi)?'<span class="estrella">★</span>':''}</span>
    <span class="t-detalle">${detalle||'horario programado'} ${extra}</span></button>`;
}
function pintarInicio(){
  vista='inicio'; pestana='inicio'; $('#titulo').textContent='Canary Transit';
  let h=`<button class="buscador-falso" onclick="aPestana('paradas')">
    <span class="lupa">🔍</span><span class="texto">Buscar parada, línea o destino</span>
    <span class="filtros">⚙️</span></button>`;
  if(favs.length) h+=`<button class="cabecera-seccion" onclick="aPestana('favoritos')">Paradas favoritas<span class="ver">›</span></button>`
    +favs.map(pi=>tarjetaParada(pi)).join('');
  h+=`<button class="cabecera-seccion" onclick="aPestana('mapa')">Paradas cercanas<span class="ver">›</span></button>
  <button class="btn" onclick="cercanas()">📍 Usar mi ubicación</button><div id="cercanas"></div>
  <p class="nota">Horarios programados oficiales de TITSA. Tranvía por frecuencia publicada (fuente caducada el 15-07-2025). Posición estimada por horario, no GPS en tiempo real.</p>`;
  $('#contenido').innerHTML=h;
  pintarNav();
}
/* ---------- Paradas (buscador, como Android) ---------- */
function pintarParadas(){
  vista='paradas'; pestana='paradas'; $('#titulo').textContent='Paradas';
  $('#contenido').innerHTML=`<div class="buscador"><input id="buscar" type="search"
    placeholder="Buscar parada, línea o destino" autocomplete="off"></div>
    <div id="resultados"></div>
    <p class="nota">Escribe una línea, por ejemplo 360, y verás solo sus paradas en orden de recorrido.</p>`;
  const inp=$('#buscar');
  inp.addEventListener('input',e=>buscar(e.target.value));
  pintarNav();
}
function pintarFavoritos(){
  vista='favoritos'; pestana='favoritos'; $('#titulo').textContent='Paradas favoritas';
  $('#contenido').innerHTML=favs.length
    ? favs.map(pi=>tarjetaParada(pi)).join('')
    : '<p class="nota">Todavía no tienes favoritas. Toca una parada en el mapa o ábrela y pulsa la estrella.</p>';
  pintarNav();
}
function buscar(q){
  const crudo=q.trim(); q=norm(crudo); const box=$('#resultados');
  if(!q){box.innerHTML='';return;}
  const exacta=D.rutas.findIndex(r=>r[0]===crudo);
  if(exacta>=0){ const r=D.rutas[exacta];
    box.innerHTML=`<button class="linea-exacta" onclick="abrirRuta(${exacta})">
      <span class="icono">${r[3]===1?'🚊':'🚍'}</span>
      <span><b>Línea ${esc(r[0])}</b><small>Solo las paradas de esta guagua, en orden de recorrido</small></span>
      <span class="flecha">›</span></button>`;
    return;
  }
  if(q.length<2){box.innerHTML='';return;}
  const pars=D.paradas.map((p,i)=>[p,i]).filter(([p,i])=>
    norm(p[0]).includes(q)||
    (porParada.get(i)||[]).some(([pat])=>{const pp=D.patrones[pat];
      return norm(D.rutas[pp[0]][0]).includes(q)||norm(D.destinos[pp[1]]).includes(q);})
  ).slice(0,30);
  box.innerHTML=pars.length?pars.map(([,i])=>tarjetaParada(i)).join('')
    :`<p class="nota">Sin resultados para «${esc(crudo)}».</p>`;
}
function cercanas(){
  const box=$('#cercanas'); box.innerHTML='<p class="nota">Buscando tu ubicación…</p>';
  navigator.geolocation.getCurrentPosition(pos=>{
    miPos=[pos.coords.latitude,pos.coords.longitude];
    const dist=p=>{const dy=(p[1]/1e5-miPos[0])*111320,dx=(p[2]/1e5-miPos[1])*102000;return Math.hypot(dx,dy);};
    const cerca=D.paradas.map((p,i)=>[dist(p),i]).sort((a,b)=>a[0]-b[0]).slice(0,10);
    box.innerHTML=cerca.map(([d,i])=>tarjetaParada(i,'· a '+(d<1000?Math.round(d)+' m':(d/1000).toFixed(1)+' km'))).join('');
  },()=>{box.innerHTML='<p class="nota">Sin permiso de ubicación. Busca tu parada a mano en la pestaña Paradas.</p>';},{timeout:10000});
}

/* ---------- Ficha de parada ---------- */
function abrirParada(pi,empujar=true){
  if(empujar)historial.push({vista,parada:paradaActual,ruta:rutaActual});
  paradaActual=pi; horaMarcada=null; vista='parada';
  const p=D.paradas[pi], a=ahoraCanarias();
  $('#titulo').textContent=p[0];
  let h=`<button class="volver" onclick="volver()">← Volver</button>
  <div class="ficha-cab"><h2>${p[3]===1?'🚊':'🚍'} ${esc(p[0])}</h2>
  <button class="fav" onclick="toggleFav(${pi})" aria-label="Favorita">${favs.includes(pi)?'★':'☆'}</button></div>`;
  if(p[3]===1){
    h+='<p class="nota">Tranvía por frecuencia publicada; la fuente oficial caducó el 15-07-2025, puede haber cambiado. No hay hora exacta por tranvía.</p>';
    for(const t of tranviaParada(pi)){
      h+=`<h3>${chipRuta(t.ruta)} → ${esc(D.destinos[t.dest])}</h3><div class="franjas">`+
        t.franjas.map(f=>`<div class="franja ${a.min>=f[0]+t.off&&a.min<f[1]+t.off?'activa':''}">${hhmm(f[0]+t.off)}–${hhmm(f[1]+t.off)}<b>cada ${f[2]} min</b></div>`).join('')+'</div>';
    }
  } else {
    const sal=salidasParada(pi), prox=sal.filter(s=>s.abs>=a.abs).slice(0,5);
    h+='<h3>Próximas salidas · horario programado</h3>';
    h+=prox.length?prox.map(s=>`<div class="salida">${chipRuta(s.ruta)}<span class="s-dest">→ ${esc(D.destinos[s.dest])}</span>
      <span class="s-hora">${hhmm(s.min)}</span><span class="s-espera">en ${espera(s.abs-a.abs)}</span></div>`).join('')
      :'<p class="nota">Sin salidas próximas en los datos oficiales.</p>';
    const hoy=sal.filter(s=>s.dia===a.dia);
    const grupos=new Map();
    for(const s of hoy){ const k=s.ruta+'|'+s.dest; if(!grupos.has(k))grupos.set(k,[]); grupos.get(k).push(s); }
    h+='<h3>Horario completo de hoy</h3><p class="nota">Toca la hora que quieras marcar y te aviso antes para salir de casa.</p><div id="panel-aviso"></div>';
    for(const [k,lista] of grupos){ const [ri,di]=k.split('|').map(Number);
      h+=`<h4>${chipRuta(ri)} → ${esc(D.destinos[di])}</h4><div class="horas">`+
        lista.map(s=>{const marcada=horaMarcada&&horaMarcada.abs===s.abs&&horaMarcada.ruta===ri;
          const conAviso=avisos.some(av=>av.abs===s.abs&&av.ruta===ri&&av.parada===pi);
          return `<button class="hora ${s.abs<a.abs?'pasada':''} ${marcada?'marcada':''}" onclick="marcarHora(${s.abs},${ri},${di},${s.min})">${hhmm(s.min)}${s.min>=1440?' 🌙':''}${marcada?' ✓':''}${conAviso?`<small>🔔 ${avisos.find(av=>av.abs===s.abs&&av.ruta===ri&&av.parada===pi).antes} min</small>`:''}</button>`;}).join('')+'</div>';
    }
    if(!grupos.size) h+='<p class="nota">Hoy no hay servicio en esta parada según los datos oficiales.</p>';
  }
  h+=`<button class="btn" onclick="verEnMapa(${pi})">🗺️ Ver en el mapa</button>`;
  $('#contenido').innerHTML=h; pintarNav(); window.scrollTo(0,0);
}
function toggleFav(pi){ favs=favs.includes(pi)?favs.filter(x=>x!==pi):[...favs,pi]; guardar(); abrirParada(pi,false); }
function marcarHora(abs,ruta,dest,min){
  horaMarcada={abs,ruta,dest,min}; minutosAviso=15; abrirParada(paradaActual,false);
  const a=ahoraCanarias();
  $('#panel-aviso').innerHTML=`<div class="panel">
    <b>${chipRuta(ruta)} → ${esc(D.destinos[dest])} · ${hhmm(min)}</b>
    <p class="nota">Avísame antes de salir:</p>
    <div class="chips">${[5,10,15,30].map(m=>`<button class="chip-min ${m===minutosAviso?'sel':''}" onclick="elegirMin(${m})">${m} min</button>`).join('')}</div>
    <button class="btn amarillo" onclick="crearAviso()">🔔 Crear aviso</button>
    <p class="nota">En iPhone el aviso suena si la app está abierta o en pantalla de inicio con permiso de notificaciones; sin servidor no puede despertarte con la app cerrada.</p></div>`;
  $('#panel-aviso').scrollIntoView({behavior:'smooth',block:'center'});
}
function elegirMin(m){ minutosAviso=m; marcarHora(horaMarcada.abs,horaMarcada.ruta,horaMarcada.dest,horaMarcada.min); minutosAviso=m;
  document.querySelectorAll('.chip-min').forEach((c,i)=>c.classList.toggle('sel',[5,10,15,30][i]===m)); }
async function crearAviso(){
  const a=ahoraCanarias(); let abs=horaMarcada.abs;
  if(abs-minutosAviso<=a.abs) abs+=1440; /* ya pasó hoy: mañana a la misma hora */
  avisos=avisos.filter(av=>!(av.parada===paradaActual&&av.ruta===horaMarcada.ruta&&av.abs===abs));
  avisos.push({parada:paradaActual,ruta:horaMarcada.ruta,dest:horaMarcada.dest,abs,min:horaMarcada.min,antes:minutosAviso});
  if(!favs.includes(paradaActual)) favs.push(paradaActual);
  guardar(); programarAvisos();
  if('Notification' in window && Notification.permission==='default'){ try{await Notification.requestPermission();}catch(e){} }
  alert(`Aviso creado: la ${D.rutas[horaMarcada.ruta][0]} de las ${hhmm(horaMarcada.min)}, te aviso a las ${hhmm(abs-minutosAviso)} (${minutosAviso} min antes, horario programado).`);
  abrirParada(paradaActual,false);
}
function programarAvisos(){
  const a=ahoraCanarias();
  for(const av of avisos){ const falta=(av.abs-av.antes-a.abs)*60000;
    if(falta>0&&falta<864e5) setTimeout(()=>disparar(av),falta); }
}
function disparar(av){
  const txt=`La ${D.rutas[av.ruta][0]} → ${D.destinos[av.dest]} sale a las ${hhmm(av.min)} de ${D.paradas[av.parada][0]} (horario programado).`;
  if('Notification' in window&&Notification.permission==='granted'&&navigator.serviceWorker.controller)
    navigator.serviceWorker.ready.then(r=>r.showNotification('🔔 Canary Transit',{body:txt,icon:'iconos/icono.svg'}));
  else alert('🔔 '+txt);
}
function pintarAvisos(){
  vista='avisos'; pestana='avisos'; $('#titulo').textContent='Avisos';
  const a=ahoraCanarias();
  avisos=avisos.filter(av=>av.abs>=a.abs-1440); guardar();
  let h='<p class="nota">Los avisos son locales, sin cuentas y sin que nada salga del móvil. Marca una hora en el horario de tu parada y te aviso antes para salir de casa.</p>';
  h+=avisos.length?avisos.slice().sort((x,y)=>x.abs-y.abs).map((av,i)=>
    `<div class="tarjeta aviso">${chipRuta(av.ruta)} <b>${hhmm(av.min)}</b> → ${esc(D.destinos[av.dest])}
     <span class="t-detalle">${esc(D.paradas[av.parada][0])} · aviso a las ${hhmm(av.abs-av.antes)} (${av.antes} min antes) · horario programado</span>
     <button class="cancelar" onclick="cancelarAviso(${avisos.indexOf(av)})">Cancelar</button></div>`).join('')
    :'<p class="nota">Sin avisos todavía. Abre tu parada, toca la hora que quieras en su horario y elige 5, 10, 15 o 30 min antes.</p>';
  h+='<p class="nota">En iPhone, para que el aviso pueda sonar: añade Canary Transit a la pantalla de inicio y acepta las notificaciones. Con la app cerrada del todo, iOS no deja avisar sin servidor.</p>';
  $('#contenido').innerHTML=h; pintarNav();
}
function cancelarAviso(i){ avisos.splice(i,1); guardar(); pintarAvisos(); }

/* ---------- Línea ---------- */
function abrirRuta(ri,empujar=true){
  if(empujar)historial.push({vista,parada:paradaActual,ruta:rutaActual});
  rutaActual=ri; vista='ruta'; const r=D.rutas[ri];
  $('#titulo').textContent='Línea '+r[0];
  let h=`<button class="volver" onclick="volver()">← Volver</button><h2>${chipRuta(ri)} ${esc(r[1])}</h2>`;
  if(r[3]===1){
    const dests=[...new Map(D.tranvia.filter(t=>t[0]===ri).map(t=>[t[1],t])).values()];
    for(const t of dests) h+=`<h3>→ ${esc(D.destinos[t[1]])} · por frecuencia</h3>`+
      t[3].map(pi=>tarjetaParada(pi)).join('');
  } else {
    const porDest=new Map();
    for(const p of D.patrones) if(p[0]===ri){
      const cur=porDest.get(p[1]); if(!cur||p[2].length>cur[2].length) porDest.set(p[1],p); }
    for(const [di,p] of porDest) h+=`<h3>→ ${esc(D.destinos[di])}</h3>`+p[2].map(pi=>tarjetaParada(pi)).join('');
  }
  $('#contenido').innerHTML=h; pintarNav(); window.scrollTo(0,0);
}

/* ---------- Mapa OSM ---------- */
let mapa={lat:28.29,lon:-16.55,z:10}, teselas=new Map(), cola=[], cargando=0, pinSel=null;
function verEnMapa(pi){ historial.push({vista,parada:paradaActual,ruta:rutaActual}); const p=D.paradas[pi]; mapa={lat:p[1]/1e5,lon:p[2]/1e5,z:16}; pinSel=pi; pestana='mapa'; pintarMapa(); }
function pintarMapa(){
  vista='mapa'; if(pestana!=='mapa')pestana='mapa'; $('#titulo').textContent='Mapa';
  $('#contenido').innerHTML=`<div id="mapa"><canvas id="lienzo"></canvas>
    <div class="mapa-btns"><button onclick="zoomMapa(1)">+</button><button onclick="zoomMapa(-1)">−</button>
    <button onclick="miUbicacionMapa()">◎</button></div>
    <div class="atrib">© OpenStreetMap contributors</div><div id="pin-card"></div></div>
    <p class="nota">Toca una parada para verla. Posición estimada por horario, no GPS en tiempo real.</p>`;
  pintarNav(); iniciarMapa();
  if(pinSel!=null) mostrarPin(pinSel);
}
function zoomMapa(d){ mapa.z=Math.max(9,Math.min(19,mapa.z+d)); dibujarMapa(); }
function miUbicacionMapa(){ navigator.geolocation.getCurrentPosition(p=>{
  miPos=[p.coords.latitude,p.coords.longitude]; mapa={lat:miPos[0],lon:miPos[1],z:16}; dibujarMapa(); },()=>{}); }
const mundo=(lat,lon,z)=>{const n=256*2**z,x=(lon+180)/360*n;
  const s=Math.sin(lat*Math.PI/180),y=(0.5-Math.log((1+s)/(1-s))/(4*Math.PI))*n;return[x,y];};
function pedirTesela(z,x,y){
  const k=z+'/'+x+'/'+y; if(teselas.has(k))return teselas.get(k);
  const img=new Image(); img.crossOrigin='anonymous'; teselas.set(k,img);
  cola.push([img,`https://tile.openstreetmap.org/${z}/${x}/${y}.png`]); bombear(); return img;
}
function bombear(){ while(cargando<2&&cola.length){ const [img,url]=cola.shift(); cargando++;
  img.onload=img.onerror=()=>{cargando--;bombear();dibujarMapa();}; img.src=url; } }
let pinsVisibles=[];
function dibujarMapa(){
  const cv=$('#lienzo'); if(!cv)return;
  const caja=cv.parentElement.getBoundingClientRect();
  cv.width=caja.width*devicePixelRatio; cv.height=caja.height*devicePixelRatio;
  const ctx=cv.getContext('2d'); ctx.scale(devicePixelRatio,devicePixelRatio);
  const W=caja.width,H=caja.height,[cx,cy]=mundo(mapa.lat,mapa.lon,mapa.z);
  const ox=cx-W/2,oy=cy-H/2;
  ctx.fillStyle='#0A1E42'; ctx.fillRect(0,0,W,H);
  const tx0=Math.floor(ox/256),tx1=Math.floor((ox+W)/256),ty0=Math.floor(oy/256),ty1=Math.floor((oy+H)/256);
  for(let tx=tx0;tx<=tx1;tx++)for(let ty=ty0;ty<=ty1;ty++){
    const img=pedirTesela(mapa.z,tx,ty);
    if(img.complete&&img.naturalWidth) ctx.drawImage(img,tx*256-ox,ty*256-oy);
    else { /* tesela madre de reserva */
      const madre=pedirTesela(mapa.z-1,tx>>1,ty>>1);
      if(mapa.z>9&&madre.complete&&madre.naturalWidth)
        ctx.drawImage(madre,(tx%2)*128,(ty%2)*128,128,128,tx*256-ox,ty*256-oy,256,256); }
  }
  pinsVisibles=[];
  if(mapa.z>=13){
    for(let i=0;i<D.paradas.length;i++){ const p=D.paradas[i];
      const [x,y]=mundo(p[1]/1e5,p[2]/1e5,mapa.z),sx=x-ox,sy=y-oy;
      if(sx<-20||sy<-20||sx>W+20||sy>H+20)continue;
      pinsVisibles.push([sx,sy,i]);
      ctx.beginPath(); ctx.arc(sx,sy,p[3]===1?8:7,0,7);
      ctx.fillStyle=i===pinSel?'#FFD400':(p[3]===1?'#7FC4E8':'#04122E'); ctx.fill();
      ctx.lineWidth=2; ctx.strokeStyle='#FFD400'; ctx.stroke();
      ctx.fillStyle=i===pinSel?'#04122E':'#FFD400'; ctx.font='bold 9px sans-serif';
      ctx.textAlign='center'; ctx.fillText(p[3]===1?'T':'B',sx,sy+3);
    }
  }
  if(miPos){ const [x,y]=mundo(miPos[0],miPos[1],mapa.z);
    ctx.beginPath();ctx.arc(x-ox,y-oy,7,0,7);ctx.fillStyle='#2E7CF6';ctx.fill();
    ctx.lineWidth=3;ctx.strokeStyle='#fff';ctx.stroke(); }
}
function mostrarPin(pi){ pinSel=pi; const p=D.paradas[pi];
  $('#pin-card').innerHTML=`<div class="pin-card"><b>${p[3]===1?'🚊':'🚍'} ${esc(p[0])}</b>
   <button class="fav" onclick="toggleFavMapa(${pi})">${favs.includes(pi)?'★':'☆'}</button>
   <button class="btn amarillo" onclick="abrirParada(${pi})">Ver ficha</button></div>`;
  dibujarMapa(); }
function toggleFavMapa(pi){ favs=favs.includes(pi)?favs.filter(x=>x!==pi):[...favs,pi]; guardar(); mostrarPin(pi); }
function iniciarMapa(){
  const cv=$('#lienzo'); let arrastre=null,movido=false,pellizco=0;
  const pos=e=>{const r=cv.getBoundingClientRect();const t=e.touches?e.touches[0]:e;return[t.clientX-r.left,t.clientY-r.top];};
  cv.addEventListener('pointerdown',e=>{arrastre=pos(e);movido=false;});
  cv.addEventListener('pointermove',e=>{ if(!arrastre)return; const [x,y]=pos(e);
    const dx=x-arrastre[0],dy=y-arrastre[1]; if(Math.abs(dx)+Math.abs(dy)>4)movido=true;
    if(movido){ const [cx,cy]=mundo(mapa.lat,mapa.lon,mapa.z);
      const n=256*2**mapa.z,lon=(cx-dx)/n*360-180;
      const yy=(cy-dy)/n,lat=180/Math.PI*Math.atan(Math.sinh(Math.PI*(1-2*yy)));
      mapa.lat=lat;mapa.lon=lon;arrastre=[x,y];dibujarMapa(); }});
  cv.addEventListener('pointerup',e=>{ if(arrastre&&!movido){ const [x,y]=pos(e);
      let mejor=null,bd=30; for(const [sx,sy,i] of pinsVisibles){const d=Math.hypot(sx-x,sy-y);if(d<bd){bd=d;mejor=i;}}
      if(mejor!=null)mostrarPin(mejor); }
    arrastre=null; });
  cv.addEventListener('wheel',e=>{e.preventDefault();zoomMapa(e.deltaY<0?1:-1);},{passive:false});
  cv.addEventListener('touchmove',e=>{ if(e.touches.length===2){ e.preventDefault();
    const d=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
    if(pellizco&&Math.abs(d-pellizco)>40){zoomMapa(d>pellizco?1:-1);pellizco=d;} else if(!pellizco)pellizco=d; }},{passive:false});
  cv.addEventListener('touchend',()=>pellizco=0);
  dibujarMapa();
}

/* ---------- Navegación / arranque ---------- */
function aPestana(v){
  if(v===pestana&&vista===v)return;
  historial.push({vista,parada:paradaActual,ruta:rutaActual});
  pestana=v;
  ({inicio:pintarInicio,paradas:pintarParadas,mapa:pintarMapa,
    favoritos:pintarFavoritos,avisos:pintarAvisos})[v]();
  window.scrollTo(0,0);
}
function volver(){
  const ant=historial.pop();
  if(!ant){ pintarInicio(); return; }
  if(ant.vista==='parada')return abrirParada(ant.parada,false);
  if(ant.vista==='ruta')return abrirRuta(ant.ruta,false);
  pestana=ant.vista;
  ({inicio:pintarInicio,paradas:pintarParadas,mapa:pintarMapa,
    favoritos:pintarFavoritos,avisos:pintarAvisos})[ant.vista]();
}
function pintarNav(){
  document.querySelectorAll('#nav button').forEach(b=>
    b.classList.toggle('sel',b.dataset.v===pestana));
}
async function arrancar(){
  try{ D=await (await fetch('datos/datos.json')).json(); }
  catch(e){ $('#contenido').innerHTML='<p class="nota">No se pudieron cargar los horarios. Revisa tu conexión y vuelve a abrir.</p>'; return; }
  D.patrones.forEach((p,pat)=>p[2].forEach((pi,pos)=>{
    if(!porParada.has(pi))porParada.set(pi,[]); porParada.get(pi).push([pat,pos]); }));
  pintarInicio(); programarAvisos();
  setInterval(()=>{ if(vista==='inicio')pintarInicio(); },60000);
  const esIOS=/iPad|iPhone|iPod/.test(navigator.userAgent);
  const instalada=navigator.standalone||matchMedia('(display-mode: standalone)').matches;
  if(esIOS&&!instalada) $('#instalar').hidden=false;
  if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
}
arrancar();
