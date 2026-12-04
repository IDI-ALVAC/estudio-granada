// Símbolos de las observaciones de Granada en las posiciones de la cámara.
(() => {
    'use strict';
    const distanciaPx = 34;
    const vigiladas = new WeakSet(), estilos = new Map();
    let capa, pendiente = false;
    const elem = id => document.getElementById(id);

    function fichasVisibles() {
        const fichas = new Map();
        const dominio = elem('vision-domain').value, clase = elem('vision-class').value;
        for (const o of VISION.observations) {
            const categoria = visionCategory(o.domain, o);
            if (o.position_reference !== 'video_camera' || !visionHasPosition(o)
                || !VISION.layers[categoria]?.getVisible() || !visionObservationSelected(o, dominio, clase)
                || vaTipoOculto(categoria, o)) continue;
            fichas.set(o.id, {id:o.id, obs:o, categoria, t:o.t, rotulo:o.class_label || o.class_name,
                coord:ol.proj.fromLonLat([o.lon,o.lat])});
        }
        if (inventarioEstudio.capa?.getVisible()) {
            for (const a of inventarioEstudio.porId.values()) {
                if (a.posicion_elemento || !a.camara || !isVisionCategoryVisible(a.grupo)) continue;
                const ficha = fichas.get(a.id);
                if (ficha) ficha.optica = a;
                else fichas.set(a.id, {id:a.id, optica:a, categoria:a.grupo, t:a.t,
                    rotulo:a.descripcion || a.clase, coord:ol.proj.fromLonLat([a.camara.lon,a.camara.lat])});
            }
        }
        return fichas.values();
    }

    // Cada ancla es una de las muestras de cámara. Dos insignias quedan al
    // menos a 34 píxeles entre sí, incluso en curvas o pasadas repetidas.
    function agrupar(fichas, paso) {
        const celdas = new Map(), grupos = [];
        for (const ficha of fichas) {
            const [x,y] = ficha.coord, col = Math.floor(x/paso), fila = Math.floor(y/paso);
            let cercano, distancia = paso;
            for (let dx=-1; dx<=1; dx++) for (let dy=-1; dy<=1; dy++) {
                for (const g of celdas.get((col+dx)+','+(fila+dy)) || []) {
                    const d = Math.hypot(x-g.coord[0], y-g.coord[1]);
                    if (d <= distancia) { cercano = g; distancia = d; }
                }
            }
            if (cercano) cercano.fichas.push(ficha);
            else {
                const grupo = {coord:ficha.coord, fichas:[ficha]}, clave = col+','+fila;
                if (!celdas.has(clave)) celdas.set(clave, []);
                celdas.get(clave).push(grupo);
                grupos.push(grupo);
            }
        }
        return grupos;
    }

    function actualizar() {
        pendiente = false;
        const fuente = capa.getSource();
        const grupos = agrupar(fichasVisibles(), distanciaPx * map.getView().getResolution());
        fuente.clear(true);
        fuente.addFeatures(grupos.map(g => new ol.Feature({geometry:new ol.geom.Point(g.coord),
            orden_grupo:'granada', fichas:g.fichas, video:VIDEO.currentName})));
        const selector = elem('granada-fichas-grupo');
        if (selector && elem('popup').style.display !== 'none') closePopup();
    }
    function programar() {
        if (!pendiente) { pendiente=true; requestAnimationFrame(actualizar); }
    }
    function estilo(f) {
        const fichas = f.get('fichas'), n = fichas.length;
        const clave = n===1 ? fichas[0].categoria : n;
        if (!estilos.has(clave)) {
            estilos.set(clave,n===1 ? visionObservationBaseStyle(clave) : new ol.style.Style({
                image:new ol.style.Circle({radius:n<100?11:14,fill:new ol.style.Fill({color:'#244d65'}),
                    stroke:new ol.style.Stroke({color:'white',width:2})}),
                text:new ol.style.Text({text:String(n),font:'bold 11px sans-serif',fill:new ol.style.Fill({color:'white'})})
            }));
        }
        return estilos.get(clave);
    }
    function abrirFicha(ficha) {
        if (ficha.obs) showDetectionEvidence(new ol.Feature({...ficha.obs, geometry:new ol.geom.Point(ficha.coord)}), ficha.coord);
        else { closePopup(); abrirActivoInventario(ficha.id); }
    }
    function abrirGrupo(grupo) {
        if (grupo.get('video') !== VIDEO.currentName) return;
        const fichas = grupo.get('fichas');
        if (fichas.length===1 && !(fichas[0].obs && fichas[0].optica)) return abrirFicha(fichas[0]);
        const ordenadas = [...fichas].sort((a,b)=>a.t-b.t || a.id.localeCompare(b.id,'es',{numeric:true}));
        const distintas = new Set(ordenadas.map(f=>f.coord.join(','))).size;
        const descripcion = distintas===1 ? 'Las fichas comparten una posición GPS de la cámara.' :
            'Estas fichas proceden de '+distintas+' posiciones cercanas de la cámara. Acerca el mapa para separarlas.';
        showPopup(grupo.getGeometry().getCoordinates(),fichas.length+' fichas de cámara',
            '<p>'+descripcion+'</p><label for="granada-fichas-grupo">Observación</label>' +
            '<select id="granada-fichas-grupo" style="width:100%"></select>',
            '<button type="button" class="f-btn" id="granada-abrir-ficha">Abrir ficha</button>' +
            '<button type="button" class="f-btn" id="granada-abrir-optica" hidden>Ver referencia óptica</button>');
        const select = elem('granada-fichas-grupo'), optica = elem('granada-abrir-optica');
        for (const f of ordenadas) {
            const instante = Number.isFinite(f.t) ? f.t.toFixed(2).replace('.',',')+' s' : '';
            select.add(new Option([instante,f.rotulo,f.id].filter(Boolean).join(' · '), f.id));
        }
        const elegida = () => ordenadas[select.selectedIndex];
        select.onchange = () => { const f=elegida(); optica.hidden=!(f.obs && f.optica); };
        select.onchange();
        elem('granada-abrir-ficha').onclick = () => abrirFicha(elegida());
        optica.onclick = () => { const id=elegida().id; closePopup(); abrirActivoInventario(id); };
        detectionPopupAlFrente();
    }

    document.addEventListener('DOMContentLoaded', () => {
        capa = new ol.layer.Vector({source:new ol.source.Vector(),zIndex:112,style:estilo});
        capa.set('granada_grupos',true);
        map.addLayer(capa);
        function vigilar(layer) {
            if (vigiladas.has(layer) || !(layer===inventarioEstudio.capa || Object.values(VISION.layers).includes(layer))) return;
            vigiladas.add(layer);
            const anterior=layer.getStyleFunction();
            layer.setStyle((f,res) => {
                const camara = f.get('position_reference')==='video_camera' ||
                    (f.get('inventario_contrastado_id') && !f.get('es_elemento'));
                return camara && f.getGeometry()?.getType()==='Point' ? null : anterior(f,res);
            });
            layer.on('change',programar);
            layer.on('change:visible',programar);
            programar();
        }
        const candidatas = ordenMapaCandidatas;
        ordenMapaCandidatas = () => candidatas().filter(({capa:layer})=>!vigiladas.has(layer));
        const abrir = ordenMapaAbrirGrupo;
        ordenMapaAbrirGrupo = f => f.get('orden_grupo')==='granada' ? abrirGrupo(f) : abrir(f);
        map.getLayers().getArray().forEach(vigilar);
        map.getLayers().on('add', e=>vigilar(e.element));
        map.getLayers().on('remove', e=>{ if (vigiladas.has(e.element)) programar(); });
        map.getView().on('change:resolution',programar);
    });
})();
