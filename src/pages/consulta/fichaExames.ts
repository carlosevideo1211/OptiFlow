// Exames da Ficha Clinica impressa (30/11/2026, pedido do Marcos Nain / The Opto): antes so saiam anamnese, acuidade,
// tonometria, ceratometria e o RX. Aqui ficam os montadores de HTML: tudo que esta em branco fica de fora.
// Cada exame e um <div class="bloco"> e PAGINAR_FICHA distribui os blocos em folhas A4 (.print-page): sem isso o
// "Baixar PDF" do printDoc espremeria a ficha inteira numa pagina so.

export const TONO_TECNICAS = ['Transpalpebral', 'Goldmann', 'Sopro', 'iCare'];
export const TONO_PADRAO = 'Transpalpebral';

type Valor = string | number | null | undefined;
type Campos = Record<string, string>;

const cheio = (v: Valor) => v !== null && v !== undefined && String(v).trim() !== '';
export const esc = (v: Valor) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/\r?\n/g, '<br>');
const ou = (v: Valor) => (cheio(v) ? esc(v) : '—');

export const bloco = (titulo: string, conteudo: string) =>
  conteudo ? `<div class="bloco"><div class="secao">${titulo}</div>${conteudo}</div>` : '';

/** Linhas "campo: valor" (so as preenchidas). */
export function linhas(itens: [string, Valor][]): string {
  const l = itens.filter(([, v]) => cheio(v));
  return l.length ? `<table>${l.map(([t, v]) => `<tr><td class="lbl">${t}</td><td>${esc(v)}</td></tr>`).join('')}</table>` : '';
}

/** Tabela com cabecalho (ex: OD | OE), so com as linhas que tem algum valor. */
export function tabela(colunas: string[], itens: [string, ...Valor[]][]): string {
  const l = itens.filter(([, ...vs]) => vs.some(cheio));
  if (!l.length) return '';
  return `<table><tr><th></th>${colunas.map(c => `<th>${c}</th>`).join('')}</tr>${l.map(([t, ...vs]) =>
    `<tr><td class="lbl">${t}</td>${vs.map(v => `<td>${ou(v)}</td>`).join('')}</tr>`).join('')}</table>`;
}

const odOe = (c: Campos, itens: [string, string][]) =>
  tabela(['OD', 'OE'], itens.map(([k, t]) => [t, c[`${k}_od`], c[`${k}_oe`]] as [string, Valor, Valor]));

export interface DadosExames {
  ultRx: Campos; av: Campos; bio: Campos; cerat: Campos; tono: Campos; tonoTecnica: string; foro: Campos; oftal: Campos;
  reflex: Campos; motor: Campos; ppc: Campos; reservas: Campos; subjOd: Campos; subjOe: Campos; subjObs: string;
  afin: Campos; adic: Campos; ampl: Campos; flex: Campos; ambul: Campos; retinDin: Campos; retinEst: Campos;
}

