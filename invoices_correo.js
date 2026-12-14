/* ══════════════════════════════════════════════════════════════════════════
   Enviar invoices por correo (Solo 24/7 · diseño claude/invoices-email-diseno.md,
   aprobado por Carlos el 1 dic 2026).
   · «✉ Email invoice» en el detalle de un invoice cerrado → vista previa con tres
     tipos: el del mes, el del mes + pendientes, recordatorio de pago.
   · Sale desde callcenter@ con la función nomina-correo (SMTP 465 + copia en Sent).
   · White Wilson (plantilla Sigma): mismo texto a nombre de Sigma; se copia y se
     manda desde su correo de Microsoft; «Marcar como enviado» lo anota.
   · Historial por invoice (ov.envios), contactos por cuenta (clave __contactos__),
     marcas «Enviado» y «Vencido · N días» en la tabla y aviso de vencidos.
   Los mensajes al cliente van en inglés; la interfaz, en español como el resto.
   ══════════════════════════════════════════════════════════════════════════ */
const IC_CONTACTOS = '__contactos__';
const IC_LOGO = './vendor/logo-firma.png';
const IC_MES_EN = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const IC_FIRMA = {
  '247':   { empresa:'24/7 Medical Aid', firma:['Carlos Tobon','24/7 Medical Aid – Call Center','(689) 339-4029'], logo:true },
  'sigma': { empresa:'Sigma Staffing Solutions', firma:['Carlos Tobon','Sigma Staffing Solutions'] },
};
const IC_TIPOS = {
  mes:          'Invoice del mes',
  pendientes:   'Mes + pendientes',
  recordatorio: 'Recordatorio de pago',
};
let _ic = null;   // estado de la ventana abierta

