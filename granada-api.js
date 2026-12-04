'use strict';
// Adaptador de las respuestas de Estudio para la edición publicada de Granada.
(() => {
    const root = new URL('./', document.baseURI);
    const fetchResource = window.fetch.bind(window);
    const validHash = value => /^[a-f0-9]{64}$/.test(value);
    const categories = {
        'Firmes':'firme', 'Señalización':'senal', 'Marcas Viales':'marcas_viales',
        'Contención y balizamiento':'contencion_balizamiento'
    };
    const vector = features => ({type:'FeatureCollection', features});
    const response = (data,status=200) => Response.json(data,{status});
    let cataloguePromise, rowsByName, markerPromise;
    const activeClips = new Map();
    async function read(path) {
        const result = await fetchResource(new URL(path, root),path==='revision-optica.json'?{cache:'no-cache'}:{});
        if (!result.ok) throw new Error('No se pudo leer '+path+' (HTTP '+result.status+').');
        return result;
    }
    const jsonFile = async path => (await read(path)).json();
    async function catalogFile(path) {
        const url=new URL(path,root);
        const options=path==='revision-optica.json'?{cache:'no-cache'}:{};
        let result;
        try {
            result=await fetchResource(url,options);
        } catch(error) {
            if(!(error instanceof TypeError))throw error;
        }
        if(!result || result.status===408 || result.status>=500) {
            await new Promise(resolve=>setTimeout(resolve,300));
            result=await fetchResource(url,{cache:'reload'});
        }
        if(!result.ok)throw Error('No se pudo leer '+path+' (HTTP '+result.status+').');
        return result.json();
    }
    async function catalogue() {
        if (!cataloguePromise) cataloguePromise = Promise.all([
            catalogFile('datos/catalogo.json'), catalogFile('manifest-video.json'), catalogFile('granada-rotulos.json'),
            catalogFile('revision-optica.json')
        ]).then(([data,manifest,labels,revision]) => {
            const chapters = new Map(manifest.capitulos.map(m=>[m.video,m]));
            const rows = new Map();
            for (const {video:name,sha256,rotulo:label} of labels.tomas) {
                const c=data.capitulos[name], m=chapters.get(name);
                const revisada=revision.tomas[name];
                if (revision.version!==1 || revisada?.sha256!==sha256 || revisada.proxy_sha256!==m?.sha256 ||
                    !Array.isArray(revisada.altas)) throw Error('La revisión óptica no corresponde a esta toma.');
                if (!label || rows.has(name) || !validHash(sha256) || c?.sha256!==sha256 ||
                    m?.sha256_original!==sha256 || !validHash(c.datos_sha256) || !validHash(m.sha256) ||
                    c.frames!==m.fotogramas || c.fps!==m.fps || m.audio!==false || !m.src) {
                    throw new Error('Los identificadores del catálogo y los del vídeo difieren.');
                }
                const playback = {available:true, proxy:true, source_sha256:sha256, proxy_sha256:m.sha256,
                    url:'/media/playback/'+sha256+'.h264.mp4', public_url:new URL(m.src,root).href,
                    source_codec:'hevc', codec:'h264', duration:m.duracion_s,
                    source_size:[c.width,c.height], proxy_size:[m.ancho,m.alto], fps:m.fps, frame_count:m.fotogramas};
                const row = {name,label,sha256,size:m.bytes,apto_estudio:true,motivos:[],
                    medios:{video:true,audio:false,geo:c.posiciones_gps>0,resolucion:m.ancho+'×'+m.alto,
                        fps:m.fps,duracion:m.duracion_s,codec:'h264'},
                    track:{found:c.posiciones_gps>0,source:'gpmf-gopro',points:c.posiciones_gps,fresh:true},
                    playback,automatic_video:false,vision_video_masks:false,nube:{available:false},
                    conteos:c.conteos,fotogramas_analizados:c.fotogramas_analizados,
                    referencias_opticas:c.referencias_opticas+revisada.altas.length};
                rows.set(name,row);
            }
            if (rows.size!==44 || rows.size!==chapters.size || rows.size!==Object.keys(data.capitulos).length)
                throw new Error('No coinciden las 44 identidades del estudio.');
            rowsByName=rows;
            return {rows, data, revision};
        }).catch(error=>{cataloguePromise=null;throw error;});
        return cataloguePromise;
    }
    async function clip(name) {
        const {data,rows,revision}=await catalogue(), c=data.capitulos[name];
        if (!rows.has(name)) throw new Error('La toma no figura en el catálogo de Granada.');
        if (activeClips.has(name)) return activeClips.get(name);
        const job=(async()=>{
            const bytes=await (await read(c.datos)).arrayBuffer();
            const digest=await crypto.subtle.digest('SHA-256',bytes);
            const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
            if (hash!==c.datos_sha256) throw new Error('La huella del archivo de observaciones no coincide.');
            const source=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
            const result=await new Response(source).json();
            if (result.video!==name || result.sha256!==c.sha256 || result.fps!==c.fps || result.frames!==c.frames ||
                result.width!==c.width || result.height!==c.height)
                throw new Error('Los datos no corresponden a la toma elegida.');
            const revisada=revision.tomas[name];
            result.revision=revisada;
            const samples=new Map(result.muestras.map(sample=>[sample.frame,sample]));
            for(const baja of revisada.descartes){
                const sample=samples.get(baja.frame);
                const i=sample?.observaciones.findIndex(o=>o.id===baja.id && o.categoria===baja.categoria && o.clase===baja.tipo);
                if(!Number.isInteger(i) || i<0) throw Error('La propuesta descartada no coincide con su fotograma.');
                sample.observaciones.splice(i,1);
            }
            for (const r of revisada.altas) {
                let sample=samples.get(r.frame);
                if (!sample && r.sin_inferencia_previa===true && Number.isInteger(r.frame) && r.frame>=0 && r.frame<c.frames) {
                    sample={frame:r.frame,t:r.frame/c.fps,observaciones:[]};
                    samples.set(r.frame,sample);
                    result.muestras.push(sample);
                }
                if (!sample || !Object.hasOwn(categories,r.categoria)) throw Error('Referencia sin fotograma analizado.');
                result.referencias.push(r);
                sample.observaciones.push({id:r.id,categoria:r.categoria,clase:r.tipo,etiqueta:r.tipo+' · revisión óptica',
                    bbox:r.bbox,confianza:null,optica:true});
            }
            result.muestras.sort((a,b)=>a.frame-b.frame);
            return result;
        })();
        activeClips.set(name,job);
        if (activeClips.size>2) activeClips.delete(activeClips.keys().next().value);
        try {return await job;} catch(error) {
            if (activeClips.get(name)===job) activeClips.delete(name);
            throw error;
        }
    }
    function intervals(data,name) {
        return data.grupos.filter(g=>g.tipo==='tramo' && /^tramo-gr-\d+$/.test(g.id))
            .flatMap(g=>g.partes.filter(p=>p.video===name).map(p=>({
                road:g.id.slice(6).toUpperCase(),desde:p.inicio_s,hasta:p.fin_s
            })));
    }
    async function markers(name,data) {
        if (!markerPromise) markerPromise=jsonFile('referencia-dera.json').catch(error=>{markerPromise=null;throw error;});
        const geo=(await markerPromise).hitos;
        const roads=intervals(data,name), hits=[];
        for (const f of geo.features) {
            for (const p of f.properties.pasos) {
                if (p.video!==name || p.video_sha256!==data.capitulos[name].sha256) continue;
                const road=f.properties.matricula;
                const interval=roads.find(i=>i.road===road && p.t_s>=i.desde && p.t_s<i.hasta);
                if (!interval) continue;
                hits.push({road,pk:f.properties.pk,t:p.t_s,desde:Math.max(interval.desde,p.inicio_s),
                    hasta:Math.min(interval.hasta,p.fin_s),finExclusivo:p.fin_s>=interval.hasta,
                    etiqueta:road+' PK '+f.properties.pk,coord:f.geometry.coordinates,distancia_m:p.distancia_m,
                    fuente:'DERA · '+f.properties.fuente});
            }
        }
        return hits.sort((a,b)=>a.t-b.t);
    }
    function meters(a,b) {
        const radians=Math.PI/180, halfLat=(b.lat-a.lat)*radians/2, halfLon=(b.lon-a.lon)*radians/2;
        const h=Math.sin(halfLat)**2 + Math.cos(a.lat*radians)*Math.cos(b.lat*radians)*Math.sin(halfLon)**2;
        return 12742017.6*Math.asin(Math.sqrt(Math.min(1,h)));
    }
    async function track(d,row,data) {
        let length=0;
        const points=[],lines=[],bbox=[Infinity,Infinity,-Infinity,-Infinity];
        d.tramos.forEach((line,segment)=>{
            const coords=[];
            for(let i=0;i<line.length;i++) {
                const q=line[i],a=line[i-1];
                const p={t:q.t,lon:q.lon,lat:q.lat,segment};
                if (Number.isFinite(q.z)) {p.ele=q.z;p.fuente_z=d.fuente_z;}
                if (a) length+=meters(a,q);
                if (Number.isFinite(q.speed)) {p.speed=q.speed;p.fuente_velocidad='GPMF';}
                else if (line.length>1) {
                    // Intervalo centrado de hasta un segundo, dentro del mismo tramo continuo.
                    const start=line[Math.max(0,i-5)], end=line[Math.min(line.length-1,i+5)], dt=end.t-start.t;
                    if (dt>0 && dt<=1.05) {p.speed=3.6*meters(start,end)/dt;p.fuente_velocidad='Estimación entre posiciones GPS';}
                }
                points.push(p);coords.push([q.lon,q.lat]);
                bbox[0]=Math.min(bbox[0],q.lon);bbox[1]=Math.min(bbox[1],q.lat);
                bbox[2]=Math.max(bbox[2],q.lon);bbox[3]=Math.max(bbox[3],q.lat);
            }
            if (coords.length>1) lines.push(coords);
        });
        return {ok:true,found:points.length>0,video:d.video,video_sha256:d.sha256,source:'gpmf-gopro',
            message:d.gps,duration:row.medios.duracion,point_count:points.length,
            bbox:points.length?bbox:null,length_km:length/1000,points,
            geojson:{type:'Feature',properties:{},geometry:{type:'MultiLineString',coordinates:lines}},
            speed_unit:'km/h',cached:true,medios:row.medios,hitos:await markers(d.video,data),
            intervalos_carretera:intervals(data,d.video)};
    }
    function cameraAt(lines,t) {
        const line=lines.find(points=>points.length && points[0].t<=t && points.at(-1).t>=t);
        if (!line) return null;
        let lo=0,hi=line.length-1;
        while(lo<hi) {const mid=(lo+hi)>>1;if(line[mid].t<t)lo=mid+1;else hi=mid;}
        const b=line[lo];
        if (b.t===t) return {lon:b.lon,lat:b.lat};
        const a=line[lo-1];
        if (!a || b.t-a.t>1.001) return null;
        const f=(t-a.t)/(b.t-a.t);
        return {lon:a.lon+f*(b.lon-a.lon),lat:a.lat+f*(b.lat-a.lat)};
    }
    const barrierClasses=new Set(['BA','BH','IPN','PS','CP','PR']);
    const groupFor = (category,code) => {
        if (category==='Contención y balizamiento') return barrierClasses.has(code) || /barrera|pretil|guardarraíl/i.test(code)?'contencion':'balizamiento';
        return {'Firmes':'firmes','Señalización':'senales','Marcas Viales':'marcas_viales'}[category];
    };
    function inventario(d,datosSha) {
        const elementos=d.referencias.map(r=>{
            const t=r.frame/d.fps,camara=cameraAt(d.tramos,t),grupo=groupFor(r.categoria,r.tipo);
            return {id:r.id,grupo,clase:r.tipo,descripcion:r.detalle ? r.tipo+' · '+t.toFixed(2)+' s' : r.tipo,soporte:r.detalle,lado:'sin determinar',
                t,pts_s:t,frame:r.frame,camara,vinculos:[],evidencias:[{id:r.id,frame:r.frame,t,pts_s:t,
                    bbox_xywh_normalizada:r.bbox,origen:r.origen,camara}]};
        });
        const marcas=elementos.filter(e=>e.grupo==='marcas_viales').map(e=>({id:e.id,
            tipo_visual:e.clase,frame:e.frame,t:e.t,camara:e.camara,nota:'Referencia óptica en el fotograma del vídeo.'}));
        return {version:1,video:d.video,video_sha256:d.sha256,sha256:datosSha,marcas,disponible:elementos.length>0,
            mostrar_acceso_fichas:elementos.length>0,elementos,
            aviso:'Sin referencia óptica publicada para esta toma.'};
    }
    async function observations(d,data) {
        const hits=await markers(d.video,data), roads=intervals(data,d.video), items=[];
        for (const sample of d.muestras) {
            const t=sample.frame/d.fps, p=cameraAt(d.tramos,t);
            const road=roads.find(r=>t>=r.desde && t<r.hasta)?.road;
            const valid=hits.filter(h=>t>=h.desde && (h.finExclusivo?t<h.hasta:t<=h.hasta));
            const pk=valid.length===1 ? valid[0].pk : null;
            for (const o of sample.observaciones) {
                const group=groupFor(o.categoria,o.clase);
                const mask=o.poligonos?.length ? {source:'granada_opencv_contours',coordinate_system:'image_normalized',
                    transform:{image_size:[d.width,d.height]},poligonos:o.poligonos,huecos:o.huecos||[],
                    video_sha256:d.sha256} : null;
                items.push({id:o.id,domain:categories[o.categoria],group,class_name:o.clase,class_label:o.etiqueta,
                    confidence:o.confianza,bbox:o.bbox,segmentation:mask,geometry_type:mask?'segmentation':'bbox',
                    frame:sample.frame,t,source_fps:d.fps,source:(o.optica?'optica-':'granada-')+categories[o.categoria],
                    source_video:d.video,association:'verified',review_status:o.optica?'revision_optica_asistida':'pendiente',
                    state:o.optica?'Revisión óptica asistida sobre el fotograma del vídeo':undefined,evaluation_complete:false,
                    position_reference:'video_camera',lat:p?.lat??null,lon:p?.lon??null,road:road||'',pk});
            }
        }
        return {ok:true,association:'verified',video:d.video,video_sha256:d.sha256,observations:items,
            sources:Object.entries(categories).map(([label,id])=>({id:'granada-'+id,domain:id,
                label:id==='senal'?'Propuestas geométricas por color y forma':label+' · propuestas automáticas',
                sha256:data.capitulos[d.video].datos_sha256,kind:'prepared',parameters:{source_fps:d.fps}})).concat(
                [...new Set(d.revision.altas.map(r=>r.categoria))].map(label=>({id:'optica-'+categories[label],
                    domain:categories[label],label:label+' · revisión óptica asistida',kind:'prepared',
                    sha256:d.revision.proxy_sha256,parameters:{source_fps:d.fps}}))),
            warnings:['Cada observación corresponde a un fotograma muestreado. La posición GPS sitúa la cámara.'],
            inventario_contrastado:inventario(d,data.capitulos[d.video].datos_sha256)};
    }
    const maskSource = mask => mask?.source==='granada_opencv_contours';
    function rings(mask) {
        if (!maskSource(mask) || !Array.isArray(mask.poligonos)) return null;
        const all=[...mask.poligonos,...mask.huecos];
        if (!all.every(r=>Array.isArray(r) && r.length>=3 && r.every(p=>Array.isArray(p) &&
            p.length===2 && p.every(n=>Number.isFinite(n) && n>=0 && n<=1)))) return null;
        return {version:2,paths:[all]};
    }
    function aligned(entry) {
        if (typeof VIDEO==='undefined' || !maskSource(entry?.mask)) return false;
        const row=rowsByName?.get(VIDEO.currentName), v=VIDEO.el, p=row?.playback, o=entry.item;
        const media = p && (window.GranadaEscritorio?.videoURL?.(row.name) || p.public_url);
        return !!p && o?.source_video===row.name && VIDEO.sourceSha===row.sha256 &&
            entry.mask.video_sha256===row.sha256 && v.readyState>=1 && v.currentSrc===new URL(media,root).href &&
            v.videoWidth===p.proxy_size[0] && v.videoHeight===p.proxy_size[1] &&
            o.frame>=0 && o.frame<p.frame_count && o.frame/p.fps===o.t && o.source_fps===p.fps;
    }
    async function photo(d,row,id,signal,inventory=false) {
        let frame,obs;
        if (inventory) {
            obs=d.referencias.find(r=>r.id===id);
            frame=obs?.frame;
        } else {
            for (const sample of d.muestras) {
                obs=sample.observaciones.find(o=>o.id===id);
                if (obs) {frame=sample.frame;break;}
            }
        }
        if (!obs || !Array.isArray(obs.bbox)) return response({ok:false,error:'Observación sin recorte en esta toma.'},404);
        const key=[d.sha256,inventory,id,frame].join('@');
        if (lastPhoto?.key===key) return response(lastPhoto.data);
        const m=row.playback;
        const snapshot=(player,time)=>{
            const width=player.videoWidth,height=player.videoHeight;
            function image(x,y,w,h) {
                const canvas=document.createElement('canvas');
                canvas.width=w;canvas.height=h;
                canvas.getContext('2d').drawImage(player,x,y,w,h,0,0,w,h);
                return canvas.toDataURL('image/jpeg',.91);
            }
            const [bx,by,bw,bh]=obs.bbox, margin=4;
            const x=Math.max(0,Math.floor(bx*width)-margin),y=Math.max(0,Math.floor(by*height)-margin);
            const w=Math.min(width,Math.ceil((bx+bw)*width)+margin)-x;
            const h=Math.min(height,Math.ceil((by+bh)*height)+margin)-y;
            const data={ok:true,video:d.video,video_sha256:d.sha256,id,frame,t:time,bbox:obs.bbox,
                segmentation:!!obs.poligonos?.length,proxy_sha256:m.proxy_sha256,
                imagenes:{frame:image(0,0,width,height),crop:image(x,y,w,h)}};
            lastPhoto={key,data};
            return response(data);
        };
        // El clic sobre una caja ya tiene el fotograma presentado en el reproductor.
        const visible=typeof VIDEO==='object' && VIDEO.el;
        const corriente=typeof videoOverlayTime==='function' && visible ? videoOverlayTime() : null;
        const media=window.GranadaEscritorio?.videoURL?.(d.video) || m.public_url;
        if(visible && visible.paused && !visible.seeking && VIDEO.currentName===d.video &&
            VIDEO.sourceSha===d.sha256 && visible.currentSrc===new URL(media,root).href &&
            visible.videoWidth===m.proxy_size[0] && visible.videoHeight===m.proxy_size[1] &&
            Number.isFinite(corriente) && Math.abs(corriente-frame/d.fps)<.0001)
            return snapshot(visible,corriente);
        const player=document.createElement('video');
        player.preload='auto';player.muted=true;player.playsInline=true;player.crossOrigin='anonymous';
        const abort=new AbortController();
        const relay=()=>abort.abort();
        signal?.addEventListener('abort',relay,{once:true});
        if (signal?.aborted) relay();
        const timer=setTimeout(relay,25000);
        try {
            const time=await new Promise((resolve,reject)=>{
                const fail=()=>reject(new Error('No se pudo verificar el fotograma de la copia de reproducción.'));
                abort.signal.addEventListener('abort',fail,{once:true});player.onerror=fail;
                if (abort.signal.aborted) {fail();return;}
                const target=frame/d.fps;
                // Un vídeo separado del documento puede decodificar sin presentar al compositor.
                // Se lee el PTS de la imagen decodificada antes de capturar sus píxeles.
                const decoded=()=>{
                    if (abort.signal.aborted || player.seeking || player.readyState<2 || typeof VideoFrame!=='function') return;
                    let decodedFrame;
                    try {
                        decodedFrame=new VideoFrame(player);
                        const t=decodedFrame.timestamp/1e6;
                        if (Math.abs(t-target)<.0001) resolve(t);
                    } catch (_) {
                        // El navegador puede entregar el fotograma en el siguiente evento.
                    } finally { decodedFrame?.close(); }
                };
                const present=(_,info)=>{
                    if (Math.abs(info.mediaTime-target)<.0001) resolve(info.mediaTime);
                    else if (!abort.signal.aborted) player.requestVideoFrameCallback(present);
                };
                player.requestVideoFrameCallback?.(present);
                player.onseeked=decoded;
                player.onloadeddata=decoded;
                player.onloadedmetadata=()=>{
                    if (player.videoWidth!==m.proxy_size[0] || player.videoHeight!==m.proxy_size[1]) {fail();return;}
                    player.currentTime=(frame+.3)/d.fps;
                };
                player.src=media;
            });
            return snapshot(player,time);
        } finally {
            clearTimeout(timer);
            abort.abort();
            signal?.removeEventListener('abort',relay);
            player.onloadedmetadata=null;player.onloadeddata=null;player.onseeked=null;player.onerror=null;
            player.removeAttribute('src');player.load();
        }
    }
    let lastPhoto;
    const routes=new Set(['videos','media-videos','study-videos','playback','track','video-track','media-telemetry',
        'study-analysis','vision-capabilities','vision-detections','vision-tracking','vision-video-masks',
        'signs-cache','detection-evidence','inventario-fotograma','firme-tramos']);
    async function responder(url,options={}) {
        const path=url.pathname;
        if (!path.startsWith('/api/')) return null;
        const api=path.slice(5);
        if (!routes.has(api)) return null;
        if ((options.method||'GET').toUpperCase()!=='GET') return response({ok:false,error:'Consulta de solo lectura.'},405);
        try {
            if (api==='vision-capabilities') return response({available:true,domains:Object.entries(categories)
                .map(([label,id])=>({id,label,classes:[],models:[]})),datasets:[],catalog_source:'Granada · resultados guardados',inference_executed:false});
            const {rows,data}=await catalogue(), name=url.searchParams.get('file'), row=rows.get(name);
            if (name && !row) return response({ok:false,error:'Toma ajena al catálogo de Granada.'},404);
            if (['videos','media-videos','study-videos'].includes(api))
                return response({ok:true,videos:row?[row]:[...rows.values()]});
            if (!row) return response({ok:false,error:'Falta la identidad de la toma.'},400);
            if (api==='playback') return response(row.playback);
            if (api==='vision-tracking') return response({ok:false,available:false,error:'Sin pistas de seguimiento preparadas para esta toma.'},404);
            if (api==='firme-tramos') return response({...vector([]),metadata:{video:name,motivo:'Sin clasificación de firme por hectómetro acreditada.'}});
            if (api==='detection-evidence' && !url.searchParams.has('id')) return response({items:{},video:name});
            const d=await clip(name);
            if (api==='inventario-fotograma') return await photo(d,row,url.searchParams.get('id'),options.signal,true);
            if (api==='detection-evidence') return await photo(d,row,url.searchParams.get('id'),options.signal);
            if (['video-track','track','media-telemetry'].includes(api)) return response(await track(d,row,data));
            if (api==='study-analysis') return response({ok:true,video:name,video_sha256:row.sha256,medios:row.medios,
                fotogramas_analizados:row.fotogramas_analizados,conteos:row.conteos,referencias_opticas:row.referencias_opticas});
            if (api==='signs-cache') return response({ok:true,video:name,video_sha256:d.sha256,signs:[],total:0,
                geojson:vector([]),warnings:['Las propuestas geométricas se consultan en Visión Artificial. Las referencias ópticas figuran en el inventario contrastado.']});
            if (api==='vision-video-masks') return response({video:name,video_sha256:d.sha256,observations:[],
                motivo:'Los contornos normalizados se sirven con las observaciones del fotograma.'});
            return response(await observations(d,data));
        } catch (error) { return response({ok:false,error:error.message},422); }
    }
    window.GranadaAPI={responder,clip,catalogue,esMascara:maskSource,anillos:rings,alineada:aligned};
})();
