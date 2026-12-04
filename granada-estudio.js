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
    const texto = text=>({type:'paragraph',text});
    const tabla = (key,caption,headers,rows)=>({type:'table',key,caption,headers,rows:rows.map(cells=>({cells}))});
    const seccion = (key,title,...blocks)=>({key,title,blocks});
    let catalogo=null;
    async function obtenerCatalogo(){
        if(!catalogo) catalogo=fetch(new URL('datos/catalogo.json',base)).then(async r=>{
            if(!r.ok)throw Error('No se pudo leer el catálogo del estudio.');
            return r.json();
        }).catch(e=>{catalogo=null;throw e;});
        return catalogo;
    }
    async function prepararInforme(name,tipo) {
        const [clip,cat]=await Promise.all([window.GranadaAPI.clip(name),obtenerCatalogo()]);
        const meta=cat.capitulos[name];
        if(clip.video!==name || clip.sha256!==meta?.sha256) throw Error('La toma y su catálogo tienen identidades diferentes.');
        const frecuencia=meta.fps,duracion=clip.frames/frecuencia;
        const nota=numero(duracion,2)+' s de vídeo. El procesador examinó '+numero(meta.fotogramas_analizados)+' de '+numero(clip.frames)+' fotogramas.';
        const filas=categorias.map(c=>[c,numero(meta.conteos[c])]);
        const tramos=cat.grupos.filter(g=>g.tipo==='tramo').flatMap(g=>g.partes.filter(p=>p.video===name)
            .map(p=>({a:p.inicio_s,b:p.fin_s,via:g.nombre}))).sort((a,b)=>a.a-b.a);
        const etiqueta=APP_STATE.studyVideos?.get(name)?.label || [...new Set(tramos.map(p=>p.via))].join(' / ') || 'Carretera pendiente de identificar';
        const sections=[seccion('inventario','Inventario de la toma',texto(nota),
            tabla('categorias','Propuestas automáticas',['Categoría','Observaciones'],filas),
            texto('Cada propuesta corresponde a una observación en una imagen. El mismo elemento puede aparecer en varios fotogramas.'))];
        if(tipo!=='conservacion'){
            const segundos=clip.tramos.reduce((s,l)=>s+(l.length?l[l.length-1].t-l[0].t:0),0);
            sections.push(seccion('gps','Localización de la cámara',
                texto(numero(meta.posiciones_gps)+' posiciones GPS en '+meta.tramos_gps+' tramos continuos. El tiempo cubierto suma '+numero(segundos,2)+' s.'),
                tabla('tramos','Intervalos por carretera',['Desde (s)','Hasta (s)','Identificación'],
                    tramos.map(p=>[numero(p.a,2),numero(p.b,2),p.via]))));
        }
        if(tipo!=='resumen'){
            const row=contraste[name];
            sections.push(seccion('contraste','Contraste óptico',row?tabla('referencia','Muestra con referencia visual independiente',
                ['Fotograma','Referencias','Aciertos','Omisiones','Falsas','Fragmentos'],[row]):
                texto('Esta toma carece de fotogramas en la muestra de contraste independiente. Su precisión queda sin medir.')));
        }
        if(tipo==='conservacion'){
            const criterios=['Comprobar extensión y posición del deterioro.','Comprobar el tipo, la orientación y la visibilidad de la señal.',
                'Examinar continuidad y desgaste de la marca.','Comprobar el estado y la posición respecto de la calzada.'];
            sections.push(seccion('conservacion','Comprobaciones de conservación',tabla('actuaciones','Categorías con propuestas',
                ['Categoría','Comprobación de la imagen'],categorias.flatMap((c,i)=>meta.conteos[c]>0?[[c,criterios[i]]]:[])),
                texto('Antes de proponer una actuación, el técnico debe confirmar la posición y el estado del elemento en campo.')));
        }
        if(tipo==='tecnico') sections.push(seccion('fuentes','Fuentes',texto('Original de cámara · '+name+' · SHA-256 '+clip.sha256),
            texto(clip.gps),texto(clip.fuente_z)));
        const cover={title:titulos[tipo],subtitle:etiqueta,lines:['Granada · 1 de diciembre de 2026','Fuente de cámara · '+name]};
        return {ok:true,report_id:meta.datos_sha256+'-'+tipo,report:titulos[tipo]+' · '+etiqueta,
            structured:{video:name,variant:tipo,document:{version:1,cover,sections}}};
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
        if (ruta === '/api/report-export') return json({ok:false,error:'Para guardar esta variante como PDF, usa Imprimir o guardar PDF en el informe abierto.'},405);
        return json(await prepararInforme(name,tipo));
    }

    function cerrar() {
        revision++;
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
        const mostrar=window.showReport;
        window.showReport=(...args)=>{
            const result=mostrar(...args);
            const accion=id('report-export-pdf');
            if(accion && id('report-document')){
                accion.textContent='Imprimir o guardar PDF'; accion.title='Guardar como PDF o imprimir el informe de esta toma';
            }
            return result;
        };
        window.downloadReport=()=>{
            if(id('report-document') && REPORT_STATE?.video===fichero() && reportContextMatchesCurrent(REPORT_STATE)) window.print();
        };
        const video=id('vp-video');
        for(const evento of ['timeupdate','seeked']) video?.addEventListener(evento,()=>window.granadaGemeloPages?.sincronizar(video.currentTime));
        id('media-video-select')?.addEventListener('change',cerrar);
        document.addEventListener('study-video-changed',cerrar);
        video?.addEventListener('emptied',cerrar);
        const gemelo=id('btn-granada-gemelo'), terreno=id('btn-pnoa-reference');
        if(gemelo) gemelo.onclick=()=>abrirGemelo();
        if(terreno) terreno.onclick=()=>abrirGemelo(true);
        const comparar=id('study-compare-views');
        if(comparar) comparar.onclick=()=>{if(fichero()){toggleStudyVideo(true);abrirGemelo(true);}};
        const visi=id('study-visibility-panel');
        const estacion=id('btn-station-map');
        const actualizarGeometria=()=>{
            if(estacion){
                estacion.hidden=false; estacion.disabled=!fichero();
                estacion.textContent='Parámetros de la estación'; estacion.onclick=()=>abrirGemelo();
            }
            if(visi && window.VisibilidadTrazado){
                visi.hidden=!fichero();
                if(fichero()) window.VisibilidadTrazado.mount(id('study-visibility'),fichero());
            }
        };
        document.querySelector('[aria-controls="study-3d-body"]')?.addEventListener('click',actualizarGeometria);
        document.addEventListener('study-video-changed',actualizarGeometria);
        video?.addEventListener('loadedmetadata',actualizarGeometria);
        actualizarGeometria();
        const loc=id('study-locucion'), cajaLoc=id('transcript-box');
        if(cajaLoc && loc) {
            const nota=document.createElement('p');
            nota.className='sec-hint';
            nota.textContent='Los vídeos públicos se reproducen sin sonido. El informe de la jornada resume las 28 grabaciones.';
            loc.textContent=pdfJornada.audio[0]; loc.title='Consultar el PDF publicado de las 28 grabaciones';
            loc.onclick=()=>abrirPdf('audio'); cajaLoc.replaceChildren(nota,loc);
        }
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