/* ── Fechas y montos ─────────────────────────────────────────────────────── */
function icHoy(){ const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function icDiasEntre(a,b){ const x=Date.UTC(+a.slice(0,4),+a.slice(5,7)-1,+a.slice(8,10)), y=Date.UTC(+b.slice(0,4),+b.slice(5,7)-1,+b.slice(8,10)); return Math.round((y-x)/86400000); }
function icFechaEn(s){ if(!s) return '—'; const p=String(s).split('-'); return `${IC_MES_EN[+p[1]-1].slice(0,3)} ${+p[2]}, ${p[0]}`; }
function icMesEn(mk){ const [a,m]=normMkid(mk).split('-'); return `${IC_MES_EN[+m-1]} ${a}`; }
function icFechaCorta(iso){ const d=new Date(iso); const M=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic']; return `${d.getDate()} ${M[d.getMonth()]}`; }
function icMoney(n){ return '$'+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }

/* ── Los invoices de un cliente: pendientes y vencidos ───────────────────── */
// Vencimiento cuando el invoice no lo tiene guardado: el 16 del mes siguiente
// (la Nómina lo emite a comienzos del mes siguiente y da 15 días). El PDF adjunto usa esa misma fecha.
function icDueDefecto(mk){ const [a,m] = normMkid(mk).split('-').map(Number); const y = m === 12 ? a+1 : a, mm = m === 12 ? 1 : m+1; return `${y}-${String(mm).padStart(2,'0')}-16`; }
let _icCache = null;
// Recorre los invoices guardados (cerrados). Un invoice «dado por perdido» no cuenta.
// Monto como en la tabla de Invoices (buildInvData: el congelado al cerrar o el calculado).
function icInvoicesCerrados(){
  if(_icCache && Date.now() - _icCache.t < 3000) return _icCache.v;
  const store = loadInvOv() || {}, out = [];
  Object.keys(store).forEach(key => {
    const ov = store[key];
    if(!ov || ov.cerrado !== true || ov.noPago === true || key.indexOf('|') < 0) return;
    const mk = key.split('|')[0], invKey = key.split('|').slice(1).join('|');
    let data = null; try{ data = buildInvData(mk, invKey, ov._tipo || 'dr', null); }catch(e){}
    const monto = data ? Number(data.monto) || 0 : Number(ov.monto) || 0; if(monto <= 0) return;
    let est; try{ est = estadoPagoCliente(ov, monto); }catch(e){ return; }
    const due = ov.duedate || icDueDefecto(mk);
    const dias = due ? icDiasEntre(due, icHoy()) : 0;
    out.push({ key, mk, invKey, tipo: ov._tipo || 'dr', num: ov.invnum || '', monto, saldo: est.saldo, completo: est.completo,
               parcial: est.parcial, due, dueGuardado: !!ov.duedate, vencido: !est.completo && !!due && dias > 0, diasVencido: Math.max(0, dias),
               plantilla: ov.plantilla || (typeof plantillaPorDefecto === 'function' ? plantillaPorDefecto(invKey) : '247'),
               envios: Array.isArray(ov.envios) ? ov.envios : [] });
  });
  out.sort((a,b) => a.mk < b.mk ? -1 : a.mk > b.mk ? 1 : 0);
  _icCache = { t: Date.now(), v: out };
  return out;
}
function icPendientesDe(invKey){ return icInvoicesCerrados().filter(i => i.invKey === invKey && !i.completo); }
function icVencidosDe(invKey){ return icPendientesDe(invKey).filter(i => i.vencido); }
function icTodosVencidos(){ return icInvoicesCerrados().filter(i => i.vencido); }
function icUltimoEnvio(ov){ const e = Array.isArray(ov && ov.envios) ? ov.envios : []; return e.length ? e[e.length-1] : null; }

/* ── Contactos guardados por cuenta ──────────────────────────────────────── */
function icContactos(invKey){
  const store = loadInvOv() || {}, c = store[IC_CONTACTOS] || {};
  return Array.isArray(c[invKey]) ? c[invKey] : [];
}
function icGuardarContactos(invKey, lista){
  const store = loadInvOv() || {}, c = { ...(store[IC_CONTACTOS] || {}) };
  c[invKey] = lista;
  store[IC_CONTACTOS] = c; _cacheInvOv(store);
  _guardarInvOvSheets(IC_CONTACTOS, c);
}
const IC_EMAIL_OK = /^[^@\s<>,;"]+@[^@\s<>,;"]+\.[A-Za-z]{2,}$/;

/* ── Textos del correo (inglés) ──────────────────────────────────────────── */
// Tabla de invoices. o.modo: 'estado' (columna Status; o.nuevo = key del invoice del mes) o 'dias' (Days past due).
// o.total: texto de la fila de total al final (suma de los saldos). o.vence: en 'estado', el que no está vencido dice «Due <fecha>».
function icEstadoEn(i, nuevo, vence){
  if(i.key === nuevo) return 'New invoice';
  if(i.vencido) return `Past due · ${i.diasVencido} day${i.diasVencido === 1 ? '' : 's'}`;
  if(vence) return `Due ${icFechaEn(i.due)}`;   // recordatorio: el que aún no vence muestra su fecha
  if(i.parcial) return 'Partially paid';
  return 'Open';
}
function icTablaHTML(items, o){
  o = o || {};
  const th = 'style="text-align:left;padding:6px 10px;border-bottom:1px solid #D9D9D9;font-size:12px;color:#555"';
  const thr = 'style="text-align:right;padding:6px 10px;border-bottom:1px solid #D9D9D9;font-size:12px;color:#555"';
  const td = 'style="padding:6px 10px;border-bottom:1px solid #EEE;font-size:13px"';
  const tdr = 'style="padding:6px 10px;border-bottom:1px solid #EEE;font-size:13px;text-align:right"';
  const tdv = 'style="padding:6px 10px;border-bottom:1px solid #EEE;font-size:13px;color:#B91C1C;font-weight:bold"';
  const tt = 'style="padding:8px 10px;border-top:2px solid #1A1A1A;font-size:13px;font-weight:bold"';
  const ttr = 'style="padding:8px 10px;border-top:2px solid #1A1A1A;font-size:13px;font-weight:bold;text-align:right"';
  const extra = o.modo === 'estado' ? 'Status' : o.modo === 'dias' ? 'Days past due' : '';
  const celda = i => o.modo === 'estado' ? `<td ${i.vencido && i.key !== o.nuevo ? tdv : td}>${icEstadoEn(i, o.nuevo, o.vence)}</td>` : o.modo === 'dias' ? `<td ${td}>${i.diasVencido}</td>` : '';
  const total = items.reduce((s,i) => s + i.saldo, 0), cols = extra ? 4 : 3;
  return `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:8px 0 6px;min-width:460px">
<tr><th ${th}>Invoice</th><th ${th}>Period</th><th ${th}>Due date</th>${extra?`<th ${th}>${extra}</th>`:''}<th ${thr}>Balance</th></tr>
${items.map(i => `<tr><td ${td}>${escH(i.num||'—')}</td><td ${td}>${icMesEn(i.mk)}</td><td ${td}>${icFechaEn(i.due)}</td>${celda(i)}<td ${tdr}>${icMoney(i.saldo)}</td></tr>`).join('')}
${o.total ? `<tr><td ${tt}>${escH(o.total)}</td>${Array.from({length: cols - 1}, () => `<td ${tt}></td>`).join('')}<td ${ttr}>${icMoney(total)}</td></tr>` : ''}
</table>`;
}
function icArmarTexto(tipo, p){
  // p: { principal (fila del invoice), items (los que van), saludo, empresa, firma[] }
  const g = `<p>Hello${p.saludo ? ' ' + escH(p.saludo) : ''},</p>`;
  // La firma de 24/7 lleva el logo del call center (va dentro del correo, no como enlace).
  const fin = p.logo
    ? `<p>Thank you,<br>${escH(p.firma[0])}</p><p><img src="${IC_LOGO}" alt="24/7 Medical Aid – Call Center" width="280" height="40" style="display:block;border:0;width:280px;height:40px"></p><p style="color:#555;font-size:13px">${p.firma.slice(1).map(escH).join('<br>')}<br>www.247medical-aid.com</p>`
    : `<p>Thank you,<br>${p.firma.map(escH).join('<br>')}</p>`;
  const total = p.items.reduce((s,i) => s + i.saldo, 0);
  const nums = p.items.map(i => i.num).filter(Boolean);
  const pr = p.principal;
  if(tipo === 'mes'){
    return { asunto: `Invoice ${pr.num} – ${icMesEn(pr.mk)} – ${p.empresa}`,
      html: g + `<p>Please find attached invoice <b>${escH(pr.num)}</b> for ${icMesEn(pr.mk)} services.</p>
<p>Amount due: <b>${icMoney(pr.saldo)}</b><br>Due date: <b>${icFechaEn(pr.due)}</b></p>
<p>If you have any questions about this invoice, just reply to this email.</p>` + fin };
  }
  if(tipo === 'pendientes'){
    const otros = p.items.filter(i => i.key !== pr.key);
    const todos = p.items.slice().sort((a,b) => a.mk < b.mk ? -1 : a.mk > b.mk ? 1 : 0);
    const uno = otros.length === 1, nOtros = otros.map(i => i.num).filter(Boolean);
    const lista = nOtros.length <= 1 ? nOtros.join('') : nOtros.slice(0,-1).join(', ') + ' and ' + nOtros[nOtros.length-1];
    return { asunto: `Invoice ${pr.num} – ${icMesEn(pr.mk)} and outstanding balance – ${p.empresa}`,
      html: g + `<p>Please find attached invoice <b>${escH(pr.num)}</b> for ${icMesEn(pr.mk)} services.</p>
<p>Our records also show ${uno ? 'an unpaid balance from a previous invoice' : 'unpaid balances from previous invoices'}. <b>The total amount due on your account is ${icMoney(total)}:</b></p>
${icTablaHTML(todos, { modo: 'estado', nuevo: pr.key, total: 'Total due' })}
<p>Copies of ${p.items.length === 2 ? 'both invoices' : 'all these invoices'} are attached. If the payment for ${escH(lista)} is already on its way, please let us know so we can update our records.</p>` + fin };
  }
  // recordatorio (diseño aprobado por Carlos el 14 dic 2026, 16:13): una sola opción; el texto
  // depende de si hay algo vencido. Ninguno vencido → «está por vencer»; alguno vencido → «venció».
  const uno = p.items.length === 1, ad = `<p>${uno ? 'A copy of the invoice is' : 'Copies of the invoices are'} attached.</p>`;
  const venc = p.items.filter(i => i.vencido);
  if(!venc.length){
    return { asunto: `Payment reminder – ${uno ? 'Invoice ' + nums[0] + ' is due on ' + icFechaEn(p.items[0].due) : 'Invoices ' + nums.join(', ') + ' are due soon'} – ${p.empresa}`,
      html: g + (uno
        ? `<p>This is a friendly reminder that the invoice below is due on <b>${icFechaEn(p.items[0].due)}</b>:</p>`
        : `<p>This is a friendly reminder that the invoices below are due soon:</p>`)
      + icTablaHTML(p.items, { total: 'Total due' })
      + `<p>If you've already sent the payment, thank you, and please disregard this message.</p>` + ad + fin };
  }
  const maxDias = Math.max(0, ...venc.map(i => i.diasVencido));
  const firme = maxDias > 30, mixto = venc.length < p.items.length, vuno = venc.length === 1;
  const nv = mixto ? nums : venc.map(i => i.num).filter(Boolean);
  return { asunto: `${firme ? 'Past due notice' : 'Payment reminder'} – ${nv.length === 1 ? 'Invoice ' + nv[0] : 'Invoices ' + nv.join(', ')} – ${p.empresa}`,
    html: g + (mixto
      ? (firme
        ? `<p>We have not yet received payment for ${vuno ? 'an invoice' : 'invoices'} on your account that ${vuno ? 'is' : 'are'} now more than 30 days past due. This is your open balance:</p>`
        : `<p>This is a friendly reminder that your account has ${vuno ? 'a past due invoice' : 'past due invoices'}. This is your open balance:</p>`)
      : (firme
        ? `<p>We have not yet received payment for the ${uno ? 'invoice below, which is' : 'invoices below, which are'} now more than 30 days past due:</p>`
        : `<p>This is a friendly reminder that the following ${uno ? 'invoice is' : 'invoices are'} past due:</p>`))
    + (mixto ? icTablaHTML(p.items, { modo: 'estado', vence: true, total: 'Total due' }) : icTablaHTML(p.items, { modo: 'dias', total: 'Total past due' }))
    + (firme
      ? `<p>Please arrange payment at your earliest convenience, or contact us if there is anything we should know about this balance.</p>`
      : `<p>If payment has already been sent, please disregard this message and let us know so we can update our records.</p>`)
    + ad + fin };
}

/* ── El PDF de un invoice, sin «Imprimir» ────────────────────────────────── */
function icCargarScript(src){
  return new Promise((ok, mal) => {
    if(document.querySelector(`script[data-ic="${src}"]`)) return ok();
    const s = document.createElement('script'); s.src = src; s.dataset.ic = src;
    s.onload = () => ok(); s.onerror = () => mal(new Error('No se pudo cargar ' + src));
    document.head.appendChild(s);
  });
}
async function icLibs(){
  if(!window.html2canvas) await icCargarScript('./vendor/html2canvas.min.js');
  if(!(window.jspdf && window.jspdf.jsPDF)) await icCargarScript('./vendor/jspdf.umd.min.js');
}
async function icPdfDe(item){
  // Si el invoice no tiene vencimiento guardado, el PDF lleva el mismo que dice el correo.
  let html; const orig = getOv;
  try{
    if(!item.dueGuardado) getOv = function(m, n){ const o = orig(m, n); return (normMkid(m) === normMkid(item.mk) && n === item.invKey && o && !o.duedate) ? { ...o, duedate: item.due } : o; };
    html = generarPDFCuenta(item.mk, item.invKey, item.tipo, undefined, 'html');
  } finally { getOv = orig; }
  if(typeof html !== 'string') throw new Error('No se pudo armar el invoice ' + (item.num||''));
  await icLibs();
  const fr = document.createElement('iframe');
  fr.setAttribute('aria-hidden', 'true');
  fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:816px;height:1100px;border:0;visibility:hidden';
  document.body.appendChild(fr);
  try{
    await new Promise(ok => { fr.onload = ok; fr.srcdoc = html; });
    const doc = fr.contentDocument;
    try{ await doc.fonts.ready; }catch(e){}
    await new Promise(r => setTimeout(r, 250));
    const pg = doc.querySelector('.page') || doc.body;
    const canvas = await window.html2canvas(pg, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: 816 });
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
    const anchoPt = 612, altoPt = 792, pxPorPagina = Math.round(canvas.width * altoPt / anchoPt);
    for(let y = 0, n = 0; y < canvas.height - 4; y += pxPorPagina, n++){
      const h = Math.min(pxPorPagina, canvas.height - y);
      const c = document.createElement('canvas'); c.width = canvas.width; c.height = h;
      const cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0,0,c.width,h); cx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
      if(n) pdf.addPage();
      pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, anchoPt, h * anchoPt / canvas.width);
    }
    const blob = pdf.output('blob');
    const b64 = pdf.output('datauristring').split(',')[1];
    return { blob, b64, url: URL.createObjectURL(blob) };
  } finally { fr.remove(); }
}
function icNombrePdf(item){
  const cli = iv2DisplayName(item.invKey, item.tipo);
  return `${item.num || 'Invoice'} - ${cli} - ${icMesEn(item.mk)}.pdf`.replace(/[\\\/:*?"<>|]+/g, ' ');
}

/* ── La ventana ──────────────────────────────────────────────────────────── */
function icAbrir(mk, invKey, tipoInicial){
  const fila = icInvoicesCerrados().find(i => normMkid(i.mk) === normMkid(mk) && i.invKey === invKey);
  if(!fila){ iv2Toast('Cierra el invoice antes de enviarlo.'); return; }
  let data = null; try{ data = buildInvData(mk, invKey, fila.tipo, null); }catch(e){}
  const pendientes = icPendientesDe(invKey), vencidos = icVencidosDe(invKey);
  const sigma = (data && data.plantilla === 'sigma') || fila.plantilla === 'sigma';
  const contactos = icContactos(invKey).slice();
  const cliMail = (data && data.cliMail || '').split(/[,;\s]+/).filter(e => IC_EMAIL_OK.test(e));
  cliMail.forEach(e => { if(!contactos.some(c => c.email.toLowerCase() === e.toLowerCase())) contactos.unshift({ email: e, nombre: 'Correo de la cuenta' }); });
  const tipo = tipoInicial && (tipoInicial !== 'recordatorio' || pendientes.length) ? tipoInicial : 'mes';
  _ic = { fila, invKey, mk: normMkid(mk), cliente: iv2DisplayName(invKey, fila.tipo), sigma, pendientes, vencidos, contactos,
          tipo, to: cliMail.slice(0,1), cc: [], bcc: [], saludo: (data && data.contact) || '', editado: false, pdfs: {}, enviando: false };
  icPintar(); icRearmarTexto(); icPrepararPdfs();
}
function icNotaRecordatorio(s){
  const v = s.vencidos.length, pv = s.pendientes.length - v;
  if(!s.pendientes.length) return 'nada pendiente';
  const a = v ? `${v} vencido${v>1?'s':''}` : '', b = pv ? `${pv} por vencer` : '';
  return [a, b].filter(Boolean).join(' · ');
}
function icItemsDelTipo(){
  const s = _ic; if(!s) return [];
  if(s.tipo === 'mes') return [s.fila];
  if(s.tipo === 'pendientes'){ const o = s.pendientes.filter(i => i.key !== s.fila.key); return [s.fila, ...o]; }
  return s.pendientes;   // recordatorio: todo lo que tiene saldo, vencido o por vencer
}
function icRearmarTexto(){
  const s = _ic, items = icItemsDelTipo();
  const f = IC_FIRMA[s.sigma ? 'sigma' : '247'];
  const t = icArmarTexto(s.tipo, { principal: s.fila, items, saludo: s.saludo, empresa: f.empresa, firma: f.firma, logo: !!f.logo });
  document.getElementById('ic-asunto').value = t.asunto;
  document.getElementById('ic-cuerpo').innerHTML = t.html;
  s.editado = false; icPintarAdjuntos();
}
function icPintar(){
  let ov = document.getElementById('ic-ov');
  if(!ov){ ov = document.createElement('div'); ov.id = 'ic-ov'; ov.className = 'ic-ov'; document.body.appendChild(ov); }
  const s = _ic;
  const nOtros = s.pendientes.filter(i => i.key !== s.fila.key).length;
  const tipos = [
    ['mes', IC_TIPOS.mes, '', true],
    ['pendientes', IC_TIPOS.pendientes, nOtros ? `+${nOtros} pendiente${nOtros>1?'s':''}` : 'no hay otros pendientes', nOtros > 0],
    ['recordatorio', IC_TIPOS.recordatorio, icNotaRecordatorio(s), s.pendientes.length > 0],
  ];
  ov.innerHTML = `<div class="ic-panel" role="dialog" aria-modal="true" aria-labelledby="ic-tit">
    <div class="ic-cab"><div><div class="ic-tit" id="ic-tit">✉ Email invoice · ${escH(s.cliente)}</div>
      <div class="ic-sub">${escH(s.fila.num)} · ${escH(iv2MesLargo(s.mk))}${s.sigma ? ' · <b>Sigma Staffing Solutions</b>: se copia y se envía desde tu correo de Microsoft' : ' · sale desde callcenter@247medical-aid.com'}</div></div>
      <button class="ic-x" onclick="icCerrar()" aria-label="Cerrar">✕</button></div>
    <div class="ic-cuerpo">
      <div class="ic-tipos" role="radiogroup" aria-label="Qué enviar">${tipos.map(([k,l,n,ok]) =>
        `<button role="radio" aria-checked="${s.tipo===k}" class="ic-tipo${s.tipo===k?' on':''}" ${ok?'':'disabled'} onclick="icTipo('${k}')"><b>${l}</b><span>${escH(n)}</span></button>`).join('')}</div>
      <div class="ic-dest">
        ${['to','cc','bcc'].map(k => `<div class="ic-fila"><label>${k==='to'?'Para':k.toUpperCase()}</label><div class="ic-chips" id="ic-${k}" onclick="this.querySelector('input').focus()">${icChips(k)}<input type="email" placeholder="${k==='to'?'correo@cliente.com':'añadir…'}" onkeydown="icTecla(event,'${k}')" onblur="icAgregar('${k}',this)"></div>${s.sigma?`<button class="ic-mini" onclick="icCopiar('${k}')">Copiar</button>`:''}</div>`).join('')}
        <div class="ic-contactos"><div class="ic-ct-tit">Contactos de ${escH(s.cliente)}</div>${icContactosHTML()}</div>
      </div>
      <div class="ic-fila"><label for="ic-asunto">Asunto</label><input id="ic-asunto" class="ic-in" type="text" oninput="_ic.editado=true">${s.sigma?`<button class="ic-mini" onclick="icCopiar('asunto')">Copiar</button>`:''}</div>
      <div class="ic-msj"><div class="ic-msj-cab"><span>Mensaje · vista previa (puedes editarlo)</span>${s.sigma?`<button class="ic-mini" onclick="icCopiar('cuerpo')">Copiar mensaje</button>`:''}</div>
        <div id="ic-cuerpo" class="ic-cuerpo-ed" contenteditable="true" oninput="_ic.editado=true"></div></div>
      <div class="ic-adj"><div class="ic-ct-tit">Adjuntos</div><div id="ic-adjuntos"></div></div>
    </div>
    <div class="ic-pie"><span class="ic-estado" id="ic-estado"></span>
      <button class="ic-btn" onclick="icCerrar()">Cancelar</button>
      ${s.sigma
        ? `<button class="ic-btn" onclick="icDescargar()">⬇ Descargar PDFs</button><button class="ic-btn prim" onclick="icMarcarEnviado()">✓ Marcar como enviado</button>`
        : `<button class="ic-btn prim" id="ic-enviar" onclick="icEnviar()">Enviar</button>`}
    </div></div>`;
  ov.classList.add('open');
  document.addEventListener('keydown', icEsc);
}
function icEsc(e){ if(e.key === 'Escape') icCerrar(); }
function icCerrar(){
  const ov = document.getElementById('ic-ov'); if(ov){ ov.classList.remove('open'); ov.innerHTML = ''; }
  document.removeEventListener('keydown', icEsc);
  if(_ic) Object.values(_ic.pdfs).forEach(p => { try{ p && p.url && URL.revokeObjectURL(p.url); }catch(e){} });
  _ic = null;
}
function icTipo(k){
  if(!_ic || _ic.tipo === k) return;
  if(_ic.editado && !confirm('Cambiar el tipo reemplaza el asunto y el mensaje que editaste. ¿Seguir?')) return;
  _ic.tipo = k; icPintar(); icRearmarTexto(); icPrepararPdfs();
}

/* destinatarios */
function icChips(k){
  return _ic[k].map((e,i) => {
    const guardado = _ic.contactos.some(c => c.email.toLowerCase() === e.toLowerCase());
    return `<span class="ic-chip">${escH(e)}${guardado ? '' : `<button title="Guardar en los contactos de la cuenta" onclick="event.stopPropagation();icGuardarContacto('${escH(e)}')">☆</button>`}<button aria-label="Quitar ${escH(e)}" onclick="event.stopPropagation();icQuitar('${k}',${i})">×</button></span>`;
  }).join('');
}
function icRepintarDest(){
  ['to','cc','bcc'].forEach(k => { const box = document.getElementById('ic-'+k); if(!box) return; const inp = box.querySelector('input'); box.querySelectorAll('.ic-chip').forEach(x => x.remove()); inp.insertAdjacentHTML('beforebegin', icChips(k)); });
  const ct = document.querySelector('.ic-contactos'); if(ct) ct.innerHTML = `<div class="ic-ct-tit">Contactos de ${escH(_ic.cliente)}</div>${icContactosHTML()}`;
}
function icTecla(ev, k){ if(ev.key === 'Enter' || ev.key === ',' || ev.key === ';' || ev.key === ' '){ ev.preventDefault(); icAgregar(k, ev.target); } else if(ev.key === 'Backspace' && !ev.target.value && _ic[k].length){ _ic[k].pop(); icRepintarDest(); } }
function icAgregar(k, inp){
  const vals = String(inp.value || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean); if(!vals.length) return;
  const malos = [];
  vals.forEach(v => { if(!IC_EMAIL_OK.test(v)){ malos.push(v); return; } if(![..._ic.to, ..._ic.cc, ..._ic.bcc].some(e => e.toLowerCase() === v.toLowerCase())) _ic[k].push(v); });
  inp.value = malos.join(' ');
  icEstado(malos.length ? `Correo no válido: ${malos.join(', ')}` : '', !!malos.length);
  icRepintarDest(); const n = document.querySelector('#ic-'+k+' input'); if(n && document.activeElement !== n && malos.length) n.focus();
}
function icQuitar(k, i){ _ic[k].splice(i,1); icRepintarDest(); }
function icContactosHTML(){
  if(!_ic.contactos.length) return '<div class="ic-dim">Sin contactos guardados. Escribe un correo y pulsa ☆ para guardarlo.</div>';
  return _ic.contactos.map((c,i) => {
    const en = k => _ic[k].some(e => e.toLowerCase() === c.email.toLowerCase());
    return `<div class="ic-ct"><span class="ic-ct-n"><b>${escH(c.email)}</b>${c.nombre?` <span class="ic-dim">· ${escH(c.nombre)}</span>`:''}</span>
      ${['to','cc','bcc'].map(k => `<button class="ic-ct-b${en(k)?' on':''}" aria-pressed="${en(k)}" onclick="icAlternar(${i},'${k}')">${k==='to'?'Para':k.toUpperCase()}</button>`).join('')}
      <button class="ic-ct-q" title="Quitar de los contactos" onclick="icBorrarContacto(${i})">🗑</button></div>`;
  }).join('');
}
function icAlternar(i, k){
  const e = _ic.contactos[i].email, l = e.toLowerCase();
  const ya = _ic[k].some(x => x.toLowerCase() === l);
  ['to','cc','bcc'].forEach(kk => { _ic[kk] = _ic[kk].filter(x => x.toLowerCase() !== l); });
  if(!ya) _ic[k].push(e);
  icRepintarDest();
}
function icGuardarContacto(email){
  const nombre = prompt(`¿Quién es ${email}? (ej.: Billing, Dr. Pérez, Office manager)`, '');
  if(nombre === null) return;
  const lista = icContactos(_ic.invKey).filter(c => c.email.toLowerCase() !== email.toLowerCase());
  lista.push({ email, nombre: nombre.trim() });
  icGuardarContactos(_ic.invKey, lista);
  _ic.contactos = _ic.contactos.filter(c => c.email.toLowerCase() !== email.toLowerCase()).concat([{ email, nombre: nombre.trim() }]);
  icRepintarDest(); icEstado('Contacto guardado.');
}
function icBorrarContacto(i){
  const c = _ic.contactos[i]; if(!c || !confirm(`¿Quitar ${c.email} de los contactos de ${_ic.cliente}?`)) return;
  icGuardarContactos(_ic.invKey, icContactos(_ic.invKey).filter(x => x.email.toLowerCase() !== c.email.toLowerCase()));
  _ic.contactos.splice(i,1); icRepintarDest();
}

/* adjuntos */
function icPintarAdjuntos(){
  const box = document.getElementById('ic-adjuntos'); if(!box || !_ic) return;
  box.innerHTML = icItemsDelTipo().map(it => {
    const p = _ic.pdfs[it.key];
    return `<div class="ic-a"><span>📄 ${escH(icNombrePdf(it))}</span><span class="ic-dim">${icMoney(it.saldo)}${it.saldo < it.monto - 0.005 ? ` de ${icMoney(it.monto)}` : ''}</span>
      ${p && p.url ? `<a href="${p.url}" target="_blank" rel="noopener">Ver</a>` : p && p.error ? `<span class="ic-mal">${escH(p.error)}</span>` : '<span class="ic-dim">preparando…</span>'}</div>`;
  }).join('');
}
async function icPrepararPdfs(){
  const s = _ic; if(!s) return;
  for(const it of icItemsDelTipo()){
    if(_ic !== s) return;
    if(s.pdfs[it.key] && (s.pdfs[it.key].url || s.pdfs[it.key].cargando)) continue;
    s.pdfs[it.key] = { cargando: true }; icPintarAdjuntos();
    try{ s.pdfs[it.key] = await icPdfDe(it); }
    catch(e){ s.pdfs[it.key] = { error: 'No se pudo crear el PDF' }; console.error(e); }
    if(_ic === s) icPintarAdjuntos();
  }
}
async function icPdfsListos(){
  await icPrepararPdfs();
  const items = icItemsDelTipo();
  const malos = items.filter(i => !(_ic.pdfs[i.key] && _ic.pdfs[i.key].b64));
  if(malos.length) throw new Error('Falta el PDF de ' + malos.map(m => m.num).join(', '));
  return items;
}
function icEstado(t, mal){ const e = document.getElementById('ic-estado'); if(e){ e.textContent = t || ''; e.classList.toggle('mal', !!mal); } }

/* texto plano a partir del mensaje (para clientes de correo sin HTML) */
function icTextoPlano(el){
  const c = el.cloneNode(true);
  c.querySelectorAll('tr').forEach(tr => { tr.replaceWith(document.createTextNode([...tr.children].map(x => x.textContent.trim()).join('   ') + '\n')); });
  c.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  c.querySelectorAll('p,div,table').forEach(p => p.append('\n\n'));
  return c.textContent.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ── Enviar (24/7) ───────────────────────────────────────────────────────── */
async function icEnviar(){
  const s = _ic; if(!s || s.enviando) return;
  ['to','cc','bcc'].forEach(k => { const i = document.querySelector('#ic-'+k+' input'); if(i && i.value.trim()) icAgregar(k, i); });
  if(!s.to.length){ icEstado('Falta al menos un destinatario en «Para».', true); return; }
  const asunto = document.getElementById('ic-asunto').value.trim();
  if(!asunto){ icEstado('Falta el asunto.', true); return; }
  const btn = document.getElementById('ic-enviar');
  s.enviando = true; btn.disabled = true; btn.textContent = 'Enviando…'; icEstado('Preparando los PDF…');
  try{
    const items = await icPdfsListos();
    if(!confirm(`¿Enviar a ${[...s.to, ...s.cc, ...s.bcc].join(', ')}?\n\n${asunto}\n${items.length} adjunto${items.length>1?'s':''}`)){ throw new Error('cancelado'); }
    icEstado('Enviando…');
    const ses = await window.sb.auth.getSession();
    const tok = ses && ses.data && ses.data.session && ses.data.session.access_token;
    if(!tok) throw new Error('La sesión venció. Recarga la página y vuelve a entrar.');
    const el = document.getElementById('ic-cuerpo');
    let cuerpo = el.innerHTML, inline = [];
    if(cuerpo.includes(IC_LOGO)){   // el logo viaja dentro del correo (Content-ID), así se ve aunque bloqueen imágenes externas
      const b = await (await fetch(IC_LOGO, { cache: 'force-cache' })).blob();
      const b64 = await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = mal; r.readAsDataURL(b); });
      cuerpo = cuerpo.split(IC_LOGO).join('cid:logo247'); inline = [{ cid: 'logo247', tipo: 'image/png', b64 }];
    }
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1A1A1A">${cuerpo}</div>`;
    const r = await fetch(window.SB_URL + '/functions/v1/nomina-correo', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok, 'apikey': window.SB_KEY },
      body: JSON.stringify({ accion: 'enviar', to: s.to, cc: s.cc, bcc: s.bcc, asunto, html, texto: icTextoPlano(el),
        adjuntos: items.map(it => ({ nombre: icNombrePdf(it), b64: s.pdfs[it.key].b64 })), inline }) });
    let j = {}; try{ j = await r.json(); }catch(e){}
    if(!r.ok || !j.ok) throw new Error(j.error || ('Error ' + r.status));
    icAnotarEnvio(items, 'correo');
    icCerrar();
    iv2Toast(j.copiaEnSent ? '✓ Enviado. La copia quedó en Sent.' : '✓ Enviado. (No se pudo guardar la copia en Sent: ' + (j.avisoCopia || '') + ')');
  }catch(e){
    if(String(e.message) !== 'cancelado') icEstado('No se envió: ' + e.message, true); else icEstado('');
    if(_ic === s){ s.enviando = false; btn.disabled = false; btn.textContent = 'Enviar'; }
  }
}
function icAnotarEnvio(items, via){
  _icCache = null;
  const s = _ic, ahora = new Date().toISOString();
  const reg = { ts: ahora, tipo: s.tipo, via, para: s.to.slice(), cc: s.cc.slice(), bcc: s.bcc.slice(), principal: s.fila.key, incluye: items.map(i => i.key),
                asunto: (document.getElementById('ic-asunto')||{}).value || '' };
  const store = loadInvOv();
  items.forEach(it => {
    const ov = store[it.key] || {}; const envios = Array.isArray(ov.envios) ? ov.envios.slice() : [];
    envios.push(reg); store[it.key] = { ...ov, envios };
    _guardarInvOvSheets(it.key, store[it.key]);
  });
  _cacheInvOv(store);
  try{ iv2Render(); if(document.getElementById('iv2-drawer').classList.contains('open')) iv2RenderDetail(); }catch(e){}
}

