﻿﻿import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { fetchAllRows } from '../lib/fetchAll';
import {
  CreditCard, Search, CheckCircle, Trash2,
  AlertTriangle, Download, MessageCircle, Calendar, Printer, Lock, User, X, Pencil, Send,
  Receipt, BadgeCheck
} from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBRL } from '../types/index';
import { pixEMV } from '../utils/pix';
import { computeTier, TIER_STYLES, type Tier, type ParcelaRanking } from '../utils/clienteRanking';
import {
  CINCO_ANOS_MS, hashPassword, JANELA_LABELS, calcJuros, toLocalDateStr, somarMeses, PRAZO_NEGATIVACAO_DIAS, dataVencimentoValida,
  type Parcela, type CrediarioResumo, type CobrancaLog,
} from './crediario/crediarioTypes';
import {
  imprimirReciboParcial,
  imprimirCarneIndividual as imprimirCarneIndividualDoc,
  imprimirCarneCompleto as imprimirCarneCompletoDoc,
  imprimirQuitacaoCrediario as imprimirQuitacaoCrediarioDoc,
} from './crediario/crediarioDocumentos';
import PainelCobranca, { useCobrancaNova } from './crediario/PainelCobranca';
import { useRespostasPendentes } from './crediario/RespostasCobranca';
import CobrancaHoje from './crediario/CobrancaHoje';

