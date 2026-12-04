'use strict';
(() => {
    const el=id=>document.getElementById(id);
    const categories=['Firmes','Señalización','Marcas Viales','Contención y balizamiento'];
    const slugs=['firmes','senales','marcas_viales','contencion_balizamiento'];
    const video=el('vp-video'), float=el('video-player'), selector=el('media-video-select');
    let catalogue, media=new Map(), group, index=0, part, clip=null, rows=new Map(), options=[], generation=0, time=0, waiting=false, autoNext=false, currentFrame=-1;
    let lastImage=-1, draft=null, corners=[], editKey=null, editId=null, editSource=null, reloadGeneration=0, mapGeneration=0;
    const chosen=new Set(), storeKey='granada-pages-etiquetas-v1';
    const format=n=>Number(n).toLocaleString('es-ES',{maximumFractionDigits:2});
    const node=(tag,value)=>{const n=document.createElement(tag);n.textContent=value;return n;};
    function status(message){el('estado').textContent=message;}
    function tab(name){for(const b of document.querySelectorAll('.stab')){const on=b.dataset.tab===name;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));el('tab-'+b.dataset.tab).classList.toggle('active',on);}}
    function expand(key){const body=el('study-'+key+'-body'), button=body.previousElementSibling;body.classList.remove('collapsed');button.classList.remove('collapsed');button.setAttribute('aria-expanded','true');}
    for(const b of document.querySelectorAll('.stab'))b.onclick=()=>tab(b.dataset.tab);
    for(const b of document.querySelectorAll('#video-pane .lgroup-hdr')){
        b.removeAttribute('onclick');b.onclick=()=>{const closed=el(b.getAttribute('aria-controls')).classList.toggle('collapsed');b.classList.toggle('collapsed',closed);b.setAttribute('aria-expanded',String(!closed));};
    }
    el('tb-sidebar').onclick=()=>{el('sidebar').hidden=!el('sidebar').hidden;window.dispatchEvent(new Event('resize'));};
    function showVideo(on){
        float.hidden=!on;
        const button=el('study-show-video');
        button.textContent=on?'Ocultar vídeo':'Mostrar vídeo';
        button.setAttribute('aria-expanded',String(on));
        if(on)requestAnimationFrame(position);
    }
    function mapView(){el('documento').hidden=true;el('map-wrap').hidden=false;el('map-toolbar').hidden=false;window.dispatchEvent(new Event('resize'));}
    el('study-show-video').onclick=()=>{mapView();showVideo(float.hidden);};el('vp-close').onclick=()=>showVideo(false);
    el('vp-restaurar').onclick=()=>{float.removeAttribute('style');delete float.dataset.max;delete float.dataset.min;};
    el('vp-minimizar').onclick=()=>float.toggleAttribute('data-min');
    el('vp-maximizar').onclick=()=>{delete float.dataset.min;float.toggleAttribute('data-max');};
    const handle=el('vp-bar');
    let drag=null;
    handle.onpointerdown=e=>{
        if(e.button!==0||e.target.closest('button')||float.hasAttribute('data-max')||el('map-wrap').classList.contains('comparando'))return;
        const r=float.getBoundingClientRect();drag=[e.clientX-r.left,e.clientY-r.top];
        handle.setPointerCapture(e.pointerId);
    };
    handle.onpointermove=e=>{
        if(!drag)return;
        const parent=float.offsetParent.getBoundingClientRect();
        Object.assign(float.style,{bottom:'auto',left:Math.max(0,Math.min(parent.width-float.offsetWidth,e.clientX-parent.left-drag[0]))+'px',
            top:Math.max(0,Math.min(parent.height-float.offsetHeight,e.clientY-parent.top-drag[1]))+'px'});
    };
    handle.onlostpointercapture=()=>{drag=null;};
    el('vp-aparte').onclick=()=>{
        if(!group)return;
        const url=new URL(location.href);
        url.search=new URLSearchParams({grupo:group.id,video_suelto:'1',t:String(time),capas:[...chosen].map(c=>slugs[categories.indexOf(c)]).join(',')});
        window.open(url.href,'_blank','popup,noopener,width=720,height=480');
    };

    const measureButton=el('vp-measure-frame'),rule=el('vp-regla'),notice=el('vp-mensaje'),pkField=el('vp-pk-input');
    let startPoint=null;
    function messageInVideo(text){notice.textContent=text;notice.hidden=!text;}
    function measure(on){
        startPoint=null;rule.replaceChildren();rule.toggleAttribute('hidden',!on);video.controls=!on;
        measureButton.setAttribute('aria-pressed',String(on));
        if(on){video.pause();rule.setAttribute('viewBox','0 0 '+video.videoWidth+' '+video.videoHeight);position();}
        messageInVideo(on?'Marca dos puntos en el fotograma para medir en píxeles.':'');
    }
    measureButton.onclick=()=>measure(rule.hasAttribute('hidden'));
    for(const event of ['play','seeking','emptied'])video.addEventListener(event,()=>{if(!rule.hasAttribute('hidden'))measure(false);});
    video.addEventListener('loadeddata',()=>{measureButton.disabled=!video.videoWidth;});
    video.addEventListener('emptied',()=>{measureButton.disabled=true;});
    rule.onpointerdown=e=>{
        const r=rule.getBoundingClientRect();
        if(!r.width||!r.height)return;
        const x=(e.clientX-r.x)*video.videoWidth/r.width,y=(e.clientY-r.y)*video.videoHeight/r.height;
        function shape(tag,attrs){
            const s=document.createElementNS(rule.namespaceURI,tag);
            for(const [key,value] of Object.entries(attrs))s.setAttribute(key,value);
            s.setAttribute('stroke','#ffde47');s.setAttribute('stroke-width','2');s.setAttribute('vector-effect','non-scaling-stroke');rule.append(s);
        }
        if(!startPoint)rule.replaceChildren();
        shape('circle',{cx:x,cy:y,r:3*video.videoWidth/r.width,fill:'#fff'});
        if(startPoint){
            shape('line',{x1:startPoint.x,y1:startPoint.y,x2:x,y2:y});
            messageInVideo(format(Math.hypot(x-startPoint.x,y-startPoint.y))+' px en la imagen de '+video.videoWidth+' × '+video.videoHeight+' px');
            startPoint=null;
        }else{startPoint={x,y};messageInVideo('Marca el segundo punto.');}
    };
    const pkOptions=el('vp-hitos');
    function pkChoices(hits){
        pkOptions.replaceChildren(...hits.map(h=>{const o=new Option(h.etiqueta+' · '+format(h.t)+' s');o.dataset.t=h.t;o.dataset.hito=h.etiqueta;return o;}));
        pkField.disabled=el('vp-pk-button').disabled=!hits.length;
        pkField.title=hits.length?'Saltar a un paso acreditado por un hito DERA':'Sin paso acreditado por un hito DERA en este recorrido';
        pkField.setCustomValidity('');pkField.value='';
    }
    pkField.oninput=()=>pkField.setCustomValidity('');
    el('vp-pk-form').onsubmit=e=>{
        e.preventDefault();
        const terms=pkField.value.trim().toUpperCase().replace(',','.');
        const options=Array.from(pkOptions.options);
        const exact=options.find(o=>o.value===pkField.value);
        const matches=exact?[exact]:options.filter(o=>o.dataset.hito===terms||o.dataset.hito.split(' PK ')[1]===terms);
        if(matches.length!==1){
            pkField.setCustomValidity(matches.length?'Hay varios pasos. Elige la carretera y el instante.':'Elige un paso acreditado de la lista.');pkField.reportValidity();return;
        }
        pkField.setCustomValidity('');seek(Number(matches[0].dataset.t));pkField.blur();
    };
    async function json(url){
        const r=await fetch(url);
        if(!r.ok)throw Error('No se pudo leer '+url+' ('+r.status+').');
        if(url.endsWith('.gz') && !r.headers.get('Content-Encoding')) {
            const bytes=await r.arrayBuffer();
            if(new Uint8Array(bytes)[0]===31)return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
            return JSON.parse(new TextDecoder().decode(bytes));
        }
        return r.json();
    }
    function download(name,data){
        const href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
        const a=document.createElement('a');a.href=href;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(href),3000);
    }
    function annotations(){return JSON.parse(localStorage.getItem(storeKey)||'{}');}
    let revisiones={};
    function cargarRevisiones(){
        try{revisiones=annotations();}
        catch(e){status('No se pudieron leer las etiquetas locales: '+e.message);}
    }
    cargarRevisiones();
    window.addEventListener('storage',e=>{if(e.key===storeKey||e.key===null){cargarRevisiones();lastImage=-1;paint(currentFrame);}});
    function persist(change){try{const obj=annotations();change(obj);localStorage.setItem(storeKey,JSON.stringify(obj));revisiones=obj;lastImage=-1;paint(currentFrame);return true;}catch(e){el('estado-editor').textContent='No se pudo guardar en este navegador: '+e.message;return false;}}
    function position(){
        if(!video.videoWidth || float.hidden)return;
        const w=video.clientWidth,h=video.clientHeight,s=Math.min(w/video.videoWidth,h/video.videoHeight),vw=s*video.videoWidth,vh=s*video.videoHeight;
        const box={left:(w-vw)/2+'px',top:(h-vh)/2+'px',width:vw+'px',height:vh+'px'};
        Object.assign(el('cajas').style,box);Object.assign(rule.style,box);
    }
    new ResizeObserver(position).observe(el('imagen'));
    function layer(item,ref){
        const ns='http://www.w3.org/2000/svg', color=ref?'#ffe451':['#ff8864','#ffcb44','#44e0fa','#9eee83'][categories.indexOf(item.categoria)];
        function figure(tag,attrs){const p=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))p.setAttribute(k,v);
            p.setAttribute('stroke',color);p.setAttribute('fill','none');p.setAttribute('stroke-width','2');p.setAttribute('vector-effect','non-scaling-stroke');p.dataset.categoria=item.categoria;
            p.dataset.id=item.id;p.dataset.origen=ref?'referencia':item.sha256?'revision':'automatico';
            const title=document.createElementNS(ns,'title');title.textContent=item.etiqueta||item.tipo||item.clase;p.append(title);
            if(ref)p.setAttribute('stroke-dasharray','5 3');el('cajas').append(p);}
        if(item.bbox){const [x,y,width,height]=item.bbox;figure('rect',{x,y,width,height});}
        for(const polygon of item.poligonos||[]) if(polygon.length>2)figure('polygon',{points:polygon.map(p=>p.join(',')).join(' ')});
    }
    function paint(frame){
        if(frame===lastImage)return;lastImage=frame;el('cajas').replaceChildren();if(!clip||waiting)return;
        const locales=revisiones[clip.sha256+'@'+frame]||[], corregidas=new Set(locales.map(r=>r.base).filter(Boolean));
        for(const item of rows.get(frame)||[])if(chosen.has(item.categoria)&&!corregidas.has(item.id))layer(item,false);
        for(const item of locales)if(chosen.has(item.categoria))layer(item,false);
        for(const r of clip.referencias||[])if(r.frame===frame && chosen.has(r.categoria))layer(r,true);
    }
    function velocidadGPS(local){
        if(!clip || !part || clip.video!==part.video || clip.sha256!==catalogue.capitulos[part.video].sha256 ||
            local<part.inicio_s || local>=part.fin_s)return null;
        const linea=clip.tramos.find(q=>q.length && q[0].t<=local && local<=q[q.length-1].t);
        if(!linea)return null;
        let lo=0,hi=linea.length-1;
        while(lo<hi){const m=(lo+hi)>>>1;if(linea[m].t<local)lo=m+1;else hi=m;}
        const b=linea[lo],a=linea[lo-1];
        if(b.t===local)return Number.isFinite(b.speed)?b.speed:null;
        if(!a || a.t<part.inicio_s || b.t>=part.fin_s || b.t-a.t>1.001 ||
            !Number.isFinite(a.speed) || !Number.isFinite(b.speed))return null;
        return a.speed+(b.speed-a.speed)*(local-a.t)/(b.t-a.t);
    }
    function actualizarVelocidad(local){
        const velocidad=velocidadGPS(local);
        el('vp-speed-value').textContent=velocidad===null?'—':velocidad.toFixed(0);
    }
    function clock(local,frame=null){
        if(!part)return;
        time=Math.min(part.fin_continuo_s,Math.max(part.inicio_continuo_s,part.inicio_continuo_s+local-part.inicio_s));
        el('continuo').value=time;el('reloj').textContent=format(time)+' / '+format(group.duracion_s)+' s';
        if(document.activeElement!==el('segundo'))el('segundo').value=time.toFixed(2);
        actualizarVelocidad(local);
        window.mapaGranada?.sincronizar(time);window.granadaGemeloPages?.sincronizar(time);
        const pk=window.mapaGranada?.pk(time)||'';
        el('pk-actual').textContent=pk;if(document.activeElement!==pkField)pkField.value=pk.split(' PK ')[1]||'';
        currentFrame=frame??Math.floor(local*(clip?.fps||25)+.0001);paint(currentFrame);
    }
    function lastFrameTime(){
        return Math.max(part.inicio_s,part.fin_s-1/clip.fps);
    }
    function next(){if(!part||waiting||autoNext)return;autoNext=true;
        if(index+1<group.partes.length)openPart(index+1,group.partes[index+1].inicio_s,true);
        else{
            video.pause();video.currentTime=lastFrameTime();
            status('Fin del recorrido.');
        }
    }
    function update(local,frame){
        if(waiting||!clip||video.seeking||local<part.inicio_s-.0001)return;
        if(local>=part.fin_s-.0001){
            if(!video.paused)next();
            return;
        }
        clock(local,frame);
    }
    video.onseeking=()=>{
        if(waiting||!clip)return;
        if(video.currentTime<part.inicio_s)video.currentTime=part.inicio_s;
        else if(video.currentTime>=part.fin_s)video.currentTime=lastFrameTime();
    };
    video.onplay=()=>{
        if(!waiting&&autoNext&&index===group.partes.length-1){
            openPart(0,group.partes[0].inicio_s,true);
        }
    };
    let fotogramaPresentado=null;
    if(video.requestVideoFrameCallback){const tick=(_now,meta)=>{fotogramaPresentado={generacion:generation,segundo:meta.mediaTime};update(meta.mediaTime,Math.round(meta.mediaTime*(clip?.fps||25)));video.requestVideoFrameCallback(tick);};video.requestVideoFrameCallback(tick);}
    video.ontimeupdate=()=>{if(!video.requestVideoFrameCallback||video.paused)update(video.currentTime);};
    video.onended=next;
    function inventoryMenu(){
        const opt=el('origen').value==='optica', filter=el('filtro').value;
        options=[];
        if(clip){
            const add=(frame,o)=>{const t=frame/clip.fps;if(t>=part.inicio_s&&t<part.fin_s&&(!filter||o.categoria===filter))options.push({...o,frame});};
            if(opt)for(const r of clip.referencias||[])add(r.frame,r);
            else for(const s of clip.muestras)for(const o of s.observaciones)add(s.frame,o);
        }
        const out=el('hallazgo');out.replaceChildren();
        for(const [i,o] of options.entries())out.add(new Option('f. '+o.frame+' · '+(o.etiqueta||o.tipo||o.clase),String(i)));
        if(!options.length)out.add(new Option('Sin observaciones para esta selección',''));
        el('ver-hallazgo').disabled=!options.length;
    }
    function counts(){
        el('conteos').replaceChildren();
        categories.forEach((c,i)=>{const n=group?.conteos?.[c]||0;el('vision-count-'+slugs[i]).textContent=format(n);
            const exportar=el('vision-export-'+slugs[i]);
            exportar.disabled=!clip||!chosen.has(c);
            exportar.title='Descargar '+c+' de la parte seleccionada';
            if(!el('filtro').value||el('filtro').value===c)el('conteos').append(node('p',c+' · '+format(n)+' propuestas en el recorrido'));});
    }
    let revisionPendiente=0;
    async function recorrerHallazgos(sentido){
        if(!group||!part)return;
        video.pause();
        const revision=++revisionPendiente, carga=generation, seleccion=group;
        const optica=el('origen').value==='optica', filtro=el('filtro').value;
        const aviso=el('revision-muestra');
        const local=waiting?part.inicio_s+time-part.inicio_continuo_s:video.currentTime;
        const origen=Math.floor(local*catalogue.capitulos[part.video].fps+.0001);
        aviso.textContent='Buscando el fotograma en el recorrido…';
        try{
            for(let i=index;i>=0&&i<seleccion.partes.length;i+=sentido){
                const p=seleccion.partes[i];
                if(!media.get(p.video)?.src)continue;
                const meta=catalogue.capitulos[p.video];
                const datos=clip?.video===p.video?clip:await json(meta.datos);
                if(revision!==revisionPendiente||carga!==generation||seleccion!==group||!video.paused)return;
                if(datos.video!==p.video||datos.sha256!==meta.sha256)throw Error('La muestra no corresponde a esta toma.');
                const muestras=optica?(datos.referencias||[]).map(r=>({frame:r.frame,observaciones:[r]})):datos.muestras;
                let destino=null;
                for(const s of muestras){
                    const t=s.frame/datos.fps;
                    if(t<p.inicio_s||t>=p.fin_s||(i===index&&(s.frame-origen)*sentido<=0))continue;
                    if(destino&&(s.frame-destino.frame)*sentido>0)continue;
                    const visibles=s.observaciones.filter(o=>!filtro||o.categoria===filtro);
                    if(!visibles.length)continue;
                    if(destino?.frame!==s.frame)destino={frame:s.frame,categorias:new Set()};
                    for(const o of visibles)destino.categorias.add(o.categoria);
                }
                if(!destino)continue;
                for(const c of destino.categorias){
                    chosen.add(c);el('vision-layer-'+slugs[categories.indexOf(c)]).checked=true;
                }
                counts();lastImage=-1;mapView();showVideo(true);
                const segundo=(destino.frame+.1)/datos.fps;
                if(i!==index||waiting)await openPart(i,segundo,false,datos);
                else seek(p.inicio_continuo_s+segundo-p.inicio_s);
                if(group!==seleccion||index!==i)return;
                aviso.textContent=(optica?'Referencia óptica':'Propuesta automática')+' · '+p.video+' · fotograma '+destino.frame+' · '+format(destino.frame/datos.fps)+' s de la toma.';
                return;
            }
            aviso.textContent='Fin de la búsqueda. No hay más fotogramas con esta selección en ese sentido.';
        }catch(e){if(revision===revisionPendiente)aviso.textContent=e.message;}
    }
    el('hallazgo-anterior').onclick=()=>recorrerHallazgos(-1);
    el('hallazgo-siguiente').onclick=()=>recorrerHallazgos(1);
    async function openPart(i,local,play=false,preparado=null){
        ++revisionPendiente;
        const epoch=++generation;video.onloadedmetadata=null;video.onseeked=null;video.onerror=null;waiting=true;autoNext=false;
        video.pause();video.removeAttribute('src');video.load();clip=null;rows.clear();lastImage=-1;currentFrame=-1;el('cajas').replaceChildren();
        index=i;part=group.partes[i];el('parte').value=String(i);el('vp-title').textContent=part.video;el('vp-title').title='Parte '+(i+1)+' de '+group.partes.length;
        clock(local);counts();inventoryMenu();el('revisar').disabled=true;
        const meta=catalogue.capitulos[part.video], record=media.get(part.video);
        try {
            const details=preparado||await json(meta.datos);
            if(epoch!==generation)return;
            if(details.video!==part.video || details.sha256!==meta.sha256 || (record&&meta.sha256!==record.sha256_original))throw Error('La identidad del capítulo difiere del catálogo.');
            clip=details;rows=new Map(details.muestras.map(s=>[s.frame,s.observaciones]));counts();inventoryMenu();actualizarVelocidad(local);
            if(!record?.src){status(part.video+' · vídeo pendiente de preparar. GPS e inventario disponibles.');return;}
            const source=new URL(record.src,document.baseURI);
            if(source.origin!==location.origin && source.protocol!=='https:')throw Error('URL de vídeo externa no admitida.');
            video.onloadedmetadata=()=>{
                if(epoch!==generation)return;
                waiting=false;video.currentTime=Math.max(part.inicio_s,Math.min(local,part.fin_s-.001));
                position();lastImage=-1;clock(video.currentTime);
                el('revisar').disabled=false;
                status(part.video+' · '+group.nombre+' · '+[...media.values()].filter(m=>m.src).length+'/'+media.size+' capítulos con vídeo.');
                if(play)video.play().catch(e=>status(e.message));
            };
            video.onseeked=()=>{if(epoch===generation&&!waiting){lastImage=-1;update(video.currentTime);}};
            video.onerror=()=>{if(epoch===generation){waiting=true;el('revisar').disabled=true;status('No se pudo reproducir '+part.video+'.');}};
            video.src=source.href;
        }catch(e){if(epoch===generation)status(e.message);}
    }
    function seek(t,play=false){if(!group||!Number.isFinite(t))return;++revisionPendiente;autoNext=false;t=Math.max(0,Math.min(t,group.duracion_s-.001));
        let i=group.partes.findIndex(p=>p.inicio_continuo_s<=t && t<p.fin_continuo_s);if(i<0)i=group.partes.length-1;
        const p=group.partes[i],local=t-p.inicio_continuo_s+p.inicio_s;
        if(i!==index||waiting)openPart(i,local,play);else{if(!play)video.pause();video.currentTime=local;}}
    function listParts(){
        const preparados=group.partes.filter(p=>media.get(p.video)?.src);
        const segundos=preparados.reduce((s,p)=>s+p.fin_s-p.inicio_s,0);
        const duracion=s=>new Date(Math.round(s*100)*10).toISOString().slice(11,22).replace('.',',');
        el('cobertura-tramo').textContent='Vídeo disponible en '+preparados.length+' de '+group.partes.length+(group.partes.length===1?' parte':' partes')+' · '+duracion(segundos)+' de '+duracion(group.duracion_s);
        el('parte').replaceChildren(...group.partes.map((p,i)=>new Option((i+1)+' · '+p.video+(media.get(p.video)?.src?'':' · vídeo pendiente'),String(i))));
        el('continuo').max=group.duracion_s;el('segundo').max=group.duracion_s;
    }
    async function setGroup(){
        const request=++mapGeneration;
        group=catalogue.grupos.find(g=>g.id===selector.value);mapView();window.granadaGemeloPages?.cerrar();el('pagina-geo').hidden=true;
        const indicador=el('loading-indicator');
        indicador?.classList.add('show');
        el('map').setAttribute('aria-busy','true');
        el('hito').replaceChildren();el('ver-hito').disabled=true;pkChoices([]);
        listParts();
        openPart(0,group.partes[0].inicio_s);try{await window.mapaGranada.abrir(group);if(request!==mapGeneration)return;
            const hits=window.mapaGranada?.hitos(group)||[];el('hito').replaceChildren(...hits.map(h=>new Option(h.etiqueta,String(h.t))));
            el('ver-hito').disabled=!hits.length;pkChoices(hits);clock(part.inicio_s+time-part.inicio_continuo_s);
        }catch(e){if(request===mapGeneration)status(e.message);}
        finally{if(request===mapGeneration){indicador?.classList.remove('show');el('map').setAttribute('aria-busy','false');}}
    }
    async function init(){
        const request=++reloadGeneration;
        const [c,m]=await Promise.all([json('datos/catalogo.json'),json('manifest-video.json')]);
        if(request!==reloadGeneration)return;
        const anterior=selector.value;
        const anteriorSrc=media.get(part?.video)?.src;
        catalogue=c;media=new Map(m.capitulos.map(r=>[r.video,r]));
        const disponibles=m.capitulos.filter(r=>r.src);
        const secs=disponibles.reduce((s,r)=>s+r.duracion_s,0);
        const cobertura=el('cobertura');
        if(cobertura)cobertura.textContent=disponibles.length+' de '+m.capitulos.length+' capítulos con vídeo · '+format(secs)+' s disponibles en esta edición.';
        selector.replaceChildren();for(const kind of ['jornada','lote','tramo']){const o=document.createElement('optgroup');o.label={jornada:'Jornada',lote:'Lote',tramo:'Tramo'}[kind];
            for(const g of c.grupos.filter(g=>g.tipo===kind))o.append(new Option(g.nombre,g.id));selector.append(o);}
        const wanted=anterior||new URLSearchParams(location.search).get('grupo');if(c.grupos.some(g=>g.id===wanted))selector.value=wanted;
        const actualizado=c.grupos.find(g=>g.id===selector.value);
        if(group?.id===actualizado?.id&&part&&JSON.stringify(group.partes)===JSON.stringify(actualizado.partes)){
            group=actualizado;part=group.partes[index];listParts();el('parte').value=String(index);
            if(anteriorSrc!==media.get(part.video)?.src){
                const local=waiting?part.inicio_s+time-part.inicio_continuo_s:video.currentTime;
                await openPart(index,local,!video.paused);
            }
            return;
        }
        await setGroup();
    }
    selector.onchange=()=>{
        const url=new URL(location.href);
        url.searchParams.set('grupo',selector.value);
        history.replaceState(null,'',url);
        return setGroup();
    };
    el('cargar').onclick=setGroup;el('recargar').onclick=()=>init().catch(e=>status(e.message));
    el('btn-reset-estudio')?.addEventListener('click',()=>{
        if(!confirm('¿Reiniciar la vista de este recorrido? Se cerrarán el vídeo y las herramientas abiertas. Los cambios guardados seguirán en este navegador.'))return;
        location.reload();
    });
    el('parte').onchange=()=>{const i=Number(el('parte').value);openPart(i,group.partes[i].inicio_s);};
    el('continuo').onchange=()=>seek(Number(el('continuo').value));
    el('vp-seek-form').onsubmit=e=>{e.preventDefault();seek(el('segundo').valueAsNumber);};
    el('filtro').add(new Option('Todas',''));categories.forEach(c=>{el('filtro').add(new Option(c,c));el('clase').add(new Option(c,c));});
    categories.forEach((c,i)=>{const toggle=el('vision-layer-'+slugs[i]);toggle.checked=false;toggle.onchange=()=>{toggle.checked?chosen.add(c):chosen.delete(c);counts();lastImage=-1;paint(currentFrame);};
        el('vision-export-'+slugs[i]).onclick=()=>{if(!clip)return;download(part.video+'-'+slugs[i]+'.json',{grupo:group.id,video:part.video,sha256:catalogue.capitulos[part.video].sha256,categoria:c,
            muestras:clip.muestras.filter(s=>s.frame/clip.fps>=part.inicio_s&&s.frame/clip.fps<part.fin_s).map(s=>({frame:s.frame,observaciones:s.observaciones.filter(o=>o.categoria===c)})).filter(s=>s.observaciones.length)});};});
    el('categoria-hallazgo').replaceChildren(...Array.from(el('filtro').options,o=>o.cloneNode(true)));
    el('filtro').onchange=()=>{++revisionPendiente;el('categoria-hallazgo').value=el('filtro').value;counts();inventoryMenu();};
    el('categoria-hallazgo').onchange=()=>{el('filtro').value=el('categoria-hallazgo').value;el('filtro').onchange();};
    el('origen').onchange=()=>{++revisionPendiente;inventoryMenu();};
    el('buscar-observaciones').onclick=()=>{tab('video');expand('vision');el('hallazgo').closest('details').open=true;inventoryMenu();};
    el('ver-hallazgo').onclick=()=>{const o=options[Number(el('hallazgo').value)];if(!o||!clip)return;
        const toggle=el('vision-layer-'+slugs[categories.indexOf(o.categoria)]);toggle.checked=true;toggle.onchange();showVideo(true);seek(part.inicio_continuo_s+(o.frame+.1)/clip.fps-part.inicio_s);};
    function fit(){mapView();window.mapaGranada?.encuadrar();}
    el('encuadrar').onclick=el('ajustar').onclick=fit;el('seguir').onchange=e=>window.mapaGranada?.seguir(e.target.checked);el('traza').onchange=e=>window.mapaGranada?.mostrarTraza(e.target.checked);
    el('ver-hito').onclick=()=>{showVideo(true);seek(Number(el('hito').value));};
    function twin(){mapView();el('pagina-geo').hidden=false;window.mapaGranada?.gemelo(time,t=>{showVideo(true);seek(t);});}
    el('pagina-gemelo').onclick=el('complemento-gemelo').onclick=twin;
    el('planta').onclick=()=>{window.granadaGemeloPages?.cerrar();el('pagina-geo').hidden=true;fit();};
    // Las dos vistas conservan el elemento de vídeo y la cronología de la selección.
    const comparar=el('study-compare-views'), ordenar=el('study-order-views'), mapaArea=el('map-wrap');
    let enComparacion=false, videoOculto=false;
    const estilo=document.createElement('style');
    estilo.textContent=`
      #map-wrap.comparando>#map{width:var(--ancho-cartografia)}
      #map-wrap.comparando>#pagina-geo{right:calc(100% - var(--ancho-cartografia))}
      #map-wrap.comparando>#video-player:not([hidden]){left:calc(var(--ancho-cartografia) + 4px);top:4px;bottom:auto;width:calc(100% - var(--ancho-cartografia) - 8px);height:calc(100% - 8px)}
      #map-wrap.comparando>#leyenda-recorrido{right:calc(100% - var(--ancho-cartografia) + 10px)}
      #map-wrap.comparando>#results-panel{right:calc(100% - var(--ancho-cartografia));max-width:var(--ancho-cartografia)}
      @media(max-width:900px){
        #map-wrap.comparando>#map{width:100%;height:var(--ancho-cartografia)}
        #map-wrap.comparando>#pagina-geo{right:0;bottom:calc(100% - var(--ancho-cartografia))}
        #map-wrap.comparando>#video-player:not([hidden]){left:4px;top:calc(var(--ancho-cartografia) + 4px);width:calc(100% - 8px);height:calc(100% - var(--ancho-cartografia) - 8px)}
        #map-wrap.comparando>#leyenda-recorrido{right:10px;bottom:calc(100% - var(--ancho-cartografia) + 10px)}
        #map-wrap.comparando>#results-panel{right:0;bottom:calc(100% - var(--ancho-cartografia));max-width:75%}
      }`;
    document.head.append(estilo);
    function repartir(porcentaje){
        el('ancho-cartografia').value=porcentaje;
        mapaArea.style.setProperty('--ancho-cartografia',porcentaje+'%');
    }
    function cambiarComparacion(abrir){
        if(abrir===enComparacion)return;
        if(abrir){videoOculto=float.hidden;mapView();showVideo(true);repartir(50);}
        enComparacion=abrir;
        mapaArea.classList.toggle('comparando',abrir);
        el('reparto-vistas').hidden=!abrir;
        comparar.setAttribute('aria-pressed',String(abrir));
        comparar.textContent=abrir?'Cerrar comparación':'Comparar vistas';
        if(!abrir && videoOculto)showVideo(false);
        ordenar.disabled=float.hidden;
    }
    comparar.onclick=()=>cambiarComparacion(!enComparacion);
    ordenar.onclick=()=>{cambiarComparacion(true);repartir(50);};
    el('ancho-cartografia').oninput=e=>repartir(e.target.value);
    new MutationObserver(()=>{
        if(float.hidden)cambiarComparacion(false);
        ordenar.disabled=float.hidden;
    }).observe(float,{attributes:true,attributeFilter:['hidden']});

    // Cada lienzo se muestra directamente; la interfaz admite vídeos de otro origen.
    const fotos={}, estadoFotos=el('study-compare-status');
    function descripcionFoto(f){
        return f.video+' · f. '+f.frame+' · '+format(f.local)+' s de cámara · '+format(f.reloj)+' s del recorrido';
    }
    function actualizarFotos(){
        const figuras=[];
        for(const lado of ['a','b']){
            const f=fotos[lado];
            el('study-go-'+lado).disabled=!f;
            if(f){
                const figura=document.createElement('figure'),pie=node('figcaption',lado.toUpperCase()+' · '+descripcionFoto(f));
                figura.style.cssText='flex:1 1 270px;min-width:0;margin:0';
                figura.append(f.imagen,pie);figuras.push(figura);
            }
        }
        el('pareja-ab').replaceChildren(...figuras);
        el('comparar-fotos').disabled=!(fotos.a && fotos.b);
        estadoFotos.textContent=['a','b'].filter(l=>fotos[l]).map(l=>l.toUpperCase()+' · '+descripcionFoto(fotos[l])).join(' / ');
    }
    function fijarFoto(lado){
        const t=video.currentTime;
        if(waiting || !clip || video.readyState<2 || video.seeking || !video.videoWidth || t<part.inicio_s || t>=part.fin_s){
            estadoFotos.textContent='Selecciona un instante con imagen disponible.';return;
        }
        const presentado=fotogramaPresentado?.generacion===generation && Math.abs(t-fotogramaPresentado.segundo)<2/clip.fps;
        const local=presentado?fotogramaPresentado.segundo:t;
        const frame=presentado?Math.round(local*clip.fps):Math.floor(t*clip.fps+.0001);
        const imagen=document.createElement('canvas');
        imagen.width=Math.min(640,video.videoWidth);imagen.height=Math.round(imagen.width*video.videoHeight/video.videoWidth);
        imagen.style.cssText='display:block;width:100%;height:auto';imagen.setAttribute('aria-label','Fotograma '+frame+' de '+part.video);
        imagen.getContext('2d').drawImage(video,0,0,imagen.width,imagen.height);
        fotos[lado]={imagen,frame,local,video:part.video,sha:clip.sha256,grupo:group.id,indice:index,
            reloj:part.inicio_continuo_s+local-part.inicio_s};
        actualizarFotos();
    }
    for(const lado of ['a','b']){
        el('study-set-'+lado).onclick=()=>fijarFoto(lado);
        el('study-go-'+lado).onclick=()=>{
            const f=fotos[lado];
            if(f?.grupo!==group?.id || catalogue.capitulos[f.video].sha256!==f.sha)return;
            mapView();showVideo(true);seek(f.reloj);
        };
    }
    el('comparar-fotos').onclick=()=>el('fotos-ab').showModal();
    selector.addEventListener('change',()=>{
        cambiarComparacion(false);
        if(Object.values(fotos).some(f=>f.grupo!==selector.value)){
            delete fotos.a;delete fotos.b;actualizarFotos();
        }
    });
    function report(){
        if(!group)return;video.pause();el('map-wrap').hidden=true;el('map-toolbar').hidden=true;
        const out=el('documento');out.hidden=false;out.replaceChildren();const back=node('button','Volver al mapa');back.className='tb-btn';back.onclick=mapView;out.append(back);
        out.append(node('h1',el('report-variant').selectedOptions[0].textContent),node('h2',group.nombre),node('p',group.partes.length+' partes · '+format(group.duracion_s)+' segundos filmados.'));
        const table=document.createElement('table');
        for(const c of categories){const row=table.insertRow();row.insertCell().textContent=c;row.insertCell().textContent=format(group.conteos[c])+' propuestas automáticas';}out.append(table);
        out.append(node('p','Las propuestas corresponden a fotogramas muestreados. La traza sitúa la cámara. Las referencias ópticas se consultan por toma y fotograma.'));
        if(el('report-variant').value==='conservacion')out.append(node('p','Para priorizar una actuación, revisa las propuestas en vídeo y contrasta su alcance en campo.'));
        if(el('report-variant').value==='tecnico'){const ul=document.createElement('ul');for(const p of group.partes)ul.append(node('li',p.video+' · '+format(p.inicio_s)+'–'+format(p.fin_s)+' s de la toma'));out.append(ul);}
        if(group.tipo==='jornada' && el('report-variant').value==='tecnico'){
            const pdf=node('a','Descargar informe técnico completo de la jornada');pdf.href='informes/jornada.pdf';pdf.download='Granada - Informe técnico.pdf';out.append(pdf);
        }
        const audio=node('button','Informe de audio del recorrido');audio.className='tb-btn';audio.onclick=reportAudio;out.append(audio);
        const print=node('button','Imprimir o guardar PDF');print.className='tb-btn';print.onclick=()=>window.print();out.append(print);
    }
    function reportAudio(){
        video.pause();el('map-wrap').hidden=true;el('map-toolbar').hidden=true;
        const out=el('documento');out.hidden=false;out.replaceChildren();
        const back=node('button','Volver al mapa');back.className='tb-btn';back.onclick=mapView;
        const frame=document.createElement('iframe');frame.title='Informe de audio del recorrido';
        frame.src='informe-audio.pdf';frame.className='pagina-informe';
        out.append(back,frame);
    }
    el('report-variant').onchange=()=>{
        const out=el('documento');
        if(!out.hidden && out.querySelector('h1')) report();
    };
    el('informe-voz').onclick=reportAudio;
    el('informe').onclick=el('complemento-informe').onclick=report;
    el('descargar').onclick=()=>download('Granada-etiquetas.json',{version:1,etiquetas:annotations()});
    const canvas=el('foto-edicion'), dialog=el('editor');
    function renderEditor(){
        const ctx=canvas.getContext('2d');ctx.drawImage(draft,0,0);
        const saved=annotations()[editKey]||[];el('guardadas').replaceChildren();
        function box(b,color){if(!b)return;ctx.strokeStyle=color;ctx.lineWidth=2;ctx.strokeRect(b[0]*canvas.width,b[1]*canvas.height,b[2]*canvas.width,b[3]*canvas.height);}
        for(const entry of saved){box(entry.bbox,'#72dd9e');const li=node('li',entry.categoria+' · '+entry.etiqueta+' '),b=node('button','Editar');
            b.onclick=()=>{el('objeto-edicion').value=entry.base||'';editarCaja(entry,entry.id);};
            const quitar=node('button',entry.base?'Restaurar propuesta':'Quitar etiqueta');
            quitar.onclick=()=>{if(persist(all=>{all[editKey]=all[editKey].filter(r=>r.id!==entry.id);if(!all[editKey].length)delete all[editKey];})){
                el('objeto-edicion').value='';editarCaja(null,null);el('estado-editor').textContent='Cambio guardado.';}};
            li.append(b,quitar);el('guardadas').append(li);}
        if(corners.length===2)box(rectangle(),'#ffe65c');
        if(corners.length===1){ctx.fillStyle='#ffe65c';ctx.fillRect(corners[0][0]*canvas.width-2,corners[0][1]*canvas.height-2,4,4);}
    }
    function rectangle(){const [[a,b],[c,d]]=corners;return [Math.min(a,c),Math.min(b,d),Math.abs(c-a),Math.abs(d-b)];}
    function editarCaja(item,id){
        editId=id;corners=[];el('etiqueta').value=item?.etiqueta||item?.clase||'';
        if(item){const [x,y,w,h]=item.bbox;corners=[[x,y],[x+w,y+h]];el('clase').value=item.categoria;}
        renderEditor();
    }
    el('objeto-edicion').onchange=e=>{
        const base=e.target.value;
        const revision=(revisiones[editKey]||[]).find(r=>r.base===base);
        const original=(rows.get(editSource.frame)||[]).find(r=>r.id===base);
        editarCaja(revision||original,revision?.id||null);
    };
    el('revisar').onclick=()=>{
        if(waiting||!clip||!video.videoWidth||video.seeking||video.currentTime<part.inicio_s||video.currentTime>=part.fin_s)return;
        video.pause();currentFrame=Math.floor(video.currentTime*clip.fps+.0001);
        editSource={video:part.video,sha256:catalogue.capitulos[part.video].sha256,frame:currentFrame};
        editKey=editSource.sha256+'@'+editSource.frame;
        draft=document.createElement('canvas');canvas.width=draft.width=video.videoWidth;canvas.height=draft.height=video.videoHeight;
        draft.getContext('2d').drawImage(video,0,0);corners=[];editId=null;el('etiqueta').value='';el('estado-editor').textContent='';
        el('objeto-edicion').replaceChildren(new Option('Nueva etiqueta',''),...(rows.get(currentFrame)||[]).filter(o=>o.bbox).map(o=>new Option(o.categoria+' · '+(o.etiqueta||o.clase)+' · '+o.id,o.id)));
        el('identidad').textContent=part.video+' · fotograma '+currentFrame;dialog.showModal();renderEditor();
    };
    canvas.onclick=e=>{const r=canvas.getBoundingClientRect();if(corners.length===2)corners=[];corners.push([(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]);renderEditor();};
    el('guardar').onclick=()=>{const label=el('etiqueta').value.trim();if(corners.length!==2||!label){el('estado-editor').textContent='Escribe una etiqueta y marca dos esquinas.';return;}
        const bbox=rectangle();if(!bbox[2]||!bbox[3])return;
        const base=el('objeto-edicion').value;
        const id=editId||crypto.randomUUID(), item={id,...editSource,categoria:el('clase').value,etiqueta:label,bbox,...(base?{base}:{})};
        const original=base&&(rows.get(editSource.frame)||[]).find(r=>r.id===base);
        if(original?.poligonos&&original.bbox.every((v,i)=>Math.abs(v-bbox[i])<1e-8))item.poligonos=original.poligonos;
        if(persist(all=>{const items=all[editKey]||[];all[editKey]=[...items.filter(e=>e.id!==id&&(!base||e.base!==base)),item];})){
            el('objeto-edicion').value='';
            editId=null;corners=[];el('etiqueta').value='';el('estado-editor').textContent='Etiqueta guardada.';renderEditor();}};
    tab('video');showVideo(true);
    const query=new URLSearchParams(location.search);
    if(query.get('video_suelto')==='1')document.body.classList.add('vp-suelto');
    init().then(()=>{
        if(!document.body.classList.contains('vp-suelto'))return;
        for(const slug of (query.get('capas')||'').split(',').filter(s=>slugs.includes(s))){
            const cb=el('vision-layer-'+slug);cb.checked=true;cb.onchange();
        }
        seek(Number(query.get('t')));
    }).catch(e=>status(e.message));
})();
