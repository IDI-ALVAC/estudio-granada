/* Mapa local del viaje. El tiempo de la cámara se expresa en el reloj del grupo. */
(() => {
    'use strict';
    const prefijo=new URL('.',document.currentScript.src);
    let mapa, traza, vehiculo, marcas, ejes, fondo, osm, capaTraza, vehiculoFeature;
    let version=0, grupo=null, tramos=[], reloj=0, seguirVehiculo=false, proximoCentro=0, listo=Promise.resolve();
    let referencias, catalogo, ejesGeo, baseCargada=false, datosListos=false;
    let prepararFondo, prepararIndices, originalesHitos;
    let indiceLocal=[];
    let medidas, dibujo, herramienta='identify';
    const el=id=>document.getElementById(id);
    const formato=new Intl.NumberFormat('es-ES',{maximumFractionDigits:2});
    const cache=new Map();
    const leer=async p=>{
        const r=await fetch(new URL(p,prefijo));
        if(!r.ok)throw Error('No se pudo cargar '+p+' (HTTP '+r.status+').');
        if(p.endsWith('.gz') && !r.headers.get('Content-Encoding')) {
            const bytes=await r.arrayBuffer();
            if(new Uint8Array(bytes)[0]===31)return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
            return JSON.parse(new TextDecoder().decode(bytes));
        }
        return r.json();
    };
    async function fondoExistente() {
        const s=await leer('superficie.json'), teselas=s.teselas.filter(q=>q.fuenteOrto && q.rgb?.length === q.filas*q.columnas);
        if(!teselas.length)return null;
        const w=Math.min(...teselas.map(t=>t.oeste)),e=Math.max(...teselas.map(t=>t.este)),sud=Math.min(...teselas.map(t=>t.sur)),n=Math.max(...teselas.map(t=>t.norte));
        const canvas=document.createElement('canvas');canvas.width=2800;canvas.height=Math.round(canvas.width*(n-sud)/((e-w)*Math.cos((sud+n)*Math.PI/360)));
        const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
        for(const t of teselas) {
            const celda=document.createElement('canvas');celda.width=t.columnas;celda.height=t.filas;
            const source=celda.getContext('2d'),im=source.createImageData(celda.width,celda.height);
            t.rgb.forEach((v,i)=>{if(!Number.isInteger(v))return;im.data.set([v>>>16&255,v>>>8&255,v&255,255],i*4);});source.putImageData(im,0,0);
            const left=Math.round(canvas.width*(t.oeste-w)/(e-w)),top=Math.round(canvas.height*(n-t.norte)/(n-sud));
            const right=Math.round(canvas.width*(t.este-w)/(e-w)),bottom=Math.round(canvas.height*(n-t.sur)/(n-sud));
            ctx.drawImage(celda,left,top,right-left,bottom-top);
        }
        return {url:canvas.toDataURL(),extension:[w,sud,e,n],fuente:'Color de ortofoto PNOA · IGN/CNIG · muestras del corredor'};
    }
    function referenciaGrupo(g) {
        const partes=new Map();
        for(const p of g.partes){
            if(!partes.has(p.video))partes.set(p.video,[]);
            partes.get(p.video).push(p);
        }
        // La matrícula sólo se atribuye en las partes del tramo identificadas en el catálogo.
        const atribuciones=new Map();
        for(const tramo of catalogo.grupos.filter(r=>r.tipo==='tramo' && /^tramo-gr-\d+$/.test(r.id))){
            const road=tramo.id.slice(6).toUpperCase(), intervalos=[];
            for(const r of tramo.partes)for(const p of partes.get(r.video)||[]){
                const inicio=Math.max(r.inicio_s,p.inicio_s),fin=Math.min(r.fin_s,p.fin_s);
                if(inicio<fin)intervalos.push({video:r.video,inicio,fin,shift:p.inicio_continuo_s-p.inicio_s});
            }
            if(intervalos.length)atribuciones.set(road,intervalos);
        }
        const hitos=[];
        for(const f of originalesHitos.hitos.features){
            const road=f.properties.matricula, intervals=atribuciones.get(road);
            if(!intervals)continue;
            for(const paso of f.properties.pasos){
                if(catalogo.capitulos[paso.video]?.sha256!==paso.video_sha256)continue;
                for(const r of intervals){
                    if(paso.video!==r.video || paso.t_s<r.inicio || paso.t_s>=r.fin)continue;
                    hitos.push({etiqueta:road+' PK '+f.properties.pk,t:r.shift+paso.t_s,
                        desde:r.shift+Math.max(r.inicio,paso.inicio_s),hasta:r.shift+Math.min(r.fin,paso.fin_s),
                        finExclusivo:paso.fin_s>=r.fin,
                        coord:f.geometry.coordinates});
                }
            }
        }
        hitos.sort((a,b)=>a.t-b.t);
        return {ejes:[...atribuciones.keys()],hitos};
    }
    function instalar() {
        if(mapa)return;
        traza=new ol.source.Vector();marcas=new ol.source.Vector();ejes=new ol.source.Vector(); vehiculo=new ol.source.Vector();
        vehiculoFeature=new ol.Feature();vehiculo.addFeature(vehiculoFeature);
        const linea=(source,color,width,zIndex)=>new ol.layer.Vector({source,zIndex,style:new ol.style.Style({
            stroke:new ol.style.Stroke({color,width}), image:new ol.style.Circle({radius:3,fill:new ol.style.Fill({color})})})});
        capaTraza=linea(traza,'#0084c5',3,4);
        const oficiales=linea(ejes,'#a6712f',2,2);
        const hitos=new ol.layer.Vector({source:marcas,zIndex:3,declutter:true,style:new ol.style.Style({
            image:new ol.style.Circle({radius:3.5,fill:new ol.style.Fill({color:'white'}),stroke:new ol.style.Stroke({color:'#695587',width:1.5})})})});
        const relleno=new ol.style.Fill({color:'#ffdc57'}), borde=new ol.style.Stroke({color:'#28313c',width:2});
        const parado=new ol.style.Style({image:new ol.style.Circle({radius:6,fill:relleno,stroke:borde})});
        const flecha=new ol.style.Style({image:new ol.style.RegularShape({points:3,radius:10,fill:relleno,stroke:borde,rotateWithView:true})});
        const coche=new ol.layer.Vector({source:vehiculo,zIndex:5,style:f=>{
            const rumbo=f.get('rumbo');
            if(!Number.isFinite(rumbo))return parado;
            flecha.getImage().setRotation(rumbo);return flecha;
        }});
        const basePublica=document.documentElement.dataset.edicionPublica==='true' || location.hostname.endsWith('.github.io');
        el('study-basemap').value=basePublica?'osm':'pnoa';
        const teselasOSM=new ol.source.OSM();
        osm=new ol.layer.Tile({source:teselasOSM,visible:basePublica});
        let fallosOSM=0;
        teselasOSM.on('tileloadend',()=>{fallosOSM=0;});
        teselasOSM.on('tileloaderror',()=>{
            const selector=el('study-basemap');
            if(selector.value!=='osm'||++fallosOSM<4)return;
            fallosOSM=0;
            selector.value=selector.querySelector('[value=pnoa]').disabled?'ign':'pnoa';
            aplicarFondo();
            el('estado').textContent='OpenStreetMap sin conexión. Se muestra la cartografía local del corredor.';
        });
        mapa=new ol.Map({target:'map',layers:[osm,oficiales,hitos,capaTraza,coche],view:new ol.View({
            center:ol.proj.fromLonLat([-3.8,37.22]),zoom:10,maxZoom:20})});
        mapa.addControl(new ol.control.ScaleLine({units:'metric'}));
        instalarBuscador();
        instalarBarra();
        mapa.on('moveend',estadoMapa);
    }
    function estadoMapa(){
        const vista=mapa.getView(), centro=vista.getCenter();
        const metros=ol.proj.getPointResolution(vista.getProjection(),vista.getResolution(),centro,'m');
        el('sb-scale').textContent=Math.round(metros/0.00028).toLocaleString('es-ES');
        el('sb-zoom').textContent=vista.getZoom().toFixed(1);
        const activas=mapa.getLayers().getArray().filter(c=>c.getVisible() && (c===osm || c===fondo || c.getSource()?.getFeatures?.().some(f=>f.getGeometry())));
        el('sb-layers').textContent=String(activas.length);
    }
    function normalizar(texto){
        return texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
            .replace(/\bgr[\s-]*(\d+)/g,'gr$1').replace(/\bpk\s*(\d+)/g,'pk$1').replace(/[^a-z0-9]+/g,' ').trim();
    }
    function indexarMapa(){
        const grupos=new Map(catalogo.grupos.filter(g=>g.id.startsWith('tramo-gr-')).map(g=>[g.id.slice(6).toUpperCase(),g]));
        const vias=new Map();
        for(const f of ejesGeo.features){
            const {matricula,denominacion}=f.properties,grupo=grupos.get(matricula);
            if(grupo && !vias.has(matricula)){
                const nombre=matricula+' · '+denominacion;
                vias.set(matricula,{nombre,grupo:grupo.id,fuente:'Eje IGN/CNIG',clave:normalizar(nombre)});
            }
        }
        indiceLocal=[...vias.values()];
        for(const f of originalesHitos.hitos.features){
            const {matricula,pk}=f.properties,via=vias.get(matricula);
            if(!via)continue;
            const nombre=matricula+' PK '+pk;
            indiceLocal.push({nombre,grupo:via.grupo,fuente:'Hito DERA · IECA',coord:f.geometry.coordinates,
                clave:normalizar(nombre+' '+pk+' '+via.nombre)});
        }
        if(el('search-input').value)buscarLocal();
    }
    async function elegirLugar(lugar){
        const selector=el('media-video-select');
        el('search-input').value=lugar.nombre;
        el('search-results').style.display='none';
        el('ajustar').click();
        if(selector.value!==lugar.grupo){
            selector.value=lugar.grupo;
            selector.dispatchEvent(new Event('change',{bubbles:true}));
        }
        try{await listo;}catch{return;}
        if(grupo?.id!==lugar.grupo || selector.value!==lugar.grupo)return;
        seguir(false);el('seguir').checked=false;
        if(lugar.coord){
            mapa.getView().setCenter(ol.proj.fromLonLat(lugar.coord));
            mapa.getView().setZoom(17);
        }else if(!ol.extent.isEmpty(ejes.getExtent())){
            mapa.getView().fit(ejes.getExtent(),{padding:[40,40,40,40],maxZoom:17});
        }
        resultado(lugar.fuente+' · '+lugar.nombre);
    }
    function buscarLocal(){
        const caja=el('search-results'),q=normalizar(el('search-input').value);
        caja.replaceChildren();caja.style.display=q?'block':'none';
        if(!q)return;
        const palabras=q.split(' ');
        for(const lugar of indiceLocal.filter(r=>palabras.every(p=>r.clave.split(' ').some(k=>k.startsWith(p))))){
            const boton=document.createElement('button');
            boton.type='button';boton.className='search-result-item';
            boton.textContent=lugar.nombre+' · '+lugar.fuente;
            boton.onclick=()=>elegirLugar(lugar);
            caja.append(boton);
        }
        if(!caja.children.length)caja.textContent=indiceLocal.length?'Sin coincidencias en las vías e hitos del estudio.':'Cargando el índice del recorrido…';
    }
    function instalarBuscador(){
        const input=el('search-input'),caja=el('search-results');
        input.addEventListener('input',buscarLocal);
        el('search-btn').onclick=buscarLocal;
        el('search-box').addEventListener('keydown',e=>{
            if(e.key==='Escape'){caja.style.display='none';input.focus();return;}
            if(e.target!==input)return;
            if(e.key==='Enter'||e.key==='ArrowDown'){
                e.preventDefault();buscarLocal();
                if(e.key==='ArrowDown')caja.querySelector('button')?.focus();
                else if(caja.children.length===1)caja.firstElementChild.click();
            }
        });
        document.addEventListener('click',e=>{if(!el('search-box').contains(e.target))caja.style.display='none';});
    }
    function panelResultados(abierto) {
        el('results-panel').classList.toggle('open',abierto);
        el('tb-results').setAttribute('aria-expanded',String(abierto));
    }
    function resultado(texto,valor) {
        const fila=document.createElement('p');
        fila.textContent=texto;
        if(Number.isFinite(valor))fila.dataset.valor=String(valor);
        el('results-list').prepend(fila);
        el('rp-empty').hidden=true;
        const contador=el('results-count');
        contador.textContent=el('results-list').querySelectorAll('p').length;
        contador.style.display='inline';
        panelResultados(true);
    }
    function activar(nombre) {
        if(dibujo){dibujo.abortDrawing();mapa.removeInteraction(dibujo);dibujo=null;}
        herramienta=nombre;
        for(const id of ['identify','dist','area']){
            const activo=id===nombre;
            el('tb-'+id).classList.toggle('active',activo);
            el('tb-'+id).setAttribute('aria-pressed',String(activo));
        }
        el('aviso-mapa').hidden=nombre==='identify';
        if(nombre==='identify')return;
        seguir(false);el('seguir').checked=false;
        const area=nombre==='area';
        el('aviso-mapa').textContent=area?'Marca los vértices y pulsa el primero para cerrar el área.':'Marca los puntos y termina con doble clic.';
        dibujo=new ol.interaction.Draw({source:medidas,type:area?'Polygon':'LineString',stopClick:true});
        dibujo.on('drawend',e=>{
            const geometria=e.feature.getGeometry(),opciones={projection:mapa.getView().getProjection()};
            const valor=area?ol.sphere.getArea(geometria,opciones):ol.sphere.getLength(geometria,opciones);
            const texto=(area?'Área en planta · ':'Distancia en planta · ')+formato.format(valor)+(area?' m²':' m');
            e.feature.set('medida',texto);
            resultado(texto,valor);
        });
        mapa.addInteraction(dibujo);
    }
    function aplicarFondo() {
        const modo=el('study-basemap').value;
        osm.setVisible(modo==='osm');
        fondo?.setVisible(modo==='pnoa');
        const fuente=modo==='osm'?'© OpenStreetMap contributors':modo==='pnoa'?'Color PNOA muestreado en el corredor · IGN/CNIG':'Fondo de ejes IGN/CNIG';
        el('fuente-fondo').textContent=fuente;
        el('status-right').textContent=modo==='osm'?'Cartografía: OSM · IGN/CNIG · DERA':'Cartografía: IGN/CNIG · DERA';
        estadoMapa();
    }
    function instalarBarra() {
        medidas=new ol.source.Vector();
        mapa.addLayer(new ol.layer.Vector({source:medidas,zIndex:6,style:new ol.style.Style({
            stroke:new ol.style.Stroke({color:'#df6239',width:3}),
            fill:new ol.style.Fill({color:'rgba(223,98,57,.18)'})})}));
        for(const modo of ['identify','dist','area'])el('tb-'+modo).onclick=()=>activar(modo);
        activar('identify');
        el('study-basemap').onchange=aplicarFondo;
        aplicarFondo();
        el('tb-street').onclick=()=>{
            const [lon,lat]=ol.proj.toLonLat(mapa.getView().getCenter());
            const url=new URL('https://www.google.com/maps/@');
            url.search=new URLSearchParams({api:'1',map_action:'pano',viewpoint:lat.toFixed(7)+','+lon.toFixed(7)});
            window.open(url.href,'_blank','noopener,noreferrer');
        };
        mapa.on('pointerdrag',()=>{seguir(false);el('seguir').checked=false;});
        el('tb-results').onclick=()=>panelResultados(!el('results-panel').classList.contains('open'));
        el('cerrar-resultados').onclick=()=>panelResultados(false);
        const pantalla=el('tb-fullscreen'), centro=el('center');
        function indicarPantalla(){
            const ampliado=centro.classList.contains('mapa-ampliado');
            const abierto=!!document.fullscreenElement || ampliado;
            pantalla.setAttribute('aria-pressed',String(abierto));
            pantalla.title=ampliado?'Salir del mapa ampliado (F)':abierto?'Salir de pantalla completa (F)':'Pantalla completa (F)';
            pantalla.firstElementChild.className='fa-solid '+(abierto?'fa-compress':'fa-expand');
        }
        pantalla.onclick=async()=>{
            if(document.fullscreenElement)await document.exitFullscreen();
            else if(centro.classList.contains('mapa-ampliado'))centro.classList.remove('mapa-ampliado');
            else{
                try{await el('app').requestFullscreen();}
                catch{centro.classList.add('mapa-ampliado');}
            }
            indicarPantalla();
        };
        indicarPantalla();
        document.addEventListener('fullscreenchange',indicarPantalla);
        new ResizeObserver(()=>mapa.updateSize()).observe(el('map'));
        el('tb-sidebar').addEventListener('click',()=>queueMicrotask(()=>{
            el('tb-sidebar').setAttribute('aria-expanded',String(!el('sidebar').hidden));
        }));
        document.addEventListener('keydown',e=>{
            if(e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('input,textarea,select,[contenteditable=true],dialog')||!el('map').getClientRects().length)return;
            const key=e.key.toLowerCase();
            if(key==='escape' && centro.classList.contains('mapa-ampliado')){
                e.preventDefault();centro.classList.remove('mapa-ampliado');indicarPantalla();return;
            }
            const id=e.altKey?(key==='p'?'tb-sidebar':null):
                ({i:'tb-identify',d:'tb-dist',a:'tb-area',f:'tb-fullscreen',escape:'tb-identify'})[key];
            if(id){e.preventDefault();el(id).click();}
        });
        mapa.on('pointermove',ev=>{
            if(ev.dragging)return;
            const [lon,lat]=ol.proj.toLonLat(ev.coordinate);
            el('coords-bar').textContent=lat.toFixed(5)+'°, '+lon.toFixed(5)+'°';
            el('coords-bar').title='Latitud, longitud · WGS84';
        });
        mapa.on('singleclick',ev=>{
            if(herramienta!=='identify')return;
            const nombres=new Set();
            mapa.forEachFeatureAtPixel(ev.pixel,f=>{
                const nombre=f.get('medida')||
                    (f===vehiculoFeature?'Posición de cámara · '+formato.format(reloj)+' s':'')||
                    (f.get('nombre')?'Hito DERA · '+f.get('nombre'):'')||
                    (f.get('matricula')?'Eje IGN · '+f.get('matricula'):'')||
                    (f.get('video')?'GPS de cámara · '+f.get('video'):'');
                if(nombre)nombres.add(nombre);
            },{hitTolerance:6});
            if(nombres.size)resultado([...nombres].join(' · '));
            else{
                const [lon,lat]=ol.proj.toLonLat(ev.coordinate);
                resultado('Sin entidad en '+lat.toFixed(5)+'°, '+lon.toFixed(5)+'°');
            }
        });
    }
    function muestrasClip(linea,desde,hasta,shift) {
        const res=[];
        function push(t,lon,lat,z){
            res.push({t:t+shift,lon,lat,...(Number.isFinite(z)?{z,fuenteZ:referencias.fuente_z}:{})});
        }
        let ultimo=null;
        for(const p of linea) {
            if(ultimo && p[0]>ultimo[0]){
                for(const corte of [desde,hasta]) {
                    if(ultimo[0]<corte && corte<p[0]){
                        const f=(corte-ultimo[0])/(p[0]-ultimo[0]);
                        const lerp=i=>ultimo[i]+(p[i]-ultimo[i])*f;
                        push(corte,lerp(1),lerp(2),Number.isFinite(ultimo[3])&&Number.isFinite(p[3])?lerp(3):null);
                    }
                }
            }
            if(p[0]>=desde && p[0]<=hasta)push(p[0],p[1],p[2],p[3]);
            if(p[0]>hasta)break;
            ultimo=p;
        }
        return res;
    }
    function posicion(t) {
        for(const l of tramos) {
            if(t<l[0].t || t>l.at(-1).t || t>=l.finParte)continue;
            let a=0,b=l.length-1;
            while(a<b){const m=(a+b)>>>1;if(l[m].t<t)a=m+1;else b=m;}
            const p=l[a],anterior=l[Math.max(a-1,0)],siguiente=a?p:l[1];
            let rumbo=null;
            if(siguiente){
                const dx=(siguiente.lon-anterior.lon)*Math.cos(anterior.lat*Math.PI/180),dy=siguiente.lat-anterior.lat;
                if(Math.hypot(dx,dy)>.00001)rumbo=Math.atan2(dx,dy);
            }
            if(t===p.t)return {...p,rumbo};
            const r=(t-anterior.t)/(p.t-anterior.t);
            return {t,lon:anterior.lon+(p.lon-anterior.lon)*r,lat:anterior.lat+(p.lat-anterior.lat)*r,rumbo};
        }
        return null;
    }
    function sincronizar(t) {
        if(!Number.isFinite(t))return null;
        reloj=t;
        if(!mapa)return null;
        const p=posicion(t);
        const xy=p&&ol.proj.fromLonLat([p.lon,p.lat]);
        vehiculoFeature.set('rumbo',p?.rumbo,true);
        vehiculoFeature.setGeometry(xy?new ol.geom.Point(xy):undefined);
        if(xy && seguirVehiculo && performance.now()>=proximoCentro){mapa.getView().setCenter(xy);proximoCentro=performance.now()+200;}
        window.granadaGemeloPages?.sincronizar(t);
        return p;
    }
    function encuadrar(accionUsuario=true) {
        if(!mapa || !traza.getFeatures().length)return;
        if(accionUsuario) {
            seguirVehiculo=false;
            const control=document.getElementById('seguir');
            if(control)control.checked=false;
        }
        mapa.updateSize();mapa.getView().fit(traza.getExtent(),{padding:[35,35,35,35],maxZoom:17});
    }
    function hitos(seleccion=grupo) {
        const key=typeof seleccion==='string'?seleccion:seleccion?.id;
        const g=catalogo?.grupos.find(r=>r.id===key);
        if(!g || !referencias)return [];
        const info=referencias.grupos[key]??=referenciaGrupo(g);
        return info.hitos.map(h=>({etiqueta:h.etiqueta,t:h.t}));
    }
    function pk(t) {
        if(!grupo || !Number.isFinite(t) || !posicion(t))return null;
        const candidatas=(referencias?.grupos[grupo.id]?.hitos||[]).filter(h=>h.desde<=t && (h.finExclusivo?t<h.hasta:t<=h.hasta));
        const etiquetas=new Set(candidatas.map(h=>h.etiqueta)); return etiquetas.size===1?[...etiquetas][0]:null;
    }
    async function cargar(seleccion,turno) {
        instalar();
        if(!prepararIndices)prepararIndices=Promise.all([leer('datos/catalogo.json'),leer('referencia-dera.json'),leer('ejes-ign.geojson')])
            .then(([catalog,markers,axes])=>{
                catalogo=catalog;originalesHitos=markers;ejesGeo=axes;
                referencias={grupos:{},fuente_z:catalogo.fuente_z};
                indexarMapa();
            }).catch(error=>{prepararIndices=null;throw error;});
        await prepararIndices;
        if(turno!==version)return;
        grupo=catalogo.grupos.find(g=>g.id===(typeof seleccion==='string'?seleccion:seleccion.id));
        if(!grupo)throw Error('Recorrido desconocido.');
        const g=grupo; const info=referencias.grupos[g.id]??=referenciaGrupo(g);
        const nombres=[...new Set(g.partes.map(p=>p.video))];
        await Promise.all(nombres.map(async nombre=>{
            if(!cache.has(nombre)) {
                if(!Object.hasOwn(catalogo.capitulos,nombre) || !/^GX[0-9]{6}\.MP4$/.test(nombre))throw Error('Toma ajena al viaje.');
                const entrada=catalogo.capitulos[nombre];
                const ruta=entrada.datos||('datos/'+nombre.slice(0,-4)+'.json.gz');
                cache.set(nombre,leer(ruta).then(doc=>{
                    {
                        // Los tiempos de corte se conservan junto con sus dos muestras contiguas.
                        const cortes=new Set(catalogo.grupos.flatMap(g=>g.partes.filter(p=>p.video===nombre).flatMap(p=>[p.inicio_s,p.fin_s])));
                        const limites=[...cortes].sort((a,b)=>a-b);
                        doc.tramos=doc.tramos.map(l=>{
                            let ant=-Infinity,i=0;
                            return l.filter((p,j)=>{
                                while(i<limites.length && limites[i]<(l[j-1]?.t??p.t))i++;
                                const borde=i<limites.length && limites[i]<=(l[j+1]?.t??p.t);
                                if(j===0 || j===l.length-1 || p.t-ant>=1 || borde){ant=p.t;return true;}return false;
                            }).map(p=>[p.t,p.lon,p.lat,p.z]);
                        });
                    }
                    if(doc.video!==nombre || doc.sha256!==catalogo.capitulos[nombre].sha256)throw Error('La traza corresponde a otra toma.');return {video:doc.video,sha256:doc.sha256,tramos:doc.tramos};
                }).catch(e=>{cache.delete(nombre);throw e;}));
            }
            await cache.get(nombre);
        }));
        if(turno!==version)return;
        const fuentes=new Map(await Promise.all(nombres.map(async n=>[n,await cache.get(n)])));
        if(turno!==version)return;
        for(const p of g.partes){
            for(const l of fuentes.get(p.video).tramos){
                const clip=muestrasClip(l,p.inicio_s,p.fin_s,p.inicio_continuo_s-p.inicio_s);
                if(clip.length){clip.finParte=p.fin_continuo_s;clip.video=p.video;tramos.push(clip);}
            }
        }
        const fmt=new ol.format.GeoJSON(),roads=new Set(info.ejes);
        ejes.addFeatures(fmt.readFeatures({type:'FeatureCollection',features:ejesGeo.features.filter(f=>roads.has(f.properties.matricula))},{featureProjection:'EPSG:3857'}));
        const pintadas=new Set();
        for(const h of info.hitos){const key=h.etiqueta+'|'+h.coord.join(',');if(pintadas.has(key))continue;pintadas.add(key);marcas.addFeature(new ol.Feature({geometry:new ol.geom.Point(ol.proj.fromLonLat(h.coord)),nombre:h.etiqueta}));}
        for(const l of tramos){const xy=l.map(p=>ol.proj.fromLonLat([p.lon,p.lat]));traza.addFeature(new ol.Feature({geometry:xy.length===1?new ol.geom.Point(xy[0]):new ol.geom.LineString(xy),video:l.video}));}
        if(!baseCargada){
            if(!prepararFondo)prepararFondo=fondoExistente().catch(e=>{prepararFondo=null;throw e;});
            const r=await prepararFondo;
            if(turno!==version)return;
            if(r && !baseCargada){
                fondo=new ol.layer.Image({className:'granada-pnoa',source:new ol.source.ImageStatic({url:r.url,projection:'EPSG:4326',imageExtent:r.extension,
                    attributions:r.fuente+' · Ejes IGN/CNIG · Hitos DERA (IECA)'}),zIndex:0});
                mapa.addLayer(fondo);baseCargada=true;aplicarFondo();
            }
            if(!r){const selector=el('study-basemap');selector.querySelector('[value=pnoa]').disabled=true;if(selector.value==='pnoa')selector.value='ign';aplicarFondo();}
        }
        datosListos=true;
        mapa.once('rendercomplete',()=>{
            if(turno===version){el('map').dataset.estado='listo';el('map').dataset.grupo=g.id;}
        });
        const inicio=posicion(reloj)||tramos[0]?.[0];
        if(inicio){
            mapa.getView().setCenter(ol.proj.fromLonLat([inicio.lon,inicio.lat]));
            mapa.getView().setZoom(16);
        }else encuadrar(false);
        seguir(el('seguir').checked);sincronizar(reloj);estadoMapa();
        mapa.render();
    }
    function abrir(seleccion) {
        const turno=++version;
        el('map').dataset.estado='cargando';delete el('map').dataset.grupo;
        if(mapa){
            activar('identify');medidas.clear();panelResultados(false);
            el('results-list').querySelectorAll('p').forEach(p=>p.remove());
            el('rp-empty').hidden=false;el('results-count').style.display='none';el('results-count').textContent='0';
        }
        window.granadaGemeloPages?.cerrar();tramos=[];grupo=null;datosListos=false;reloj=0;
        traza?.clear();marcas?.clear();ejes?.clear();vehiculoFeature?.setGeometry(undefined);
        listo=cargar(seleccion,turno);
        return listo;
    }
    async function gemelo(t,irA) {
        const turno=version;await listo;if(!grupo || turno!==version || !datosListos)return;
        return window.granadaGemeloPages.abrir({titulo:grupo.nombre,tramos,tiempo:t,irA});
    }
    function seguir(valor) {seguirVehiculo=!!valor;proximoCentro=0;if(seguirVehiculo)sincronizar(reloj);}
    function mostrarTraza(valor) {capaTraza?.setVisible(!!valor);if(mapa)estadoMapa();}
    window.mapaGranada={abrir,sincronizar,gemelo,encuadrar,seguir,mostrarTraza,hitos,pk};
})();