export default function CrediarioPage() {
  const { tenantId } = useAuth();
  const cobrancaNova = useCobrancaNova(tenantId);
  const respostasPendentes = useRespostasPendentes(tenantId, cobrancaNova);
  const location = useLocation();
  const navigate = useNavigate();
  const [parcelas, setParcelas] = useState<Parcela[]>([]);
  const [renegociando, setRenegociando] = useState<string|null>(null); // crediario_id
  const [renegoSummary, setRenegoSummary] = useState<any>(null);
  const [renegociados, setRenegociados] = useState<Set<string>>(new Set());
  const [pagina, setPagina] = useState(1);
  const POR_PAGINA = 50;
  const [renego, setRenego] = useState({ novoValor:'', numParcelas:'1', dataInicio:'', destino:'cancelar' });
  const [loading, setLoading]   = useState(true);
  const [search, setSearch]     = useState('');
  // Botao "Receber parcela" da ficha do cliente (visual novo): abre ja filtrado pelo nome.
  useEffect(() => {
    // 17/12/2026: o "Ver débito" de um cliente só com carnês de mais de 5 anos abre o Arquivo já buscando o CPF.
    const buscarArquivo = (location.state as any)?.buscarArquivo;
    if (buscarArquivo) {
      escolheuAba.current = true; setAba('antigas'); setParteAntigas('arquivo'); setSearchArquivo(buscarArquivo);
      navigate(location.pathname, { replace: true, state: {} });
      return;
    }
    const buscar = (location.state as any)?.buscar;
    if (!buscar) return;
    setSearch(buscar);
    escolheuAba.current = true; // veio procurar um cliente: fica em Parcelas
    navigate(location.pathname, { replace: true, state: {} });
  }, [location.state]);
  // Reset pagina ao mudar filtros
  const [statusFilter, setStatusFilter] = useState('');
  // 14/12/2026: a lista abre no que importa hoje (atraso de ate 90 dias e o que vence nos proximos 30), nao em 2017.
  const [janelaFilter, setJanelaFilter] = useState('recentes');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo]     = useState('');
  const [cobrancaLogs, setCobrancaLogs] = useState<Record<string, CobrancaLog>>({});
  const [crediariosResumo, setCrediariosResumo] = useState<CrediarioResumo[]>([]);
  // 14/12/2026 (Carlos, telas limpas): 7 abas viraram 4. "Hoje" junta Respostas da cobranca + Ligar hoje + Corrigir
  // telefones (so lojas com cobranca nova); "Dividas antigas" junta Negativacao + Arquivo (5+ anos).
  const [aba, setAba] = useState<'hoje'|'parcelas'|'antigas'|'resultado'>('parcelas');
  const [parteAntigas, setParteAntigas] = useState<'negativar'|'arquivo'>('negativar');
  const escolheuAba = useRef(false);
  const irPara = (a: typeof aba) => { escolheuAba.current = true; setAba(a); };
  // Na loja com cobranca nova a tela abre em "Hoje" (o trabalho do dia), a nao ser que ja tenha escolhido outra aba.
  useEffect(() => { if (cobrancaNova && !escolheuAba.current && !(location.state as any)?.buscar && !(location.state as any)?.buscarArquivo) setAba('hoje'); }, [cobrancaNova]);
  const [menuParcela, setMenuParcela] = useState<string|null>(null);
  const [verFiltros, setVerFiltros] = useState(false);
  const [marcandoNegativado, setMarcandoNegativado] = useState<Set<string>>(new Set());
  const [expandidoNegativacao, setExpandidoNegativacao] = useState<Set<string>>(new Set());
  const [searchNegativacao, setSearchNegativacao] = useState('');
  const [searchArquivo, setSearchArquivo] = useState('');
  const [saving, setSaving]     = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [selectedParcela, setSelectedParcela] = useState<Parcela | null>(null);
  const [editingDateParcela, setEditingDateParcela] = useState<string|null>(null);
  const [editingValueParcela, setEditingValueParcela] = useState<string|null>(null);
  const [newValue, setNewValue] = useState('');
  const [newDate, setNewDate] = useState('');
  const [payForm, setPayForm] = useState({ operator_name: '', operator_pass: '', is_partial: false, paid_amount: '', partial_due_date: '', desconto: '0', payment_method: '' });
  const [payingSaving, setPayingSaving] = useState(false);
  const [renegoSaving, setRenegoSaving] = useState(false);
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [enviandoCobranca, setEnviandoCobranca] = useState<Set<string>>(new Set());
  const parcelaActionRef = useRef(false);
  // Se a loja tem cadastro ativo no SPC/Serasa — mesmo campo usado em
  // WhatsAppAutomatico.tsx (tenants.spc_serasa_ativo). Decide o tom da
  // mensagem consolidada de debito > 1 ano nos botoes manuais abaixo
  // (abrirWhatsApp / handleCobrarAuto).
  const [spcAtivo, setSpcAtivo] = useState(false);

  const load = async () => {
    setLoading(true);
    const creds = await fetchAllRows<any>((from, to) => supabase
      .from('crediario')
      .select('id, customer_id, customer_name, total_amount, installments, sale_id, status, negativado, negativado_em, created_at, notes, parcelas:crediario_parcelas(*)')
      .eq('tenant_id', tenantId)
      .neq('status', 'cancelado')
      .range(from, to));
    // Carregar carnês renegociados
  const renegoData = await supabase
    .from('crediario')
    .select('id, notes')
    .eq('tenant_id', tenantId)
    .like('notes', 'Renegociacao:%');
  const rs = new Set<string>();
  (renegoData.data||[]).forEach((r:any) => {
    const id = r.notes?.replace('Renegociacao:','');
    if (id) rs.add(id);
  });
  setRenegociados(rs);

  const custs = await fetchAllRows<any>((from, to) => supabase
      .from('customers')
      .select('id, name, whatsapp, phone, cpf')
      .eq('tenant_id', tenantId)
      .range(from, to));
    const custMap: Record<string, any> = {};
    (custs || []).forEach((c: any) => { custMap[c.id] = c; });

    // Tier (Ouro/Prata/Bronze) por cliente, considerando TODOS os carnes dele —
    // mesma logica usada em ClientesPage, para o cliente aparecer com a mesma
    // classificacao em ambas as telas.
    const parcelasPorCliente: Record<string, ParcelaRanking[]> = {};
    (creds || []).forEach((cr: any) => {
      if (!cr.customer_id) return;
      if (!parcelasPorCliente[cr.customer_id]) parcelasPorCliente[cr.customer_id] = [];
      (cr.parcelas || []).forEach((p: any) => {
        parcelasPorCliente[cr.customer_id].push({ due_date: p.due_date, status: p.status, paid_at: p.paid_at });
      });
    });
    const tierPorCliente: Record<string, Tier> = {};
    Object.keys(parcelasPorCliente).forEach(cid => { tierPorCliente[cid] = computeTier(parcelasPorCliente[cid]); });

    const hojeMs = Date.now();
    const lista: Parcela[] = [];
    const resumoCreds: CrediarioResumo[] = [];
    (creds || []).forEach((cr: any) => {
      const nP = cr.installments || 1;
      // Parcela cancelada (entrou num acordo/renegociacao) nao e divida nem aparece na lista - 17/11/2026.
      const parcelasCr = (cr.parcelas || []).filter((p: any) => p.status !== 'cancelado');
      // So datas validas entram na conta do "Arquivo (5+ anos)": um ano digitado
      // errado (ex.: 0026) fazia o carne inteiro sumir da relacao de parcelas.
      // 17/12/2026: aceita vencimentos desde 2000 (antes so 2020+): os carnes de 2017-2019 nunca iam para o Arquivo.
      const vencimentos = parcelasCr.map((p: any) => p.due_date).filter((d: any) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && d >= '2000-01-01' && d <= '2100-12-31').sort();
      const ultimaParcelaVencimento = vencimentos.length > 0 ? vencimentos[vencimentos.length - 1] : null;
      // Nome atual do cadastro do cliente (o do carne fica congelado na venda e
      // pode ter ficado antigo se o cadastro foi renomeado depois).
      const nomeAtual = (custMap[cr.customer_id]?.name || '').trim() || cr.customer_name;
      const nomeNoCarne = (cr.customer_name || '').trim();
      const nomeMudou = !!nomeNoCarne && nomeNoCarne.toLowerCase() !== (nomeAtual || '').trim().toLowerCase();
      const arquivado = !!ultimaParcelaVencimento && (hojeMs - new Date(ultimaParcelaVencimento + 'T00:00:00').getTime()) > CINCO_ANOS_MS;

      const emAtraso = parcelasCr.filter((p: any) => p.status !== 'pago' && p.due_date && new Date(p.due_date + 'T00:00:00').getTime() < hojeMs);
      resumoCreds.push({
        id: cr.id, customer_id: cr.customer_id, customer_name: nomeAtual,
        total_amount: cr.total_amount, negativado: !!cr.negativado, negativado_em: cr.negativado_em,
        valorEmAtraso: emAtraso.reduce((s: number, p: any) => s + p.amount, 0),
        qtdEmAtraso: emAtraso.length, ultimaParcelaVencimento,
        tier: tierPorCliente[cr.customer_id] || null,
        created_at: cr.created_at,
        status: cr.status,
      });

      parcelasCr.forEach((p: any) => {
        lista.push({
          ...p,
          customer_name: nomeAtual,
          nome_no_carne: nomeMudou ? nomeNoCarne : undefined,
          customer_id: cr.customer_id,
          whatsapp: custMap[cr.customer_id]?.whatsapp || custMap[cr.customer_id]?.phone || '',
          cpf: custMap[cr.customer_id]?.cpf || '',
          total_installments: nP,
          sale_id: cr.sale_id,
          arquivado,
          // Renegociacao feita no OptiFlow (botao Renego) ou vinda dos sistemas antigos, onde o
          // acordo era um cadastro de cliente com "(RENEGOCIAÇÃO)" no nome.
          renegociacao: String(cr.notes || '').startsWith('Renegociacao:') || /renegocia/i.test(nomeAtual || '') || /renegocia/i.test(nomeNoCarne),
        });
      });
    });
    lista.sort((a, b) => {
      if (!a.due_date) return 1;
      if (!b.due_date) return -1;
      return a.due_date.localeCompare(b.due_date);
    });
    setParcelas(lista);
    setCrediariosResumo(resumoCreds);

    // Carrega o historico de cobrancas (automaticas + manuais) referentes a
    // parcelas de crediario, para mostrar na coluna "Cobranca" da tabela.
    const tiposCobranca = ['vencimento', 'vencimento_dia', 'vencimento_atraso5', 'cobranca_atraso', 'cobranca_manual', 'cobranca_manual_local', 'aviso_negativacao', 'negociacao_debito_antigo'];
    const { data: logs } = await supabase
      .from('whatsapp_triggers_log')
      .select('reference_id, trigger_type, sent_at, success, error_message')
      .eq('tenant_id', tenantId)
      .in('trigger_type', tiposCobranca)
      .order('sent_at', { ascending: false });
    const logMap: Record<string, CobrancaLog> = {};
    (logs || []).forEach((l: any) => {
      // Como veio ordenado do mais recente para o mais antigo, a primeira
      // ocorrencia por parcela ja e o envio mais recente.
      if (!logMap[l.reference_id]) {
        logMap[l.reference_id] = { trigger_type: l.trigger_type, sent_at: l.sent_at, success: l.success, error_message: l.error_message };
      }
      // aviso_negativacao / negociacao_debito_antigo gravam reference_id =
      // customer_id (uma mensagem por CLIENTE, nao por parcela — ver Secao 6
      // de send-whatsapp-triggers/index.ts e os botoes manuais acima). Pra
      // coluna "Cobranca" mostrar o aviso em cada parcela antiga desse
      // cliente, replica o mesmo registro pra cada uma delas.
      if (l.trigger_type === 'aviso_negativacao' || l.trigger_type === 'negociacao_debito_antigo') {
        lista.filter(p => p.customer_id === l.reference_id).forEach(p => {
          if (!logMap[p.id]) logMap[p.id] = { trigger_type: l.trigger_type, sent_at: l.sent_at, success: l.success, error_message: l.error_message };
        });
      }
    });
    setCobrancaLogs(logMap);

    setLoading(false);
  };

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    (async () => {
      try {
        const { data } = await supabase.from('tenants').select('spc_serasa_ativo').eq('id', tenantId).maybeSingle();
        setSpcAtivo(!!data?.spc_serasa_ativo);
      } catch (e) { console.error('CrediarioPage: falha ao buscar spc_serasa_ativo', e); }
    })();
  }, [tenantId]);

  // Marca ou desmarca um carne como negativado (enviado ao Serasa). Decisao
  // manual do Carlos, cliente a cliente — o sistema so ajuda a identificar
  // quem esta em atraso e mostra o historico (Ouro/Prata/Bronze) para apoiar
  // essa decisao, nunca envia nada automaticamente.
  const toggleNegativado = async (cred: CrediarioResumo) => {
    if (marcandoNegativado.has(cred.id)) return;
    const novoValor = !cred.negativado;
    setMarcandoNegativado(s => new Set(s).add(cred.id));
    try {
      const { error } = await supabase.from('crediario').update({
        negativado: novoValor,
        negativado_em: novoValor ? new Date().toISOString() : null,
      }).eq('id', cred.id);
      if (error) throw error;
      setCrediariosResumo(list => list.map(c => c.id === cred.id ? { ...c, negativado: novoValor, negativado_em: novoValor ? new Date().toISOString() : null } : c));
      toast.success(novoValor ? 'Marcado como negativado' : 'Desmarcado');
    } catch (e: any) {
      toast.error('Erro ao atualizar: ' + (e.message || e));
    } finally {
      setMarcandoNegativado(s => { const n = new Set(s); n.delete(cred.id); return n; });
    }
  };


  // Corrigido 31/08/2026: usava toISOString() (sempre UTC), fazendo "hoje"
  // virar o dia seguinte a partir de ~20h no horario de Manaus — uma
  // parcela vencendo hoje sumia da relacao/filtros durante a noite. Ver
  // toLocalDateStr() em crediarioTypes.ts.
  const hoje = toLocalDateStr();
  // Lembrete automatico antes do vencimento: 1 dia antes (era 5 ate 01/10/2026).
  const amanha = toLocalDateStr(new Date(Date.now() + 1 * 86400000));
  const menos5dias = toLocalDateStr(new Date(Date.now() - 5 * 86400000));
  const menos90dias = toLocalDateStr(new Date(Date.now() - 90 * 86400000));
  const mais30dias = toLocalDateStr(new Date(Date.now() + 30 * 86400000));
  const menos1ano = toLocalDateStr(new Date(Date.now() - 365 * 86400000));

  const filtered = useMemo(() => {
    return parcelas.filter(p => {
      if (p.arquivado) return false; // carnes com 5+ anos ficam so na aba "Arquivo"
      if (search.trim()) {
        // Sem acento/maiuscula e ignorando espacos sobrando; procura no nome
        // atual do cliente E no nome antigo gravado no carne.
        const n = (t?: string) => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
        const s = n(search);
        // Busca tambem por CPF (e telefone) quando o texto tem numeros - antes so achava pelo nome (26/10/2026).
        const dig = search.replace(/\D/g, '');
        const achouNumero = dig.length >= 3 && (String((p as any).cpf || '').replace(/\D/g, '').includes(dig) || String(p.whatsapp || '').replace(/\D/g, '').includes(dig));
        if (!achouNumero && !n(p.customer_name).includes(s) && !n(p.nome_no_carne).includes(s)) return false;
      }
      if (statusFilter === 'vencida' && (p.status === 'pago' || !p.due_date || p.due_date >= hoje)) return false;
      if (statusFilter === 'aberta' && p.status !== 'pendente') return false;
      if (statusFilter === 'pago' && p.status !== 'pago') return false;
      // "Recentes" so vale sem busca e sem datas: quem procura um cliente ve todas as parcelas dele.
      if (janelaFilter === 'recentes' && !search.trim() && !dateFrom && !dateTo && !statusFilter
        && (p.status === 'pago' || !p.due_date || p.due_date < menos90dias || p.due_date > mais30dias)) return false;
      if (janelaFilter === 'antes5' && (p.status === 'pago' || p.due_date !== amanha)) return false;
      if (janelaFilter === 'hoje' && (p.status === 'pago' || p.due_date !== hoje)) return false;
      if (janelaFilter === 'atraso5' && (p.status === 'pago' || p.due_date !== menos5dias)) return false;
      if (janelaFilter === 'vencidas' && (p.status === 'pago' || !p.due_date || p.due_date >= hoje)) return false;
      if (dateFrom && p.due_date < dateFrom) return false;
      if (dateTo && p.due_date > dateTo) return false;
      return true;
    });
  }, [parcelas, search, statusFilter, janelaFilter, dateFrom, dateTo, hoje, amanha, menos5dias, menos90dias, mais30dias]);

  // Crediarios com todas as parcelas pagas (status 'quitado', atualizado pelo
  // proprio handleConfirmPay/renegociacao) — usado pra so mostrar o botao de
  // "Emitir Termo de Quitacao" quando realmente nao ha mais nada em aberto
  // naquele carne (pedido pelo Carlos, 01/09/2026).
  const crediariosQuitadosIds = useMemo(
    () => new Set(crediariosResumo.filter(c => c.status === 'quitado').map(c => c.id)),
    [crediariosResumo]
  );

  const totalAberto = parcelas.filter(p => p.status !== 'pago' && !p.arquivado).reduce((s, p) => s + p.amount, 0);
  const totalVencido = parcelas.filter(p => p.status !== 'pago' && !p.arquivado && p.due_date && p.due_date < hoje).reduce((s, p) => s + p.amount, 0);
  // 14/12/2026: os cartoes separam o atraso recente (ate 1 ano, o que ainda da para cobrar) da divida antiga.
  const totalAVencer = parcelas.filter(p => p.status !== 'pago' && !p.arquivado && (!p.due_date || p.due_date >= hoje)).reduce((s, p) => s + p.amount, 0);
  const totalAtrasoRecente = parcelas.filter(p => p.status !== 'pago' && !p.arquivado && p.due_date && p.due_date < hoje && p.due_date >= menos1ano).reduce((s, p) => s + p.amount, 0);
  const totalDividaAntiga = totalVencido - totalAtrasoRecente;
  void totalAberto;
  const totalRecebidoMes = parcelas.filter(p => p.status === 'pago' && p.paid_at && p.paid_at.startsWith(hoje.slice(0,7))).reduce((s, p) => s + (p.paid_amount || p.amount), 0);

  const pagarParcela = async (p: Parcela) => {
    // 17/12/2026 (Carlos, caso Elirene): parcela que está num acordo do Feirão esperando o Pix não leva baixa aqui. A baixa
    // certa é o "Pagamento recebido" do acordo (cancela as parcelas antigas e cria o carnê do acordo com o valor com
    // desconto). Dar baixa aqui entra o valor cheio no caixa e impede o acordo de fechar.
    if (p.customer_id) {
      const { data: acs } = await supabase.from('cobranca_acordos').select('id, pix_valor, parcelas_originais')
        .eq('tenant_id', tenantId).eq('customer_id', p.customer_id).eq('status', 'aguardando_pagamento');
      const ac = (acs || []).find((a: any) => (a.parcelas_originais || []).includes(p.id));
      if (ac) {
        const pix = Number(ac.pix_valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        if (!window.confirm(`Esta parcela está no acordo do Feirão de ${p.customer_name || 'este cliente'} (Pix de ${pix}).\n\n` +
          `Se o cliente pagou o acordo, NÃO dê baixa aqui: vá em Crediário > Hoje > Acordos do Feirão e clique em "Pagamento recebido".\n\n` +
          `Dar baixa nesta parcela mesmo assim (o cliente pagou o valor cheio)?`)) return;
      }
    }
    setSelectedParcela(p);
    setPayForm({ operator_name: '', operator_pass: '', is_partial: false, paid_amount: '', partial_due_date: '', desconto: '0', payment_method: '' });
    setShowPayModal(true);
  };

  const fmtM = (n: number) => n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});

  // Trava contra clique duplo em "Confirmar Baixa": o payingSaving so liga depois
  // de conferir o operador, e nesse intervalo um 2o clique gravava o pagamento
  // de novo no Financeiro (16/10/2026: 3 parcelas com recebimento em dobro/triplo).
  const payingRef = useRef(false);
  const handleConfirmPay = async () => {
    if (payingRef.current) return;
    payingRef.current = true;
    try { await confirmarBaixa(); } finally { payingRef.current = false; }
  };

  const confirmarBaixa = async () => {
    if (payingSaving) return;
    if (!selectedParcela) return;
    const p = selectedParcela;
    if (!payForm.operator_name.trim()) { toast.error('Informe o nome do operador'); return; }
    if (!payForm.operator_pass.trim()) { toast.error('Informe a senha do operador'); return; }
    if (!payForm.payment_method) { toast.error('Selecione a forma de pagamento'); return; }
    // 17/11/2026 (caso Cristiany): a lista podia estar aberta desde antes de um acordo do Feirao fechar - a parcela ja
    // estava cancelada (coberta pelo acordo) e mesmo assim recebeu baixa. Confere a situacao atual no banco antes.
    const { data: atual } = await supabase.from('crediario_parcelas').select('status').eq('id', p.id).eq('tenant_id', tenantId).maybeSingle();
    if (atual && (atual.status === 'cancelado' || atual.status === 'pago')) {
      toast.error(atual.status === 'cancelado'
        ? 'Esta parcela foi cancelada (entrou num acordo/renegociação). Não precisa dar baixa: confira o carnê do acordo. A tela vai ser atualizada.'
        : 'Esta parcela já foi paga. A tela vai ser atualizada.', { duration: 10000 });
      load();
      return;
    }
    const { data: funcs } = await supabase.from('funcionarios').select('id,name,access_password').eq('tenant_id', tenantId).ilike('name', payForm.operator_name.trim());
    if (!funcs || funcs.length === 0) { toast.error('Funcionario nao encontrado'); return; }
    const hashedOp = await hashPassword(payForm.operator_pass.trim());
    const storedOp = String(funcs[0].access_password).trim();
    const opMatch = storedOp === hashedOp || storedOp === payForm.operator_pass.trim();
    if (!opMatch) { toast.error('Senha incorreta'); return; }
    const juros = calcJuros(p);
    const desconto = Math.max(0, parseFloat((payForm.desconto||'0').replace(',','.')) || 0);
    const total = Math.max(0, p.amount + juros - desconto);
    const pago = payForm.is_partial ? parseFloat(payForm.paid_amount.replace(',','.')) : total;
    if (payForm.is_partial && (!pago || pago <= 0 || pago >= total)) { toast.error('Valor parcial invalido'); return; }
    if (payForm.is_partial && !payForm.partial_due_date) { toast.error('Informe o vencimento do saldo'); return; }
    if (payForm.is_partial && !dataVencimentoValida(payForm.partial_due_date)) { toast.error('Vencimento do saldo invalido. Confira o ano (4 digitos, ex.: 2026).'); return; }
    setPayingSaving(true);
    try {
      const saldo = payForm.is_partial ? Math.round((total - pago) * 100) / 100 : 0;
      await supabase.from('crediario_parcelas').update({ status: 'pago', paid_at: new Date().toISOString(), paid_amount: pago, payment_method: payForm.payment_method }).eq('id', p.id);
      if (payForm.is_partial && saldo > 0) {
        const { data: novaParcelaSaldo } = await supabase.from('crediario_parcelas').insert([{ crediario_id: p.crediario_id, tenant_id: tenantId, installment_number: p.installment_number, due_date: payForm.partial_due_date, amount: saldo, status: 'aberta' }]).select('id').single();
        // Lanca o saldo restante como uma nova conta a receber em Financeiro, ja
        // vinculada a nova parcela criada acima (ver correcao de 06/09/2026 logo
        // abaixo sobre o vinculo crediario_parcela_id).
        if (novaParcelaSaldo) {
          await supabase.from('financial_transactions').insert([{ tenant_id: tenantId, type: 'receita', description: 'Parcela ' + p.installment_number + ' (saldo) - ' + p.customer_name, category: 'Crediário', amount: saldo, due_date: payForm.partial_due_date, paid_at: null, status: 'pendente', payment_method: null, crediario_parcela_id: novaParcelaSaldo.id }]);
        }
      }
      // Corrigido 06/09/2026: antes disto sempre INSERIA um lancamento novo
      // "pago" aqui, e o lancamento "pendente" original (criado na venda, em
      // VendasPage.tsx) nunca era tocado — ficava para sempre como pendente em
      // Financeiro > Contas a Receber, reaparecendo como uma "divida fantasma"
      // mesmo com a parcela ja paga/excluida no Crediario (bug relatado pela
      // Larissa, Otica Solar). Agora atualiza o lancamento ja existente, vinculado
      // via crediario_parcela_id; so insere um novo (comportamento antigo) se a
      // parcela nao tiver um lancamento vinculado — caso de parcelas criadas antes
      // desta correcao existir.
      const { data: finAtualizado } = await supabase.from('financial_transactions')
        .update({ status: 'pago', paid_at: new Date().toISOString(), amount: pago, payment_method: payForm.payment_method })
        .eq('crediario_parcela_id', p.id)
        .select('id');
      if (!finAtualizado || finAtualizado.length === 0) {
        await supabase.from('financial_transactions').insert([{ tenant_id: tenantId, type: 'receita', description: 'Parcela ' + p.installment_number + (p.renegociacao ? ' (renegociação)' : '') + ' - ' + p.customer_name, category: 'Crediário', amount: pago, due_date: hoje, paid_at: new Date().toISOString(), status: 'pago', payment_method: payForm.payment_method, crediario_parcela_id: p.id }]);
      }
      // Corrigido 22/07/2026: havia uma gravacao duplicada aqui (mesmo insert rodava 2x a cada pagamento)
      await supabase.from('baixas_log').insert([{ tenant_id: tenantId, parcela_id: p.id, customer_name: p.customer_name, installment_number: p.installment_number, amount: p.amount+calcJuros(p), paid_amount: pago, is_partial: payForm.is_partial, balance: payForm.is_partial?Math.round((p.amount+calcJuros(p)-pago)*100)/100:0, operator_name: funcs[0].name, paid_date: hoje, payment_method: payForm.payment_method, renegociacao: !!p.renegociacao }]);
      // Verificar se todas as parcelas do crediario estao pagas -> quitar
      if (!payForm.is_partial) {
        const { data: todasParcelas } = await supabase
          .from('crediario_parcelas')
          .select('id, status')
          .eq('crediario_id', p.crediario_id);
        const todasPagas = todasParcelas && todasParcelas.every(pp => pp.id === p.id || pp.status === 'pago');
        if (todasPagas) {
          await supabase.from('crediario').update({ status: 'quitado' }).eq('id', p.crediario_id);
          toast.success('Crediario quitado! Todas as parcelas foram pagas.');
        } else {
          toast.success('Parcela recebida!');
        }
      } else {
        toast.success('Pagamento parcial registrado!');
        imprimirReciboParcial(p, pago, funcs[0].name);
      }
      setShowPayModal(false);
      load();
    } catch(e: any) { toast.error(e.message || 'Erro'); }
    finally { setPayingSaving(false); }
  };

