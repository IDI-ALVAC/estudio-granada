// Proveedor del documento nativo: todos los tiempos se expresan dentro de su vídeo.
const categorias=['Firmes','Señalización','Marcas Viales','Contención y balizamiento'];
const num=(n,d=0)=>n.toLocaleString('es-ES',{maximumFractionDigits:d});
const texto=text=>({type:'paragraph',text});
const tabla=(key,caption,headers,rows)=>({type:'table',key,caption,headers,rows:rows.map(cells=>({cells}))});
const sec=(key,title,...blocks)=>({key,title,blocks});
const cat0=()=>Object.fromEntries(categorias.map(c=>[c,0]));
const ultimoInforme=new Map();
export function ambito(name,meta) {
    const g=window.GranadaRecorridos?.seleccion();
    if(!document.getElementById('granada-informe-capitulo')?.checked && g?.partes?.length && g.videos.includes(name))
        return {id:g.id,titulo:g.titulo,tipo:g.tipo,partes:g.partes.map(p=>({...p}))};
    const cap=g?.partes?.[document.getElementById('media-video-select')?.selectedIndex];
    const rotulo=APP_STATE.studyVideos?.get(name)?.label || '';
    const vias=[...new Set(rotulo.match(/(?:GR|A|N)-\d+/g)||[])].join(' / ') || 'Carretera sin identificar';
    const titulo=cap?.video===name && g.tipo==='carretera'?g.titulo:vias;
    if(cap?.video===name)return {id:g.id+'|'+name+'|'+cap.inicio_s,tipo:'capítulo',titulo,partes:[{...cap}]};
    return {id:name,tipo:'capítulo',titulo,
        partes:[{video:name,inicio_s:0,fin_s:meta.frames/meta.fps}]};
}
export async function preparar({name,tipo,cat,titulo,contraste,base,seleccion}) {
    const grupos=new Map(), caps=[], detalles=[], pruebas=[], fuentes=[], pks=[];
    const auto=cat0(), opt=cat0();
    let duration=0,frames=0,revisados=0,analizados=0,gps=0,bajas=0;
    for(const parte of seleccion.partes){
        if(!cat.capitulos[parte.video])throw Error('La selección incluye una toma ajena al estudio.');
        if(!grupos.has(parte.video)) grupos.set(parte.video,[]);
        grupos.get(parte.video).push([parte.inicio_s,parte.fin_s]);
    }
    for(const [video,rangos] of grupos){
        const meta=cat.capitulos[video],clip=await window.GranadaAPI.clip(video);
        if(clip.sha256!==meta.sha256 || clip.video!==video)throw Error('La fuente del informe no coincide con el catálogo.');
        const traza=await (await window.GranadaAPI.responder(new URL('/api/video-track?file='+encodeURIComponent(video),base))).json();
        if(traza.video_sha256!==clip.sha256)throw Error('La traza no corresponde a la toma.');
        const limites=[],dur=clip.frames/clip.fps;
        for(const [a,b] of rangos.sort((x,y)=>x[0]-y[0])){
            if(!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<=a||a>=dur)throw Error('El intervalo de la toma no es válido.');
            const hasta=Math.min(b,dur),anterior=limites.at(-1);
            if(anterior && a<=anterior[1])anterior[1]=Math.max(hasta,anterior[1]);else limites.push([a,hasta]);
        }
        const dentro=t=>limites.some(([a,b])=>t>=a && t<b);
        const pk=t=>{
            const h=traza.hitos.filter(p=>t>=p.desde && (p.finExclusivo?t<p.hasta:t<=p.hasta));
            const etiquetas=[...new Set(h.map(p=>p.etiqueta))];
            return etiquetas.length===1?etiquetas[0]:'Sin PK acreditado';
        };
        for(const h of traza.hitos)if(dentro(h.t))pks.push([video,num(h.t,2),h.etiqueta,h.fuente]);
        let muestras=0,ref=0,propuestas=0;
        const sinInferencia=new Set(clip.revision.altas.filter(r=>r.sin_inferencia_previa).map(r=>r.frame));
        for(const m of clip.muestras){
            if(!dentro(m.frame/clip.fps))continue;
            if(!sinInferencia.has(m.frame))muestras++;
            for(const o of m.observaciones)if(!o.optica && Object.hasOwn(auto,o.categoria)){auto[o.categoria]++;propuestas++;}
        }
        for(const r of clip.referencias){
            const t=r.frame/clip.fps;
            if(!dentro(t)||!Object.hasOwn(opt,r.categoria))continue;
            opt[r.categoria]++;ref++;
            if(tipo!=='resumen')detalles.push([video,num(t,2),r.frame,r.categoria,r.tipo||r.clase||r.etiqueta,pk(t)]);
        }
        const nrev=clip.revision.frames.filter(f=>dentro(f/clip.fps)).length;
        bajas+=clip.revision.descartes.filter(r=>dentro(r.frame/clip.fps)).length;
        revisados+=nrev;analizados+=muestras;
        gps+=clip.tramos.reduce((n,linea)=>n+linea.filter(p=>dentro(p.t)).length,0);
        const segundos=limites.reduce((s,[a,b])=>s+b-a,0);
        duration+=segundos;
        frames+=limites.reduce((s,[a,b])=>s+Math.ceil(b*clip.fps-1e-8)-Math.ceil(a*clip.fps-1e-8),0);
        caps.push([video,limites.map(([a,b])=>num(a,2)+'–'+num(b,2)).join(', '),nrev,propuestas,ref]);
        fuentes.push([video,clip.sha256]);
        const muestra=contraste[video];
        if(muestra && dentro(muestra[0]/clip.fps))pruebas.push([video,...muestra]);
    }
    const sections=[sec('inventario','Inventario del recorrido',
        texto(grupos.size+(grupos.size===1?' toma':' tomas')+' · '+num(duration,2)+' s de vídeo · '+num(frames)+' fotogramas. Imágenes de inferencia: '+num(analizados)+'. Fotogramas de revisión por intervalos: '+num(revisados)+'.'),
        tabla('categorias','Resultados en la selección',['Categoría','Propuestas automáticas vigentes','Referencias ópticas'],categorias.map(c=>[c,auto[c],opt[c]])),
        texto('Se aplicaron '+num(bajas)+' descartes de la revisión. Los recuentos corresponden a observaciones por fotograma. Un elemento puede aparecer en varias imágenes.')),
        sec('capitulos','Capítulos e intervalos',tabla('capitulos','Tiempo local de cada vídeo',['Vídeo','Intervalos (s)','Cuadros revisados','Propuestas vigentes','Referencias ópticas'],caps))];
    sections.push(sec('gps','Posición de la cámara',texto(num(gps)+' posiciones GPS en los intervalos seleccionados.'),
        pks.length?tabla('pk','Pasos acreditados por hitos DERA',['Vídeo','Tiempo (s)','Carretera y PK','Fuente'],pks):
            texto('Sin pasos por hitos kilométricos acreditados en esta selección.')));
    if(tipo!=='resumen'){
        sections.push(sec('revision-optica','Referencias ópticas',detalles.length?tabla('fotogramas-revisados','Localización en el vídeo',['Vídeo','Tiempo (s)','Cuadro','Categoría','Elemento','PK de la cámara'],detalles):texto('Sin referencias ópticas en los intervalos seleccionados.')));
        sections.push(sec('contraste','Contraste independiente',pruebas.length?tabla('referencia','Muestra con referencia visual independiente',['Vídeo','Cuadro','Referencias','Aciertos','Omisiones','Falsas','Fragmentos'],pruebas):
            texto('Esta selección carece de fotogramas en la muestra independiente.')));
    }
    if(tipo==='conservacion'){
        const criterios=['Examinar la extensión del deterioro y el aspecto de las reparaciones.','Comprobar el tipo, la orientación y la visibilidad de la señal.','Examinar continuidad y desgaste.','Comprobar el estado y la posición respecto de la calzada.'];
        sections.push(sec('conservacion','Comprobaciones de conservación',tabla('actuaciones','Categorías presentes',['Categoría','Referencias ópticas','Propuestas pendientes','Comprobación'],categorias.flatMap((c,i)=>opt[c]||auto[c]?[[c,opt[c],auto[c],criterios[i]]]:[])),texto('La posición corresponde a la cámara. El técnico puede contrastar el estado y la ubicación del elemento en campo.')));
    }
    if(tipo==='tecnico')sections.push(sec('fuentes','Fuentes de cámara',tabla('fuentes','Identidad original',['Vídeo','SHA-256'],fuentes)));
    const document={version:1,cover:{title:titulo,subtitle:seleccion.titulo,lines:['Granada · 1 de diciembre de 2026','Ámbito: '+seleccion.tipo]},sections};
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(document)));
    const report_id=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
    ultimoInforme.set(report_id,{document,name,tipo});
    if(ultimoInforme.size>3)ultimoInforme.delete(ultimoInforme.keys().next().value);
    return {ok:true,report_id,report:titulo+' · '+seleccion.titulo,structured:{video:name,variant:tipo,document}};
}
export function exportar(id,name,tipo){
    const informe=ultimoInforme.get(id);
    if(!informe || informe.name!==name || informe.tipo!==tipo)return Response.json({ok:false,error:'Vuelve a generar el informe de esta selección.'},{status:409});
    return new Response(pdf(informe.document),{headers:{'Content-Type':'application/pdf'}});
}
// PDF 1.4 con fuentes estándar WinAnsi. La tabla se pagina con cabecera repetida.
function pdf(doc){
    const objects=[],pages=[];
    const put=s=>{objects.push(s);return objects.length;};
    const catalog=put(''),tree=put(''),reg=put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),bold=put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const ansi=s=>Array.from(String(s).replace(/[–—]/g,'-').replace(/\u202f/g,' ').replace(/\u2192/g,'>'),c=>c.charCodeAt(0)>255?'?':c).join('').replace(/([\\()])/g,'\\$1');
    const width=515,margin=40;
    let ops='',y=0;
    const measure=document.createElement('canvas').getContext('2d');
    function wrap(value,limit,size,strong=false){
        measure.font=(strong?'bold ':'')+size+'px Arial';
        const lines=[];let line='';
        for(const word of String(value).split(/\s+/)){
            const proposed=line?line+' '+word:word;
            if(measure.measureText(proposed).width<=limit){line=proposed;continue;}
            if(line){lines.push(line);line='';}
            for(const c of word){if(line && measure.measureText(line+c).width>limit){lines.push(line);line='';}line+=c;}
        }
        lines.push(line);return lines;
    }
    function write(x,yy,s,size=10,strong=false){ops+='BT /F'+(strong?'2':'1')+' '+size+' Tf '+x.toFixed(2)+' '+yy.toFixed(2)+' Td ('+ansi(s)+') Tj ET\n';}
    function flush(){
        if(!ops)return;
        write(margin,24,'Granada  |  '+(pages.length+1),8);
        const content=put('<< /Length '+ops.length+' >>\nstream\n'+ops+'endstream');
        pages.push(put('<< /Type /Page /Parent '+tree+' 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 '+reg+' 0 R /F2 '+bold+' 0 R >> >> /Contents '+content+' 0 R >>'));
        ops='';
    }
    function page(){flush();y=798;}
    function para(s,size=10,strong=false){
        for(const line of wrap(s,width,size,strong)){if(y<size+38)page();write(margin,y,line,size,strong);y-=size+4;}
        y-=4;
    }
    function table(block){
        para(block.caption,11,true);
        const numericHash=block.headers.at(-1)==='SHA-256';
        const widths=block.headers.map((_,i)=>numericHash?(i===0?100:width-100):width/block.headers.length);
        function row(cells,header=false){
            const all=cells.map((cell,i)=>wrap(cell??'',widths[i]-8,8,header));
            const height=Math.max(...all.map(l=>l.length))*10+5;
            if(y-height<40){page();if(!header)row(block.headers,true);}
            let x=margin;
            for(let c=0;c<all.length;c++){all[c].forEach((line,i)=>write(x+3,y-i*10,line,8,header));x+=widths[c];}
            y-=height;ops+='0.85 G '+margin+' '+(y+9)+' m '+(margin+width)+' '+(y+9)+' l S 0 G\n';
        }
        row(block.headers,true);block.rows.forEach(r=>row(r.cells));y-=5;
    }
    page();para(doc.cover.title,19,true);para(doc.cover.subtitle,13,true);doc.cover.lines.forEach(s=>para(s));
    for(const section of doc.sections){if(y<115)page();para(section.title,14,true);
        for(const block of section.blocks)if(block.type==='table')table(block);else para(block.text);}
    flush();
    objects[catalog-1]='<< /Type /Catalog /Pages '+tree+' 0 R >>';
    objects[tree-1]='<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map(n=>n+' 0 R').join(' ')+'] >>';
    let body='%PDF-1.4\n';const offsets=[0];
    objects.forEach((s,i)=>{offsets.push(body.length);body+=(i+1)+' 0 obj\n'+s+'\nendobj\n';});
    const start=body.length;body+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
    return Uint8Array.from(body,c=>c.charCodeAt(0));
}

