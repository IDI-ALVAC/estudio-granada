// Adaptación del catálogo y la identidad de reproducción al flujo nativo de Estudio.
(() => {
    'use strict';
    const root=new URL('./',document.currentScript.src);
    let pasos=[],nombrePasos='';
    const elem=id=>document.getElementById(id);
    const etiqueta=nombre=>APP_STATE.studyVideos?.get(nombre)?.label;
    const ordinal=h=>Number(h.pk);
    function pkEnTiempo(t) {
        if(nombrePasos!==VIDEO.currentName||!Number.isFinite(t))return null;
        const texto=new Set(pasos.filter(h=>h.desde<=t&&(h.finExclusivo?t<h.hasta:t<=h.hasta)).map(h=>h.road+' PK '+h.pk));
        return texto.size===1?[...texto][0]:null;
    }
    window.GranadaPrograma={pkEnTiempo};
    const setNombre=setStudyVideoName;
    setStudyVideoName=nombre=>{
        setNombre(nombre);
        const rotulo=etiqueta(nombre);
        if(rotulo){
            document.title=rotulo+' · Granada';
            elem('vp-title').textContent=rotulo;
        }
        nombrePasos='';pasos=[];
        elem('map').dataset.estado='cargando';
        document.dispatchEvent(new CustomEvent('study-video-changed',{detail:{video:nombre,rotulo}}));
    };
    const setTraza=setVideoTrack;
    setVideoTrack=datos=>{
        nombrePasos=VIDEO.currentName;pasos=datos.hitos||[];
        setTraza(datos);
        if(VIDEO.points.length){
            for(const f of VIDEO.layers.full.getSource().getFeatures())
                f.setProperties({tipo:'Trayectoria GPS de la cámara',fuente:'GoPro GPMF',recorrido:etiqueta(nombrePasos)});
            VIDEO.carFeat?.setProperties({tipo:'Posición de la cámara',fuente:'GoPro GPMF',recorrido:etiqueta(nombrePasos)});
            const primero=VIDEO.points[0];
            map.getView().cancelAnimations();
            map.getView().setCenter(primero.c);
            map.getView().setZoom(16);
            map.once('postrender',()=>{if(nombrePasos===VIDEO.currentName)elem('map').dataset.estado='listo';});
            map.render();
        }
    };
    const validarURL=videoPlaybackUrl;
    videoPlaybackUrl=(playback,name,proxy)=>{
        validarURL(playback,name,proxy);
        const ficha=APP_STATE.studyVideos?.get(name);
        if(!ficha||ficha.sha256!==playback.source_sha256||!/^[a-f0-9]{64}$/.test(playback.proxy_sha256)||
            !/^GX[0-9]{6}\.MP4$/.test(name))throw Error('La copia de reproducción no corresponde a la toma seleccionada.');
        return window.GranadaEscritorio?.videoURL?.(name)||new URL(playback.public_url,root).href;
    };
    loadMediaVideos=async()=>{
        const selector=elem('media-video-select'),previo=selector.value;
        try {
            const datos=await fetchJson('/api/study-videos?summary=1');
            if(datos.videos.length!==44||datos.videos.some(v=>!v.label||!v.sha256))throw Error('Catálogo o rótulos incompletos.');
            APP_STATE.studyVideos=new Map(datos.videos.map(v=>[v.name,v]));
            selector.replaceChildren(...datos.videos.map(v=>new Option(v.label,encodeURIComponent(v.name))));
            if(previo&&[...selector.options].some(o=>o.value===previo))selector.value=previo;
            await loadRequestedStudyVideo();
        }catch(e){elem('study-readiness').textContent='No se pudo abrir el catálogo de Granada. '+e.message;console.error(e);}
    };
    // El PK de un tiempo solo procede de pasos documentados para ese original.
    seekStudyVideoFromPk=event=>{
        event.preventDefault();
        const input=elem('vp-pk-input'),feedback=elem('vp-pk-feedback'),query=leerBusquedaPk(input.value);
        const pk=query?.pk??(query?query.hito+query.metros/1000:NaN);
        const candidatas=nombrePasos===VIDEO.currentName?pasos.filter(h=>Math.abs(ordinal(h)-pk)<1e-6):[];
        if(candidatas.length!==1){
            input.setAttribute('aria-invalid','true');
            feedback.textContent=candidatas.length?'Hay varios pasos registrados por este PK en la toma.':'No consta un paso único por este PK en la toma.';
            return false;
        }
        input.removeAttribute('aria-invalid');feedback.textContent='';
        return irAlInstantePk(candidatas[0].t,{pk,label:String(pk)});
    };
    const pintarAnillos=visionMaskRings, alineada=visionMaskMatchesAlignedVideo, compatible=visionMaskMatchesPlayback;
    visionMaskRings=m=>window.GranadaAPI?.esMascara(m)?GranadaAPI.anillos(m):pintarAnillos(m);
    visionMaskMatchesAlignedVideo=e=>window.GranadaAPI?.esMascara(e?.mask)?GranadaAPI.alineada(e):alineada(e);
    visionMaskMatchesPlayback=(m,e,verificar)=>window.GranadaAPI?.esMascara(m)?GranadaAPI.alineada(e):compatible(m,e,verificar);
    document.addEventListener('DOMContentLoaded',()=>{
        for(const [key,capa] of Object.entries(layers)){
            const control=elem('chk-'+key);
            if(!control||control.type!=='checkbox')continue;
            const reflejar=()=>{control.checked=capa.getVisible();};
            reflejar();capa.on('change:visible',reflejar);
        }
        fetchJson('/api/ejes-recorrido').then(datos=>{
            const fs=new ol.format.GeoJSON().readFeatures(datos,{featureProjection:map.getView().getProjection()});
            for(const f of fs){
                const {matricula,denominacion,fuente}=f.getProperties();
                f.setProperties({nombre:matricula+' · '+denominacion,carretera:matricula,tipo:'Eje IGN',fuente});
            }
            const trazado=layers.trazado;
            const ejes=new ol.layer.Vector({source:new ol.source.Vector({features:fs}),visible:trazado.getVisible(),
                opacity:trazado.getOpacity(),zIndex:4,style:styleLinea('#99732f',2)});
            trazado.on('change:visible',()=>ejes.setVisible(trazado.getVisible()));
            trazado.on('change:opacity',()=>ejes.setOpacity(trazado.getOpacity()));
            map.addLayer(ejes);
        }).catch(e=>showToast('No se pudieron leer los ejes de Granada. '+e.message));
        const campoVelocidad=elem('vp-speed-field');
        if(campoVelocidad)campoVelocidad.title='Velocidad GPS en km/h. Cuando falta la velocidad de cámara, se estima entre posiciones del mismo tramo.';
        const sel=elem('media-video-select');
        sel.addEventListener('change',async()=>{
            const actual=decodeURIComponent(sel.value);
            const url=new URL(location.href);
            url.searchParams.set('video',actual);
            history.replaceState(null,'',url);
            await loadSelectedStudyVideo();
            if(VIDEO.currentName===actual&&VIDEO.el?.getAttribute('src'))toggleStudyVideo(true);
        });
    });
})();