/* ── White Wilson (Sigma): copiar, descargar, marcar como enviado ────────── */
async function icCopiar(que){
  const s = _ic; if(!s) return;
  try{
    if(que === 'cuerpo'){
      const el = document.getElementById('ic-cuerpo');
      if(window.ClipboardItem){
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([el.innerHTML], { type: 'text/html' }), 'text/plain': new Blob([icTextoPlano(el)], { type: 'text/plain' }) })]);
      } else await navigator.clipboard.writeText(icTextoPlano(el));
    } else if(que === 'asunto') await navigator.clipboard.writeText(document.getElementById('ic-asunto').value);
    else await navigator.clipboard.writeText(s[que].join('; '));
    icEstado('Copiado. Pégalo en tu correo de Microsoft.');
  }catch(e){ icEstado('No se pudo copiar: ' + e.message, true); }
}
async function icDescargar(){
  try{
    icEstado('Preparando los PDF…');
    const items = await icPdfsListos();
    items.forEach((it, i) => setTimeout(() => { const a = document.createElement('a'); a.href = _ic.pdfs[it.key].url; a.download = icNombrePdf(it); document.body.appendChild(a); a.click(); a.remove(); }, i * 400));
    icEstado(`${items.length} PDF descargado${items.length>1?'s':''}.`);
  }catch(e){ icEstado(e.message, true); }
}
function icMarcarEnviado(){
  const s = _ic; if(!s) return;
  if(!s.to.length){ icEstado('Pon en «Para» a quién se lo enviaste, para el historial.', true); return; }
  if(!confirm('¿Ya lo enviaste desde tu correo de Microsoft? Se anota en el historial del invoice.')) return;
  icAnotarEnvio(icItemsDelTipo(), 'manual'); icCerrar(); iv2Toast('✓ Anotado como enviado.');
}