export function htmlExames(d: DadosExames): string {
  const rx = (od: Valor[], oe: Valor[], cols: string[]) => tabela(cols, [['OD', ...od], ['OE', ...oe]]);
  const retin = (r: Campos) => rx([r.od, r.av_od], [r.oe, r.av_oe], ['Rx', 'AV']);
  const temTono = [d.tono.od, d.tono.oe, d.tono.hora].some(cheio);
  return [
    bloco('Prescrição do Último Exame',
      rx([d.ultRx.re_esf, d.ultRx.re_cil, d.ultRx.re_eixo, d.ultRx.re_adicao, d.ultRx.re_dnp],
        [d.ultRx.le_esf, d.ultRx.le_cil, d.ultRx.le_eixo, d.ultRx.le_adicao, d.ultRx.le_dnp],
        ['Esférico', 'Cilíndrico', 'Eixo', 'Adição', 'DNP']) + linhas([['Lentes', d.ultRx.lente]])),
    bloco('Acuidade Visual', tabela(['VL OD', 'VL OE', 'VL AO', 'VP OD', 'VP OE', 'PH OD', 'PH OE'], [
      ['S/C', d.av.sc_od_vl, d.av.sc_oe_vl, d.av.sc_ao_vl, d.av.sc_od_vp, d.av.sc_oe_vp, d.av.ph_od, d.av.ph_oe],
      ['C/C', d.av.cc_od_vl, d.av.cc_oe_vl, d.av.cc_ao_vl, d.av.cc_od_vp, d.av.cc_oe_vp, '', ''],
    ])),
    bloco('Biomicroscopia', odOe(d.bio, [['cilios', 'Cílios'], ['sobrancelhas', 'Sobrancelhas'], ['palpebras', 'Pálpebras'],
      ['conjuntiva', 'Conjuntiva'], ['esclerotica', 'Esclerótica'], ['cornea', 'Córnea'], ['iris', 'Íris'], ['pupila', 'Pupila'],
      ['cristalino', 'Cristalino'], ['camara', 'Câmara'], ['obs', 'Obs.']])),
    bloco('Ceratometria (AutoRefratômetro)', linhas([['OD', d.cerat.od], ['OE', d.cerat.oe], ['Miras', d.cerat.miras]])),
    bloco('Tonometria', temTono ? linhas([['Técnica', d.tonoTecnica], ['OD', d.tono.od], ['OE', d.tono.oe], ['Hora', d.tono.hora]]) : ''),
    bloco('Forometria', linhas([['Técnica', d.foro.tecnica]]) + tabela(['S/C', 'C/C'], [
      ['Longe', d.foro.longe_sc, d.foro.longe_cc], ['40 cm', d.foro.cm40_sc, d.foro.cm40_cc], ['20 cm', d.foro.cm20_sc, d.foro.cm20_cc]])),
    bloco('Oftalmoscopia (Direta)', linhas([['Reflexo de Bruckner', d.oftal.bruckner]]) + odOe(d.oftal, [['papila', 'Papila'],
      ['escavacao', 'Escavação'], ['macula', 'Mácula'], ['fixacao', 'Fixação'], ['cor', 'Cor'], ['relacao', 'Relação'], ['obs', 'Obs.']])),
    bloco('Reflexos Pupilares', odOe(d.reflex, [['fotomotor', 'Fotomotor (Direto/Consensual)'], ['acomodativo', 'Acomodativo']])
      + linhas([['Swinging Flashlight (Marcus Gunn)', d.reflex.swinging], ['Obs.', d.reflex.obs]])),
    bloco('Avaliação Motora', odOe(d.motor, [['kappa', 'Ângulo Kappa'], ['ducoes', 'Ducções'], ['versoes', 'Versões']])
      + linhas([['Hirschberg', d.motor.hirschberg], ['Obs.', d.motor.obs]])),
    bloco('PPC', linhas([['Objeto Real (O.R)', d.ppc.or], ['Luz', d.ppc.luz], ['Filtro Vermelho (F.V)', d.ppc.fv], ['Obs.', d.ppc.obs]])),
    bloco('Reservas Fusionais', tabela(['RFN (base nasal)', 'RFP (base temporal)'], [
      ['Perto (40cm)', d.reservas.rfn_perto, d.reservas.rfp_perto], ['Longe (6m)', d.reservas.rfn_longe, d.reservas.rfp_longe]])
      + linhas([['Obs.', d.reservas.obs]])),
    bloco('Retinoscopia Dinâmica', retin(d.retinDin)),
    bloco('Retinoscopia Estática', retin(d.retinEst)),
    bloco('Subjetivo', rx([d.subjOd.ESF, d.subjOd.CIL, d.subjOd.EIXO, d.subjOd.AV], [d.subjOe.ESF, d.subjOe.CIL, d.subjOe.EIXO, d.subjOe.AV],
      ['Esférico', 'Cilíndrico', 'Eixo', 'AV']) + linhas([['Obs.', d.subjObs]])),
    bloco('Afinamento (Cilindro Cruzado de Jackson)', odOe(d.afin, [['eixo', 'Eixo'], ['cil', 'Potência Cilíndrica'],
      ['esf', 'Potência Esférica'], ['bicromatico', 'Teste Bicromático']]) + linhas([['Obs.', d.afin.obs]])),
    bloco('Adição', odOe(d.adic, [['valor', 'Adição'], ['av', 'AV Perto']]) + linhas([['Distância do teste', d.adic.distancia], ['Obs.', d.adic.obs]])),
    bloco('Amplitude de Acomodação', linhas([['OD (D)', d.ampl.od], ['OE (D)', d.ampl.oe], ['Método', d.ampl.metodo], ['Obs.', d.ampl.obs]])),
    bloco('Flexibilidade e Facilidade de Acomodação', linhas([['Lente usada', d.flex.lente], ['Resultado OD', d.flex.resultado_od],
      ['Resultado OE', d.flex.resultado_oe], ['Facilidade Binocular (c/m)', d.flex.facilidade_bino],
      ['Facilidade Monocular (c/m)', d.flex.facilidade_mono], ['Obs.', d.flex.obs]])),
    bloco('Teste Ambulatorial', linhas([['Luzes de Worth', d.ambul.worth_resultado], ['Worth - distância', d.ambul.worth_distancia],
      ['Ishihara - lâminas', d.ambul.cores_laminas], ['Ishihara - resultado', d.ambul.cores_resultado],
      ['Estereopsia (seg. de arco)', d.ambul.estereopsia_valor], ['Estereopsia - teste', d.ambul.estereopsia_teste], ['Obs.', d.ambul.obs]])),
  ].join('');
}

