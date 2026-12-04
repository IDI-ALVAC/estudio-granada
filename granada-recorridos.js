// Las coordenadas temporales del grupo se traducen a segundos del original antes de utilizar Estudio.
(() => {
    'use strict';
    const urlCatalogo = new URL('datos/catalogo.json', document.currentScript.src);
    const chapter = document.getElementById('media-video-select');
    const groups = document.createElement('select');
    groups.id = 'granada-recorrido';
    groups.setAttribute('aria-label', 'Recorrido a estudiar');
    groups.className = 'f-input';
    groups.style.cssText = chapter.style.cssText + ';width:100%;margin-bottom:5px';
    chapter.parentElement.before(groups);
    chapter.setAttribute('aria-label', 'Capítulo del recorrido');
    const clock = document.createElement('output');
    clock.id = 'granada-tiempo-recorrido';
    const range = document.createElement('input');
    range.id = 'granada-instante-recorrido';
    range.type = 'range';
    range.min = 0;
    range.step = '0.04';
    range.setAttribute('aria-label', 'Instante del recorrido');
    range.style.width = '100%';
    const line = document.createElement('div');
    line.className = 'sec-hint';
    line.append(clock, range);
    chapter.parentElement.after(line);
    const currentVideo = () => document.getElementById('vp-video');
    const fmt = t => new Date(Math.max(0, t) * 1000).toISOString().slice(11,19);
    const report = e => {document.getElementById('study-readiness').textContent = e.message;};
    let catalogue, active, index = 0, generation = 0, loading = false;
    let originalTrack, renderedPart = '';
    const nativeTrack = setVideoTrack;
    function renderTrack(data) {
        const p = active?.partes[index];
        if (!p || p.video!==data.video || !catalogue) {
            renderedPart='';
            nativeTrack(data);
            return;
        }
        renderedPart=[p.video,p.inicio_s,p.fin_s].join('/');
        const meta=catalogue.capitulos[p.video];
        if (p.inicio_s===0 && p.fin_s>=meta.frames/meta.fps-.001) {
            nativeTrack(data);
            return;
        }
        const dentro = t => t>=p.inicio_s && t<p.fin_s;
        // El mapa nativo compone la geometría con estos puntos y sus segmentos originales.
        // La duración del vídeo sigue expresándose en segundos de la toma.
        const points=data.points.filter(q=>dentro(q.t));
        nativeTrack({...data,points,point_count:points.length,
            hitos:data.hitos.filter(h=>dentro(h.t)).map(h=>({...h,desde:Math.max(h.desde,p.inicio_s),hasta:Math.min(h.hasta,p.fin_s)}))});
    }
    setVideoTrack = data => {originalTrack=data;renderTrack(data);};
    function seleccion() {
        if (!active) return null;
        return {id:active.id, tipo:active.tipo==='tramo'?'carretera':active.tipo,
            nombre:active.nombre, titulo:active.nombre, partes:active.partes,
            videos:[...new Set(active.partes.map(p => p.video))], video:active.partes[index].video};
    }
    function publish() {
        window.dispatchEvent(new CustomEvent('granada:recorrido', {detail:seleccion()}));
    }
    function drawClock() {
        if (!active) return;
        const p = active.partes[index];
        const elapsed = Math.max(p.inicio_continuo_s, Math.min(p.fin_continuo_s,
            p.inicio_continuo_s + currentVideo().currentTime - p.inicio_s));
        range.max = active.duracion_s;
        range.value = elapsed;
        clock.textContent = 'Recorrido '+fmt(elapsed)+' / '+fmt(active.duracion_s)+' · Capítulo '+(index+1)+' de '+active.partes.length;
    }
    function partList(g) {
        active = g;
        groups.value = g.id;
        chapter.replaceChildren(...g.partes.map(p => {
            const label = APP_STATE.studyVideos.get(p.video).label;
            const whole = catalogue.capitulos[p.video].frames / catalogue.capitulos[p.video].fps;
            const parcial = p.inicio_s > 0.02 || p.fin_s < whole-0.02;
            return new Option(label + (parcial?' · '+fmt(p.inicio_s)+'–'+fmt(p.fin_s):''), encodeURIComponent(p.video));
        }));
    }
    function updateUrl(p) {
        const url = new URL(location.href);
        for (const key of ['t','revision','auto','vista']) url.searchParams.delete(key);
        url.searchParams.set('grupo', active.id);
        url.searchParams.set('parte', index+1);
        url.searchParams.set('video', p.video);
        history.replaceState(null, '', url);
    }
    async function open(i,t,play=false,show=true,update=true) {
        const p = active?.partes[i];
        if (!p || !Number.isFinite(t) || t<p.inicio_s || t>=p.fin_s) return false;
        const gen = ++generation, el = currentVideo();
        loading = true;
        el.pause();
        index = i; chapter.selectedIndex = i;
        if (update) updateUrl(p);
        try {
            const sha = catalogue.capitulos[p.video].sha256;
            if (VIDEO.currentName!==p.video || VIDEO.sourceSha!==sha || el.readyState<2) {
                await onMediaVideoChosen(encodeURIComponent(p.video));
            }
            if (gen!==generation) return false;
            if (VIDEO.currentName!==p.video || VIDEO.sourceSha!==sha || !el.getAttribute('src'))
                throw Error('No se pudo cargar el capítulo acreditado.');
            if (originalTrack?.video===p.video && renderedPart!==[p.video,p.inicio_s,p.fin_s].join('/'))
                renderTrack(originalTrack);
            if (Math.abs(el.currentTime-t)>.001) el.currentTime = t;
            if (show) toggleStudyVideo(true);
            loading = false;
            drawClock();
            publish();
            if (play) await el.play();
            return true;
        } catch (e) {
            if (gen===generation) report(e);
            return false;
        } finally {
            if (gen===generation) loading=false;
        }
    }
    function irA(video,t) {
        const i = active?.partes.findIndex(p => p.video===video && p.inicio_s<=t && t<p.fin_s);
        return i>=0 ? open(i,t) : Promise.resolve(false);
    }
    window.GranadaRecorridos = {seleccion, irA};
    groups.addEventListener('change', () => {
        const group = catalogue.grupos.find(g => g.id===groups.value);
        window.GranadaEstudio?.cerrar();
        partList(group);
        open(0,group.partes[0].inicio_s);
    });
    range.addEventListener('change', () => {
        const t = Math.min(Number(range.value), active.duracion_s-.001);
        const i = active.partes.findIndex(p => p.inicio_continuo_s<=t && t<p.fin_continuo_s);
        if (i>=0) {
            const p=active.partes[i];
            open(i,p.inicio_s+t-p.inicio_continuo_s,!currentVideo().paused);
        }
    });
    const loadNative = loadMediaVideos;
    loadMediaVideos = async () => {
        const request = ++generation;
        const previous = active, previousIndex = index, el = currentVideo(), previousTime = el.currentTime;
        loading = true;
        try {
            const [,data] = await Promise.all([loadNative(), (async () => {
                const response = await fetch(urlCatalogo);
                if (!response.ok) throw Error('No se pudo leer el catálogo de recorridos de Granada.');
                return response.json();
            })()]);
            if (request!==generation) return;
            for (const g of data.grupos) for (const p of g.partes) {
                const meta = data.capitulos[p.video], v = APP_STATE.studyVideos?.get(p.video);
                if (!v || v.sha256!==meta?.sha256 || !(0<=p.inicio_s && p.inicio_s<p.fin_s &&
                      p.fin_s<=meta.frames/meta.fps+.041))
                    throw Error('Identidad o intervalo no válido en el recorrido '+g.nombre+'.');
            }
            catalogue=data;
            groups.replaceChildren(...[['jornada','Total'],['lote','Lotes'],['tramo','Carreteras']].map(([tipo,nombre])=>{
                const og=document.createElement('optgroup'); og.label=nombre;
                for (const g of data.grupos.filter(g=>g.tipo===tipo)) og.append(new Option(g.nombre,g.id));
                return og;
            }));
            const qs=new URLSearchParams(location.search);
            const g=data.grupos.find(r=>r.id===(previous?.id || qs.get('grupo'))) || data.grupos.find(r=>r.tipo==='jornada');
            partList(g);
            const name=qs.get('video'), wanted=previous?previousIndex:Number(qs.get('parte'))-1;
            const i=g.partes[wanted]?.video===name?wanted:Math.max(0,g.partes.findIndex(p=>p.video===name));
            const p=g.partes[i];
            const local=previous?previousTime:qs.has('t')?Number(qs.get('t')):el.currentTime;
            const t= p.video===name && Number.isFinite(local) && local>=p.inicio_s && local<p.fin_s?local:p.inicio_s;
            await open(i,t,false,false,false);
        } catch(e) { if(request===generation) {loading=false;report(e);} }
    };
    const loadSelected = loadSelectedStudyVideo;
    loadSelectedStudyVideo = () => active ? open(chapter.selectedIndex,active.partes[chapter.selectedIndex].inicio_s) : loadSelected();
    function tick(ended=false) {
        const p=active?.partes[index], el=currentVideo();
        if (loading || !p || VIDEO.currentName!==p.video || el.readyState<1) return;
        if (ended || (!el.paused && el.currentTime>=p.fin_s)) {
            if (index+1<active.partes.length) open(index+1,active.partes[index+1].inicio_s,true);
            else {el.pause();drawClock();}
            return;
        }
        if (!el.seeking && (el.currentTime<p.inicio_s-.001 || el.currentTime>p.fin_s+.001)) {
            el.currentTime=Math.max(p.inicio_s,Math.min(el.currentTime,p.fin_s-1/catalogue.capitulos[p.video].fps));
        }
        drawClock();
    }
    const el=currentVideo();
    el.addEventListener('timeupdate',()=>tick());
    el.addEventListener('seeked',()=>tick());
    el.addEventListener('ended',()=>tick(true));
    function displayFrame() {
        tick();
        el.requestVideoFrameCallback(displayFrame);
    }
    if (el.requestVideoFrameCallback) el.requestVideoFrameCallback(displayFrame);
})();
