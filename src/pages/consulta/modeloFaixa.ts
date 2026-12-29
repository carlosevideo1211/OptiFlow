// Modelo de impressao "faixa" (29/12/2026, arquivos enviados pelo Marcos Nain / The Opto): receituario de 1 folha e ficha
// clinica (desde 30/12/2026 so com os exames preenchidos, pedido dele), com faixa colorida no topo, titulo a direita e rodape com os dados da clinica.
// Liga por conta em clinic_settings.ficha_layout.modelo_impressao (jsonb; as telas de Ficha Clinica e Avaliacoes
// preservam essa chave). Conta sem essa chave continua com os documentos de sempre.
import { esc, htmlExames, htmlConsultaCompleta, bloco, linhas, tabela, type DadosExames } from './fichaExames';

export interface ModeloImpressao {
  nome: 'faixa';
  /** Cor da faixa, das linhas e dos titulos (hex) */
  cor?: string;
  /** Logo so destes documentos (caminho em /public ou data:); sem ela, usa a logo da clinica */
  logo?: string;
  frase?: string;
  frase_autor?: string;
  /** Rede social no rodape da receita, ex: "@theopto" */
  contato?: string;
  /** Endereco como deve sair no rodape (sem ele, usa o do cadastro) */
  endereco?: string;
  /** true = preenche a linha PERTO (esferico de longe + adicao). Sem isso, PERTO sai com traco. */
  calcular_perto?: boolean;
}

export interface ClinicaDoc { name?: string; cnpj?: string; phone?: string; email?: string; address?: string; city?: string; state?: string; logo_url?: string }
type Campos = Record<string, string>;
type Valor = string | number | null | undefined;

const cheio = (v: Valor) => v !== null && v !== undefined && String(v).trim() !== '';
const semAcento = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const digitos = (s?: string) => String(s || '').replace(/\D/g, '');
const cnpjBR = (s?: string) => { const d = digitos(s); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (s || ''); };
const foneBR = (s?: string) => { const d = digitos(s).replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : (s || ''); };
const cidadeUF = (c: ClinicaDoc | null, sep: string) => [c?.city, c?.state].map(x => (x || '').trim()).filter(Boolean).join(sep);

/** Marca os quadradinhos a partir do texto digitado; o que nao tem quadradinho volta em `resto`, para nao se perder. */
export function lerTipoLente(texto: string) {
  const t = semAcento(texto || '');
  const mono = /mono|visao simples|\bvs\b/.test(t), bi = /bifoc/.test(t), multi = /mult|muit|progress/.test(t);
  const sobra = t.replace(/\b(monofoca(l|is)|mono|visao simples|vs|bifoca(l|is)|multifoca(l|is)|mult[a-z]*|muit|progressiv[a-z]*|lentes?|ou|e)\b/g, '').replace(/[^a-z0-9]/g, '');
  return { mono, bi, multi, resto: sobra || (cheio(texto) && !mono && !bi && !multi) ? texto.trim() : '' };
}
export function lerTratamento(texto: string) {
  const t = semAcento(texto || '');
  const foto = /\bfoto|transitions/.test(t), ar = /\ba\.?r\b|anti.?reflex/.test(t);
  const sobra = t.replace(/\bfoto[a-z]*|transitions|\ba\.?r\b\.?|anti.?reflex[a-z]*|\be\b|\bcom\b/g, '').replace(/[^a-z0-9]/g, '');
  return { foto, ar, outro: sobra ? texto.trim() : '' };
}

/** Esferico de perto = esferico de longe + adicao. Devolve '' quando falta adicao ou nao ha grau nenhum. */
export function esfericoPerto(rx: Campos, adicao: string): string {
  const n = (s: string) => Number(String(s).replace(',', '.').replace('+', ''));
  if (!cheio(adicao) || isNaN(n(adicao)) || (!cheio(rx.ESF) && !cheio(rx.CIL))) return '';
  const longe = cheio(rx.ESF) ? n(rx.ESF) : 0;
  if (isNaN(longe)) return '';
  const v = longe + n(adicao);
  return (v >= 0 ? '+' : '') + v.toFixed(2).replace('.', ',');
}