/* ── En la página de Invoices: marcas, aviso de vencidos, historial ──────── */
function icDecorarTabla(){
  try{
    const tb = document.getElementById('iv2-rows'); if(!tb || typeof _iv2view === 'undefined') return;
    const cerr = icInvoicesCerrados(), porKey = {}; cerr.forEach(i => porKey[i.key] = i);
    tb.querySelectorAll('tr[data-i]').forEach(tr => {
      const r = _iv2view[+tr.dataset.i]; if(!r) return;
      const it = porKey[invOvKey(r.mk, r.invKey)]; if(!it) return;
      const small = tr.querySelector('.iv2-acct small'); if(!small) return;
      let h = '';
      if(it.vencido) h += ` <span class="ic-tag venc">Vencido · ${it.diasVencido} día${it.diasVencido===1?'':'s'}</span>`;
      const u = it.envios.length ? it.envios[it.envios.length-1] : null;
      if(u) h += ` <span class="ic-tag env" title="${escH((u.tipo==='recordatorio'?'Recordatorio':'Enviado')+' a '+u.para.join(', '))}">✉ ${u.tipo==='recordatorio'?'Recordatorio':'Enviado'} ${icFechaCorta(u.ts)}</span>`;
      if(h) small.insertAdjacentHTML('beforeend', h);
    });
    // aviso de vencidos (todos los meses)
    const v = cerr.filter(i => i.vencido);
    let av = document.getElementById('ic-aviso');
    const card = document.querySelector('#page-invoicesnew .iv2-tblcard');
    if(!v.length){ if(av) av.remove(); return; }
    if(!av && card){ av = document.createElement('div'); av.id = 'ic-aviso'; av.className = 'ic-aviso'; card.parentNode.insertBefore(av, card); }
    if(av){
      const total = v.reduce((s,i) => s + i.saldo, 0), clientes = new Set(v.map(i => i.invKey)).size;
      av.innerHTML = `<span>⏰ <b>${v.length} invoice${v.length>1?'s':''} vencido${v.length>1?'s':''}</b> · ${clientes} cliente${clientes>1?'s':''} · ${icMoney(total)} por cobrar</span><button class="ic-btn prim" onclick="icListaVencidos()">Enviar recordatorios</button>`;
    }
  }catch(e){ console.error(e); }
}
function icListaVencidos(){
  const v = icTodosVencidos(), grupos = {};
  v.forEach(i => (grupos[i.invKey] = grupos[i.invKey] || []).push(i));
  let ov = document.getElementById('ic-ov'); if(!ov){ ov = document.createElement('div'); ov.id = 'ic-ov'; ov.className = 'ic-ov'; document.body.appendChild(ov); }
  ov.innerHTML = `<div class="ic-panel ic-angosto" role="dialog" aria-modal="true" aria-labelledby="ic-tit">
    <div class="ic-cab"><div><div class="ic-tit" id="ic-tit">⏰ Invoices vencidos</div><div class="ic-sub">Elige un cliente para preparar su recordatorio. Nada sale sin tu vista previa.</div></div><button class="ic-x" onclick="icCerrar()" aria-label="Cerrar">✕</button></div>
    <div class="ic-cuerpo">${Object.keys(grupos).map(k => {
      const g = grupos[k], tot = g.reduce((s,i)=>s+i.saldo,0), max = Math.max(...g.map(i=>i.diasVencido));
      const ult = g.map(i => i.envios.filter(e => e.tipo === 'recordatorio').pop()).filter(Boolean).sort((a,b)=>a.ts<b.ts?1:-1)[0];
      const prin = g[g.length-1];
      return `<div class="ic-venc-fila"><div><b>${escH(iv2DisplayName(k, prin.tipo))}</b><div class="ic-dim">${g.map(i=>escH(i.num)).join(', ')} · hasta ${max} días de vencido${ult?` · último recordatorio ${icFechaCorta(ult.ts)}`:''}</div></div>
        <span class="ic-monto">${icMoney(tot)}</span><button class="ic-btn" onclick="icAbrir('${prin.mk}', ${escH(JSON.stringify(k))}, 'recordatorio')">Recordatorio</button></div>`;
    }).join('') || '<div class="ic-dim">No hay invoices vencidos.</div>'}</div></div>`;
  ov.classList.add('open'); document.addEventListener('keydown', icEsc);
}
function icDecorarDetalle(){
  try{
    const r = (typeof _iv2cur !== 'undefined') ? _iv2cur : null; if(!r) return;
    const dw = document.getElementById('iv2-drawer'); if(!dw) return;
    const acc = dw.querySelector('.iv2-actions');
    if(acc && r.cerrado && !acc.querySelector('.ic-abrir')){
      const b = document.createElement('button'); b.className = 'iv2-btn primary ic-abrir'; b.textContent = '✉ Email invoice';
      b.onclick = () => icAbrir(r.mk, r.invKey); acc.insertBefore(b, acc.firstChild.nextSibling);
    }
    const ov = getOv(r.mk, r.invKey), env = Array.isArray(ov.envios) ? ov.envios : [];
    const foot = dw.querySelector('.iv2-foot');
    if(foot && env.length && !dw.querySelector('.ic-hist')){
      foot.insertAdjacentHTML('afterbegin', `<div class="ic-hist"><div class="ic-ct-tit">Correos de este invoice</div>${env.slice().reverse().map(e =>
        `<div class="ic-h"><b>${icFechaCorta(e.ts)} ${new Date(e.ts).toLocaleTimeString('es',{hour:'numeric',minute:'2-digit'})}</b> · ${escH(IC_TIPOS[e.tipo]||e.tipo)}${e.via==='manual'?' (desde Microsoft)':''} · a ${escH([...(e.para||[]), ...(e.cc||[])].join(', '))}${(e.incluye||[]).length>1?` · ${e.incluye.length} invoices`:''}</div>`).join('')}</div>`);
    }
  }catch(e){ console.error(e); }
}
(function icEnganchar(){
  if(typeof iv2Render === 'function' && !iv2Render._ic){
    const o = iv2Render; iv2Render = function(){ const x = o.apply(this, arguments); icDecorarTabla(); return x; }; iv2Render._ic = true;
  }
  if(typeof iv2RenderDetail === 'function' && !iv2RenderDetail._ic){
    const o = iv2RenderDetail; iv2RenderDetail = function(){ const x = o.apply(this, arguments); icDecorarDetalle(); return x; }; iv2RenderDetail._ic = true;
  }
})();