// ── Consulta completa a partir da linha do banco (Prontuario impresso, 03/12/2026, pedido do Marcos Nain) ──
type Linha = Record<string, any>;
const grau = (v: Valor) => { if (!cheio(v)) return ''; const n = Number(v); return isNaN(n) ? String(v) : (n >= 0 ? '+' : '') + n.toFixed(2).replace('.', ','); };
const adicao = (v: Valor) => { if (!cheio(v)) return ''; const n = Number(v); return isNaN(n) ? String(v) : n.toFixed(2).replace('.', ','); };
const eixo = (v: Valor) => (cheio(v) ? `${v}°` : '');
const dataBR = (v: Valor) => (cheio(v) ? new Date(String(v).slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR') : '');
const lista = (v: any) => (Array.isArray(v) ? v.join(', ') : '');
/** Campos com o prefixo, sem o prefixo (ex: bio_cornea_od -> cornea_od). */
const prefixo = (c: Linha, p: string): Campos => Object.fromEntries(Object.keys(c).filter(k => k.startsWith(p))
  .map(k => [k.slice(p.length), c[k] == null ? '' : String(c[k])]));

export function htmlConsultaCompleta(c: Linha): string {
  const foro = prefixo(c, 'foro_');
  const ult = prefixo(c, 'ult_');
  const corpo = [
    bloco('Anamnese', linhas([
      ['Queixa Principal', c.queixa_principal], ['Último Exame', dataBR(c.ultimo_exame_data)],
      ['Sintomas', lista(c.sintomas)], ['Doenças Oculares', lista(c.doencas_oculares)],
      ['Doenças Sistêmicas', lista(c.doencas_sistemicas)], ['Medicamentos', lista(c.medicamentos)],
      ['Antec. Familiares', lista(c.antecedentes_familiares)], ['Obs. Antecedentes', c.antecedentes_obs],
      ['Usa Óculos', c.usa_oculos == null ? '' : c.usa_oculos ? 'Sim' : 'Não'],
      ['Usa Lente de Contato', c.usa_lente_contato == null ? '' : c.usa_lente_contato ? 'Sim' : 'Não'],
      ['Observações', c.anamnese_obs],
    ])),
    htmlExames({
      ultRx: { ...ult, re_esf: grau(c.ult_re_esf), re_cil: grau(c.ult_re_cil), re_eixo: eixo(c.ult_re_eixo), re_adicao: adicao(c.ult_re_adicao),
        le_esf: grau(c.ult_le_esf), le_cil: grau(c.ult_le_cil), le_eixo: eixo(c.ult_le_eixo), le_adicao: adicao(c.ult_le_adicao) },
      av: prefixo(c, 'av_'), bio: prefixo(c, 'bio_'), cerat: prefixo(c, 'cerat_'), tono: prefixo(c, 'tono_'),
      tonoTecnica: c.tono_tecnica || TONO_PADRAO,
      foro: { ...foro, cm40_sc: foro['40cm_sc'], cm40_cc: foro['40cm_cc'], cm20_sc: foro['20cm_sc'], cm20_cc: foro['20cm_cc'] },
      oftal: prefixo(c, 'oftal_'), reflex: prefixo(c, 'reflex_'), motor: prefixo(c, 'motor_'), ppc: prefixo(c, 'ppc_'),
      reservas: prefixo(c, 'reservas_'),
      subjOd: { ESF: grau(c.subj_re_esf), CIL: grau(c.subj_re_cil), EIXO: eixo(c.subj_re_eixo), AV: c.subj_re_av ?? '' },
      subjOe: { ESF: grau(c.subj_le_esf), CIL: grau(c.subj_le_cil), EIXO: eixo(c.subj_le_eixo), AV: c.subj_le_av ?? '' },
      subjObs: c.subj_obs ?? '', afin: prefixo(c, 'afin_'), adic: prefixo(c, 'adic_'), ampl: prefixo(c, 'ampl_'),
      flex: prefixo(c, 'flex_'), ambul: prefixo(c, 'ambul_'), retinDin: prefixo(c, 'retin_din_'), retinEst: prefixo(c, 'retin_est_'),
    }),
    bloco('RX Final — Prescrição para Óculos',
      tabela(['Esférico', 'Cilíndrico', 'Eixo', 'AV', 'Prisma', 'DNP'], [
        ['OD', grau(c.rx_re_esf), grau(c.rx_re_cil), eixo(c.rx_re_eixo), c.rx_re_av, c.rx_re_prisma, c.rx_re_dnp],
        ['OE', grau(c.rx_le_esf), grau(c.rx_le_cil), eixo(c.rx_le_eixo), c.rx_le_av, c.rx_le_prisma, c.rx_le_dnp]])
      + linhas([['Adição', adicao(c.rx_adicao)], ['AV Perto', c.rx_av_perto], ['Tipo de Lente', c.rx_tipo_lente],
        ['Tratamento', c.rx_tratamento], ['Retorno em', dataBR(c.rx_retorno)]])),
    // Campos antigos (consultas importadas de outros sistemas guardam a receita aqui)
    bloco('Receita (registro importado)',
      tabela(['Esférico', 'Cilíndrico', 'Eixo', 'AV'], [
        ['OD Longe', grau(c.re_esf_longe), grau(c.re_cil_longe), eixo(c.re_eixo_longe), c.re_av_longe],
        ['OE Longe', grau(c.le_esf_longe), grau(c.le_cil_longe), eixo(c.le_eixo_longe), c.le_av_longe],
        ['OD Perto', grau(c.re_esf_perto), grau(c.re_cil_perto), eixo(c.re_eixo_perto), ''],
        ['OE Perto', grau(c.le_esf_perto), grau(c.le_cil_perto), eixo(c.le_eixo_perto), '']])
      + linhas([['Adição', adicao(c.adicao)], ['DNP OD / OE', [c.re_dnp, c.le_dnp].filter(cheio).join(' / ')],
        ['Altura OD / OE', [c.re_altura, c.le_altura].filter(cheio).join(' / ')],
        ['DP Longe / Perto', [c.dp_longe, c.dp_perto].filter(cheio).join(' / ')], ['Observações', c.notes]])),
    bloco('Prescrição de Lentes de Contato',
      tabela(['Esférico', 'Cilíndrico', 'Eixo', 'AV'], [
        ['OD', grau(c.lc_re_esf), grau(c.lc_re_cil), eixo(c.lc_re_eixo), c.lc_re_av],
        ['OE', grau(c.lc_le_esf), grau(c.lc_le_cil), eixo(c.lc_le_eixo), c.lc_le_av]])
      + linhas([['Lente', c.lc_lente], ['Observações', c.lc_obs]])),
    bloco('Diagnóstico e Conduta', linhas([['Refrativo', c.dx_refrativo], ['Motor', c.dx_motor], ['Ocular', c.dx_ocular],
      ['Conduta', lista(c.dx_conduta)], ['Controle', c.dx_controle], ['Obs.', c.dx_obs]])),
  ].join('');
  return corpo || '<div class="bloco" style="font-size:11px;color:#777;margin:6px 0">Nenhum exame registrado nesta consulta.</div>';
}

export const CSS_FICHA_PAGINAS = `
  @page { size: A4; margin: 0; }
  .print-page { padding: 28px; }
  .print-page + .print-page { page-break-before: always; break-before: page; }
  .bloco { break-inside: avoid; page-break-inside: avoid; display: flow-root; }
`;

// Roda dentro da janela do documento, depois que a logo carrega (ela muda a altura da 1a folha).
export const PAGINAR_FICHA = `
  (function(){
    function paginar(){
      var pagina = document.querySelector('.print-page');
      if (!pagina) return;
      var blocos = Array.prototype.slice.call(pagina.querySelectorAll('.bloco'));
      var limite = pagina.offsetWidth * 297 / 210 - 2;
      blocos.forEach(function(b){ b.remove(); });
      blocos.forEach(function(b){
        pagina.appendChild(b);
        if (pagina.offsetHeight > limite && pagina.querySelectorAll('.bloco').length > 1) {
          var nova = document.createElement('div');
          nova.className = 'print-page';
          pagina.parentNode.insertBefore(nova, pagina.nextSibling);
          nova.appendChild(b);
          pagina = nova;
        }
      });
    }
    if (document.readyState === 'complete') paginar(); else window.addEventListener('load', paginar);
  })();
`;