const css = (cor: string) => `
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  body { font-family: Montserrat, Arial, sans-serif; color: #202024; font-size: 12px; background: #fff; }
  .print-page { --k: 1; min-height: 1121px; display: flex; flex-direction: column; border-top: 8px solid ${cor}; padding: 0 56px 20px; }
  .print-page + .print-page { page-break-before: always; break-before: page; }
  .topo { display: flex; justify-content: space-between; align-items: center; height: 140px; border-bottom: 2px solid ${cor}; }
  .topo img { height: 112px; margin-left: 5px; }
  .topo-nome { font-size: 24px; font-weight: 800; color: ${cor}; }
  .titulo { text-align: right; font-weight: 700; font-size: 29px; line-height: 1.14; }
  .titulo .t2 { font-size: 23px; }
  .titulo .sub { font-size: 12.5px; font-weight: 400; color: #55555c; margin-top: 6px; }
  .miolo { flex: 1; }
  .secao { border-left: 5px solid ${cor}; padding-left: 10px; font-size: 16px; font-weight: 700; line-height: 19px; margin: calc(17px * var(--k)) 0 calc(11px * var(--k)); }
  .campos { display: flex; gap: 26px; margin-top: calc(12px * var(--k)); }
  .campo .r { font-size: 10.5px; font-weight: 700; color: #3f3f46; }
  .campo .v { border-bottom: 1px solid #b9bac0; min-height: calc(27px * var(--k)); padding: 7px 0 5px; font-size: 13px; font-weight: 500; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; border-top: 1px solid #b9bac0; border-left: 1px solid #b9bac0; margin-bottom: calc(11px * var(--k)); table-layout: fixed; }
  th, td { border-right: 1px solid #b9bac0; border-bottom: 1px solid #b9bac0; padding: 2px 10px; font-size: calc(9px + 3px * var(--k)); vertical-align: middle; overflow-wrap: anywhere; }
  th { background: #f6f6f7; font-size: 11.5px; font-weight: 700; color: #3f3f46; text-align: center; height: calc(30px * var(--k)); }
  td.lbl { background: #f6f6f7; font-weight: 700; text-align: left; }
  td.olho { background: #faf0f1; font-weight: 700; }
  .c td { text-align: center; } .c td.lbl, .c td.olho { text-align: left; }
  .rodape { border-top: 2px solid ${cor}; padding-top: 10px; display: flex; justify-content: space-between; font-size: 10.5px; line-height: 1.65; color: #4b4b52; }
  .rodape .d { text-align: right; } .rodape b { color: #202024; }
  .frase { color: ${cor}; font-style: italic; font-size: 12.5px; line-height: 1.45; } .autor { font-size: 11px; font-weight: 700; color: #3f3f46; margin-top: 2px; }
  .assina { text-align: center; width: 325px; border-top: 1.5px solid #3f3f46; padding-top: 9px; }
  .assina .n { font-size: 16px; font-weight: 700; } .assina .p { font-size: 12px; color: #55555c; margin-top: 2px; }
  .bloco { display: flow-root; break-inside: avoid; page-break-inside: avoid; }
  .bloco td { height: 26px; } .bloco td.lbl { width: 30%; } .bloco th:first-child { width: 22%; }
  .rx th { height: 38px; font-size: 11px; } .rx td { height: 45px; text-align: center; font-size: 15px; font-weight: 600; }
  .rx td.dist { font-size: 14px; font-weight: 700; } .rx td.o { font-size: 13.5px; font-weight: 700; }
  .rosa { background: #faf0f1; } .cinza { background: #f6f6f7; }
  .add { background: #f6f6f7; border-radius: 7px; display: flex; align-items: center; height: 53px; padding: 0 16px; font-size: 12px; font-weight: 700; margin-top: 14px; }
  .add .cx { background: #fff; width: 117px; height: 32px; line-height: 32px; text-align: center; font-size: 15px; margin: 0 40px 0 10px; }
  .grupo { font-size: 11px; font-weight: 700; color: #3f3f46; margin: 0 0 9px; } .grupo span { font-weight: 500; }
  .ops { display: flex; margin-bottom: 16px; } .op { width: 227px; display: flex; align-items: center; font-size: 14px; } .op.larga { flex: 1; width: auto; }
  .q { width: 18px; height: 18px; border: 1.3px solid #6b6b73; margin-right: 11px; flex-shrink: 0; text-align: center; line-height: 15px; font-size: 14px; font-weight: 700; color: ${cor}; }
  .texto { font-size: 14.5px; line-height: 1.95; text-align: justify; margin-top: 44px; } .texto p { margin-bottom: 16px; }
  .local { text-align: center; font-size: 13px; color: #3f3f46; margin-top: 46px; }
  .nota { font-size: 9.5px; line-height: 1.5; color: #6b6b73; text-align: center; margin-bottom: 12px; }
  .consulta { background: ${cor}; color: #fff; font-size: 13px; font-weight: 700; border-radius: 5px; padding: 7px 12px; margin-top: 18px; }
  .quem { display: none; } .print-page + .print-page .quem { display: block; }
  .obs { border: 1px solid #b9bac0; border-radius: 7px; min-height: calc(78px * var(--k)); padding: 9px 12px; font-size: calc(8px + 4px * var(--k)); line-height: 1.45; overflow-wrap: anywhere; }
`;

