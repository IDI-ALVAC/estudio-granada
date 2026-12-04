// Proveedor de las rutas relativas de la aplicación portátil, con datos de Granada.
(() => {
    'use strict';
    const base=new URL('./',document.currentScript.src);
    const request=window.fetch.bind(window);
    let cartografia;
    const json=data=>Response.json(data);
    async function leer(ruta) {
        const r=await request(new URL(ruta,base));
        if(!r.ok)throw Error('No se pudo leer '+ruta+' ('+r.status+').');
        return r.json();
    }
    async function carto() {
        if(!cartografia)cartografia=Promise.all([leer('ejes-ign.geojson'),leer('referencia-dera.json'),leer('datos/catalogo.json')]).then(([original,dera,catalogo])=>{
            const trazadas=new Set(catalogo.grupos.filter(g=>/^tramo-gr-\d+$/.test(g.id)).map(g=>g.id.slice(6).toUpperCase()));
            const ejes=fc(original.features.filter(f=>trazadas.has(f.properties.matricula)));
            const vias=new Map(ejes.features.map(f=>[f.properties.matricula,f.properties.denominacion]));
            const hitos=dera.hitos.features.filter(f=>trazadas.has(f.properties.matricula)&&f.properties.pasos.length).map(f=>({type:'Feature',geometry:f.geometry,
                properties:{carretera:f.properties.matricula,pk:f.properties.pk,nombre:f.properties.matricula+' · PK '+f.properties.pk,
                    tipo:'Hito DERA',fuente:'DERA / IECA · '+f.properties.fuente}}));
            return {vias,hitos,ejes};
        }).catch(e=>{cartografia=null;throw e;});
        return cartografia;
    }
    const fc=features=>({type:'FeatureCollection',features});
    async function gis(url) {
        const key=url.pathname;
        if(key==='/api/catalog'){
            const {vias}=await carto(), roads=Array.from(vias,([name,denominacion])=>({name,denominacion}));
            return json({roads,road_count:roads.length,resolved_road_count:roads.length,unresolved_roads:[]});
        }
        if(key==='/api/markerposts'||key==='/api/markerposts-bbox'){
            const {hitos}=await carto(), road=url.searchParams.get('road'),bbox=url.searchParams.get('bbox')?.split(',').map(Number);
            return json(fc(hitos.filter(f=>{
                if(road&&f.properties.carretera!==road)return false;
                const [x,y]=f.geometry.coordinates;
                return !bbox||(bbox.length===4&&x>=bbox[0]&&y>=bbox[1]&&x<=bbox[2]&&y<=bbox[3]);
            })));
        }
        if(key==='/api/eje'){
            const {ejes}=await carto();
            return json(fc(ejes.features.filter(f=>f.properties.matricula===url.searchParams.get('road'))));
        }
        if(key==='/api/ejes-recorrido')return json((await carto()).ejes);
        const vacios={
            '/api/session':{token:'consulta-publica-granada'},
            '/api/coex-status':{state:'no_layers',layers:[],warnings:[]},'/api/plugins':{plugins:[]},
            '/api/inventory':{ok:true,senalizacion:[],inventario:[]},
            '/api/nubes-list':{nubes:[],cases:[]},'/api/mapillary-token':{token:''},
            '/api/estado-servicios':{gis:true,informes:true,ia:false,whisper:false,gemelo:false,
                detalle:{gis:'Cartografía de Granada',informes:'Informes del recorrido',gemelo:'Recorrido y relieve MDT05 preparados'}},
        };
        if(Object.hasOwn(vacios,key))return json(vacios[key]);
        return Response.json({ok:false,disponible:false,error:'Sin datos preparados para esta consulta en Granada.'},{status:404});
    }
    window.fetch=async (input,opts={})=>{
        const url=new URL(input instanceof Request?input.url:input,location.href);
        if(url.origin!==base.origin)return request(input,opts);
        const path=url.pathname.startsWith(base.pathname)?'/'+url.pathname.slice(base.pathname.length):url.pathname;
        if(/^\/data\/cache\/coex_(accidentes|expedientes|denuncias|incidencias)\.geojson$/.test(path))
            return json({...fc([]),fuente:'El estudio público de Granada carece de esta capa GeoCOEX.'});
        if(!path.startsWith('/api/'))return request(input,opts);
        url.pathname=path;
        const signal=opts.signal||(input instanceof Request?input.signal:null);
        signal?.throwIfAborted();
        const response=await window.GranadaEstudio?.responder?.(url,opts)||
            await window.GranadaAPI?.responder?.(url,opts)||await gis(url);
        signal?.throwIfAborted();
        return response;
    };
    const url=new URL(location.href);
    url.searchParams.set('read_only','1');
    if(!url.searchParams.has('video'))url.searchParams.set('video','GX010022.MP4');
    if(!url.searchParams.has('abrir_estudio'))url.searchParams.set('abrir_estudio','1');
    history.replaceState(null,'',url);
})();
