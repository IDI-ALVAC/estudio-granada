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
    function instalarImagenInventario() {
        const panel=elem('inventario-contrastado'),dialogo=elem('study-vision-details');
        const figura=document.createElement('figure');
        figura.style.cssText='margin:.5rem 0';
        const pie=document.createElement('figcaption');
        pie.className='sec-hint';
        pie.setAttribute('role','status');
        const imagen=(id,alt)=>{
            const img=document.createElement('img');
            img.id=id;img.alt=alt;
            img.style.cssText='display:block;max-width:100%;height:auto;margin:.35rem 0';
            return img;
        };
        const fotograma=imagen('granada-inventario-fotograma','Fotograma completo de la toma');
        const recorte=imagen('granada-inventario-recorte','Detalle del elemento');
        figura.append(pie);elem('inventario-foto').after(figura);
        let solicitud=null,clave='';
        function vaciar() {
            solicitud?.abort();solicitud=null;clave='';
            figura.replaceChildren(pie);pie.textContent='';
            fotograma.removeAttribute('src');recorte.removeAttribute('src');
        }
        async function cargar() {
            const m=muestraInventarioActual(),catalogo=inventarioEstudio.catalogo;
            if (!dialogo.open || !panel.open || panel.hidden || !m || catalogo?.video!==VIDEO.currentName ||
                catalogo.video_sha256!==VIDEO.sourceSha) {vaciar();return;}
            const nueva=[catalogo.video_sha256,m.id,m.frame].join('@');
            if (nueva===clave)return;
            vaciar();clave=nueva;
            if (!Array.isArray(m.bbox_xywh_normalizada)) {pie.textContent='Sin imagen de contraste asociada.';return;}
            const controller=solicitud=new AbortController();
            pie.textContent='Cargando el fotograma de la toma…';
            try {
                const query=new URLSearchParams({file:catalogo.video,id:m.id});
                const response=await fetch('/api/inventario-fotograma?'+query,{signal:controller.signal});
                const data=await response.json();
                if (controller.signal.aborted)return;
                if (!response.ok || !data.ok)throw Error(data.error||'No se pudo leer la imagen de contraste.');
                if (data.id!==m.id || data.video_sha256!==catalogo.video_sha256 || data.frame!==m.frame ||
                    Math.abs(data.t-m.pts_s)>=.0001)throw Error('La imagen recibida corresponde a otro fotograma.');
                Object.assign(fotograma.dataset,{id:data.id,frame:data.frame,pts:data.t,video:data.video});
                fotograma.src=data.imagenes.frame;recorte.src=data.imagenes.crop;
                await Promise.all([fotograma.decode(),recorte.decode()]);
                if (controller.signal.aborted)return;
                pie.textContent='Fotograma '+m.frame+' · '+data.t.toLocaleString('es-ES')+' s. Debajo se muestra el recorte del elemento.';
                figura.append(fotograma,recorte);
            } catch(error) {
                if (!controller.signal.aborted) {
                    clave='';pie.textContent=error.message;
                    const boton=document.createElement('button');
                    boton.type='button';boton.className='f-btn secondary';boton.textContent='Reintentar fotografía';
                    boton.onclick=cargar;figura.append(boton);
                }
            }
        }
        const mostrar=mostrarMuestraInventario;
        mostrarMuestraInventario=()=>{mostrar();cargar();};
        panel.addEventListener('toggle',cargar);
        dialogo.addEventListener('toggle',cargar);
        dialogo.addEventListener('close',vaciar);
        document.addEventListener('study-video-changed',vaciar);
    }
    document.addEventListener('DOMContentLoaded',()=>{
        instalarImagenInventario();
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