// Roda na janela do documento: carrega a fonte do modelo, divide os exames extras em folhas, encolhe o espacamento da
// folha que passar de um A4 (textos longos) e escreve "1 / 3" no rodape.
const AJUSTAR = `
  (function(){
    var l = document.createElement('link'); l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400;1,500&display=swap';
    var feito = false;
    function arrumar(){
      if (feito) return; feito = true;
      var LIM = 1122;
      var extra = document.querySelector('.print-page.extra');
      if (extra) {
        var blocos = Array.prototype.slice.call(extra.querySelectorAll('.bloco')), pag = extra;
        blocos.forEach(function(b){ b.remove(); });
        var molde = extra.cloneNode(true);
        while (blocos.length) {
          var b = blocos.shift();
          pag.querySelector('.miolo').appendChild(b);
          // Assinatura nao fica sozinha numa folha: aperta o espacamento; se nao couber, leva junto o ultimo exame.
          var fim = b.classList.contains('fim'), ult = fim && b.previousElementSibling;
          for (var kf = 1; fim && pag.offsetHeight > LIM && kf > 0.7; ) { kf -= 0.05; pag.style.setProperty('--k', kf.toFixed(2)); }
          if (pag.offsetHeight > LIM && pag.querySelectorAll('.bloco').length > 1) {
            if (fim) pag.style.removeProperty('--k');
            var nova = molde.cloneNode(true); pag.parentNode.insertBefore(nova, pag.nextSibling);
            if (fim && pag.querySelectorAll('.bloco').length > 2 && ult) nova.querySelector('.miolo').appendChild(ult);
            nova.querySelector('.miolo').appendChild(b); pag = nova;
          }
          // Tabela maior que uma folha inteira: as linhas que sobram continuam na folha seguinte, com o mesmo titulo.
          var ts = b.querySelectorAll('table'), t = ts[ts.length - 1];
          if (pag.offsetHeight > LIM && t && t.rows.length > 2) {
            var resto = b.cloneNode(false), sec = b.querySelector('.secao'), t2 = t.cloneNode(true);
            if (sec) resto.appendChild(sec.cloneNode(true));
            resto.appendChild(t2);
            Array.prototype.slice.call(t2.rows).forEach(function(r){ if (r.querySelector('td')) r.remove(); });
            var corpo = t2.tBodies[0] || t2, antes = null;
            while (pag.offsetHeight > LIM && t.rows.length > 2) { var r = t.rows[t.rows.length - 1]; corpo.insertBefore(r, antes); antes = r; }
            blocos.unshift(resto);
          }
        }
      }
      var ps = document.querySelectorAll('.print-page');
      ps.forEach(function(p, i){
        for (var k = 1; p.offsetHeight > LIM && k > 0.3; ) { k -= 0.06; p.style.setProperty('--k', k.toFixed(2)); }
        var n = p.querySelector('.num'); if (n) n.textContent = (i + 1) + ' / ' + ps.length;
      });
    }
    function depoisDaFonte(){
      var espera = document.fonts && document.fonts.load
        ? Promise.all(['400 12px Montserrat','500 12px Montserrat','600 12px Montserrat','700 12px Montserrat','italic 400 12px Montserrat'].map(function(f){ return document.fonts.load(f); })) : Promise.resolve();
      espera.then(arrumar, arrumar);
    }
    l.onload = depoisDaFonte; l.onerror = arrumar; document.head.appendChild(l);
    setTimeout(arrumar, 5000);
  })();
`;

