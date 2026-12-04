// Estaciones de Granada en la capa y la ficha de consulta del GIS nativo.
(() => {
    'use strict';
    const id = key => document.getElementById(key);
    const numero = (n, dec = 2) => n.toLocaleString('es-ES', {maximumFractionDigits:dec});
    const vigente = owner => !owner._closed && owner._mapVideo === VIDEO.currentName &&
        owner._mapGeneration === VIDEO.loadGeneration;

    function parteActual() {
        const recorrido=window.GranadaRecorridos?.seleccion();
        const parte=recorrido?.partes[id('media-video-select')?.selectedIndex];
        return parte?.video===VIDEO.currentName?parte:null;
    }

    function estaciones(clip, parte) {
        const filas = [];
        let distancia = 0;
        for (const tramo of clip.tramos) {
            let previo = null, ultima = -Infinity;
            const puntos=parte?tramo.filter(p=>p.t>=parte.inicio_s && p.t<parte.fin_s):tramo;
            puntos.forEach((p, i) => {
                if (![p.lon, p.lat, p.t].every(Number.isFinite)) throw Error('Posición GPS inválida.');
                const ll = [p.lon, p.lat];
                if (previo) distancia += ol.sphere.getDistance(previo,ll);
                previo = ll;
                if (p.t - ultima < 1 && i < puntos.length-1) return;
                ultima = p.t;
                filas.push({index:filas.length, station:distancia, station_m:distancia,
                    center:ol.proj.fromLonLat(ll), sections:[], support:[], punto:p});
            });
        }
        return filas;
    }

    const fichaNativa = window.nubeConsultarEstacion;
    window.nubeConsultarEstacion = owner => {
        fichaNativa(owner);
        if (!owner?._granada || !vigente(owner)) return;
        const fila = owner._mapStations?.[owner._selectedSection];
        if (!fila) return;
        const p = fila.punto, hito = GranadaPrograma.pkEnTiempo(p.t);
        for (const cont of [owner,id('gem-map-station')].filter(Boolean)) {
            const pk = Array.from(cont.querySelectorAll('.station-parameters span')).find(s=>s.textContent==='PK de la carretera');
            if (pk && hito) pk.nextElementSibling.textContent = hito+' · paso documentado de la cámara';
            const ubicacion = cont.querySelector('.station-location');
            if (!ubicacion) continue;
            ubicacion.textContent = 'Estación '+(fila.index+1)+' de '+owner._mapStations.length+' · '+numero(p.t)+' s · '+
                numero(p.lat,6)+'°, '+numero(p.lon,6)+'° · '+numero(fila.station,0)+' m de trayectoria GPS acumulada';
            if (Number.isFinite(p.z) && owner._fuenteZ) ubicacion.textContent += ' · Cota '+numero(p.z)+' m ('+owner._fuenteZ+')';
            if (Number.isFinite(p.speed)) ubicacion.textContent += ' · '+numero(p.speed,1)+' km/h (GPS)';
            let ir = cont.querySelector('[data-estacion-video]');
            if (!ir) {
                ir=document.createElement('button'); ir.type='button'; ir.className='f-btn secondary';
                ir.dataset.estacionVideo=''; ir.textContent='Ir al vídeo'; cont.append(ir);
            }
            ir.onclick=()=>{if(vigente(owner)){VIDEO.el.pause();toggleStudyVideo(true);seekStudyVideo(p.t);}};
        }
    };

    let turno = 0;
    async function abrirEstaciones() {
        const owner=id('study-station-map'), video=VIDEO.currentName, generacion=VIDEO.loadGeneration;
        if (!owner || !video) return;
        const pedido=++turno;
        gemMapHide();
        owner._closed=false; owner._granada=true; owner._mapVideo=video; owner._mapGeneration=generacion;
        owner.textContent='Consultando las posiciones GPS de la toma…';
        try {
            const clip = await GranadaAPI.clip(video);
            if (pedido!==turno || !vigente(owner)) return;
            const parte=parteActual();
            const filas = estaciones(clip,parte);
            if (!filas.length) throw Error('Esta toma carece de posiciones GPS.');
            owner._metrics={source_video:video,source_association:'verified',estaciones:filas};
            owner._mapStations=filas; owner._fuenteZ=clip.fuente_z;
            owner._parteGranada=parte;
            owner._parameter='todos'; owner._sectionPicking=true;
            owner._selectSection=index=>{
                if (!vigente(owner) || !filas[index]) return false;
                owner._selectedSection=index; gemMapSetSelection(owner,index); nubeConsultarEstacion(owner); return true;
            };
            const src=new ol.source.Vector({features:filas.map(f=>new ol.Feature({
                geometry:new ol.geom.Point(f.center), s_m:f.station, t:f.punto.t, video
            }))});
            GEM_MAP_LAYER=new ol.layer.Vector({source:src,zIndex:60,declutter:true});
            map.addLayer(GEM_MAP_LAYER);
            activateTool('identify');
            const actual=VIDEO.el.currentTime;
            owner._selectedSection=filas.reduce((i,f,j)=>Math.abs(f.punto.t-actual)<Math.abs(filas[i].punto.t-actual)?j:i,0);
            gemMapLegend(owner._metrics,owner);
            const leyenda=id('gem-map-legend');
            leyenda.querySelector('strong').textContent='Estaciones del recorrido';
            leyenda.querySelector('p').textContent='Posición de la cámara según el GPS de esta toma.';
            owner._selectSection(owner._selectedSection);
            map.getView().fit(src.getExtent(),{padding:[60,60,60,60],maxZoom:19,duration:350});
        } catch(e) { if(pedido===turno && vigente(owner)) owner.textContent=e.message; }
    }

    function iniciar() {
        id('study-visibility-panel')?.remove();
        window.addEventListener('granada:recorrido',()=>{
            const owner=id('study-station-map'), parte=parteActual();
            if(owner?._granada && !owner._closed && (owner._mapVideo!==VIDEO.currentName ||
                parte?.inicio_s!==owner._parteGranada?.inicio_s || parte?.fin_s!==owner._parteGranada?.fin_s)) gemMapHide();
        });
        const abrir=id('btn-granada-gemelo');
        if (abrir) { abrir.textContent='Parámetros en el mapa'; abrir.onclick=abrirEstaciones; }
        const voces=id('transcript-box');
        if (!voces || window.GranadaEscritorio) return;
        const aviso='Las grabaciones y las transcripciones íntegras se consultan en el escritorio. El informe de audio del recorrido está disponible en esta edición.';
        voces.querySelector('.sec-hint').textContent=aviso;
        const grabar=id('study-locucion');
        grabar.title='Consultar la locución del recorrido'; grabar.lastChild.textContent=' Ver locución';
        const consultaNativa=window.abrirLocucion;
        window.abrirLocucion=async()=>{
            const resultado=await consultaNativa();
            const cuerpo=id('locucion-cuerpo');
            if(cuerpo && LOCUCION.abierta && !cuerpo.querySelector('[data-informe-audio]')) {
                const b=document.createElement('button'); b.type='button'; b.className='f-btn secondary';
                b.dataset.informeAudio=''; b.textContent='Informe de audio del recorrido';
                b.onclick=()=>GranadaEstudio.abrirPdf('audio'); cuerpo.append(b);
            }
            return resultado;
        };
        for(const b of [voces.querySelector('button[onclick="transcribeNow()"]'),id('study-audio-source')].filter(Boolean)) {
            b.disabled=true; b.title=aviso;
        }
        const restablecer=window.refreshStudyAudioControl;
        window.refreshStudyAudioControl=()=>{restablecer();const b=id('study-export-audio');if(b){b.disabled=true;b.title=aviso;}};
        window.refreshStudyAudioControl();
    }
    window.GranadaCapaVoz={abrirEstaciones};
    if (window.GranadaEscritorio?.voz) {
        const siguiente=window.fetch.bind(window);
        window.fetch=(input,opts={})=>{
            const url=new URL(input instanceof Request?input.url:input,location.href);
            if(url.origin===location.origin && ['/api/locucion','/api/transcript-cache'].includes(url.pathname)
                && (opts.method||input.method||'GET').toUpperCase()==='GET') return GranadaEscritorio.voz(url);
            return siguiente(input,opts);
        };
    }
    document.addEventListener('DOMContentLoaded',iniciar,{once:true});
})();
