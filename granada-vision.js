// Acceso a las referencias de vídeo de la jornada, del lote o de la carretera seleccionada.
(() => {
    'use strict';
    const url=new URL('indice-vision.json',document.currentScript.src);
    const categorias=new Map([['firmes','Firmes'],['senales','Señalización'],['marcas_viales','Marcas Viales'],
                              ['contencion_balizamiento','Contención y balizamiento']]);
    const el=id=>document.getElementById(id);
    let datos,indice,lectura,actual,clave='',lista=[],automaticas,grupoVisible,solicitud=0;
    const botones=new Map();
    const reloj=t=>new Date(Math.round(t*1000)).toISOString().slice(11,23).replace('.',',');
    const texto=(tag,value)=>Object.assign(document.createElement(tag),{textContent:value});

    async function cargar(){
        if(!lectura) lectura=Promise.all([GranadaAPI.catalogue(),fetch(url).then(r=>{
            if(!r.ok)throw Error('HTTP '+r.status);return r.json();
        })]).then(([catalogo,base])=>{
            for(const [name,row] of catalogo.rows)
                if(base[name]?.sha256!==row.sha256)throw Error('El índice y el vídeo tienen huellas diferentes.');
            datos=catalogo;indice=base;
            const error=el('vision-error');
            if(error?.textContent.startsWith('Índice de fichas · '))error.textContent='';
        }).catch(e=>{lectura=null;throw e;});
        return lectura;
    }

    function actualizarGrupo(){
        if(!datos)return;
        const n=typeof VIDEO==='object'?VIDEO.currentName:'';
        const rec=window.GranadaRecorridos?.seleccion?.() || (datos.rows.has(n)?{
            id:n,nombre:datos.rows.get(n).label,partes:[{video:n,inicio_s:0,fin_s:datos.rows.get(n).playback.duration}]
        }:null);
        if(!rec?.partes?.length)return;
        const nueva=JSON.stringify([rec.id,rec.partes.map(p=>[p.video,p.inicio_s,p.fin_s])]);
        if(clave!==nueva){
            clave=nueva;actual=rec;lista=[];automaticas=new Map([...categorias.values()].map(c=>[c,0]));
            const ids=new Set();
            for(const p of rec.partes){
                const base=indice[p.video],revision=datos.revision.tomas[p.video];
                if(!base || !revision)continue;
                const inicio=p.inicio_s??0,fin=p.fin_s??datos.rows.get(p.video).playback.duration;
                const rango=base.partes.find(q=>Math.abs(inicio-q.inicio_s)<.001 && Math.abs(fin-q.fin_s)<.05);
                for(const c of categorias.values()){
                    const n=automaticas.get(c);
                    automaticas.set(c,n==null || !rango ? null : n+(rango.cuentas[c]||0));
                }
                for(const r of [...base.referencias,...revision.altas].sort((a,b)=>a.frame-b.frame)){
                    const t=r.frame/base.fps,key=p.video+'@'+r.id;
                    if(t<inicio || t>=fin || ids.has(key))continue;
                    ids.add(key);lista.push({r,t,key,video:p.video,label:datos.rows.get(p.video).label});
                }
            }
            if(grupoVisible)popular(grupoVisible);
        }
        for(const [key,c] of categorias){
            const btn=botones.get(key);
            if(!btn)continue;
            const total=lista.filter(x=>x.r.categoria===c).length;
            btn.textContent=total+(total===1?' ficha':' fichas');
            btn.title='Ver '+c+' en '+actual.nombre;
            btn.setAttribute('aria-label',btn.title+' · '+total+' fichas revisadas');
        }
    }

    function popular(key){
        grupoVisible=key;
        const c=categorias.get(key),s=el('granada-vision-fichas'),ant=s.value;
        const filtradas=lista.filter(x=>x.r.categoria===c);
        s.replaceChildren(...filtradas.map(x=>new Option(x.label+' · '+reloj(x.t)+' · '+x.r.tipo,x.key)));
        if(filtradas.some(x=>x.key===ant))s.value=ant;
        el('granada-vision-titulo').textContent=c+' · '+actual.nombre;
        const propuestas=automaticas.get(c);
        el('granada-vision-cobertura').textContent=filtradas.length+' fichas revisadas en vídeo'+
            (propuestas==null?'': ' · '+propuestas.toLocaleString('es-ES')+' propuestas automáticas originales por fotograma');
        el('granada-vision-ir').disabled=!filtradas.length;
    }

    async function ir(){
        const x=lista.find(v=>v.key===el('granada-vision-fichas').value);
        if(!x)return;
        const miSolicitud=++solicitud;
        const irA=window.GranadaRecorridos?.irA;
        const dlg=el('study-vision-details');
        if(dlg.open)dlg.close();
        try {
            if(irA){
                if(await irA(x.video,x.t)===false)throw Error('El instante queda fuera de la selección.');
            }else{
                if(VIDEO.currentName!==x.video)throw Error('La selección del recorrido ha cambiado.');
                toggleStudyVideo(true);VIDEO.el.pause();seekStudyVideo(x.t);
            }
            if(miSolicitud!==solicitud)return;
            const limite=performance.now()+15000;
            while(VIDEO.currentName!==x.video || !inventarioEstudio.porId.has(x.r.id)){
                if(miSolicitud!==solicitud)return;
                if(performance.now()>limite)throw Error('La ficha aún no está cargada en este vídeo.');
                await new Promise(resolve=>setTimeout(resolve,80));
            }
            const capa=el('vision-layer-'+grupoVisible);
            if(!capa.checked)capa.click();
            el('inventario-contrastado').open=true;
            const s=el('inventario-activo');s.value=x.r.id;s.dispatchEvent(new Event('change'));
            el('inventario-ir').click();
        }catch(e){if(miSolicitud===solicitud)el('vision-error').textContent=e.message;}
    }

    function montar(){
        const dlg=el('study-vision-details'),inv=el('inventario-contrastado');
        if(!dlg || !inv)return;
        const panel=document.createElement('section');panel.id='granada-vision-recorrido';panel.hidden=true;
        const titulo=texto('strong','');titulo.id='granada-vision-titulo';
        const estado=texto('p','');estado.id='granada-vision-cobertura';estado.className='sec-hint';
        const s=document.createElement('select');s.id='granada-vision-fichas';s.className='f-input';s.setAttribute('aria-label','Fichas revisadas del recorrido');
        const irBtn=texto('button','Ver en vídeo');irBtn.type='button';irBtn.className='f-btn';irBtn.id='granada-vision-ir';irBtn.onclick=ir;
        panel.append(titulo,estado,s,irBtn);inv.before(panel);
        for(const [key] of categorias){
            const count=el('vision-count-'+key);
            if(!count)continue;
            const btn=document.createElement('button');btn.type='button';btn.className='granada-vision-numero';
            btn.style.cssText='font:inherit;color:inherit;background:transparent;border:0;padding:0;cursor:pointer;text-decoration:underline';
            btn.textContent='Ver fichas';btn.id='granada-fichas-'+key;
            // Conserva el contador nativo de la toma para exportación y comprobaciones del programa.
            count.hidden=true;count.style.display='none';
            const celda=document.createElement('span');celda.className=count.className;celda.append(btn);count.after(celda);
            botones.set(key,btn);
            btn.onclick=async()=>{
                try{await cargar();actualizarGrupo();if(!actual)return;popular(key);panel.hidden=false;openStudyVisionDetails();panel.scrollIntoView({block:'nearest'});}
                catch(e){el('vision-error').textContent='Índice de fichas · '+e.message;}
            };
        }
        window.addEventListener('granada:recorrido',()=>{
            if(datos)actualizarGrupo();
            else cargar().then(actualizarGrupo).catch(e=>{el('vision-error').textContent='Índice de fichas · '+e.message;});
        });
        el('media-video-select')?.addEventListener('change',()=>setTimeout(actualizarGrupo,0));
        cargar().then(actualizarGrupo).catch(e=>{el('vision-error').textContent='Índice de fichas · '+e.message;});
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',montar,{once:true});else montar();
})();
