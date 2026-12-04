/* Adaptador de los resultados de Granada para los controles de Estudio de carretera. */
(() => {
    'use strict';
    const base = new URL('./', document.currentScript.src);
    const id = name => document.getElementById(name);
    const fichero = () => typeof VIDEO !== 'undefined' ? VIDEO.currentName : '';
    const variante = new Set(['tecnico', 'resumen', 'conservacion']);
    const pdfJornada = {tecnico:['Informe técnico de la jornada','informes/jornada.pdf'],
        audio:['Informe de audio del recorrido','informe-audio.pdf']};
    let revision = 0, ventana = null;
    const boton = (label, accion) => {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'f-btn secondary';
        button.textContent = label; button.onclick = accion;
        return button;
    };
    const json = (obj,status=200) => Response.json(obj,{status});
    const categorias=['Firmes','Señalización','Marcas Viales','Contención y balizamiento'];
    const titulos={tecnico:'Informe técnico completo',resumen:'Resumen del recorrido',conservacion:'Propuestas de conservación'};
    // Filas del contraste óptico ya recogido en el informe público de la jornada.
    // Fotograma, referencias inequívocas, aciertos, omisiones, falsas y fragmentos.
    const contraste={
        'GX010024.MP4':[7000,2,0,2,0,0],'GX010033.MP4':[9000,3,0,3,0,0],
        'GX010037.MP4':[14500,6,2,4,0,1],'GX010048.MP4':[12200,2,2,0,1,0],
        'GX010055.MP4':[12200,20,1,19,6,1],'GX010061.MP4':[4500,4,1,3,0,1],
        'GX010065.MP4':[12500,7,1,6,2,0]
    };
    const numero = (n, dec=0)=>n.toLocaleString('es-ES',{maximumFractionDigits:dec});
    let catalogo=null;
    async function obtenerCatalogo(){
        if(!catalogo) catalogo=fetch(new URL('datos/catalogo.json',base)).then(async r=>{
            if(!r.ok)throw Error('No se pudo leer el catálogo del estudio.');
            return r.json();
        }).catch(e=>{catalogo=null;throw e;});
        return catalogo;
    }
    const informesModulo=()=>import(id('granada-modulo-informe')?.href || new URL('granada-informes-documento.js',base).href);
    async function prepararInforme(name,tipo) {
        const [mod,cat]=await Promise.all([informesModulo(),obtenerCatalogo()]);
        const seleccion=mod.ambito(name,cat.capitulos[name]);
        return mod.preparar({name,tipo,cat,titulo:titulos[tipo],contraste,base,seleccion});
    }

    async function responder(input, options={}) {
        const url = input instanceof URL ? input : new URL(input.url || input, base);
        const ruta = url.pathname.substring(url.pathname.lastIndexOf('/api/'));
        if (!['/api/report','/api/report-export','/api/locucion','/api/transcript-cache',
              '/api/audio-export','/api/locucion-audio','/api/locucion-grabacion','/api/locucion-procesar'].includes(ruta)) return null;
        if ((options.method || input.method || 'GET').toUpperCase() !== 'GET')
            return json({ok:false,error:'La edición pública permite consultar los materiales publicados.'},405);
        const name = url.searchParams.get('file');
        if (!/^GX0100(?:2[2-9]|[3-5][0-9]|6[0-5])\.MP4$/.test(name || ''))
            return json({ok:false,error:'Esta fuente carece de informe en el catálogo público de Granada.'},404);
        if (ruta !== '/api/report' && ruta !== '/api/report-export')
            return json({ok:false,error:'Las grabaciones y las transcripciones íntegras se conservan en el estudio privado. Consulta el informe de audio del recorrido.'},404);
        const tipo = url.searchParams.get('variant') || 'tecnico';
        if (!variante.has(tipo)) return json({ok:false,error:'Variante de informe desconocida.'},400);
        if (ruta === '/api/report-export') return (await informesModulo()).exportar(url.searchParams.get('report_id'),name,tipo);
        return json(await prepararInforme(name,tipo));
    }

    function cerrar() {
        revision++;
        if (document.getElementById('study-station-map')?._granada) gemMapHide();
        if (ventana) {
            window.granadaGemeloPages?.cerrar();
            ventana.remove(); ventana=null;
        }
    }

    function titular() {
        return id('media-video-select')?.selectedOptions?.[0]?.textContent || fichero();
    }

    function abrirVentana(nombre) {
        cerrar();
        const panel = document.createElement('section');
        // El ordenador de ventanas nativo conoce este visor y lo sitúa junto al vídeo.
        panel.id = 'pnoa-reference-window';
        panel.setAttribute('aria-label',nombre);
        panel._closePnoa=cerrar;
        const barra = document.createElement('header');
        const titulo = document.createElement('strong');
        titulo.textContent = nombre;
        barra.append(titulo); panel.append(barra);
        id('map-wrap').append(panel);
        ventana=panel;
        if (typeof makeDraggable === 'function') makeDraggable(panel,barra,{onClose:cerrar});
        else barra.append(boton('Cerrar',cerrar));
        return panel;
    }

    async function abrirGemelo(terreno=false) {
        if (!terreno) return window.GranadaCapaVoz.abrirEstaciones();
        const name=fichero();
        if (!name) { window.showToast?.('Selecciona una toma de carretera.'); return; }
        const panel=abrirVentana((terreno?'Terreno PNOA':'Gemelo digital')+' · '+titular());
        const token=revision;
        const caja=document.createElement('div');
        caja.id='pagina-geo'; panel.append(caja);
        caja.textContent='Cargando la traza de esta toma…';
        try {
            const clip = await window.GranadaAPI.clip(name);
            if (token!==revision || fichero()!==name) return;
            if (clip?.video!==name || !Array.isArray(clip.tramos)) throw Error('La traza no corresponde a esta toma.');
            if (!clip.tramos.some(x=>x.length)) throw Error('Sin posiciones GPS acreditadas para esta toma.');
            const tramos = clip.tramos.map(s=>s.map(p=>Number.isFinite(p.z)?{...p,fuenteZ:clip.fuente_z}:p));
            const video=id('vp-video');
            caja.textContent='';
            await window.granadaGemeloPages.abrir({titulo:titular(),tramos,tiempo:video.currentTime,
                irA:t=>{if(fichero()===name && Number.isFinite(t)) {video.pause();video.currentTime=t;}}});
            if (token!==revision || fichero()!==name) return;
            if (terreno) {
                const vistas=caja.querySelector('.grl-mandos');
                const vista3D=Array.from(vistas?.querySelectorAll('button') || []).find(b=>b.textContent==='3D');
                if (vista3D && !vista3D.disabled) vista3D.click();
            }
        } catch(e) { if (token===revision) caja.textContent=e.message; }
    }

    function abrirPdf(tipo) {
        const [titulo, path]=pdfJornada[tipo];
        if (typeof showReport!=='function') return;
        id('vp-video')?.pause();
        showReport('',undefined,titulo);
        const body=id('rw-body');
        const url=new URL(path,base);
        const descarga=document.createElement('a');
        descarga.className='f-btn secondary';
        descarga.textContent='Descargar '+titulo.toLowerCase(); descarga.href=url.href;
        descarga.download=path.split('/').pop();
        const marco=document.createElement('iframe');
        marco.title=titulo; marco.src=url.href;
        body.replaceChildren(descarga,marco);
    }

    function habilitarMedicion() {
        const botonMedir=id('study-measure-frame');
        if(!botonMedir || typeof crearDialogoMedicion !== 'function') return;
        const elegirVertice=window.seleccionarPuntoMedicion;
        window.seleccionarPuntoMedicion=(sesion,xy)=>{
            if(!sesion.optica) return elegirVertice(sesion,xy);
            if(sesion.puntos.length===2) sesion.puntos=[];
            sesion.puntos.push({xy}); sesion.cursor=xy;
            if(sesion.puntos.length===1) sesion.estado.textContent='Marca el segundo punto.';
            else {
                const a=sesion.puntos[0].xy;
                const d=Math.hypot((a[0]-xy[0])*sesion.canvas.width,(a[1]-xy[1])*sesion.canvas.height);
                sesion.estado.textContent=numero(d,2)+' px · distancia sobre la imagen reproducida.';
            }
            dibujarMedicionFotograma(sesion);
        };
        window.abrirMedicionFotograma=()=>{
            const v=id('vp-video'), name=fichero();
            if(!name || !v?.videoWidth || v.seeking || v.readyState<2) {window.showToast?.('Espera a que se vea el fotograma.');return;}
            v.pause(); cerrarMedicionFotograma();
            const s=crearDialogoMedicion(name,VIDEO.loadGeneration);
            medicionFotogramaActiva=s;
            const foto=document.createElement('canvas');
            foto.width=s.canvas.width=v.videoWidth; foto.height=s.canvas.height=v.videoHeight;
            foto.style.cssText='display:block;width:100%;height:auto;position:static';
            foto.setAttribute('aria-label','Fotograma de la copia reproducida');
            foto.getContext('2d').drawImage(v,0,0);
            s.imagen.replaceWith(foto); s.imagen=foto; s.fotograma=foto; s.optica=true;
            s.observadorTamano.observe(foto);
            s.modelo={puntos:new Map()};
            s.estado.textContent='Marca dos puntos. La lupa permite elegirlos sobre la imagen reproducida.';
            const detalle=id('medicion-fotograma-detalle');
            detalle.hidden=false;
            detalle.querySelector('p')?.remove();
            s.aviso.textContent=titular()+' · '+numero(v.currentTime,3)+' s · '+v.videoWidth+' × '+v.videoHeight+' px. Falta calibración para convertir píxeles a metros.';
            s.marco.style.setProperty('--medicion-proporcion',String(v.videoWidth/v.videoHeight));
            s.marco.hidden=false; s.dialogo.showModal(); s.marco.focus();
        };
        botonMedir.onclick=window.abrirMedicionFotograma;
        document.addEventListener('study-video-changed',cerrarMedicionFotograma);
    }

    function iniciar() {
        const estilo=document.createElement('style');
        estilo.textContent='#pnoa-reference-window{display:flex;flex-direction:column;position:absolute;inset:auto 10px 10px auto;width:min(760px,94%);height:min(78%,740px);background:var(--bg1);color:var(--text1);border:1px solid var(--border);border-radius:8px;z-index:1260;overflow:hidden}'+
            '#pnoa-reference-window>header{display:flex;align-items:center;gap:6px;min-height:32px;padding:4px 8px;cursor:move;background:var(--bg2)}#pagina-geo{min-height:0;overflow:auto;flex:1}'+
            '#rw-body:has(iframe){display:flex;flex-direction:column;gap:8px}#rw-body>iframe{flex:1;min-height:180px;width:100%;border:0}'+
            '@media print{body:has(#report-document){display:block!important;overflow:visible!important;height:auto!important;background:white}body:has(#report-document)>:not(#report-window){display:none!important}#report-window:has(#report-document),#rw-body:has(#report-document){display:block!important;position:static!important;width:auto!important;height:auto!important;max-height:none!important;overflow:visible!important;transform:none!important;box-shadow:none!important;border:0!important}#report-window:has(#report-document)>:not(#rw-body){display:none!important}.report-doc-table-scroll{overflow:visible!important}.report-doc-section>h3{break-after:avoid}}';
        document.head.append(estilo);
        habilitarMedicion();
        const varianteInforme=id('report-variant');
        if(varianteInforme){
            const mostrarInforme=window.showReport;
            window.showReport=(html,raw,titulo,actualizar=false)=>{
                const estado=typeof REPORT_STATE!=='undefined'?REPORT_STATE:null;
                const portada=raw!==undefined && estado?.structured?.document?.cover;
                if(portada && estado.report_id){
                    const ambito=portada.lines.at(-1)?.replace(/^Ámbito: /,'') || '';
                    const nombre=[ambito,portada.subtitle].filter(Boolean).join(' - ');
                    estado.title='Granada - '+nombre.replace(/\./g,' ').slice(0,95)+' - '+estado.report_id.slice(0,8);
                    titulo=portada.title+' · '+portada.subtitle;
                }
                return mostrarInforme(html,raw,titulo,actualizar);
            };
            const etiqueta=document.createElement('label');
            const solo=document.createElement('input');
            solo.type='checkbox';solo.id='granada-informe-capitulo';
            etiqueta.className='f-label';
            etiqueta.append(solo,' Solo el capítulo activo');
            varianteInforme.after(etiqueta);
            let seleccionado='';
            const actualizar=()=>{
                const seleccion=window.GranadaRecorridos?.seleccion();
                etiqueta.hidden=!seleccion?.partes?.length;
                const clave=[seleccion?.id||'',solo.checked].join('|');
                if(seleccionado && clave!==seleccionado && typeof REPORT_STATE!=='undefined'){
                    REPORT_STATE=null;REPORT_TEXT='';
                    const visor=id('report-window');if(visor)visor.style.display='none';
                }
                seleccionado=clave;
            };
            solo.addEventListener('change',actualizar);
            window.addEventListener('granada:recorrido',actualizar);
            actualizar();
        }
        const video=id('vp-video');
        for(const evento of ['timeupdate','seeked']) video?.addEventListener(evento,()=>window.granadaGemeloPages?.sincronizar(video.currentTime));
        id('media-video-select')?.addEventListener('change',cerrar);
        document.addEventListener('study-video-changed',cerrar);
        video?.addEventListener('emptied',cerrar);
        const terreno=id('btn-pnoa-reference');
        if(terreno) terreno.onclick=()=>abrirGemelo(true);
        const comparar=id('study-compare-views');
        if(comparar) comparar.onclick=()=>{if(fichero()){toggleStudyVideo(true);abrirGemelo(true);}};
        const informes=id('study-report-body')?.querySelector('.estudio-sec');
        if(informes && !id('granada-documentos-jornada')) {
            const documentos=document.createElement('details');
            documentos.id='granada-documentos-jornada';
            const resumen=document.createElement('summary'); resumen.textContent='Documentos de la jornada';
            documentos.append(resumen,...Object.entries(pdfJornada).map(([k,[t]])=>boton(t,()=>abrirPdf(k))));
            informes.append(documentos);
        }
    }
    window.GranadaEstudio={responder,abrirGemelo,abrirPdf,cerrar};
    if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',iniciar,{once:true});
    else iniciar();
})();