;

  const abrirWhatsApp = async (p: Parcela) => {
    const num = (p.whatsapp || '').replace(/\D/g, '');
    if (!num) { toast.error('Cliente sem WhatsApp cadastrado'); return; }
    const juros = calcJuros(p);
    const total = p.amount + juros;
    const venc = p.due_date ? new Date(p.due_date+'T00:00:00').toLocaleDateString('pt-BR') : '--';
    const diasAtraso = p.due_date ? Math.floor((new Date(hoje+'T00:00:00').getTime() - new Date(p.due_date+'T00:00:00').getTime())/86400000) : 0;

    // Busca o nome da loja na hora (mesmo padrao ja usado nos outros documentos
    // impressos deste arquivo), para nao depender de um carregamento previo que
    // poderia nao terminar a tempo e cair no texto de reserva.
    let nomeLoja = 'nossa ótica';
    let pixLoja = '';
    let cidadeLoja = '';
    // Corrigido 06/09/2026 (Achados 3 e 7 da auditoria): .single() lanca erro
    // pra tenant sem store_settings salvo ainda; .maybeSingle() so retorna
    // null. Catch agora loga em vez de engolir qualquer outro erro real.
    try {
      const { data: ss } = await supabase.from('store_settings').select('*').eq('tenant_id', tenantId).maybeSingle();
      if (ss) { nomeLoja = ss.name || ss.company_name || nomeLoja; pixLoja = (ss.pix_key || '').trim(); cidadeLoja = ss.city || ''; }
    } catch (e) { console.error('CrediarioPage: falha ao buscar store_settings', e); }

    // Debito com mais de 1 ano (365 dias): em vez da mensagem de uma parcela
    // so, usa o mesmo aviso consolidado (todas as parcelas pendentes ha mais
    // de 1 ano DESSE cliente, somadas com juros) que o robo automatico manda
    // na Secao 6 de send-whatsapp-triggers/index.ts. Pedido do Carlos em
    // 09/09/2026, apos notar que esse botao ainda mandava a mensagem antiga
    // (de uma parcela so, "atraso ha mais de 30 dias... 5 dias de prazo")
    // pra clientes com debito muito mais velho que isso.
    const dividaAntiga = diasAtraso >= 365;
    let msgTexto: string;
    let triggerType = 'cobranca_manual_local';
    let referenceId: string = p.id;
    let parcelasAfetadas: Parcela[] = [p];

    if (dividaAntiga) {
      parcelasAfetadas = parcelas.filter(x => x.customer_id === p.customer_id && x.status !== 'pago' && x.due_date &&
        Math.floor((new Date(hoje+'T00:00:00').getTime() - new Date(x.due_date+'T00:00:00').getTime())/86400000) >= 365);
      if (parcelasAfetadas.length === 0) parcelasAfetadas = [p];
      const totalConsolidado = parcelasAfetadas.reduce((s, x) => s + x.amount + calcJuros(x), 0);
      const maisAntiga = parcelasAfetadas.reduce((min, x) => (!min || (x.due_date && x.due_date < min)) ? x.due_date : min, parcelasAfetadas[0].due_date);
      const dataFmt = maisAntiga ? new Date(maisAntiga+'T00:00:00').toLocaleDateString('pt-BR') : '--';
      const valorFmt = totalConsolidado.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      const parcelasTxt = parcelasAfetadas.length === 1 ? '1 parcela' : parcelasAfetadas.length + ' parcelas';
      triggerType = spcAtivo ? 'aviso_negativacao' : 'negociacao_debito_antigo';
      referenceId = p.customer_id || p.id;

      msgTexto = spcAtivo
        ? 'Prezado(a) ' + p.customer_name + ', a ' + nomeLoja + ' informa que consta em nosso sistema um débito em aberto de ' + parcelasTxt + ' (a mais antiga vencida em ' + dataFmt + '), totalizando ' + valorFmt + '. Solicitamos a regularização no prazo de ' + PRAZO_NEGATIVACAO_DIAS + ' dias corridos a partir desta mensagem. Caso o pagamento não seja identificado até essa data, seu nome será incluído nos órgãos de proteção ao crédito (SPC/Serasa), conforme previsto em contrato e na legislação vigente. Para negociar ou tirar dúvidas, entre em contato conosco.'
        : 'Olá, ' + p.customer_name + '! Aqui é da ' + nomeLoja + '. Identificamos que o seu débito conosco está em aberto há mais de um ano (' + parcelasTxt + ', a mais antiga vencida em ' + dataFmt + '), totalizando ' + valorFmt + '. Gostaríamos muito de resolver isso da melhor forma para você: temos condições especiais de parcelamento. Pode nos chamar aqui mesmo ou ligar na loja para conversarmos?';
    } else {
      // 16/12/2026: textos com acento e 3 casos (antes, parcela com 1 a 29 dias de atraso dizia "que vai vencer em").
      const parcelaTxt = 'sua parcela ' + p.installment_number + '/' + p.total_installments +
        ' no valor de R$ ' + total.toFixed(2).replace('.',',') +
        (juros > 0 ? ' (incluindo R$ ' + juros.toFixed(2).replace('.',',') + ' de juros)' : '');
      msgTexto = diasAtraso >= 30
        ? 'Olá, ' + p.customer_name + '! Aqui é da ' + nomeLoja + '. Identificamos que ' + parcelaTxt +
          ', com vencimento em ' + venc + ', está em atraso há mais de 30 dias. Para evitar a inclusão do seu nome nos órgãos de proteção ao crédito (SPC/Serasa), pedimos que regularize o pagamento em até 5 dias. Se já pagou, pode desconsiderar esta mensagem.'
        : diasAtraso > 0
        ? 'Olá, ' + p.customer_name + '! Aqui é da ' + nomeLoja + '. ' + parcelaTxt.charAt(0).toUpperCase() + parcelaTxt.slice(1) +
          ' venceu em ' + venc + ' e ainda está em aberto. Se já pagou, pode desconsiderar esta mensagem. Qualquer dúvida, estamos à disposição!'
        : 'Olá, ' + p.customer_name + '! Aqui é da ' + nomeLoja + '. Passando para lembrar que ' + parcelaTxt +
          (diasAtraso === 0 ? ' vence hoje (' + venc + ').' : ' vence em ' + venc + '.') + ' Qualquer dúvida, estamos à disposição!';
      // Pix da parcela (mesmo codigo do carne). Pelo link do WhatsApp nao da
      // pra anexar a imagem do QR Code, entao vai o "copia e cola" no texto.
      if (pixLoja && total > 0) {
        msgTexto += '\n\nPara pagar por Pix, copie o código abaixo e cole no app do seu banco (Pix copia e cola):\n\n' + pixEMV(pixLoja, total, nomeLoja, cidadeLoja);
      }
    }

    window.open('https://wa.me/55' + num + '?text=' + encodeURIComponent(msgTexto), '_blank');

    // Registra no historico de cobrancas, ja que o sistema nao tem como saber se
    // o WhatsApp Web/app realmente foi enviado apos abrir — mas o pedido do Carlos
    // foi justamente ter esse registro com data assim que ele usa esse botao.
    // Quando e divida antiga, manda trigger_type/reference_id (customer_id) pra
    // cair no mesmo padrao usado pelo robo automatico (Secao 6) — assim o
    // cliente entra certo na lista "Aguardando negativacao manual" depois do
    // prazo, e o robo nao manda esse aviso de novo quando o WhatsApp
    // automatico for conectado.
    const agora = new Date().toISOString();
    const { data, error } = await supabase.functions.invoke('whatsapp-manage', {
      body: { action: 'log_manual_local', parcela_id: p.id, customer_id: p.customer_id, phone: num, trigger_type: triggerType, reference_id: referenceId },
    });
    if (!error && data?.ok) {
      setCobrancaLogs(m => {
        const novo = { ...m };
        parcelasAfetadas.forEach(x => { novo[x.id] = { trigger_type: triggerType, sent_at: agora, success: true }; });
        return novo;
      });
    } else {
      toast.error('WhatsApp aberto, mas não foi possível salvar no histórico. Tente marcar de novo mais tarde.');
    }
  };

  const toggleSelecionada = (id: string) => {
    setSelecionadas(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };

  const handleCobrarAuto = async (p: Parcela) => {
    if (!p.whatsapp) { toast.error('Cliente sem WhatsApp cadastrado'); return; }
    setEnviandoCobranca(s => new Set(s).add(p.id));
    try {
      // Debito com mais de 1 ano (365 dias): manda o mesmo aviso consolidado
      // (todas as parcelas pendentes ha mais de 1 ano DESSE cliente, somadas
      // com juros) que o robo automatico ja manda na Secao 6 de
      // send-whatsapp-triggers/index.ts, em vez da cobranca de uma parcela
      // so — mesmo ajuste feito em abrirWhatsApp acima, pra esse botao
      // (envio direto pelo robo) se comportar igual. Quem monta o texto
      // final e decide o tom (SPC ativo ou nao) e a Edge Function
      // whatsapp-manage (tem o dado do tenant la), por isso so mandamos os
      // dados consolidados aqui.
      const diasAtraso = p.due_date ? Math.floor((new Date(hoje+'T00:00:00').getTime() - new Date(p.due_date+'T00:00:00').getTime())/86400000) : 0;
      const dividaAntiga = diasAtraso >= 365;
      let total: number;
      let dueDateParaMsg = p.due_date;
      let qtdParcelas = 1;
      let parcelasAfetadas: Parcela[] = [p];

      if (dividaAntiga) {
        parcelasAfetadas = parcelas.filter(x => x.customer_id === p.customer_id && x.status !== 'pago' && x.due_date &&
          Math.floor((new Date(hoje+'T00:00:00').getTime() - new Date(x.due_date+'T00:00:00').getTime())/86400000) >= 365);
        if (parcelasAfetadas.length === 0) parcelasAfetadas = [p];
        total = parcelasAfetadas.reduce((s, x) => s + x.amount + calcJuros(x), 0);
        qtdParcelas = parcelasAfetadas.length;
        dueDateParaMsg = parcelasAfetadas.reduce((min, x) => (!min || (x.due_date && x.due_date < min)) ? x.due_date : min, parcelasAfetadas[0].due_date);
      } else {
        const juros = calcJuros(p);
        total = p.amount + juros;
      }

      const { data, error } = await supabase.functions.invoke('whatsapp-manage', { body: {
        action: 'send_collection', phone: p.whatsapp, customer_name: p.customer_name, amount: total,
        due_date: dueDateParaMsg, parcela_id: p.id, customer_id: p.customer_id,
        divida_antiga: dividaAntiga, qtd_parcelas: qtdParcelas,
      } });
      if (error || !data?.ok) throw new Error(data?.error || error?.message || 'Falha ao enviar cobranca');
      toast.success('Cobranca enviada para ' + p.customer_name);
      const triggerType = dividaAntiga ? (spcAtivo ? 'aviso_negativacao' : 'negociacao_debito_antigo') : 'cobranca_manual';
      setCobrancaLogs(m => {
        const novo = { ...m };
        parcelasAfetadas.forEach(x => { novo[x.id] = { trigger_type: triggerType, sent_at: new Date().toISOString(), success: true }; });
        return novo;
      });
    } catch (e: any) {
      toast.error(e.message || 'Erro ao enviar cobranca');
    } finally {
      setEnviandoCobranca(s => { const n = new Set(s); n.delete(p.id); return n; });
    }
  };

  const handleCobrarLote = async () => {
    const alvo = filtered.filter(p => selecionadas.has(p.id));
    if (alvo.length === 0) return;
    if (!confirm('Enviar cobranca automatica via WhatsApp para ' + alvo.length + ' cliente(s)?')) return;
    for (const p of alvo) {
      await handleCobrarAuto(p);
      await new Promise(r => setTimeout(r, 800));
    }
    setSelecionadas(new Set());
  };

  const exportCSV = () => {
    const rows = [['Cliente','Parcela','Valor','Juros','Total','Vencimento','Status']];
    filtered.forEach(p => {
      const j = calcJuros(p);
      rows.push([p.customer_name||'',p.installment_number+'/'+p.total_installments,p.amount.toFixed(2),j.toFixed(2),(p.amount+j).toFixed(2),p.due_date||'',p.status]);
    });
    const csv = rows.map(r => r.join(';')).join('\n');
    const a = document.createElement('a');
    a.href = 'data:text/csv;charset=utf-8,\uFEFF' + encodeURIComponent(csv);
    a.download = 'crediario.csv'; a.click();
  };

  // Geração dos documentos imprimíveis de crediário (recibo de parcela
  // individual, carnê completo) — lógica movida pra ./crediario/crediarioDocumentos.ts
  // pra este arquivo não ficar tão grande. Comportamento idêntico ao de antes,
  // só passando `tenantId` explicitamente em vez de via closure.
  const imprimirCarneIndividual = (p: Parcela) => {
    if (p.status !== 'pago') { toast.error('O recibo só pode ser impresso depois de dar baixa na parcela.'); return; }
    imprimirCarneIndividualDoc(p, tenantId);
  };
  const imprimirCarneCompleto = (p: Parcela) => imprimirCarneCompletoDoc(p, tenantId);
  // Emite o Termo de Quitacao Total do carne — so faz sentido pra um crediario
  // que ja esta com todas as parcelas pagas (ver crediariosQuitadosIds abaixo).
  const imprimirQuitacaoCrediario = (crediarioId: string) => imprimirQuitacaoCrediarioDoc(crediarioId, tenantId);
  const payModal = showPayModal && selectedParcela ? (
    <div style={{position:'fixed',top:0,left:0,width:'100vw',height:'100vh',background:'rgba(0,0,0,0.85)',zIndex:99999,display:'flex',alignItems:'center',justifyContent:'center'}}>
      <div style={{background:'var(--card,#1e2130)',borderRadius:12,padding:28,width:'100%',maxWidth:460,boxShadow:'0 20px 60px rgba(0,0,0,0.5)',border:'1px solid rgba(255,255,255,0.08)'}}
        onClick={e=>e.stopPropagation()}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16}}>
          <h2 style={{fontSize:16,fontWeight:700,margin:0}}>Receber Parcela</h2>
          <button onClick={()=>setShowPayModal(false)} style={{background:'none',border:'none',cursor:'pointer',color:'var(--text-muted,#888)',padding:4}}><X size={18}/></button>
        </div>
        <div style={{background:'rgba(255,255,255,0.05)',borderRadius:8,padding:12,marginBottom:16,fontSize:13}}>
          {selectedParcela.renegociacao && (
            <div style={{background:'rgba(99,102,241,.15)',border:'1px solid rgba(99,102,241,.4)',color:'#a5b4fc',borderRadius:8,padding:'6px 10px',marginBottom:8,fontWeight:700,fontSize:12}}>
              🔁 RENEGOCIAÇÃO — esta parcela é de um acordo de renegociação de dívida, não do carnê original da venda.
            </div>
          )}
          <div style={{fontWeight:600,fontSize:14}}>{selectedParcela.customer_name}</div>
          <div style={{color:'var(--text-muted,#888)',marginTop:2}}>{selectedParcela.renegociacao ? 'Parcela da renegociação' : 'Parcela'} {selectedParcela.installment_number} &mdash; Venc: {selectedParcela.due_date ? new Date(selectedParcela.due_date+'T00:00:00').toLocaleDateString('pt-BR') : '--'}</div>
          <div style={{fontSize:22,fontWeight:700,color:'#6366f1',marginTop:6}}>{fmtM(selectedParcela.amount + calcJuros(selectedParcela))}</div>
        </div>
        <div style={{marginBottom:14}}>
          <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:6}}>Valor Recebido (R$)</label>
          <input className="form-input" value={payForm.is_partial ? payForm.paid_amount : (Math.max(0, selectedParcela.amount + calcJuros(selectedParcela) - (parseFloat((payForm.desconto||'0').replace(',','.')) || 0))).toFixed(2).replace('.',',')}
            onChange={e=>setPayForm(f=>({...f,paid_amount:e.target.value}))} readOnly={!payForm.is_partial} style={{marginBottom:10}}/>
          <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:6}}>Data do Pagamento</label>
          <input className="form-input" type="date" value={payForm.partial_due_date || hoje}
            onChange={e=>setPayForm(f=>({...f,partial_due_date:e.target.value}))}/>
        </div>
        <div style={{marginBottom:14}}>
          <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:6}}>Forma de Pagamento *</label>
          <div style={{display:'flex',gap:8}}>
            {[['dinheiro','Dinheiro'],['cartao','Cartao'],['pix','Pix']].map(([val,label]) => (
              <button key={val} type="button" onClick={()=>setPayForm(f=>({...f,payment_method:val}))}
                style={{flex:1,padding:'8px 10px',borderRadius:8,border:payForm.payment_method===val?'2px solid #6366f1':'1px solid var(--border)',background:payForm.payment_method===val?'rgba(99,102,241,.15)':'transparent',color:payForm.payment_method===val?'#6366f1':'var(--text-muted,#888)',fontSize:13,fontWeight:600,cursor:'pointer'}}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div style={{marginBottom:14}}>
          <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:6,color:'#22c55e'}}>Desconto (R$)</label>
          <input className="form-input" type="number" min="0" step="0.01" value={payForm.desconto}
            onChange={e=>setPayForm(f=>({...f,desconto:e.target.value}))}
            placeholder="0,00" style={{borderColor:'rgba(34,197,94,.3)'}}/>
        </div>
        <label style={{display:'flex',alignItems:'center',gap:8,marginBottom:14,fontSize:13,cursor:'pointer'}}>
          <input type="checkbox" checked={payForm.is_partial} onChange={e=>setPayForm(f=>({...f,is_partial:e.target.checked}))} style={{width:16,height:16}}/>
          Pagamento Parcial
        </label>
        {payForm.is_partial && (
          <div style={{marginBottom:14,padding:12,background:'rgba(234,179,8,0.1)',borderRadius:8}}>
            <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:6}}>Valor pago *</label>
            <input className="form-input" placeholder="0,00" value={payForm.paid_amount} onChange={e=>setPayForm(f=>({...f,paid_amount:e.target.value}))} style={{marginBottom:10}}/>
            <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:6}}>Vencimento do saldo *</label>
            <input className="form-input" type="date" value={payForm.partial_due_date} onChange={e=>setPayForm(f=>({...f,partial_due_date:e.target.value}))}/>
            {payForm.paid_amount && parseFloat(payForm.paid_amount.replace(',','.')) > 0 && (
              <div style={{marginTop:10,padding:10,background:'rgba(234,179,8,0.15)',borderRadius:8,fontSize:13}}>
                <div style={{display:'flex',justifyContent:'space-between'}}>
                  <span>Valor total da parcela:</span>
                  <span style={{fontWeight:600}}>{fmtM(selectedParcela.amount + calcJuros(selectedParcela))}</span>
                </div>
                <div style={{display:'flex',justifyContent:'space-between',marginTop:4}}>
                  <span>Valor recebido:</span>
                  <span style={{fontWeight:600,color:'#22c55e'}}>{fmtM(parseFloat(payForm.paid_amount.replace(',','.')))}</span>
                </div>
                <div style={{display:'flex',justifyContent:'space-between',marginTop:4,borderTop:'1px solid rgba(255,255,255,0.1)',paddingTop:6}}>
                  <span style={{fontWeight:700}}>Saldo restante:</span>
                  <span style={{fontWeight:700,color:'#f59e0b'}}>{fmtM(Math.max(0, selectedParcela.amount + calcJuros(selectedParcela) - parseFloat(payForm.paid_amount.replace(',','.'))))}</span>
                </div>
              </div>
            )}
          </div>
        )}
        <div style={{borderTop:'1px solid rgba(255,255,255,0.1)',paddingTop:14,marginBottom:16}}>
          <div style={{display:'flex',alignItems:'center',gap:6,marginBottom:10,fontSize:12,color:'var(--text-muted,#888)'}}><Lock size={12}/> Autorização do Operador</div>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10}}>
            <div>
              <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:6}}><User size={11} style={{marginRight:3,verticalAlign:'middle'}}/> Nome *</label>
              <input className="form-input" placeholder="Nome do funcionário" value={payForm.operator_name} onChange={e=>setPayForm(f=>({...f,operator_name:e.target.value}))}/>
            </div>
            <div>
              <label style={{display:'block',fontSize:12,fontWeight:600,marginBottom:6}}><Lock size={11} style={{marginRight:3,verticalAlign:'middle'}}/> Senha *</label>
              <input className="form-input" type="password" placeholder="••••••" value={payForm.operator_pass} onChange={e=>setPayForm(f=>({...f,operator_pass:e.target.value}))}/>
            </div>
          </div>
        </div>
        <div style={{display:'flex',gap:10}}>
          <button className="btn btn-secondary" onClick={()=>setShowPayModal(false)} style={{flex:1}}>Cancelar</button>
          <button className="btn btn-primary" onClick={handleConfirmPay} disabled={payingSaving} style={{flex:1}}>{payingSaving ? 'Processando...' : 'Confirmar Baixa'}</button>
        </div>
      </div>
    </div>
  ) : null;

  // Modal de Renegociacao
  const parcelasDoCarneRenegociando = renegociando ? parcelas.filter(p => p.crediario_id === renegociando && p.status !== 'pago') : [];
  const totalRenegociando = parcelasDoCarneRenegociando.reduce((s, p) => s + p.amount, 0);
  const clienteRenegociando = parcelasDoCarneRenegociando[0]?.customer_name || '';

  const handleSaveDate = async (parcelaId: string) => {
    if (parcelaActionRef.current) return;
    if (!newDate) { toast.error('Informe a nova data'); return; }
    if (!dataVencimentoValida(newDate)) { toast.error('Data invalida. Confira o ano (4 digitos, ex.: 2026).'); return; }
    parcelaActionRef.current = true;
    try {
      const { error } = await supabase.from('crediario_parcelas').update({ due_date: newDate }).eq('id', parcelaId);
      if (error) { toast.error('Erro ao salvar data'); return; }
      // Mantem o vencimento em sincronia com o lancamento espelhado em Financeiro
      // (so mexe se ainda estiver pendente, pra nao alterar um lancamento ja pago).
      await supabase.from('financial_transactions').update({ due_date: newDate }).eq('crediario_parcela_id', parcelaId).eq('status', 'pendente');
      toast.success('Data atualizada!');
      setEditingDateParcela(null);
      setNewDate('');
      load();
    } finally {
      parcelaActionRef.current = false;
    }
  };

  const handleSaveValue = async (id: string) => {
    if (parcelaActionRef.current) return;
    const val = parseFloat(newValue.replace(',','.'));
    if (isNaN(val) || val <= 0) { toast.error('Valor invalido'); return; }
    parcelaActionRef.current = true;
    try {
      const { error } = await supabase.from('crediario_parcelas').update({ amount: val }).eq('id', id);
      if (error) { toast.error('Erro ao salvar valor'); return; }
      // Mesma logica da data acima: mantem o valor em sincronia com o lancamento
      // espelhado em Financeiro, so enquanto ele ainda estiver pendente.
      await supabase.from('financial_transactions').update({ amount: val }).eq('crediario_parcela_id', id).eq('status', 'pendente');
      toast.success('Valor atualizado!');
      setEditingValueParcela(null);
      setNewValue('');
      load();
    } finally {
      parcelaActionRef.current = false;
    }
  };
  const handleRenego = async (crediarioId: string) => {
    const { data: existing } = await supabase.from('crediario').select('id,total_amount,installments,created_at,status,notes').eq('tenant_id', tenantId).like('notes', 'Renegociacao:'+crediarioId).maybeSingle();
    if (existing) {
      const { data: origP } = await supabase.from('crediario_parcelas').select('*').eq('crediario_id', crediarioId).order('installment_number', { ascending: true });
      const { data: novoP } = await supabase.from('crediario_parcelas').select('*').eq('crediario_id', existing.id).order('installment_number', { ascending: true });
      setRenegoSummary({ original: origP||[], novo: novoP||[], cred: existing });
    } else {
      setRenegociando(crediarioId);
    }
  };

  const confirmarRenegociacao = async () => {
    if (renegoSaving) return;
    if (!renegociando) return;
    const novoValor = parseFloat(renego.novoValor.replace(',', '.'));
    const numP = parseInt(renego.numParcelas);
    if (!novoValor || novoValor <= 0) { toast.error('Informe o novo valor total'); return; }
    if (!numP || numP <= 0) { toast.error('Informe o numero de parcelas'); return; }
    if (!renego.dataInicio) { toast.error('Informe a data da primeira parcela'); return; }
    if (!dataVencimentoValida(renego.dataInicio)) { toast.error('Data da primeira parcela invalida. Confira o ano (4 digitos, ex.: 2026).'); return; }
    const valorParcela = novoValor / numP;

    setRenegoSaving(true);
    try {
      // Criar novo crediario
      const { data: novoCred, error: credErr } = await supabase.from('crediario').insert([{
        tenant_id: tenantId,
        customer_id: parcelasDoCarneRenegociando[0]?.customer_id || null,
        customer_name: clienteRenegociando,
        total_amount: novoValor,
        installments: numP,
        status: 'ativo',
        notes: 'Renegociacao:' + renegociando,
        sale_id: null,
      }]).select().single();
      if (credErr || !novoCred) { toast.error('Erro ao criar renegociacao'); return; }

      // Criar novas parcelas
      const novasParcelas: { crediario_id: string; tenant_id: string | null; installment_number: number; due_date: string; amount: number; status: string }[] = [];
      const dtBase = new Date(renego.dataInicio + 'T12:00:00');
      for (let i = 0; i < numP; i++) {
        const dt = somarMeses(dtBase, i);
        novasParcelas.push({
          crediario_id: novoCred.id,
          tenant_id: tenantId,
          installment_number: i + 1,
          due_date: dt.toISOString().split('T')[0],
          amount: parseFloat(valorParcela.toFixed(2)),
          status: 'pendente',
        });
      }
      const { data: novasParcelasInseridas, error: parcErr } = await supabase.from('crediario_parcelas').insert(novasParcelas).select('id, installment_number');
      // Sem parcelas, o carne novo ficaria vazio e o original seria
      // cancelado/quitado logo abaixo — a divida sumiria. Desfaz e avisa.
      if (parcErr || !novasParcelasInseridas || novasParcelasInseridas.length === 0) {
        await supabase.from('crediario').delete().eq('id', novoCred.id);
        toast.error('Não foi possível criar as parcelas da renegociação (' + (parcErr?.message || 'erro desconhecido') + '). Nada foi alterado no carnê original.', { duration: 12000 });
        return;
      }

      // Corrigido 06/09/2026: o carne renegociado nunca era lancado em
      // Financeiro > Contas a Receber (so o carne original aparecia por la, e
      // ficava por conta do proximo bloco abaixo). Lanca as novas parcelas ja
      // vinculadas via crediario_parcela_id, igual ao que VendasPage.tsx faz numa
      // venda nova.
      if (novasParcelasInseridas && novasParcelasInseridas.length > 0) {
        const finRowsRenego = novasParcelasInseridas
          .slice().sort((a: any, b: any) => a.installment_number - b.installment_number)
          .map((np: any) => ({
            tenant_id: tenantId, type: 'receita',
            description: 'Crediário (renegociado) — Parcela ' + np.installment_number + '/' + numP + (clienteRenegociando ? ' — ' + clienteRenegociando : ''),
            category: 'Crediário', amount: novasParcelas[np.installment_number - 1].amount,
            due_date: novasParcelas[np.installment_number - 1].due_date, paid_at: null, status: 'pendente', payment_method: 'crediario',
            crediario_parcela_id: np.id,
          }));
        await supabase.from('financial_transactions').insert(finRowsRenego);
      }

      // Tratar carne original — e o lancamento correspondente em Financeiro, que
      // ate esta correcao NUNCA era tocado aqui: renegociar ou cancelar um carne
      // no Crediario nao tirava a divida original de Financeiro > Contas a
      // Receber, que continuava pendente pra sempre mesmo com o carne renegociado
      // (o "Renego" e a unica acao da tela que recria um carne — bug relatado
      // pela Larissa, Otica Solar: a notificacao reaparecia mesmo apos excluir/
      // recriar, e o carne antigo sumia do Crediario por estar cancelado).
      const idsParcelasOriginaisRenego = parcelasDoCarneRenegociando.map(p => p.id);
      if (renego.destino === 'cancelar') {
        await supabase.from('crediario').update({ status: 'cancelado' }).eq('id', renegociando);
        await supabase.from('crediario_parcelas').update({ status: 'cancelado' }).eq('crediario_id', renegociando).neq('status', 'pago');
        if (idsParcelasOriginaisRenego.length > 0) {
          await supabase.from('financial_transactions').delete().in('crediario_parcela_id', idsParcelasOriginaisRenego).eq('status', 'pendente');
        }
      } else if (renego.destino === 'quitado') {
        await supabase.from('crediario').update({ status: 'quitado' }).eq('id', renegociando);
        await supabase.from('crediario_parcelas').update({ status: 'pago', paid_at: hoje }).eq('crediario_id', renegociando).neq('status', 'pago');
        if (idsParcelasOriginaisRenego.length > 0) {
          await supabase.from('financial_transactions').update({ status: 'pago', paid_at: new Date().toISOString() }).in('crediario_parcela_id', idsParcelasOriginaisRenego).eq('status', 'pendente');
        }
      }

      toast.success('Renegociacao criada com sucesso!');
      setRenegociando(null);
      setRenego({ novoValor:'', numParcelas:'1', dataInicio:'', destino:'cancelar' });
      load();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao renegociar');
    } finally {
      setRenegoSaving(false);
    }
  };

  return (
    <div>
      {payModal}
      <div className="page-header">
        <div>
          <h1 className="page-title" style={{ display:'flex', alignItems:'center', gap:8 }}>
            <CreditCard size={22}/> Crediario
          </h1>
          <p className="page-sub">Controle de parcelas e cobranças</p>
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <button className="btn btn-secondary" onClick={exportCSV}><Download size={15}/> Exportar</button>
        </div>
      </div>

      <div style={{ display:'flex', gap:0, marginBottom:20, borderBottom:'2px solid rgba(255,255,255,.1)', flexWrap:'wrap' }}>
        {([
          ...(cobrancaNova ? [['hoje', 'Hoje']] : []),
          ['parcelas', 'Parcelas'],
          ['antigas', 'Dívidas antigas'],
          ...(cobrancaNova ? [['resultado', 'Resultado']] : []),
        ] as [typeof aba, string][]).map(([v, label]) => (
          <button key={v} onClick={()=>irPara(v)} style={{ padding:'10px 20px', border:'none', cursor:'pointer', fontWeight:600, fontSize:13, background: aba===v?'#6366f1':'transparent', color: aba===v?'white':'rgba(255,255,255,.5)', borderRadius:'6px 6px 0 0' }}>
            {label}{v === 'hoje' && respostasPendentes > 0 && <span style={{ marginLeft:6, background:'#ef4444', color:'#fff', borderRadius:10, padding:'1px 7px', fontSize:11 }}>{respostasPendentes}</span>}
          </button>
        ))}
      </div>

      {aba === 'resultado' && cobrancaNova && tenantId && <PainelCobranca tenantId={tenantId}/>}
      {aba === 'hoje' && cobrancaNova && tenantId && <CobrancaHoje tenantId={tenantId} onVerCliente={(nome)=>{ setSearch(nome); irPara('parcelas'); }}/>}

      {aba === 'parcelas' && (<>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))', gap:16, marginBottom:8 }}>
        <div className="card" style={{ padding:20 }}>
          <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:4 }}>A receber (em dia)</div>
          <div style={{ fontSize:26, fontWeight:800 }}>{formatBRL(totalAVencer)}</div>
        </div>
        <div className="card" style={{ padding:20 }}>
          <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:4 }}>Atrasado (até 1 ano)</div>
          <div style={{ fontSize:26, fontWeight:800, color: totalAtrasoRecente > 0 ? '#f87171' : undefined }}>{formatBRL(totalAtrasoRecente)}</div>
        </div>
        <div className="card" style={{ padding:20 }}>
          <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:4 }}>Recebido no mês</div>
          <div style={{ fontSize:26, fontWeight:800 }}>{formatBRL(totalRecebidoMes)}</div>
        </div>
      </div>
      {totalDividaAntiga > 0 && (
        <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:18 }}>
          Dívida antiga (mais de 1 ano): {formatBRL(totalDividaAntiga)} · <a style={{ color:'#a5b4fc', cursor:'pointer' }} onClick={()=>irPara('antigas')}>ver em Dívidas antigas</a>
        </div>
      )}

      <div style={{ display:'flex', gap:10, marginBottom: verFiltros ? 10 : 12, flexWrap:'wrap', alignItems:'center' }}>
        {selecionadas.size > 0 && (
          <button onClick={handleCobrarLote} className="btn" style={{ background:'#ef4444', color:'#fff', display:'flex', alignItems:'center', gap:6 }}>
            <Send size={14}/> Cobrar Selecionados ({selecionadas.size})
          </button>
        )}
        <div className="search-bar" style={{ flex:1, minWidth:220 }}>
          <Search size={15}/>
          <input className="form-input" placeholder="Buscar por nome, CPF ou telefone..." value={search} onChange={e=>setSearch(e.target.value)}/>
        </div>
        <button className="btn btn-secondary" onClick={()=>setVerFiltros(!verFiltros)}>Filtros ▾{(statusFilter || dateFrom || dateTo || janelaFilter !== 'recentes') ? ' •' : ''}</button>
      </div>

      {verFiltros && (<>
        <div style={{ display:'flex', gap:10, marginBottom:10, flexWrap:'wrap', alignItems:'center' }}>
          <select className="form-input" style={{ width:160 }} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
            <option value="">Todos os status</option>
            <option value="vencida">Vencidas</option>
            <option value="aberta">Abertas</option>
            <option value="pago">Pagas</option>
          </select>
          <span style={{ fontSize:13, color:'var(--text-muted)' }}>Vencimento de</span>
          <input type="date" className="form-input" style={{ width:150 }} value={dateFrom} onChange={e=>setDateFrom(e.target.value)} placeholder="De"/>
          <span style={{ fontSize:13, color:'var(--text-muted)' }}>até</span>
          <input type="date" className="form-input" style={{ width:150 }} value={dateTo} onChange={e=>setDateTo(e.target.value)} placeholder="Ate"/>
        </div>
        <div style={{ display:'flex', gap:8, marginBottom:16, flexWrap:'wrap' }}>
          {[
            { v:'recentes', label:'Recentes' },
            { v:'', label:'Todas' },
            { v:'antes5', label:'Vence amanhã' },
            { v:'hoje', label:'Vence hoje' },
            { v:'atraso5', label:'Venceu há 5 dias' },
            { v:'vencidas', label:'Todas vencidas' },
          ].map(j => (
            <button key={j.v} onClick={()=>setJanelaFilter(j.v)}
              style={{
                padding:'6px 14px', borderRadius:20, fontSize:12, fontWeight:600, cursor:'pointer',
                border: '1px solid ' + (janelaFilter===j.v ? '#6366f1' : 'var(--border)'),
                background: janelaFilter===j.v ? 'rgba(99,102,241,.15)' : 'none',
                color: janelaFilter===j.v ? '#6366f1' : 'var(--text-muted)',
              }}>
              {j.label}
            </button>
          ))}
        </div>
      </>)}
      {janelaFilter === 'recentes' && !search.trim() && !dateFrom && !dateTo && !statusFilter && (
        <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:12 }}>
          Mostrando atrasos de até 90 dias e o que vence nos próximos 30 dias · <a style={{ color:'#a5b4fc', cursor:'pointer' }} onClick={()=>setJanelaFilter('')}>ver todas</a>
        </div>
      )}

      {loading ? <div className="empty-state"><p>Carregando...</p></div> :
        filtered.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon"><CreditCard size={40}/></div>
            <h3>Nenhuma parcela encontrada.</h3>
            {parcelas.length === 0 && !loading && <div style={{marginTop:12, padding:"10px 16px", background:"rgba(239,68,68,.1)", border:"1px solid rgba(239,68,68,.3)", borderRadius:8, color:"#f87171", fontSize:13}}>⚠️ Nenhum dado carregado. Se isso for inesperado, faça logout e login novamente ou contate o suporte.</div>}
          </div>
        ) : (
          <div className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th style={{ textAlign:'center', width:30 }}></th>
              <th style={{ textAlign:'left' }}>Cliente</th>
                    <th style={{ textAlign:'center' }}>Parcela</th>
                    <th style={{ textAlign:'right' }}>Valor</th>
                    <th style={{ textAlign:'center' }}>Vencimento</th>
                    <th style={{ textAlign:'center' }}>Juros</th>
                    <th style={{ textAlign:'center' }}>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice((pagina-1)*POR_PAGINA, pagina*POR_PAGINA).map(p => {
                    const juros = calcJuros(p);
                    const vencida = p.status !== 'pago' && p.due_date && p.due_date < hoje;
            const diasAtraso = p.due_date ? Math.floor((new Date(hoje+'T00:00:00').getTime() - new Date(p.due_date+'T00:00:00').getTime())/86400000) : 0;
            // Botao manual liberado para qualquer parcela pendente com vencimento definido -
            // e o botao de seguranca para cobrir os casos em que a automacao falhar ou pular.
            const podeCobrarAuto = p.status !== 'pago' && !!p.due_date;
                    const pago = p.status === 'pago';
                    const cobranca = cobrancaLogs[p.id];
                    return (
                      <tr key={p.id}>
                <td style={{ textAlign:'center' }}>{podeCobrarAuto && (<input type="checkbox" checked={selecionadas.has(p.id)} onChange={()=>toggleSelecionada(p.id)} />)}</td>
                        <td>
                          <div style={{ fontWeight:600 }}>{p.customer_name}{p.renegociacao && <span title="Parcela de um carnê de renegociação de dívida" style={{display:'inline-block',marginLeft:6,padding:'1px 8px',borderRadius:20,fontSize:10,fontWeight:700,background:'rgba(99,102,241,.15)',color:'#818cf8',border:'1px solid rgba(99,102,241,.4)',verticalAlign:'middle'}}>🔁 RENEGOCIAÇÃO</span>}</div>
                          {p.nome_no_carne && <div style={{ fontSize:11, color:'var(--text-muted)' }}>no carnê: {p.nome_no_carne}</div>}
                        </td>
                        <td style={{ textAlign:'center', fontWeight:700, color:'#6366f1' }}>
                          {p.installment_number}/{p.total_installments}
                        </td>
                        <td style={{ textAlign:'right', fontWeight:700 }}>
                          {editingValueParcela===p.id?(<div style={{display:'flex',alignItems:'center',gap:4,justifyContent:'flex-end'}}><input type="number" step="0.01" value={newValue} onChange={e=>setNewValue(e.target.value)} style={{width:80,fontSize:11,padding:'2px 4px',border:'1px solid var(--border)',borderRadius:4,background:'var(--surface-2)',color:'var(--text-primary)'}}/><button onClick={()=>handleSaveValue(p.id)} style={{fontSize:10,padding:'2px 6px',background:'#22c55e',color:'white',border:'none',borderRadius:4,cursor:'pointer'}}>OK</button><button onClick={()=>setEditingValueParcela(null)} style={{fontSize:10,padding:'2px 4px',background:'#ef4444',color:'white',border:'none',borderRadius:4,cursor:'pointer'}}>X</button></div>):(<span>{(pago && p.paid_amount != null && Math.abs(p.paid_amount - p.amount) > 0.01 ? formatBRL(p.paid_amount) : formatBRL(p.amount))}</span>)}
                        </td>
 <td style={{ textAlign:'center' }}>
   <div style={{display:'flex',alignItems:'center',gap:4,justifyContent:'center'}}>
     {editingDateParcela === p.id ? (
       <div style={{display:'flex',alignItems:'center',gap:4}}><input type="date" value={newDate} onChange={e=>setNewDate(e.target.value)} style={{fontSize:11,padding:'2px 4px',border:'1px solid var(--border)',borderRadius:4,background:'var(--surface-2)',color:'var(--text-primary)'}}/><button onClick={()=>handleSaveDate(p.id)} style={{fontSize:10,padding:'2px 6px',background:'#22c55e',color:'white',border:'none',borderRadius:4,cursor:'pointer'}}>OK</button><button onClick={()=>setEditingDateParcela(null)} style={{fontSize:10,padding:'2px 4px',background:'#ef4444',color:'white',border:'none',borderRadius:4,cursor:'pointer'}}>X</button></div>
     ) : (<><span style={{color:vencida?'#f87171':'inherit',fontWeight:vencida?700:400}}>{p.due_date?new Date(p.due_date+'T00:00:00').toLocaleDateString('pt-BR'):'--'}</span></>)}
   </div>
 </td>
 <td style={{ textAlign:'center' }}>
                          {juros > 0 ? (
                            <span style={{ color:'#f87171', fontWeight:700, fontSize:12 }}>+{formatBRL(juros)}</span>
                          ) : <span style={{ color:'var(--text-muted)', fontSize:12 }}>--</span>}
                        </td>
                        <td style={{ textAlign:'center' }}>
                          {pago ? (
                            <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:2 }}>
                              <span style={{ fontSize:11, fontWeight:700, padding:'3px 10px', borderRadius:20, background:'rgba(34,197,94,.15)', color:'#22c55e' }}>Paga</span>
                              {p.paid_at && (
                                <span style={{ fontSize:10, color:'var(--text-muted)' }}>
                                  em {new Date(p.paid_at).toLocaleDateString('pt-BR')}
                                </span>
                              )}
                              {p.payment_method && (
                                <span style={{ fontSize:10, color:'#6366f1', fontWeight:600 }}>
                                  {({ dinheiro: 'Dinheiro', cartao: 'Cartao', pix: 'Pix' } as Record<string,string>)[p.payment_method] || p.payment_method}
                                </span>
                              )}
                            </div>
                          ) : vencida ? (
                            <span style={{ fontSize:11, fontWeight:700, padding:'3px 10px', borderRadius:20, background:'rgba(248,113,113,.15)', color:'#f87171' }}>Vencida</span>
                          ) : (
                            <span style={{ fontSize:11, fontWeight:700, padding:'3px 10px', borderRadius:20, background:'rgba(99,102,241,.15)', color:'#6366f1' }}>Aberta</span>
                          )}
                          {!pago && cobranca && (
                            <div style={{ marginTop:4, display:'flex', flexDirection:'column', alignItems:'center', gap:1 }}>
                              <span style={{ fontSize:10, fontWeight:600, color: cobranca.success ? '#25D366' : '#f87171' }} title={cobranca.error_message || ''}>
                                {cobranca.success ? '✓' : '✗'} {JANELA_LABELS[cobranca.trigger_type] || cobranca.trigger_type}
                              </span>
                              <span style={{ fontSize:9, color:'var(--text-muted)' }}>
                                {new Date(cobranca.sent_at).toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ display:'flex', gap:5, alignItems:'center', position:'relative' }}>
                            {!pago ? (
                              <button onClick={() => pagarParcela(p)} title="Dar baixa nesta parcela"
                                style={{ background:'rgba(34,197,94,.1)', border:'1px solid rgba(34,197,94,.3)', borderRadius:7, padding:'5px 10px', cursor:'pointer', color:'#22c55e', display:'flex', alignItems:'center', gap:4, fontSize:12, fontWeight:600, whiteSpace:'nowrap' }}>
                                <CheckCircle size={14}/> Dar baixa
                              </button>
                            ) : (
                              <button onClick={() => imprimirCarneIndividual(p)} title="Comprovante de pagamento desta parcela"
                                style={{ background:'transparent', border:'1px solid var(--border)', borderRadius:7, padding:'5px 8px', cursor:'pointer', color:'var(--text-muted)', display:'flex', alignItems:'center' }}>
                                <Receipt size={14}/>
                              </button>
                            )}
                            <button onClick={() => abrirWhatsApp(p)} title="Cobrar pelo WhatsApp"
                              style={{ background:'transparent', border:'1px solid var(--border)', borderRadius:7, padding:'5px 8px', cursor:'pointer', color:'#25D366', display:'flex', alignItems:'center' }}>
                              <MessageCircle size={14}/>
                            </button>
                            <button onClick={() => setMenuParcela(menuParcela === p.id ? null : p.id)} title="Mais opções"
                              style={{ background:'transparent', border:'1px solid var(--border)', borderRadius:7, padding:'3px 10px', cursor:'pointer', color:'var(--text-muted)', fontSize:16, lineHeight:1 }}>⋯</button>
                            {menuParcela === p.id && (<>
                              <div onClick={() => setMenuParcela(null)} style={{ position:'fixed', inset:0, zIndex:40 }}/>
                              <div style={{ position:'absolute', right:0, top:'100%', marginTop:4, zIndex:41, background:'var(--surface, #1e293b)', border:'1px solid var(--border)', borderRadius:8, padding:4, minWidth:220, boxShadow:'0 8px 24px rgba(0,0,0,.4)' }}>
                                {([
                                  podeCobrarAuto && [cobranca ? 'Enviar cobrança de novo' : 'Enviar cobrança (robô)', () => handleCobrarAuto(p)],
                                  !pago && ['Alterar valor', () => { setEditingValueParcela(p.id); setNewValue(String(p.amount)); }],
                                  !pago && ['Alterar vencimento', () => { setEditingDateParcela(p.id); setNewDate(p.due_date || ''); }],
                                  ['Imprimir carnê completo', () => imprimirCarneCompleto(p)],
                                  pago && crediariosQuitadosIds.has(p.crediario_id) && ['Termo de quitação', () => imprimirQuitacaoCrediario(p.crediario_id)],
                                  !pago && [renegociados.has(p.crediario_id) ? 'Renegociar de novo' : 'Renegociar carnê', () => handleRenego(p.crediario_id)],
                                  pago && ['Desfazer pagamento', async () => {
                                if (!confirm('Desmarcar pagamento desta parcela?')) return;
                                await supabase.from('crediario_parcelas').update({ status:'pendente', paid_at:null, paid_amount:null }).eq('id', p.id);
                                // Reflete o desfazimento no lancamento correspondente de Financeiro
                                // (mesmo vinculo crediario_parcela_id da correcao de 06/09/2026 acima),
                                // voltando o valor para o original da parcela (sem juros/desconto do
                                // pagamento que foi desfeito).
                                await supabase.from('financial_transactions').update({ status:'pendente', paid_at:null, amount: p.amount }).eq('crediario_parcela_id', p.id);
                                // 23/10/2026: tambem tira a baixa da aba Baixas e reabre o carne
                                // se ele tinha ficado "quitado" com esse pagamento.
                                await supabase.from('baixas_log').delete().eq('tenant_id', tenantId).eq('parcela_id', p.id);
                                await supabase.from('crediario').update({ status:'ativo' }).eq('id', p.crediario_id).eq('status', 'quitado');
                                toast.success('Parcela desmarcada'); load();
                              }, true],
                                  !pago && ['Excluir parcela', async () => {
                                if (!confirm('Excluir esta parcela permanentemente?')) return;
                                // Corrigido 06/09/2026: excluir a parcela aqui nunca excluia o
                                // lancamento espelhado em financial_transactions (Financeiro >
                                // Contas a Receber) — ele ficava orfao e continuava aparecendo como
                                // divida pendente pra sempre, mesmo com a parcela ja excluida daqui
                                // (bug relatado pela Larissa, Otica Solar). Usa o vinculo
                                // crediario_parcela_id criado em VendasPage.tsx.
                                await supabase.from('financial_transactions').delete().eq('crediario_parcela_id', p.id);
                                await supabase.from('crediario_parcelas').delete().eq('id', p.id);
                                toast.success('Parcela excluida'); load();
                              }, true],
                                ].filter(Boolean) as [string, () => void, boolean?][]).map(([label, acao, perigo]) => (
                                  <button key={label} disabled={label.startsWith('Enviar') && enviandoCobranca.has(p.id)} onClick={() => { setMenuParcela(null); acao(); }}
                                    style={{ display:'block', width:'100%', textAlign:'left', padding:'8px 12px', background:'none', border:'none', borderRadius:6, cursor:'pointer', fontSize:13, color: perigo ? '#f87171' : 'var(--text-primary, #fff)' }}
                                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,.06)')} onMouseLeave={e => (e.currentTarget.style.background = 'none')}>
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </>)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ padding:'10px 16px', fontSize:13, color:'var(--text-muted)', borderTop:'1px solid var(--border)' }}>
              {filtered.length} parcela(s) no total — Pag. {pagina}/{Math.ceil(filtered.length/POR_PAGINA)}
        <div style={{ display:'flex', gap:8, marginTop:8, alignItems:'center', flexWrap:'wrap' }}>
          <button onClick={() => setPagina(p => Math.max(1,p-1))} disabled={pagina===1} style={{ padding:'4px 12px', borderRadius:6, border:'1px solid var(--border)', background:pagina===1?'transparent':'var(--primary)', color:pagina===1?'var(--text-muted)':'#fff', cursor:pagina===1?'not-allowed':'pointer', fontSize:12 }}>← Ant</button>
          {Array.from({length:Math.ceil(filtered.length/POR_PAGINA)},(_,i)=>i+1).filter(n=>Math.abs(n-pagina)<=2).map(n=>(<button key={n} onClick={()=>setPagina(n)} style={{ padding:'4px 10px', borderRadius:6, border:'1px solid var(--border)', background:n===pagina?'var(--primary)':'transparent', color:n===pagina?'#fff':'var(--text-muted)', cursor:'pointer', fontWeight:n===pagina?700:400, fontSize:12 }}>{n}</button>))}
          <button onClick={() => setPagina(p => Math.min(Math.ceil(filtered.length/POR_PAGINA),p+1))} disabled={pagina===Math.ceil(filtered.length/POR_PAGINA)} style={{ padding:'4px 12px', borderRadius:6, border:'1px solid var(--border)', background:pagina===Math.ceil(filtered.length/POR_PAGINA)?'transparent':'var(--primary)', color:pagina===Math.ceil(filtered.length/POR_PAGINA)?'var(--text-muted)':'#fff', cursor:pagina===Math.ceil(filtered.length/POR_PAGINA)?'not-allowed':'pointer', fontSize:12 }}>Prox →</button>
        </div>
     </div>
          </div>
        )}
      </>)}

      {aba === 'antigas' && (
        <div style={{ display:'flex', gap:8, marginBottom:16 }}>
          {([['negativar', 'Para negativar'], ['arquivo', 'Mais de 5 anos']] as ['negativar'|'arquivo', string][]).map(([v, label]) => (
            <button key={v} onClick={()=>setParteAntigas(v)} style={{ padding:'6px 14px', borderRadius:20, fontSize:13, fontWeight:600, cursor:'pointer',
              border:'1px solid ' + (parteAntigas===v ? '#6366f1' : 'var(--border)'), background: parteAntigas===v ? 'rgba(99,102,241,.15)' : 'none',
              color: parteAntigas===v ? '#a5b4fc' : 'var(--text-muted)' }}>{label}</button>
          ))}
        </div>
      )}
      {aba === 'antigas' && parteAntigas === 'negativar' && (
        <div className="card" style={{ padding:24 }}>
          <p style={{ fontSize:12, color:'var(--text-muted)', marginBottom:14 }}>
            Carnês em atraso. Antes de negativar, veja o histórico (Ouro/Prata/Bronze): quem nunca atrasou merece uma conversa.
          </p>
          <div style={{ position:'relative', marginBottom:18, maxWidth:340 }}>
            <Search size={15} style={{ position:'absolute', left:12, top:11, color:'var(--text-muted)' }}/>
            <input className="form-input" style={{ paddingLeft:36 }} placeholder="Buscar cliente..." value={searchNegativacao} onChange={e=>setSearchNegativacao(e.target.value)}/>
          </div>
          {(() => {
            const candidatos = crediariosResumo
              .filter(c => c.qtdEmAtraso > 0 && !parcelas.find(p => p.crediario_id === c.id && p.arquivado))
              .filter(c => !searchNegativacao.trim() || c.customer_name?.toLowerCase().includes(searchNegativacao.toLowerCase()))
              .sort((a,b) => b.valorEmAtraso - a.valorEmAtraso);
            if (candidatos.length === 0) return <p style={{ textAlign:'center', padding:32, color:'var(--text-muted)' }}>{searchNegativacao.trim() ? 'Nenhum cliente encontrado.' : 'Nenhum carnê com parcela em atraso no momento. 🎉'}</p>;
            return (
              <div className="table-wrap">
                <table>
                  <thead><tr>
                    <th style={{width:30}}></th>
                    <th style={{textAlign:'left'}}>Cliente</th>
                    <th style={{textAlign:'center'}}>Histórico</th>
                    <th style={{textAlign:'right'}}>Valor em Atraso</th>
                    <th style={{textAlign:'center'}}>Parcelas</th>
                    <th style={{textAlign:'center'}}>Situação</th>
                    <th></th>
                  </tr></thead>
                  <tbody>
                    {candidatos.map(c => {
                      const expandido = expandidoNegativacao.has(c.id);
                      const parcelasDoCarne = parcelas.filter(p => p.crediario_id === c.id).sort((a,b) => a.installment_number - b.installment_number);
                      const totalSemJuros = parcelasDoCarne.reduce((s,p) => s + p.amount, 0);
                      const totalComJuros = parcelasDoCarne.reduce((s,p) => s + p.amount + (p.status !== 'pago' ? calcJuros(p) : 0), 0);
                      return (
                      <>
                      <tr key={c.id}>
                        <td style={{ textAlign:'center' }}>
                          <button onClick={() => setExpandidoNegativacao(s => { const n = new Set(s); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n; })}
                            style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text-muted)', fontSize:13 }}>
                            {expandido ? '▾' : '▸'}
                          </button>
                        </td>
                        <td style={{ fontWeight:600 }}>{c.customer_name}</td>
                        <td style={{ textAlign:'center' }}>
                          {c.tier ? (
                            <span style={{ fontSize:11, fontWeight:700, padding:'2px 9px', borderRadius:10, background: TIER_STYLES[c.tier].bg, color: TIER_STYLES[c.tier].color }}>
                              {TIER_STYLES[c.tier].label}
                            </span>
                          ) : <span style={{ fontSize:11, color:'var(--text-muted)' }}>—</span>}
                        </td>
                        <td style={{ textAlign:'right', fontWeight:700, color:'#f87171' }}>{formatBRL(c.valorEmAtraso)}</td>
                        <td style={{ textAlign:'center' }}>{c.qtdEmAtraso}</td>
                        <td style={{ textAlign:'center' }}>
                          {c.negativado ? (
                            <span style={{ fontSize:11, fontWeight:700, padding:'3px 10px', borderRadius:20, background:'rgba(239,68,68,.15)', color:'#ef4444' }}>
                              NEGATIVADO {c.negativado_em ? 'em ' + new Date(c.negativado_em).toLocaleDateString('pt-BR') : ''}
                            </span>
                          ) : (
                            <span style={{ fontSize:11, fontWeight:700, padding:'3px 10px', borderRadius:20, background:'rgba(251,191,36,.15)', color:'#fbbf24' }}>Em análise</span>
                          )}
                        </td>
                        <td style={{ textAlign:'right' }}>
                          <button
                            onClick={() => toggleNegativado(c)}
                            disabled={marcandoNegativado.has(c.id)}
                            className="btn"
                            style={{ fontSize:12, padding:'6px 12px',
                              background: c.negativado ? 'rgba(148,163,184,.15)' : 'rgba(239,68,68,.15)',
                              color: c.negativado ? 'var(--text-muted)' : '#ef4444' }}>
                            {marcandoNegativado.has(c.id) ? '...' : c.negativado ? 'Desmarcar' : 'Marcar como negativado'}
                          </button>
                        </td>
                      </tr>
                      {expandido && (
                        <tr>
                          <td colSpan={7} style={{ padding:0, background:'rgba(255,255,255,.02)' }}>
                            <div style={{ padding:'14px 20px 18px 46px' }}>
                              <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:10 }}>
                                Carnê aberto em: <b style={{color:'var(--text)'}}>{c.created_at ? new Date(c.created_at).toLocaleDateString('pt-BR') : '—'}</b>
                              </div>
                              <table style={{ fontSize:12 }}>
                                <thead><tr>
                                  <th style={{textAlign:'center'}}>Parcela</th>
                                  <th style={{textAlign:'center'}}>Vencimento</th>
                                  <th style={{textAlign:'right'}}>Valor</th>
                                  <th style={{textAlign:'right'}}>Juros</th>
                                  <th style={{textAlign:'right'}}>Total c/ Juros</th>
                                  <th style={{textAlign:'center'}}>Status</th>
                                </tr></thead>
                                <tbody>
                                  {parcelasDoCarne.map(p => {
                                    const juros = p.status !== 'pago' ? calcJuros(p) : 0;
                                    const atrasada = p.status !== 'pago' && p.due_date && p.due_date < hoje;
                                    return (
                                      <tr key={p.id}>
                                        <td style={{ textAlign:'center' }}>{p.installment_number}/{p.total_installments}</td>
                                        <td style={{ textAlign:'center', color: atrasada ? '#f87171' : undefined }}>{p.due_date ? new Date(p.due_date+'T00:00:00').toLocaleDateString('pt-BR') : '—'}</td>
                                        <td style={{ textAlign:'right' }}>{formatBRL(p.amount)}</td>
                                        <td style={{ textAlign:'right', color: juros > 0 ? '#f87171' : 'var(--text-muted)' }}>{juros > 0 ? formatBRL(juros) : '—'}</td>
                                        <td style={{ textAlign:'right', fontWeight:700 }}>{formatBRL(p.amount + juros)}</td>
                                        <td style={{ textAlign:'center' }}>
                                          <span style={{ fontSize:10, fontWeight:700, padding:'1px 8px', borderRadius:20, background: p.status==='pago'?'rgba(34,197,94,.15)':atrasada?'rgba(248,113,113,.15)':'rgba(251,191,36,.15)', color: p.status==='pago'?'#22c55e':atrasada?'#f87171':'#fbbf24' }}>
                                            {p.status==='pago'?'Paga':atrasada?'Vencida':'Aberta'}
                                          </span>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                              <div style={{ display:'flex', gap:24, marginTop:12, fontSize:12 }}>
                                <div>Total sem juros: <b>{formatBRL(totalSemJuros)}</b></div>
                                <div>Total com juros: <b style={{color:'#f87171'}}>{formatBRL(totalComJuros)}</b></div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      </>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      )}

      {aba === 'antigas' && parteAntigas === 'arquivo' && (
        <div className="card" style={{ padding:24 }}>
          {/* 17/12/2026 (Carlos): o arquivo fica fechado; a lista só aparece digitando o CPF ou o nome. Daqui dá para
              dar baixa se o cliente quiser pagar. Os carnês entram aqui sozinhos quando a última parcela faz 5 anos. */}
          {(() => {
            const cpfDe = (crId: string) => (parcelas.find(p => p.crediario_id === crId)?.cpf || '').replace(/\D/g, '');
            const todos = crediariosResumo.filter(c => parcelas.find(p => p.crediario_id === c.id && p.arquivado));
            const comDebito = todos.filter(c => c.qtdEmAtraso > 0);
            const termo = searchArquivo.trim().toLowerCase(), termoNum = termo.replace(/\D/g, '');
            const achados = !termo ? [] : todos.filter(c => (termoNum.length >= 3 && cpfDe(c.id).includes(termoNum)) || (!/^\d/.test(termo) && c.customer_name?.toLowerCase().includes(termo)));
            return (<>
              <div style={{ fontSize:14, marginBottom:6 }}>
                <b>{comDebito.length}</b> {comDebito.length === 1 ? 'carnê' : 'carnês'} com débito de mais de 5 anos · <b>{formatBRL(comDebito.reduce((s, c) => s + c.valorEmAtraso, 0))}</b>
              </div>
              <p style={{ fontSize:12, color:'var(--text-muted)', marginBottom:14 }}>Não entram na cobrança nem na negativação. Digite o CPF ou o nome para ver.</p>
              <div style={{ position:'relative', marginBottom:18, maxWidth:340 }}>
                <Search size={15} style={{ position:'absolute', left:12, top:11, color:'var(--text-muted)' }}/>
                <input className="form-input" style={{ paddingLeft:36 }} placeholder="CPF ou nome do cliente..." value={searchArquivo} onChange={e=>setSearchArquivo(e.target.value)}/>
              </div>
              {termo && achados.length === 0 && <p style={{ textAlign:'center', padding:24, color:'var(--text-muted)' }}>Nenhum carnê de mais de 5 anos com esse CPF ou nome.</p>}
              {achados.map(c => {
                const abertas = parcelas.filter(p => p.crediario_id === c.id && p.status !== 'pago');
                return (
                  <div key={c.id} style={{ borderTop:'1px solid var(--border)', padding:'12px 0' }}>
                    <div style={{ display:'flex', gap:12, flexWrap:'wrap', alignItems:'baseline' }}>
                      <b>{c.customer_name}</b>
                      <span style={{ fontSize:12, color:'var(--text-muted)' }}>última parcela {c.ultimaParcelaVencimento ? new Date(c.ultimaParcelaVencimento+'T00:00:00').toLocaleDateString('pt-BR') : '—'}</span>
                      <span style={{ fontSize:12, color: abertas.length ? '#f87171' : 'var(--text-muted)' }}>{abertas.length ? `deve ${formatBRL(abertas.reduce((s, p) => s + p.amount, 0))}` : 'quitado'}</span>
                    </div>
                    {abertas.map(p => (
                      <div key={p.id} style={{ display:'flex', gap:12, alignItems:'center', fontSize:13, padding:'4px 0 0 12px' }}>
                        <span>Parcela {p.installment_number}/{p.total_installments}</span>
                        <span>{p.due_date ? new Date(p.due_date+'T00:00:00').toLocaleDateString('pt-BR') : '—'}</span>
                        <span>{formatBRL(p.amount)}</span>
                        <button className="btn btn-secondary" style={{ padding:'3px 10px', fontSize:12 }} onClick={() => pagarParcela(p)}>Dar baixa</button>
                      </div>
                    ))}
                  </div>
                );
              })}
            </>);
          })()}
        </div>
      )}

      {renegoSummary && (
        <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,.6)',zIndex:1000,display:'flex',alignItems:'center',justifyContent:'center'}}>
          <div style={{background:'var(--bg2)',borderRadius:14,padding:28,width:'90%',maxWidth:680,maxHeight:'90vh',overflowY:'auto',boxShadow:'0 20px 60px rgba(0,0,0,.4)'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:20}}>
              <h2 style={{fontSize:18,fontWeight:700}}>↺ Resumo da Renegociação</h2>
              <button onClick={()=>setRenegoSummary(null)} style={{background:'none',border:'none',cursor:'pointer',color:'var(--text-muted)',fontSize:22}}>×</button>
            </div>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:16}}>
              <div>
                <div style={{fontWeight:700,fontSize:13,color:'var(--text-muted)',marginBottom:10,textTransform:'uppercase',letterSpacing:'.5px'}}>📋 Dívida Original</div>
                <table style={{width:'100%',borderCollapse:'collapse',fontSize:12}}>
                  <thead><tr style={{borderBottom:'1px solid var(--border)'}}><th style={{padding:'4px 6px',textAlign:'center'}}>Parc.</th><th style={{padding:'4px 6px',textAlign:'left'}}>Vencimento</th><th style={{padding:'4px 6px',textAlign:'right'}}>Valor</th><th style={{padding:'4px 6px',textAlign:'center'}}>Status</th></tr></thead>
                  <tbody>{renegoSummary.original.map((p:any,i:number)=>{
                    const atrasada=p.status!=='pago'&&p.due_date&&p.due_date<hoje;
                    return <tr key={i} style={{borderBottom:'1px solid var(--border)'}}><td style={{padding:'4px 6px',textAlign:'center',fontWeight:600}}>{p.installment_number}/{renegoSummary.original.length}</td><td style={{padding:'4px 6px',color:atrasada?'#f87171':'var(--text-muted)'}}>{p.due_date?new Date(p.due_date+'T00:00:00').toLocaleDateString('pt-BR'):'--'}</td><td style={{padding:'4px 6px',textAlign:'right'}}>{editingValueParcela===p.id?(<div style={{display:'flex',alignItems:'center',gap:4}}><input type="number" step="0.01" value={newValue} onChange={e=>setNewValue(e.target.value)} style={{width:80,fontSize:11,padding:'2px 4px',border:'1px solid var(--border)',borderRadius:4,background:'var(--surface-2)',color:'var(--text-primary)'}}/><button onClick={()=>handleSaveValue(p.id)} style={{fontSize:10,padding:'2px 6px',background:'#22c55e',color:'white',border:'none',borderRadius:4,cursor:'pointer'}}>OK</button><button onClick={()=>setEditingValueParcela(null)} style={{fontSize:10,padding:'2px 4px',background:'#ef4444',color:'white',border:'none',borderRadius:4,cursor:'pointer'}}>X</button></div>):(<span>{Number(p.amount||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</span>)}</td><td style={{padding:'4px 6px',textAlign:'center'}}><span style={{padding:'1px 7px',borderRadius:20,fontSize:10,fontWeight:700,background:p.status==='pago'?'rgba(34,197,94,.15)':atrasada?'rgba(248,113,113,.15)':'rgba(251,191,36,.15)',color:p.status==='pago'?'#22c55e':atrasada?'#f87171':'#fbbf24'}}>{p.status==='pago'?'Pago':atrasada?'Atrasada':'Aberta'}</span></td></tr>;
                  })}</tbody>
                </table>
              </div>
              <div>
                <div style={{fontWeight:700,fontSize:13,color:'#6366f1',marginBottom:10,textTransform:'uppercase',letterSpacing:'.5px'}}>🔄 Nova Renegociação</div>
                <div style={{fontSize:12,color:'var(--text-muted)',marginBottom:8}}>Total: {Number(renegoSummary.cred.total_amount||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} em {renegoSummary.cred.installments}x — Criada em {new Date(renegoSummary.cred.created_at).toLocaleDateString('pt-BR')}</div>
                <table style={{width:'100%',borderCollapse:'collapse',fontSize:12}}>
                  <thead><tr style={{borderBottom:'1px solid var(--border)'}}><th style={{padding:'4px 6px',textAlign:'center'}}>Parc.</th><th style={{padding:'4px 6px',textAlign:'left'}}>Vencimento</th><th style={{padding:'4px 6px',textAlign:'right'}}>Valor</th><th style={{padding:'4px 6px',textAlign:'center'}}>Status</th></tr></thead>
                  <tbody>{renegoSummary.novo.map((p:any,i:number)=>{
                    const atrasada=p.status!=='pago'&&p.due_date&&p.due_date<hoje;
                    return <tr key={i} style={{borderBottom:'1px solid var(--border)'}}><td style={{padding:'4px 6px',textAlign:'center',fontWeight:600}}>{p.installment_number}/{renegoSummary.novo.length}</td><td style={{padding:'4px 6px',color:atrasada?'#f87171':'#6366f1'}}>{p.due_date?new Date(p.due_date+'T00:00:00').toLocaleDateString('pt-BR'):'--'}{atrasada?' ⚠️':''}</td><td style={{padding:'4px 6px',textAlign:'right'}}>{editingValueParcela===p.id?(<div style={{display:'flex',alignItems:'center',gap:4}}><input type="number" step="0.01" value={newValue} onChange={e=>setNewValue(e.target.value)} style={{width:80,fontSize:11,padding:'2px 4px',border:'1px solid var(--border)',borderRadius:4,background:'var(--surface-2)',color:'var(--text-primary)'}}/><button onClick={()=>handleSaveValue(p.id)} style={{fontSize:10,padding:'2px 6px',background:'#22c55e',color:'white',border:'none',borderRadius:4,cursor:'pointer'}}>OK</button><button onClick={()=>setEditingValueParcela(null)} style={{fontSize:10,padding:'2px 4px',background:'#ef4444',color:'white',border:'none',borderRadius:4,cursor:'pointer'}}>X</button></div>):(<span>{Number(p.amount||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</span>)}</td><td style={{padding:'4px 6px',textAlign:'center'}}><span style={{padding:'1px 7px',borderRadius:20,fontSize:10,fontWeight:700,background:p.status==='pago'?'rgba(34,197,94,.15)':atrasada?'rgba(248,113,113,.15)':'rgba(99,102,241,.15)',color:p.status==='pago'?'#22c55e':atrasada?'#f87171':'#6366f1'}}>{p.status==='pago'?'Pago':atrasada?'Atrasada':'Aberta'}</span></td></tr>;
                  })}</tbody>
                </table>
              </div>
            </div>
            <div style={{marginTop:20,textAlign:'right'}}>
              <button onClick={()=>setRenegoSummary(null)} className="btn btn-secondary">Fechar</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Renegociacao */}
      {renegociando && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.85)', zIndex:1000, backdropFilter:'blur(4px)', display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:'var(--card)', borderRadius:16, padding:28, width:'100%', maxWidth:480, border:'1px solid var(--border)' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:20 }}>
              <h2 style={{ fontSize:18, fontWeight:700, color:'#fbbf24' }}>↺ Renegociar Divida</h2>
              <button onClick={() => setRenegociando(null)} style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text-muted)', fontSize:20 }}>✕</button>
            </div>
            <div style={{ background:'rgba(251,191,36,.08)', border:'1px solid rgba(251,191,36,.2)', borderRadius:10, padding:14, marginBottom:20 }}>
              <div style={{ fontWeight:700, marginBottom:4 }}>{clienteRenegociando}</div>
              <div style={{ fontSize:13, color:'var(--text-muted)' }}>{parcelasDoCarneRenegociando.length} parcela(s) em aberto — Total: <strong style={{ color:'#f87171' }}>R$ {totalRenegociando.toFixed(2).replace('.',',')}</strong></div>
            </div>
            <div style={{ display:'grid', gap:14 }}>
              <div>
                <label style={{ fontSize:12, color:'var(--text-muted)', display:'block', marginBottom:4 }}>NOVO VALOR TOTAL (R$)</label>
                <input className="form-input" placeholder="ex: 630,00" value={renego.novoValor} onChange={e => setRenego(r => ({...r, novoValor: e.target.value}))} />
                {renego.novoValor && parseFloat(renego.numParcelas) > 0 && (
                  <div style={{ fontSize:12, color:'#6366f1', marginTop:4 }}>
                    {renego.numParcelas}x de R$ {(parseFloat(renego.novoValor.replace(',','.')) / parseInt(renego.numParcelas)).toFixed(2).replace('.',',')}
                  </div>
                )}
              </div>
              <div>
                <label style={{ fontSize:12, color:'var(--text-muted)', display:'block', marginBottom:4 }}>NUMERO DE PARCELAS</label>
                <input className="form-input" type="number" min="1" max="60" value={renego.numParcelas} onChange={e => setRenego(r => ({...r, numParcelas: e.target.value}))} />
              </div>
              <div>
                <label style={{ fontSize:12, color:'var(--text-muted)', display:'block', marginBottom:4 }}>DATA DA 1a PARCELA</label>
                <input className="form-input" type="date" value={renego.dataInicio} onChange={e => setRenego(r => ({...r, dataInicio: e.target.value}))} />
              </div>
              <div>
                <label style={{ fontSize:12, color:'var(--text-muted)', display:'block', marginBottom:4 }}>O QUE FAZER COM O CARNE ORIGINAL?</label>
                <select className="form-input" value={renego.destino} onChange={e => setRenego(r => ({...r, destino: e.target.value}))}>
                  <option value="cancelar">Cancelar carne original</option>
                  <option value="quitado">Marcar como quitado</option>
                  <option value="manter">Manter como esta</option>
                </select>
              </div>
            </div>
            <div style={{ display:'flex', gap:10, marginTop:22 }}>
              <button onClick={() => setRenegociando(null)} className="btn btn-secondary" style={{ flex:1 }}>Cancelar</button>
              <button onClick={confirmarRenegociacao} disabled={renegoSaving} className="btn btn-primary" style={{ flex:2, background:'#fbbf24', color:'#000', fontWeight:700 }}>{renegoSaving ? 'Processando...' : '✓ Confirmar Renegociacao'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