const COR_PADRAO = '#c81322';
const corDe = (m: ModeloImpressao) => (/^#[0-9a-f]{6}$/i.test(m.cor || '') ? m.cor! : COR_PADRAO);
const topo = (m: ModeloImpressao, c: ClinicaDoc | null, titulo: string) => {
  const logo = m.logo ? (m.logo.startsWith('/') ? window.location.origin + m.logo : m.logo) : c?.logo_url;
  return `<div class="topo">${logo ? `<img src="${esc(logo)}" alt="">` : `<div class="topo-nome">${esc(c?.name)}</div>`}<div class="titulo">${titulo}</div></div>`;
};
const campo = (rotulo: string, valor: Valor, largura: string) =>
  `<div class="campo" style="${largura}"><div class="r">${rotulo}</div><div class="v">${esc(valor) || '&nbsp;'}</div></div>`;
const frase = (m: ModeloImpressao) => (m.frase ? `<div class="frase">“${esc(m.frase)}”</div>${m.frase_autor ? `<div class="autor">${esc(m.frase_autor)}</div>` : ''}` : '');
const assinatura = (prof: string, papel = 'Optometrista') => `<div class="assina"><div class="n">${esc(prof) || '&nbsp;'}</div><div class="p">${papel}</div></div>`;
const rodapeClinica = (m: ModeloImpressao, c: ClinicaDoc | null) => `<div class="rodape"><div>${[m.endereco || c?.address, cidadeUF(c, '/')].filter(Boolean).map(esc).join(' • ')}<br>${[cheio(c?.cnpj) ? 'CNPJ ' + cnpjBR(c?.cnpj) : '', foneBR(c?.phone)].filter(Boolean).map(esc).join(' &nbsp;•&nbsp; ')}</div><div class="d"><b class="num"></b><br>${esc(c?.email)}</div></div>`;

export interface DadosReceita {
  nome: string; idade: string; data: string; validade: string; profissional: string;
  rxOd: Campos; rxOe: Campos; adicao: string; tipoLente: string; tratamento: string; obs: string;
}

export function receituarioFaixa(m: ModeloImpressao, c: ClinicaDoc | null, d: DadosReceita) {
  const t = (v: Valor) => esc(v) || '—';
  const eixo = (rx: Campos) => (cheio(rx.EIXO) ? esc(rx.EIXO) + '°' : '—');
  const longe = (rx: Campos) => `<td>${t(rx.ESF)}</td><td>${t(rx.CIL)}</td><td>${eixo(rx)}</td><td>${t(rx.DNP)}</td>`;
  const perto = (rx: Campos) => {
    const e = m.calcular_perto ? esfericoPerto(rx, d.adicao) : '';
    return e ? `<td>${e}</td><td>${t(rx.CIL)}</td><td>${eixo(rx)}</td><td>—</td>` : '<td>—</td><td>—</td><td>—</td><td>—</td>';
  };
  const op = (marcado: boolean, texto: string, larga = false) => `<div class="op${larga ? ' larga' : ''}"><span class="q">${marcado ? 'X' : ''}</span>${texto}</div>`;
  const tipo = lerTipoLente(d.tipoLente), trat = lerTratamento(d.tratamento);
  const add = cheio(d.adicao) ? '+' + esc(String(d.adicao).replace('+', '')) : '—';
  const body = `<div class="print-page">
    ${topo(m, c, 'RECEITUÁRIO<br>OPTOMÉTRICO<div class="sub">Prescrição de lentes corretivas</div>')}
    <div class="miolo">
      <div class="secao">Identificação do paciente</div>
      <div class="campos">${campo('NOME DO PACIENTE', d.nome, 'flex:1')}${campo('IDADE', d.idade, 'width:83px')}${campo('DATA', d.data, 'width:111px')}</div>
      <div class="secao" style="margin-top:calc(24px * var(--k))">Prescrição óptica</div>
      <table class="rx" style="margin:0"><colgroup><col style="width:15.3%"><col style="width:8.6%"><col style="width:21.9%"><col style="width:21.9%"><col style="width:15.2%"><col></colgroup>
        <tr><th>DISTÂNCIA</th><th style="padding:2px">OLHO</th><th>ESFÉRICO</th><th>CILÍNDRICO</th><th>EIXO</th><th>DNP</th></tr>
        <tr><td class="dist rosa" rowspan="2" style="color:${corDe(m)}">LONGE</td><td class="o rosa">OD</td>${longe(d.rxOd)}</tr>
        <tr><td class="o rosa">OE</td>${longe(d.rxOe)}</tr>
        <tr><td class="dist cinza" rowspan="2">PERTO</td><td class="o cinza">OD</td>${perto(d.rxOd)}</tr>
        <tr><td class="o cinza">OE</td>${perto(d.rxOe)}</tr>
      </table>
      <div class="add"><span style="width:142px">ADIÇÃO (ADD)</span>OD<span class="cx">${add}</span>OE<span class="cx">${add}</span><span style="margin-left:auto;font-weight:400">D</span></div>
      <div class="secao" style="margin-top:22px">Indicação de lentes</div>
      <div class="grupo">TIPO DE LENTE${tipo.resto ? ` <span>— ${esc(tipo.resto)}</span>` : ''}</div>
      <div class="ops">${op(tipo.mono, 'Monofocal')}${op(tipo.bi, 'Bifocal')}${op(tipo.multi, 'Multifocal')}</div>
      <div class="grupo">TRATAMENTOS</div>
      <div class="ops">${op(trat.foto, 'Fotossensível')}${op(trat.ar, 'Antirreflexo')}${op(!!trat.outro, trat.outro ? 'Outro: ' + esc(trat.outro) : 'Outro', true)}</div>
      <div class="secao" style="margin-top:calc(24px * var(--k))">Observações</div>
      <div class="obs">${esc(d.obs)}</div>
      <div style="text-align:center;margin-top:12px">${frase(m)}</div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:flex-end;margin:14px 0 20px">${campo('VALIDADE DA PRESCRIÇÃO', d.validade, 'width:276px')}${assinatura(d.profissional)}</div>
    <div class="rodape"><div>${esc(cidadeUF(c, ' – '))}</div><div class="d">${[m.contato, foneBR(c?.phone)].filter(Boolean).map(esc).join(' &nbsp;•&nbsp; ')}</div></div>
  </div>`;
  return { css: css(corDe(m)), body, extraScripts: AJUSTAR };
}

export interface DadosFicha {
  nome: string; data: string; validade: string; profissional: string;
  anamnese: { queixa: string; ultimoExame: string; sintomas: string; ocular: string; sistemicas: string; medicamentos: string; familiares: string; oculos: string; lc: string; obs: string };
  exames: DadosExames; rxOd: Campos; rxOe: Campos; adicao: string; lc: { od: Campos; oe: Campos; lente: string; obs: string };
  dx: { refrativo: string; motor: string; ocular: string; conduta: string; controle: string; obs: string };
}

export function fichaFaixa(m: ModeloImpressao, c: ClinicaDoc | null, d: DadosFicha) {
  const x = d.exames;
  const h = (px: number) => `style="height:calc(${px}px * var(--k))"`;
  // Os tres montadores deixam de fora linha em branco e devolvem '' quando nao ha nada: exame nao feito nao sai na ficha.
  // tabela "campo | valor": [rotulo, valor, altura]
  const lista = (l: [string, Valor, number][], larg = 30) => { const f = l.filter(([, v]) => cheio(v)); return f.length ? `<table><colgroup><col style="width:${larg}%"><col></colgroup>${f.map(([t, v, a]) => `<tr ${h(a)}><td class="lbl">${t}</td><td>${esc(v)}</td></tr>`).join('')}</table>` : ''; };
  const odoe = (o: Campos, l: [string, string][], a: number, larg = 27.8) => { const f = l.filter(([k]) => cheio(o[k + '_od']) || cheio(o[k + '_oe'])); return f.length ? `<table class="c"><colgroup><col style="width:${larg}%"><col><col></colgroup><tr><th></th><th>OD</th><th>OE</th></tr>${f.map(([k, t]) => `<tr ${h(a)}><td class="lbl">${t}</td><td>${esc(o[k + '_od'])}</td><td>${esc(o[k + '_oe'])}</td></tr>`).join('')}</table>` : ''; };
  const olhos = (cols: string[], od: Valor[], oe: Valor[], a: number) => ([...od, ...oe].some(cheio) ? `<table class="c"><colgroup><col style="width:9.7%">${cols.map(() => '<col>').join('')}</colgroup><tr><th></th>${cols.map(t => `<th>${t}</th>`).join('')}</tr>${([['OD', od], ['OE', oe]] as [string, Valor[]][]).map(([o, vs]) => `<tr ${h(a)}><td class="olho">${o}</td>${vs.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table>` : '');
  const grau = (v: Valor) => (cheio(v) ? v + '°' : '');
  const virgula = (v: Valor) => String(v ?? '').replace('.', ',');
  const a = d.anamnese, u = x.ultRx;

  const historico = `<div class="bloco"><div class="secao">Identificação do paciente</div>
    <div class="campos">${campo('PACIENTE', d.nome, 'flex:1')}${campo('DATA DO ATENDIMENTO', d.data, 'width:222px')}</div>
    <div class="campos" style="margin-top:6px">${campo('PROFISSIONAL', d.profissional, 'flex:1')}${campo('RECEITA VÁLIDA ATÉ', d.validade, 'width:222px')}</div></div>`
    + bloco('Anamnese', lista([['Queixa principal', a.queixa, 34], ['Último exame', a.ultimoExame, 34], ['Sintomas', a.sintomas, 34], ['Doenças oculares', a.ocular, 34],
      ['Doenças sistêmicas', a.sistemicas, 34], ['Medicamentos', a.medicamentos, 34], ['Antecedentes familiares', a.familiares, 34],
      ['Usa óculos', a.oculos, 34], ['Usa lente de contato', a.lc, 34], ['Observações', a.obs, 34]]))
    + bloco('Prescrição do último exame', olhos(['Esférico', 'Cilíndrico', 'Eixo', 'Adição', 'DNP'], [u.re_esf, u.re_cil, grau(u.re_eixo), virgula(u.re_adicao), virgula(u.re_dnp)], [u.le_esf, u.le_cil, grau(u.le_eixo), virgula(u.le_adicao), virgula(u.le_dnp)], 40)
      + lista([['Lentes', u.lente, 34]]));

  const temTono = [x.tono.od, x.tono.oe, x.tono.hora].some(cheio);
  const saude = bloco('Biomicroscopia', odoe(x.bio, [['cilios', 'Cílios'], ['sobrancelhas', 'Sobrancelhas'], ['palpebras', 'Pálpebras'], ['conjuntiva', 'Conjuntiva'], ['esclerotica', 'Esclerótica'],
      ['cornea', 'Córnea'], ['iris', 'Íris'], ['pupila', 'Pupila'], ['cristalino', 'Cristalino'], ['camara', 'Câmara'], ['obs', 'Obs.']], 26))
    + bloco('Tonometria', temTono ? `<div class="campos" style="margin-bottom:14px">${campo('TÉCNICA', x.tonoTecnica, 'flex:2')}${cheio(x.tono.hora) ? campo('HORA', x.tono.hora, 'flex:1') : ''}${campo('OD', x.tono.od, 'flex:1')}${campo('OE', x.tono.oe, 'flex:1')}</div>` : '')
    + bloco('Oftalmoscopia (direta)', odoe(x.oftal, [['papila', 'Papila'], ['escavacao', 'Escavação'], ['macula', 'Mácula'], ['fixacao', 'Fixação'], ['cor', 'Cor'], ['relacao', 'Relação'], ['obs', 'Obs.']], 26)
      + lista([['Reflexo de Bruckner', x.oftal.bruckner, 28]], 41.6))
    + bloco('Reflexos pupilares', odoe(x.reflex, [['fotomotor', 'Fotomotor (direto/consensual)'], ['acomodativo', 'Acomodativo']], 28, 35)
      + lista([['Swinging Flashlight (Marcus Gunn)', x.reflex.swinging, 30], ['Obs.', x.reflex.obs, 28]], 41.6));

  // Exames que o modelo nao tem (acuidade, ceratometria, lentes de contato, diagnostico...).
  const vazio: Campos = {};
  const extras = htmlExames({ ...x, ultRx: vazio, bio: vazio, tono: vazio, oftal: vazio, reflex: vazio, motor: vazio, ppc: vazio })
    + bloco('Prescrição de lentes de contato', tabela(['Esférico', 'Cilíndrico', 'Eixo', 'AV'], [['OD', d.lc.od.ESF, d.lc.od.CIL, d.lc.od.EIXO, d.lc.od.AV], ['OE', d.lc.oe.ESF, d.lc.oe.CIL, d.lc.oe.EIXO, d.lc.oe.AV]])
      + linhas([['Lente', d.lc.lente], ['Observações', d.lc.obs]]))
    + bloco('Diagnóstico e conduta', linhas([['Refrativo', d.dx.refrativo], ['Motor', d.dx.motor], ['Ocular', d.dx.ocular], ['Conduta', d.dx.conduta], ['Controle', d.dx.controle], ['Obs.', d.dx.obs]]));

  const final = bloco('Avaliação motora', odoe(x.motor, [['kappa', 'Ângulo Kappa'], ['ducoes', 'Ducções'], ['versoes', 'Versões']], 30)
      + lista([['Hirschberg', x.motor.hirschberg, 34], ['Obs.', x.motor.obs, 34]]))
    + bloco('PPC', lista([['Objeto real (O.R)', x.ppc.or, 34], ['Luz', x.ppc.luz, 34], ['Filtro vermelho (F.V)', x.ppc.fv, 34], ['Obs.', x.ppc.obs, 34]]))
    + bloco('RX final - prescrição para óculos', olhos(['Esférico', 'Cilíndrico', 'Eixo', 'AV', 'Prisma', 'DNP'], [d.rxOd.ESF, d.rxOd.CIL, grau(d.rxOd.EIXO), d.rxOd.AV, d.rxOd.PRISMA, d.rxOd.DNP],
      [d.rxOe.ESF, d.rxOe.CIL, grau(d.rxOe.EIXO), d.rxOe.AV, d.rxOe.PRISMA, d.rxOe.DNP], 40) + lista([['Adição', d.adicao, 34]]))
    + `<div class="bloco fim"><div style="display:flex;justify-content:space-between;align-items:flex-end;margin:calc(96px * var(--k)) 0 14px"><div style="width:240px">${frase(m)}</div>${assinatura(d.profissional)}</div></div>`;

  // Folha unica "extra": AJUSTAR divide os blocos em quantas folhas A4 forem precisas. `quem` so aparece da 2a em diante.
  const body = `<div class="print-page extra">${topo(m, c, 'FICHA CLÍNICA<div class="t2">OPTOMETRIA</div><div class="sub">Registro do atendimento</div>')}
    <div class="miolo"><div class="quem"><div class="campos">${campo('PACIENTE', d.nome, 'flex:1')}${campo('DATA', d.data, 'width:195px')}</div></div>${historico}${saude}${extras}${final}</div>${rodapeClinica(m, c)}</div>`;
  return { css: css(corDe(m)), body, extraScripts: AJUSTAR };
}

// ── Atestado, laudo, declaracao, termo e encaminhamento (textos iguais aos dos documentos de sempre) ──
export interface DadosDocumento {
  tipo: string; nome: string; profissional: string; idade: string; data: string; cidadeData: string;
  /** Texto do documento, em HTML ja escapado (paragrafos) */
  texto: string;
  /** Nota de rodape da clinica, em HTML; vazio = sem nota */
  nota: string;
  /** Laudo: acuidade visual e AV do RX Final (usada na coluna C/C quando a acuidade nao foi preenchida) */
  av: Campos; avRx: { od: string; oe: string; perto: string };
}
const TITULOS: Record<string, [string, string]> = {
  atestado: ['ATESTADO', 'Comparecimento à consulta'], laudo: ['LAUDO<br>OPTOMÉTRICO', 'Acuidade visual'],
  declaracao: ['DECLARAÇÃO', 'Serviço optométrico'], termo: ['TERMO DE<br>AUTORIZAÇÃO', 'Ciência do paciente'],
  encaminhamento: ['ENCAMINHAMENTO', 'Avaliação médica'],
};

export function documentoFaixa(m: ModeloImpressao, c: ClinicaDoc | null, d: DadosDocumento) {
  const [titulo, sub] = TITULOS[d.tipo] || [esc(d.tipo.toUpperCase()), ''];
  let miolo = `<div class="texto">${d.texto}</div>`;
  if (d.tipo === 'laudo') {
    const a = d.av, semCC = ![a.cc_od_vl, a.cc_oe_vl, a.cc_od_vp, a.cc_oe_vp].some(cheio);
    const cc = (v: Valor, rx: Valor) => esc(semCC ? rx : v);
    const linha = (olho: string, sl: Valor, cl: string, sp: Valor, cp: string) => `<tr><td class="olho" style="text-align:left">${olho}</td><td>${esc(sl)}</td><td>${cl}</td><td>${esc(sp)}</td><td>${cp}</td></tr>`;
    miolo = `<div class="secao">Identificação do paciente</div>
      <div class="campos">${campo('PACIENTE', d.nome, 'flex:1')}${campo('IDADE', d.idade, 'width:83px')}${campo('DATA', d.data, 'width:111px')}</div>
      <div class="secao" style="margin-top:26px">Acuidade visual</div>
      <table class="rx c"><colgroup><col style="width:14%"><col><col><col><col></colgroup><tr><th rowspan="2"></th><th colspan="2">LONGE</th><th colspan="2">PERTO</th></tr><tr><th>S/C</th><th>C/C</th><th>S/C</th><th>C/C</th></tr>
      ${linha('OD', a.sc_od_vl, cc(a.cc_od_vl, d.avRx.od), a.sc_od_vp, cc(a.cc_od_vp, d.avRx.perto))}${linha('OE', a.sc_oe_vl, cc(a.cc_oe_vl, d.avRx.oe), a.sc_oe_vp, cc(a.cc_oe_vp, d.avRx.perto))}</table>
      <div style="font-size:11px;color:#55555c">S/C: sem correção &nbsp;•&nbsp; C/C: com correção</div>`;
  }
  // Atestado e laudo: quem assina e o profissional. Os outros: o paciente.
  const doProfissional = d.tipo === 'atestado' || d.tipo === 'laudo';
  const body = `<div class="print-page">${topo(m, c, `${titulo}<div class="sub">${sub}</div>`)}
    <div class="miolo">${miolo}<div class="local">${esc(d.cidadeData)}</div>
      <div style="display:flex;justify-content:center;margin-top:120px">${doProfissional ? assinatura(d.profissional) : assinatura(d.nome, 'Paciente')}</div></div>
    ${d.nota ? `<div class="nota">${d.nota}</div>` : ''}${rodapeClinica(m, c)}</div>`;
  return { css: css(corDe(m)), body, extraScripts: AJUSTAR };
}

/** Prontuario: dados do paciente, resumo e cada consulta completa. `linhasBanco` = linhas de consultations. */
export function prontuarioFaixa(m: ModeloImpressao, c: ClinicaDoc | null, d: {
  cadastro: [string, Valor][]; historico: { data: string; profissional: string; queixa: string; diagnostico: string; valida: boolean }[];
  consultas: { titulo: string; linha: Record<string, any> }[]; geradoEm: string;
}) {
  const hist = d.historico.length ? `<table><colgroup><col style="width:13%"><col style="width:24%"><col><col><col style="width:10%"></colgroup><tr><th>Data</th><th>Profissional</th><th>Queixa</th><th>Diagnóstico</th><th style="padding:2px">Válida</th></tr>${d.historico.map(h =>
    `<tr><td style="padding:2px 6px">${esc(h.data)}</td><td>${esc(h.profissional) || '—'}</td><td>${esc(h.queixa) || '—'}</td><td>${esc(h.diagnostico) || '—'}</td><td style="text-align:center">${h.valida ? 'Sim' : 'Não'}</td></tr>`).join('')}</table>` : '';
  // O nome da consulta vai dentro do 1o bloco dela, para nao ficar sozinho no fim de uma folha.
  const consultas = d.consultas.map(x => htmlConsultaCompleta(x.linha).replace(/<div class="bloco"([^>]*)>/, (t) => `${t}<div class="consulta">${esc(x.titulo)}</div>`)).join('');
  const body = `<div class="print-page extra">${topo(m, c, `PRONTUÁRIO<div class="t2">DO PACIENTE</div><div class="sub">Gerado em ${esc(d.geradoEm)}</div>`)}
    <div class="miolo">${bloco('Dados cadastrais', linhas(d.cadastro))}${bloco(`Histórico de consultas (${d.historico.length})`, hist)}${consultas}</div>${rodapeClinica(m, c)}</div>`;
  return { css: css(corDe(m)), body, extraScripts: AJUSTAR };
}
