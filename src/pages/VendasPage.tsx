import { useState, useEffect, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import AvisoFeirao from './crediario/AvisoFeirao';
import AvisoDebito from './crediario/AvisoDebito';
import { useVisualNovo } from '../lib/visualNovo';
import CaixaDoDia from '../components/CaixaDoDia';
import { supabase } from '../lib/supabase';
import { fetchAllRows } from '../lib/fetchAll';
import {
  Plus, Search, ShoppingCart, X, Eye, Trash2, Download, Receipt,
  Users, FileText, Printer, Save
} from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBRL } from '../types/index';
import { norm } from '../utils/normalize';
import {
  PAGAMENTOS, formatDate, formatDateTime,
  type Product, type Customer, type SaleItem, type Sale, type OS, type StoreSettings,
} from './vendas/vendasTypes';
import {
  imprimirComprovante as imprimirComprovanteDoc,
  imprimirCarne as imprimirCarneDoc,
  imprimirInstrumentoDivida as imprimirInstrumentoDividaDoc,
  imprimirQuitacao as imprimirQuitacaoDoc,
} from './vendas/vendaDocumentos';
// Achado 1 da auditoria (encontrado numa varredura final — este arquivo nao
// tinha sido coberto na auditoria original): "hoje"/datas calculadas a
// partir de "agora" precisam usar horario LOCAL, nao toISOString() (que
// converte pra UTC e adianta o dia a partir de ~20h em Manaus).
// toLocalDateStr() ja existe em crediarioTypes.ts.
import { toLocalDateStr, somarMeses } from './crediario/crediarioTypes';

const OS_COLUNAS = 'id,os_number,customer_name,customer_id,frame_brand,frame_model,frame_color,frame_price,lens_type,lens_brand,lens_price,total,discount,entrada,od_esf,od_cil,od_eixo,oe_esf,oe_cil,oe_eixo,medico,obs_cliente,status';

import { telefoneValido } from '../utils/telefone';
import { useCobrancaNova } from './crediario/PainelCobranca';
export default function VendasPage() {
  const { tenantId } = useAuth();
  const cobrancaNova = useCobrancaNova(tenantId);
  const location = useLocation();
  const navigate = useNavigate();
  const visualNovo = useVisualNovo(tenantId);
  const [sales, setSales]         = useState<Sale[]>([]);
  const [pagina, setPagina] = useState(1);
  const POR_PAGINA = 50;
  const [products, setProducts]   = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [orders, setOrders]       = useState<OS[]>([]);
  const [profissionais, setProfissionais] = useState<{id:string;name:string}[]>([]);
  const [storeSettings, setStoreSettings] = useState<StoreSettings | null>(null);
  const [boletoHabilitado, setBoletoHabilitado] = useState(false);
  const [loading, setLoading]     = useState(true);
  const [tab, setTab]             = useState<'lista' | 'pdv' | 'caixa'>('lista');
  const [caixaData, setCaixaData] = useState<any[]>([]);
  const [caixaLoading, setCaixaLoading] = useState(false);
  const [search, setSearch]       = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [vendedorFilter, setVendedorFilter] = useState('');
  const [dateFrom, setDateFrom]   = useState(toLocalDateStr());
  const [dateTo, setDateTo]       = useState(toLocalDateStr());
  const [viewSale, setViewSale]   = useState<Sale | null>(null);
  // NFC-e via Focus NFe: so aparece o botao se a integracao estiver ligada na
  // otica (fiscal_config.emissao_automatica_ativa). notasPorVenda guarda a
  // tentativa mais recente de cada venda.
  const [focusAtivo, setFocusAtivo] = useState(false);
  const [notasPorVenda, setNotasPorVenda] = useState<Record<string, { id: string; status: string; danfe_url?: string | null; erro_mensagem?: string | null }>>({});
  const [emitindoNota, setEmitindoNota] = useState<string | null>(null);

  // PDV
  const [cartItems, setCartItems]               = useState<SaleItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [customerName, setCustomerName]         = useState('');
  const [productSearch, setProductSearch]       = useState('');
  const [osSearch, setOsSearch]                 = useState('');
  const [showOsSug, setShowOsSug]               = useState(false);
  const [showProductSug, setShowProductSug]     = useState(false);
  const [discount, setDiscount]     = useState(0);
  const [entrada, setEntrada]       = useState(0);
  // Como a entrada do crediário foi paga (25/10/2026): antes ficava gravada como "crediario" e o relatório de
  // recebimentos não sabia se era Pix, dinheiro ou cartão.
  const [formaEntradaVenda, setFormaEntradaVenda] = useState('pix');
  const [payment, setPayment]       = useState('dinheiro');
  const [installments, setInstallments] = useState(1);
  const [dueDate, setDueDate]       = useState('');
  const [notes, setNotes]           = useState('');
  const [saving, setSaving]         = useState(false);
  const [parcelasEdit, setParcelasEdit] = useState<{amount:number;due_date:string}[]>([]);
  const gerarParcelasEdit = (n:number,saldoVal:number,firstDate:string) => {
    const base=firstDate?new Date(firstDate+'T12:00:00'):new Date();
    const vBase=Math.floor((saldoVal/n)*100)/100;
    const resto=Math.round((saldoVal-vBase*n)*100)/100;
    return Array.from({length:n},(_,i)=>{const d=somarMeses(base,i);return{amount:i===0?vBase+resto:vBase,due_date:toLocalDateStr(d)};});
  };
  // Devolve o motivo (texto para o operador) se a lista de parcelas do
  // crediário tiver algo que o banco recusaria ou que geraria um carnê errado;
  // null se estiver tudo certo.
  const problemaNasParcelas = (lista: { amount: number; due_date: string }[], saldoVal: number): string | null => {
    for (let i = 0; i < lista.length; i++) {
      const { amount, due_date } = lista[i];
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due_date || '');
      const ano = m ? parseInt(m[1]) : 0;
      if (!m || isNaN(new Date(due_date + 'T12:00:00').getTime()) || ano < 2020 || ano > 2100)
        return 'a data de vencimento da parcela ' + (i+1) + ' está vazia ou incompleta.';
      if (!isFinite(amount) || amount <= 0)
        return 'o valor da parcela ' + (i+1) + ' está zerado ou inválido.';
    }
    const soma = lista.reduce((s, p) => s + p.amount, 0);
    if (Math.abs(soma - saldoVal) > 0.05)
      return 'a soma das parcelas (' + formatBRL(soma) + ') não bate com o saldo a pagar (' + formatBRL(saldoVal) + '). Escolha de novo o número de parcelas para recalcular.';
    return null;
  };
  const [received, setReceived]     = useState(0);
  const [funcionario, setFuncionario] = useState('');
  const [osVinculada, setOsVinculada] = useState<OS | null>(null);
  const [saleDate, setSaleDate]     = useState(toLocalDateStr());

  // Visual novo (Fase 7, 26/10/2026): a lista nao baixa mais TODAS as vendas (12 mil+ na Castanho, 15-20 s para abrir).
  // Sem busca: so o periodo da tela. Com busca: procura no banco (nome/vendedor sem acento, numero da venda ou da OS).
  const carregarVendas = async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const termo = search.trim();
      let q = supabase.from('sales').select('*').eq('tenant_id', tenantId);
      if (termo) {
        const digitos = termo.replace(/\D/g, '');
        if (digitos && digitos === termo) {
          q = q.or('sale_number.eq.' + digitos + ',os_number.eq.' + digitos);
        } else {
          // letras que podem ter acento viram "_" (qualquer letra) no banco; a lista e refinada sem acento logo abaixo
          const padrao = '%' + termo.replace(/[,()%_\\]/g, ' ').trim().replace(/[aáàâãeéêiíoóôõuúücç]/gi, '_') + '%';
          q = q.or('customer_name.ilike.' + padrao + ',vendedor.ilike.' + padrao);
        }
        const { data } = await q.order('created_at', { ascending: false }).limit(1000);
        setSales((data as Sale[]) || []);
      } else {
        const de = dateFrom ? new Date(dateFrom + 'T00:00:00').toISOString() : null;
        const ate = dateTo ? new Date(dateTo + 'T23:59:59.999').toISOString() : null;
        const rows = await fetchAllRows((from, to) => {
          let r = supabase.from('sales').select('*').eq('tenant_id', tenantId);
          if (de) r = r.gte('created_at', de);
          if (ate) r = r.lte('created_at', ate);
          return r.order('created_at', { ascending: false }).range(from, to);
        });
        setSales((rows as Sale[]) || []);
      }
    } finally { setLoading(false); }
  };
  useEffect(() => { if (tenantId && visualNovo) carregarVendas(); }, [tenantId, visualNovo, search, dateFrom, dateTo]);  // eslint-disable-line react-hooks/exhaustive-deps

  const load = async () => {
    // Visual novo: a lista aparece assim que as vendas do periodo chegam; produtos e clientes (para o PDV) vem em paralelo.
    if (visualNovo) carregarVendas(); else setLoading(true);
    const [s, { data: o }] = await Promise.all([
      visualNovo ? Promise.resolve(null) : fetchAllRows((from, to) => supabase.from('sales').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).range(from, to)),
      supabase.from('service_orders').select(OS_COLUNAS).eq('tenant_id', tenantId).neq('status','entregue').neq('status','cancelada').order('created_at', { ascending: false }).limit(100),
    ]);
    const [pAll, cAll] = await Promise.all([
      fetchAllRows<Product>((from, to) => supabase.from('products').select('id,name,sale_price,stock,category,brand,code').eq('tenant_id', tenantId).eq('active', true).order('name').range(from, to)),
      fetchAllRows<Customer>((from, to) => supabase.from('customers').select('id,name').eq('tenant_id', tenantId).eq('active', true).order('name').range(from, to)),
    ]);
    if (!visualNovo) setSales((s as Sale[]) || []);
    setProducts(pAll);
    setCustomers(cAll);
    setOrders((o as OS[]) || []);
    if (!visualNovo) setLoading(false);
  };

  const loadNotas = async () => {
    if (!tenantId) return;
    const { data: cfg } = await supabase.from('fiscal_config').select('emissao_automatica_ativa').eq('tenant_id', tenantId).maybeSingle();
    const ativo = !!cfg?.emissao_automatica_ativa;
    setFocusAtivo(ativo);
    if (!ativo) { setNotasPorVenda({}); return; }
    const notas = await fetchAllRows<any>((from, to) =>
      supabase.from('nfe').select('id,sale_id,status,danfe_url,erro_mensagem,created_at')
        .eq('tenant_id', tenantId).eq('origem', 'automatica').not('sale_id', 'is', null)
        .order('created_at', { ascending: true }).range(from, to));
    const mapa: Record<string, any> = {};
    for (const n of notas) mapa[n.sale_id] = n; // ordem crescente: fica a mais recente
    setNotasPorVenda(mapa);
  };

  // Janela "Emitir NFC-e": o contador pediu CPF na nota so quando o cliente
  // pede, e a forma de pagamento real de cada venda (a entrada do crediario
  // nao fica gravada na venda, entao o operador informa aqui).
  const [notaParaEmitir, setNotaParaEmitir] = useState<Sale | null>(null);
  const [cpfClienteNota, setCpfClienteNota] = useState('');
  const [incluirCpf, setIncluirCpf] = useState(false);
  const [formaEntrada, setFormaEntrada] = useState('dinheiro');

  const abrirEmissao = async (v: Sale) => {
    setIncluirCpf(false);
    setFormaEntrada('dinheiro');
    setCpfClienteNota('');
    setNotaParaEmitir(v);
    if (v.customer_id) {
      const { data } = await supabase.from('customers').select('cpf').eq('id', v.customer_id).eq('tenant_id', tenantId).maybeSingle();
      setCpfClienteNota(data?.cpf || '');
    }
  };

  const emitirNota = async (v: Sale, opcoes?: { incluir_cpf: boolean; forma_entrada: string }) => {
    const nota = notasPorVenda[v.id];
    if (nota?.status === 'autorizado' && nota.danfe_url) { window.open(nota.danfe_url, '_blank'); return; }
    const acao = nota?.status === 'gerado' ? 'status' : 'emitir';
    if (acao === 'emitir' && !opcoes) { abrirEmissao(v); return; }
    setNotaParaEmitir(null);
    // A aba da nota precisa ser aberta ja no clique: depois do "await" o
    // navegador trata como pop-up e bloqueia. Se a emissao falhar, fecha.
    const abaNota = acao === 'emitir' ? window.open('', '_blank') : null;
    setEmitindoNota(v.id);
    try {
      const { data, error } = await supabase.functions.invoke('emitir-nfce', {
        body: acao === 'status' ? { action: 'status', nfe_id: nota!.id } : { action: 'emitir', sale_id: v.id, ...opcoes },
      });
      if (error) throw error;
      if (acao === 'status') {
        toast(data?.status === 'autorizado' ? '✅ NFC-e autorizada!' : data?.erro_mensagem ? '⚠ ' + data.erro_mensagem : '⏳ Ainda em processamento na SEFAZ.');
      } else if (data?.success) {
        toast.success(data.status === 'autorizado' ? '📄 NFC-e emitida!' : '📄 NFC-e enviada para autorização.');
        if (data.status === 'autorizado' && data.danfe_url && abaNota) abaNota.location.href = data.danfe_url;
        else abaNota?.close();
      } else {
        abaNota?.close();
        toast.error('⚠ NFC-e não emitida: ' + (data?.error || 'erro desconhecido'), { duration: 12000 });
      }
    } catch (err: any) {
      abaNota?.close();
      toast.error('Erro ao emitir NFC-e: ' + (err?.message || 'erro desconhecido'));
    } finally {
      setEmitindoNota(null);
      loadNotas();
    }
  };

  useEffect(() => { if (tenantId) { load(); loadNotas(); } }, [tenantId]);
  useEffect(() => {
    if (!tenantId) return;
    supabase.from('funcionarios').select('id,name').eq('tenant_id', tenantId).eq('active', true).order('name')
      .then(({ data }) => setProfissionais((data || []) as {id:string;name:string}[]));
    // Corrigido 06/09/2026 (Achado 7 da auditoria, encontrado numa varredura
    // final — nao estava na lista original): .single() lanca erro
    // (inofensivo, mas desnecessario) pra tenant novo sem store_settings
    // salvo ainda; .maybeSingle() so retorna null nesse caso.
    supabase.from('store_settings').select('*').eq('tenant_id', tenantId).maybeSingle()
      .then(({ data }) => { if (data) setStoreSettings(data as StoreSettings); });
    supabase.from('tenants').select('boleto_habilitado').eq('id', tenantId).single()
      .then(({ data }) => { setBoletoHabilitado(!!data?.boleto_habilitado); });
  }, [tenantId]);

  // Caixa do Dia - adicionado 22/07/2026, pedido da Larissa (Otica Evangelista Castanho).
  // Fonte unica: financial_transactions, que ja recebe tanto a entrada/pagamento a vista
  // de vendas quanto os pagamentos de parcelas do crediario (corrigido para usar a forma
  // de pagamento real, nao mais fixo como 'crediario').
  const loadCaixa = async () => {
    if (!tenantId) return;
    setCaixaLoading(true);
    const hojeStr = toLocalDateStr();
    const { data } = await supabase
      .from('financial_transactions')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('type', 'receita')
      .eq('status', 'pago')
      .gte('paid_at', hojeStr + 'T00:00:00')
      .lte('paid_at', hojeStr + 'T23:59:59')
      .order('paid_at', { ascending: false });
    setCaixaData(data || []);
    setCaixaLoading(false);
  };
  useEffect(() => { if (tab === 'caixa' && tenantId) loadCaixa(); }, [tab, tenantId]);

  const FORMA_LABELS: Record<string, { label: string; icon: string }> = {
    dinheiro: { label: 'Dinheiro', icon: '💵' },
    pix: { label: 'Pix', icon: '📱' },
    cartao: { label: 'Cartão', icon: '💳' },
    credito: { label: 'Cartão Crédito', icon: '💳' },
    debito: { label: 'Cartão Débito', icon: '🏧' },
    transferencia: { label: 'Transferência', icon: '🏦' },
    boleto: { label: 'Boleto', icon: '📄' },
  };
  const caixaPorForma = useMemo(() => {
    const map: Record<string, number> = {};
    caixaData.forEach((t: any) => { const k = t.payment_method || 'outro'; map[k] = (map[k] || 0) + Number(t.amount || 0); });
    return map;
  }, [caixaData]);
  const caixaTotal = caixaData.reduce((s: number, t: any) => s + Number(t.amount || 0), 0);

  const filtered = useMemo(() => {
    let list = sales;
    const buscando = search.trim().length > 0;
    if (buscando) {
      const s = norm(search);
      list = list.filter(v => norm(v.customer_name).includes(s) || String(v.sale_number).includes(s) || norm(v.vendedor).includes(s));
    }
    if (vendedorFilter) list = list.filter(v => v.vendedor === vendedorFilter);
    // O filtro de data so se aplica quando NAO ha busca por nome/OS/ID ativa —
    // buscar um cliente deve sempre achar a compra dele, seja de que data for.
    // Visual novo: o periodo ja vem filtrado do banco, no horario local (o filtro antigo comparava a data local com o
    // horario UTC e escondia vendas feitas depois das 20h no ultimo dia do periodo).
    if (!buscando && !visualNovo) {
      if (dateFrom) list = list.filter(v => v.created_at >= dateFrom);
      if (dateTo)   list = list.filter(v => v.created_at <= dateTo + 'T23:59:59');
    }
    return list;
  }, [sales, search, vendedorFilter, dateFrom, dateTo, visualNovo]);

  // Corrigido 12/09/2026: os cards de resumo (Número de Vendas, Tíquete Médio,
  // Total Líquido, Descontos Conc.) usam a MESMA lista já filtrada por
  // data/busca/vendedor que a tabela abaixo exibe. Antes usavam `sales` (todo o
  // historico de vendas do tenant, sem filtro nenhum), entao os cards nunca
  // batiam com a lista filtrada por data — por isso a "Otica Teste" via 2
  // vendas / R$480,00 nos cards com so 1 venda de R$200,00 na lista.
  const totalPeriodo = filtered.reduce((s, v) => s + (v.status === 'concluida' ? v.total : 0), 0);
  const ticketMed    = filtered.filter(v => v.status === 'concluida').length ? totalPeriodo / filtered.filter(v => v.status === 'concluida').length : 0;
  const totalDesc    = filtered.reduce((s, v) => s + (v.discount || 0), 0);
  const numVendas    = filtered.filter(v => v.status === 'concluida').length;
  const vendedores   = useMemo(() => [...new Set(sales.map(v => v.vendedor).filter(Boolean))], [sales]);

  const subtotal = cartItems.reduce((s, i) => s + i.total + i.acrescimo, 0);
  const total    = Math.max(0, subtotal - discount);
  const saldo    = Math.max(0, total - entrada);
  const troco    = payment === 'dinheiro' ? Math.max(0, received - saldo) : 0;

  const filteredProducts = useMemo(() => {
    if (!productSearch.trim()) return [];
    const s = norm(productSearch);
    return products.filter(p => norm(p.name).includes(s) || norm(p.brand).includes(s) || norm(p.code).includes(s)).slice(0, 15);
  }, [products, productSearch]);

  const filteredOS = useMemo(() => {
    const available = orders.filter(o => o.status !== 'entregue' && o.status !== 'cancelada');
    if (!osSearch.trim()) return available.slice(0, 8);
    const s = norm(osSearch);
    return available.filter(o => norm(o.customer_name).includes(s) || String(o.os_number).includes(s)).slice(0, 8);
  }, [orders, osSearch]);

  const importarOS = async (os: OS) => {
    setOsVinculada(os); setCustomerName(os.customer_name); setSelectedCustomer(os.customer_id || '');
    setEntrada(os.entrada || 0); setDiscount(os.discount || 0);
    const { data: itens } = await supabase.from('os_itens').select('*').eq('os_id', os.id).order('created_at');
    const newItems: SaleItem[] = (itens || []).map((i: any) => ({ product_id: i.product_id || '', description: i.descricao, quantity: i.quantidade, unit_price: i.valor_unitario, total: i.valor_total, acrescimo: 0 }));
    if (newItems.length > 0) setCartItems(newItems);
    setOsSearch(''); setShowOsSug(false);
    toast.success('OS #' + String(os.os_number).padStart(4, '0') + ' importada!');
  };

  // Visual novo: vindo do pedido (OS) com "Salvar e receber pagamento" - abre o PDV com a OS ja importada.
  useEffect(() => {
    const osId = (location.state as any)?.pagarOsId;
    if (!tenantId || !osId) return;
    navigate(location.pathname, { replace: true, state: {} });
    (async () => {
      const { data } = await supabase.from('service_orders').select(OS_COLUNAS).eq('id', osId).eq('tenant_id', tenantId).maybeSingle();
      if (!data) { toast.error('Pedido não encontrado'); return; }
      if (['entregue', 'cancelada'].includes((data as any).status)) { toast.error('Este pedido já foi finalizado'); return; }
      setTab('pdv');
      await importarOS(data as OS);
    })();
  }, [tenantId, location.state]);

  const addToCart = (p: Product) => {
    setCartItems(prev => {
      const existing = prev.find(i => i.product_id === p.id);
      if (existing) return prev.map(i => i.product_id === p.id ? { ...i, quantity: i.quantity + 1, total: (i.quantity + 1) * i.unit_price } : i);
      return [...prev, { product_id: p.id, description: p.name, quantity: 1, unit_price: p.sale_price, total: p.sale_price, acrescimo: 0 }];
    });
    setProductSearch(''); setShowProductSug(false);
  };

  const updateQty = (idx: number, qty: number) => { if (qty <= 0) { removeItem(idx); return; } setCartItems(prev => prev.map((i, k) => k === idx ? { ...i, quantity: qty, total: qty * i.unit_price } : i)); };
  const updatePrice = (idx: number, price: number) => setCartItems(prev => prev.map((i, k) => k === idx ? { ...i, unit_price: price, total: i.quantity * price } : i));
  const updateAcrescimo = (idx: number, val: number) => setCartItems(prev => prev.map((i, k) => k === idx ? { ...i, acrescimo: val } : i));
  const removeItem = (idx: number) => setCartItems(prev => prev.filter((_, k) => k !== idx));

  const clearCart = () => {
    setCartItems([]); setDiscount(0); setEntrada(0); setFormaEntradaVenda('pix'); setPayment('dinheiro');
    setInstallments(1); setNotes(''); setSelectedCustomer(''); setCustomerName('');
    setReceived(0); setOsVinculada(null); setFuncionario(''); setDueDate('');
    setSaleDate(toLocalDateStr());
  };

  // Corrigido 07/09/2026 (pedido do Carlos, ao investigar a venda #27541):
  // antes, excluir uma venda so apagava a propria venda e os itens vendidos
  // — nada mais era desfeito. Isso deixava pra tras: estoque baixado sem
  // devolver, o lancamento da entrada (e de qualquer parcela de crediario)
  // continuando no Financeiro como dinheiro "fantasma", o crediario/parcelas
  // orfaos apontando pra uma venda que nao existe mais, e a OS vinculada
  // travada como "entregue" pra sempre (o que ate impedia vincula-la numa
  // venda nova, ja que a busca de OS na tela de Vendas exclui as que estao
  // "entregue"). Agora excluir desfaz tudo: devolve o estoque, remove os
  // lancamentos financeiros gerados por esta venda, apaga o crediario/
  // parcelas dela, e libera a OS vinculada de volta pra "Pronta p/ Entrega".
  const excluirVenda = async (v: Sale) => {
    // 23/10/2026: antes, excluir uma venda no crediario apagava tambem os
    // recebimentos das parcelas JA PAGAS (o dinheiro sumia do caixa). Agora
    // a exclusao e bloqueada enquanto houver parcela paga.
    const { data: credsPagos } = await supabase.from('crediario').select('id').eq('sale_id', v.id).eq('tenant_id', tenantId);
    const credIds = (credsPagos || []).map((c: any) => c.id);
    if (credIds.length > 0) {
      const { data: pagas } = await supabase.from('crediario_parcelas').select('paid_amount, amount')
        .in('crediario_id', credIds).or('status.eq.pago,paid_at.not.is.null');
      if (pagas && pagas.length > 0) {
        const recebido = pagas.reduce((s: number, p: any) => s + Number(p.paid_amount ?? p.amount ?? 0), 0);
        toast.error('Esta venda tem ' + pagas.length + ' parcela(s) já paga(s) (' + formatBRL(recebido) + '). Para não sumir dinheiro do caixa, ela não pode ser excluída. Use "Desmarcar pagamento" no Crediário antes, se o recebimento foi lançado por engano.', { duration: 9000 });
        return;
      }
    }
    if (!confirm('Excluir permanentemente a venda #' + String(v.sale_number).padStart(4, '0') + '? Isso devolve o estoque dos itens vendidos, remove os lançamentos financeiros gerados por ela e libera a OS vinculada para ser usada numa nova venda.')) return;
    try {
      // 1) Devolver ao estoque os produtos vendidos nesta venda.
      const { data: itens } = await supabase.from('sale_items').select('product_id, quantity').eq('sale_id', v.id);
      for (const item of (itens || []) as { product_id: string | null; quantity: number }[]) {
        if (item.product_id) {
          const { data: prod } = await supabase.from('products').select('stock').eq('id', item.product_id).maybeSingle();
          if (prod) await supabase.from('products').update({ stock: (prod.stock || 0) + item.quantity }).eq('id', item.product_id);
        }
      }

      // 2) Remover o crediario desta venda (se houver) e suas parcelas,
      //    junto com os lancamentos do Financeiro vinculados a cada parcela
      //    (via crediario_parcela_id, o vinculo 1-pra-1 estabelecido em
      //    finalizeSale).
      const { data: creds } = await supabase.from('crediario').select('id').eq('sale_id', v.id);
      for (const cred of (creds || []) as { id: string }[]) {
        const { data: parcelas } = await supabase.from('crediario_parcelas').select('id').eq('crediario_id', cred.id);
        const parcelaIds = (parcelas || []).map((p: any) => p.id);
        if (parcelaIds.length > 0) await supabase.from('financial_transactions').delete().in('crediario_parcela_id', parcelaIds);
        const rp = await supabase.from('crediario_parcelas').delete().eq('crediario_id', cred.id);
        if (rp.error) throw rp.error;
        // Antes nao conferia: se o carne nao fosse apagado (ex.: gatilho de auditoria recusado), ficava um carne vazio
        // e a cliente "sumia" do Crediario (caso Tamiris, 26/10/2026).
        const rc = await supabase.from('crediario').delete().eq('id', cred.id);
        if (rc.error) throw rc.error;
      }

      // 3) Remover os lancamentos financeiros que esta venda gerou
      //    diretamente: a entrada/pagamento a vista, e qualquer parcela de
      //    crediario que por algum motivo nao tenha ficado vinculada por
      //    crediario_parcela_id (vendas antigas, ou uma falha na criacao
      //    como a da #27541). Casado pelo texto EXATO da descricao (mesmo
      //    formato usado ao criar o lancamento em finalizeSale) — nunca por
      //    um LIKE solto sem ancora, pra nao arriscar apagar o lancamento de
      //    outra venda cujo numero comece com os mesmos digitos (ex: venda
      //    #275 x #2755).
      const entradaDesc = 'Venda #' + v.sale_number + (v.customer_name ? ' — ' + v.customer_name : '');
      // tenant_id no filtro: a mesma descricao pode existir em outra loja.
      const r1 = await supabase.from('financial_transactions').delete().eq('tenant_id', tenantId).eq('description', entradaDesc);
      if (r1.error) throw r1.error;
      const r2 = await supabase.from('financial_transactions').delete().eq('tenant_id', tenantId).like('description', 'Crediário Venda #' + v.sale_number + ' —%');
      if (r2.error) throw r2.error;

      // 4) Reabrir a OS vinculada (se houver) para "Pronta p/ Entrega", pra
      //    poder ser selecionada de novo numa venda nova.
      if (v.os_id) await supabase.from('service_orders').update({ status: 'pronta' }).eq('id', v.os_id);

      // 5) Por fim, os itens e a venda em si.
      await supabase.from('sale_items').delete().eq('sale_id', v.id);
      const r3 = await supabase.from('sales').delete().eq('id', v.id);
      if (r3.error) throw r3.error;

      toast.success('Venda excluída — estoque devolvido, lançamentos financeiros removidos e OS liberada.');
      load();
    } catch (e: any) {
      console.error('Erro ao excluir venda #' + v.sale_number + ':', e);
      toast.error('Erro ao excluir a venda: ' + (e.message || 'tente novamente'));
    }
  };

  const gerarBoleto = async () => {
  if (saving) return;
    if (cartItems.length === 0) { toast.error('Carrinho vazio!'); return; }
    if (!customerName.trim()) { toast.error('Informe o cliente'); return; }
    if (!selectedCustomer) { toast.error('Selecione um cliente cadastrado'); return; }
    setSaving(true);
    try {
      const { data: cust } = await supabase.from('customers').select('name,cpf,email').eq('id', selectedCustomer).single();
      if (!cust?.cpf) { toast.error('Cliente sem CPF cadastrado. Cadastre o CPF para gerar boleto.'); setSaving(false); return; }
      const dueDate = new Date(); dueDate.setDate(dueDate.getDate() + 3);
      const dueDateStr = toLocalDateStr(dueDate);
      const { data, error } = await supabase.functions.invoke('create-boleto', {
        body: { customer_name: cust.name, customer_cpf: cust.cpf, customer_email: cust.email || '', amount: total, due_date: dueDateStr, description: 'Venda OptiFlow - ' + customerName, asaas_key: (storeSettings as any)?.asaas_key || '', asaas_env: (storeSettings as any)?.asaas_env || 'sandbox' }
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || 'Erro ao gerar boleto');
      toast.success('Boleto gerado com sucesso!');
      if (data.boleto_url) window.open(data.boleto_url, '_blank');
      else if (data.invoice_url) window.open(data.invoice_url, '_blank');
    } catch(e: any) { toast.error(e.message || 'Erro ao gerar boleto'); }
    finally { setSaving(false); }
  };

  const finalizeSale = async () => {
    if (saving) return;
    if (cartItems.length === 0) { toast.error('Carrinho vazio!'); return; }
    if (!customerName.trim()) { toast.error('Informe o cliente'); return; }
    if (!osVinculada) { toast.error('⚠ Obrigatório vincular uma Ordem de Serviço!', { duration: 5000 }); return; }
    // Corrigido 25/09/2026 (3ª reclamação da Larissa, Ótica Solar — vendas
    // #27459 e #27480 ficaram com o carnê criado mas SEM nenhuma parcela, e
    // sem as parcelas no Financeiro também): a lista de parcelas só era
    // montada DEPOIS de a venda e o carnê já estarem gravados, e qualquer dado
    // inválido nela (ex: uma data de vencimento apagada ou digitada pela
    // metade na lista editável, que o <input type="date"> devolve como "")
    // fazia o insert das parcelas falhar no banco, deixando um carnê vazio.
    // Agora a lista é montada e conferida ANTES de gravar qualquer coisa: se
    // algo estiver errado, a venda nem é salva e o operador vê o motivo.
    const totalDevedor = Math.max(0, subtotal - (discount||0) - (entrada||0));
    let parcelasPlanejadas: { amount: number; due_date: string }[] = [];
    if (payment === 'crediario') {
      if (!selectedCustomer) { toast.error('Para vender no crediário, selecione o cliente na lista (o carnê precisa estar ligado ao cadastro do cliente).', { duration: 8000 }); return; }
      // Cobranca nova: sem telefone valido / sem WhatsApp o robo nao consegue cobrar. 13/11/2026 (pedido do Carlos):
      // NUNCA bloquear a venda por isso (idosos sem WhatsApp nao conseguiam comprar) - so avisa e segue.
      if (cobrancaNova) {
        // A lista de clientes desta tela so tem id e nome: busca o telefone na hora (antes faltava e TODA venda travava).
        const { data: cli } = await supabase.from('customers').select('phone,whatsapp,telefone_sem_whatsapp_em')
          .eq('id', selectedCustomer).eq('tenant_id', tenantId).maybeSingle() as { data: any };
        if (cli && ((!telefoneValido(cli?.whatsapp) && !telefoneValido(cli?.phone)) || cli?.telefone_sem_whatsapp_em)) {
          toast('⚠️ Este cliente não tem WhatsApp: ele não vai receber lembretes. Cobre pelo telefone ou no balcão.',
            { duration: 9000, style: { background: '#facc15', color: '#000', fontWeight: 600 } });
        }
      }
      if (!installments || installments < 1) { toast.error('Informe o número de parcelas do crediário.'); return; }
      parcelasPlanejadas = parcelasEdit.length === installments ? parcelasEdit : gerarParcelasEdit(installments, totalDevedor, dueDate);
      const problema = problemaNasParcelas(parcelasPlanejadas, totalDevedor);
      if (problema) { toast.error('⚠ Confira as parcelas do crediário: ' + problema + ' A venda ainda não foi salva.', { duration: 10000 }); return; }
    }
    setSaving(true);
    try {
      const { data: saleData, error: saleErr } = await supabase.from('sales').insert([{
        tenant_id: tenantId, customer_id: selectedCustomer || null, customer_name: customerName,
        payment_method: payment, installments, subtotal, discount, total: Math.max(0, subtotal - (discount||0) - (entrada||0)),
        entrada: entrada || 0, vendedor: funcionario || null,
        os_id: osVinculada?.id || null, os_number: osVinculada?.os_number || null, status: 'concluida',
        notes: [notes, osVinculada ? 'OS #' + String(osVinculada.os_number).padStart(4, '0') : '', funcionario ? 'Funcionário: ' + funcionario : ''].filter(Boolean).join(' | ') || null,
      }]).select().single();
      if (saleErr) throw saleErr;
      await supabase.from('sale_items').insert(cartItems.map(i => ({ product_id: i.product_id || null, description: i.description, quantity: i.quantity, unit_price: i.unit_price, total: i.total + i.acrescimo, sale_id: saleData.id, tenant_id: tenantId })));
      // Estoque lido na hora (a lista "products" pode estar desatualizada se outro computador vendeu o mesmo item).
      for (const item of cartItems) { if (item.product_id) { const { data: prod } = await supabase.from('products').select('stock').eq('id', item.product_id).maybeSingle(); if (prod) await supabase.from('products').update({ stock: Math.max(0, (prod.stock || 0) - item.quantity) }).eq('id', item.product_id); } }
      if (osVinculada?.id) {
        // Corrigido 06/09/2026 (encontrado ao investigar a venda #27541,
        // Otica Solar): antes, o campo "Forma de Pagamento" da OS ficava
        // congelado no que foi cotado/imaginado na hora de montar a OS (ex:
        // "A vista"), mesmo que o cliente fechasse de forma diferente no
        // caixa (ex: "Crediario 6x") — os dois campos nunca se falavam.
        // Alem de confundir quem olhar a OS depois, isso tambem mascarava um
        // sinal de que a venda pode ter sido fechada com um metodo diferente
        // do previsto. Agora, ao finalizar a venda, a OS e atualizada com a
        // forma de pagamento REAL que foi usada (a mesma que aparece no
        // comprovante da venda).
        const formaPagamentoReal = (PAGAMENTOS.find(p => p.value === payment)?.label || payment) + (installments > 1 ? ' ' + installments + 'x' : '');
        await supabase.from('service_orders').update({ status: 'entregue', forma_pagamento: formaPagamentoReal }).eq('id', osVinculada.id);
      }
      // Guardam as parcelas realmente criadas em crediario_parcelas (valor/vencimento
      // e o id de cada uma) para linkar 1-pra-1 com os lancamentos espelhados em
      // financial_transactions logo abaixo (crediario_parcela_id). Sem esse vinculo,
      // excluir/pagar/renegociar uma parcela no Crediario nunca refletia no Financeiro
      // — o lancamento la ficava orfao pra sempre, reaparecendo como uma "divida
      // fantasma" mesmo depois de excluida/quitada no Crediario (bug relatado pela
      // Larissa, Otica Solar, 06/09/2026). Corrigido junto: antes essa lista de
      // parcelas era recalculada DUAS VEZES (uma pra crediario_parcelas, outra pra
      // financial_transactions) com condicoes ligeiramente diferentes
      // (parcelasEdit.length === installments vs > 0), podendo gerar valores
      // diferentes entre as duas tabelas quando parcelasEdit nao batia com
      // installments — agora e a mesma lista, calculada uma unica vez.
      let parcelasCrediarioCriadas: { amount: number; due_date: string }[] = [];
      let crediarioParcelaIds: string[] = [];
      if (payment === 'crediario' && selectedCustomer && installments > 0) {
        // Corrigido 31/08/2026: se este insert falhasse (RLS, rede, etc.),
        // credData ficava undefined e o bloco abaixo era simplesmente
        // pulado em silêncio — a venda era concluída normalmente mas o
        // crediário e as parcelas nunca eram criados, e ninguém ficava
        // sabendo até o cliente reclamar semanas depois. Agora qualquer
        // falha aqui gera um aviso bem visível pro operador, com o número
        // da venda, pra dar pra corrigir na hora.
        const { data: credData, error: credErr } = await supabase.from('crediario').insert([{ tenant_id: tenantId, customer_id: selectedCustomer, customer_name: customerName, sale_id: saleData.id, total_amount: saldo, installments, status: 'ativo' }]).select().single();
        if (credErr || !credData) {
          console.error('Falha ao criar crediário para a venda #' + saleData.sale_number + ':', credErr);
          toast.error('⚠ A venda #' + saleData.sale_number + ' foi registrada, mas houve uma falha ao criar o crediário. Avise o suporte para corrigir — o cliente não vai aparecer na relação de crediário até isso ser resolvido.', { duration: 12000 });
        } else {
          const parcelas = parcelasPlanejadas;
          const linhasParcelas = parcelas.map((p, i) => ({ crediario_id: credData.id, tenant_id: tenantId, installment_number: i+1, due_date: p.due_date, amount: Math.round(p.amount * 100) / 100, status: 'pendente' }));
          let { data: parcelasInseridas, error: parcErr } = await supabase.from('crediario_parcelas').insert(linhasParcelas).select('id, installment_number');
          // Uma segunda tentativa cobre falhas passageiras (rede/conexão).
          if (parcErr) ({ data: parcelasInseridas, error: parcErr } = await supabase.from('crediario_parcelas').insert(linhasParcelas).select('id, installment_number'));
          if (parcErr) {
            console.error('Falha ao criar parcelas do crediário (crediario_id=' + credData.id + ') para a venda #' + saleData.sale_number + ':', parcErr);
            toast.error('⚠ Venda #' + saleData.sale_number + ' registrada e crediário criado, mas as parcelas não foram salvas (' + (parcErr.message || 'erro desconhecido') + '). Tire um print desta mensagem e avise o suporte.', { duration: 20000 });
          } else {
            parcelasCrediarioCriadas = parcelas;
            crediarioParcelaIds = (parcelasInseridas || [])
              .slice().sort((a: any, b: any) => a.installment_number - b.installment_number)
              .map((p: any) => p.id);
          }
        }
      }
      // Corrigido em 15/09/2026 (2ª reclamação da Larissa, Ótica Solar — mesmo
      // sintoma: "a venda foi salva mas as parcelas não aplicaram no diário"):
      // os dois inserts em financial_transactions abaixo (entrada/à vista e
      // parcelas do crediário) estavam dentro de um try/catch que só fazia
      // console.error, sem NENHUM aviso pro operador. Diferente do bloco de
      // crediario/crediario_parcelas acima (que já tinha ganho um toast visível
      // em 31/08/2026), uma falha aqui passava 100% despercebida: a venda e o
      // crediário ficavam OK, mas a parcela nunca aparecia em Financeiro >
      // Contas a Receber — exatamente "não aplicar no diário". Agora cada
      // insert verifica seu próprio erro e mostra um toast visível, no mesmo
      // padrão dos avisos de crediário acima, e uma exceção inesperada (rede,
      // etc.) também gera um aviso em vez de sumir só no console.
      try {
        // Lançamento da entrada ou pagamento à vista
        // "total" já é subtotal − desconto (linha do cálculo lá em cima). Antes descontava de novo aqui e o caixa
        // recebia menos (ex.: venda #27782, R$ 1.380 − 380 = 1.000 virou R$ 620). Corrigido em 23/10/2026.
        // 26/10/2026 (teste da venda #27785): venda NAO-crediario com entrada lancava tudo numa linha so, na forma do
        // saldo (ex.: R$ 250 de entrada em dinheiro + R$ 610 no credito viravam R$ 860 "credito") e o caixa fechava
        // errado. Agora a entrada vai numa linha propria, com a forma informada; o saldo vai na forma da venda.
        // As duas linhas tem a mesma descricao, entao excluir a venda continua apagando as duas.
        const descVenda = 'Venda #' + saleData.sale_number + (customerName ? ' — ' + customerName : '');
        const pagamentos: { amount: number; forma: string }[] = payment === 'crediario'
          ? [{ amount: entrada || 0, forma: formaEntradaVenda }]
          : (entrada || 0) > 0
            ? [{ amount: Math.min(entrada || 0, Math.max(0, total)), forma: formaEntradaVenda }, { amount: Math.max(0, total - (entrada || 0)), forma: payment }]
            : [{ amount: Math.max(0, total), forma: payment }];
        const linhasPag = pagamentos.filter(pg => pg.amount > 0).map(pg => ({
          tenant_id: tenantId, type: 'receita', description: descVenda, category: 'Vendas', amount: pg.amount,
          due_date: toLocalDateStr(), paid_at: new Date().toISOString(), status: 'pago', payment_method: pg.forma,
        }));
        if (linhasPag.length > 0) {
          const { error: entradaErr } = await supabase.from('financial_transactions').insert(linhasPag);
          if (entradaErr) {
            console.error('Falha ao lançar entrada/pagamento no Financeiro (venda #' + saleData.sale_number + '):', entradaErr);
            toast.error('⚠ Venda #' + saleData.sale_number + ' registrada, mas o pagamento não apareceu no Financeiro. Avise o suporte para corrigir.', { duration: 12000 });
          }
        }
        // Lançar parcelas do crediário como contas a receber.
        // Sempre que o crediário/parcelas acima foram criados com sucesso, usa
        // EXATAMENTE a mesma lista (parcelasCrediarioCriadas) e vincula cada
        // lançamento à sua parcela real via crediario_parcela_id — é esse vínculo
        // que permite ao Crediário (excluir parcela, pagar, desmarcar pagamento,
        // renegociar) manter o Financeiro em sincronia daqui pra frente. Só cai no
        // fallback antigo (sem vínculo) no caso raro de o crediário ter falhado ao
        // ser criado acima, pra não perder o registro do valor devido.
        const usarParcelasVinculadas = crediarioParcelaIds.length > 0 && crediarioParcelaIds.length === parcelasCrediarioCriadas.length;
        const parcelasFinanceiro = usarParcelasVinculadas
          ? parcelasCrediarioCriadas
          : parcelasPlanejadas;
        if (payment === 'crediario' && parcelasFinanceiro.length > 0) {
          const parcelasTransactions = parcelasFinanceiro.map((p: any, i: number) => ({
            tenant_id: tenantId, type: 'receita',
            description: 'Crediário Venda #' + saleData.sale_number + ' — Parcela ' + (i+1) + '/' + parcelasFinanceiro.length + (customerName ? ' — ' + customerName : ''),
            category: 'Crediário', amount: p.amount,
            due_date: p.due_date, paid_at: null, status: 'pendente', payment_method: 'crediario',
            crediario_parcela_id: usarParcelasVinculadas ? crediarioParcelaIds[i] : null,
          }));
          const { error: parcFinErr } = await supabase.from('financial_transactions').insert(parcelasTransactions);
          if (parcFinErr) {
            console.error('Falha ao lançar parcelas do crediário no Financeiro (venda #' + saleData.sale_number + '):', parcFinErr);
            toast.error('⚠ Venda #' + saleData.sale_number + ' e crediário registrados, mas as parcelas não apareceram em Financeiro > Contas a Receber. Avise o suporte para corrigir.', { duration: 12000 });
          }
        }
      } catch (finErr: any) {
        console.error('FINANCEIRO ERRO (exceção inesperada):', finErr);
        toast.error('⚠ Venda #' + saleData.sale_number + ' registrada, mas houve um erro inesperado ao lançar no Financeiro. Avise o suporte para corrigir.', { duration: 12000 });
      }
      toast.success('✅ Venda #' + saleData.sale_number + ' finalizada!');
      // A NFC-e NAO e emitida sozinha ao finalizar (nem toda venda leva nota):
      // o operador usa o botao "Emitir NFC-e" da venda na lista.
      clearCart(); setTab('lista'); load();
    } catch (err: any) { toast.error(err.message || 'Erro ao finalizar venda'); }
    finally { setSaving(false); }
  };

  const exportCSV = () => {
    const header = 'Venda,Cliente,Vendedor,Pagamento,Subtotal,Desconto,Entrada,Total,Data';
    const rows = filtered.map(v => [v.sale_number, v.customer_name, v.vendedor || '', v.payment_method, v.subtotal, v.discount, v.entrada || 0, v.total, formatDate(v.created_at)].map(x => '"' + (x ?? '') + '"').join(','));
    const blob = new Blob([header + '\n' + rows.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'vendas.csv'; a.click();
    toast.success('Exportado!');
  };

  // Geração dos documentos imprimíveis da venda (comprovante, carnê,
  // instrumento de dívida, quitação) — lógica movida pra ./vendas/vendaDocumentos.ts
  // pra este arquivo não ficar tão grande. Comportamento idêntico ao de antes,
  // só passando `storeSettings` explicitamente em vez de via closure.
  const imprimirComprovante = (v: Sale) => imprimirComprovanteDoc(v, storeSettings);
  const imprimirCarne = (v: Sale) => imprimirCarneDoc(v, storeSettings);
  const imprimirInstrumentoDivida = (v: Sale) => imprimirInstrumentoDividaDoc(v, storeSettings);
  const imprimirQuitacao = (v: Sale) => imprimirQuitacaoDoc(v, storeSettings);
  const IconBtn = ({ onClick, title, color, children }: any) => (
    <button onClick={onClick} title={title} style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.1)', borderRadius: 7, padding: '5px 7px', cursor: 'pointer', color: color || 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
      {children}
    </button>
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ShoppingCart size={22} /> Gestão de Vendas</h1>
          <p className="page-sub">PDV e acompanhamento de desempenho</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary" onClick={exportCSV}><Download size={15} /> Exportar</button>
          <button className="btn btn-primary" onClick={() => visualNovo ? navigate('/os', { state: { novaOS: true } }) : setTab('pdv')}><Plus size={16} /> Nova Venda</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 4, marginBottom: 24, borderBottom: '1px solid var(--border)' }}>
        {[{ k: 'lista', l: '📋 Lista de Vendas' }, { k: 'pdv', l: '🛒 PDV — Nova Venda' }, { k: 'caixa', l: '🧾 Caixa do Dia' }].map(t => (
          <button key={t.k} onClick={() => setTab(t.k as any)} style={{ padding: '10px 20px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: 600, color: tab === t.k ? '#6366f1' : 'var(--text-muted)', borderBottom: tab === t.k ? '2px solid #6366f1' : '2px solid transparent', transition: 'all .15s' }}>
            {t.l}
          </button>
        ))}
      </div>

      {tab === 'lista' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 16, marginBottom: 24 }}>
            {[
              { val: numVendas, label: 'Número de Vendas', color: '#6366f1' },
              { val: formatBRL(ticketMed), label: 'Tíquete Médio', color: '#22c55e' },
              { val: formatBRL(totalPeriodo), label: 'Total Líquido', color: '#06b6d4' },
              { val: formatBRL(totalDesc), label: 'Descontos Conc.', color: '#f59e0b' },
            ].map((s, i) => (
              <div key={i} className="card" style={{ padding: 20, borderTop: '3px solid ' + s.color }}>
                <div style={{ fontSize: 24, fontWeight: 700, color: s.color }}>{s.val}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{s.label}</div>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="search-bar" style={{ flex: 1, minWidth: 220 }}>
              <Search size={15} />
              <input className="form-input" placeholder="Nome, CPF, OS, ID..." value={searchInput} onChange={e => setSearchInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && setSearch(searchInput)} />
            </div>
            <button className="btn btn-secondary" onClick={() => setSearch(searchInput)} style={{ padding: '0 16px', height: 38 }}><Search size={15} /></button>
            <input className="form-input" type="date" style={{ width: 150 }} value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
            <input className="form-input" type="date" style={{ width: 150 }} value={dateTo} onChange={e => setDateTo(e.target.value)} />
            <select className="form-input" style={{ width: 180 }} value={vendedorFilter} onChange={e => setVendedorFilter(e.target.value)}>
              <option value="">Todos vendedores</option>
              {vendedores.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </div>

          {loading ? <div className="empty-state"><p>Carregando...</p></div> :
            filtered.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon"><ShoppingCart size={40} /></div>
                <h3>Nenhuma venda encontrada.</h3>
                <button className="btn btn-primary" onClick={() => setTab('pdv')}><Plus size={15} /> Nova Venda</button>
              </div>
            ) : (
              <div className="card">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left' }}>Cliente / Vendedor</th>
                        <th style={{ textAlign: 'center' }}>Venda / Data</th>
                        <th style={{ textAlign: 'center' }}>Valor Total</th>
                        <th>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.slice((pagina-1)*POR_PAGINA, pagina*POR_PAGINA).map(v => {
                        const pag = PAGAMENTOS.find(p => p.value === v.payment_method);
                        return (
                          <tr key={v.id}>
                            <td>
                              <div style={{ fontWeight: 600, fontSize: 14 }}>{v.customer_name || '—'}</div>
                              {v.vendedor && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>Vendedor: {v.vendedor}</div>}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ fontWeight: 700, color: '#6366f1' }}>#{String(v.sale_number).padStart(4, '0')}</div>
                              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{formatDateTime(v.created_at)}</div>
                              <div style={{ marginTop: 4 }}>
                                <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 12, background: 'rgba(99,102,241,.15)', color: '#6366f1', display: 'inline-block' }}>
                                  {pag?.icon} {pag?.label || v.payment_method}{v.installments > 1 ? ' ' + v.installments + 'x' : ''}
                                </span>
                              </div>
                              <div style={{ fontSize: 11, marginTop: 3, color: v.status === 'concluida' ? '#22c55e' : v.status === 'cancelada' ? '#f87171' : 'var(--text-muted)' }}>
                                {v.status === 'concluida' ? '✓ Concluída' : v.status === 'cancelada' ? '✗ Cancelada' : v.status}
                              </div>
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ fontWeight: 700, color: '#22c55e', fontSize: 15 }}>{formatBRL(v.total)}</div>
                              {(v.entrada || 0) > 0 && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>— {formatBRL(v.entrada || 0)} entrada</div>}
                              {v.discount > 0 && <div style={{ fontSize: 11, color: '#f87171' }}>— {formatBRL(v.discount)} desc.</div>}
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                <IconBtn onClick={() => setViewSale(v)} title="Ver detalhes" color="#94a3b8"><Eye size={14} /></IconBtn>
                                <IconBtn onClick={() => imprimirComprovante(v)} title="Comprovante de pagamento" color="#06b6d4"><FileText size={14} /></IconBtn>
                                {/* Carne e instrumento de divida so existem em venda no crediario (antes apareciam em todas e davam erro). */}
                                {v.payment_method === 'crediario' && <IconBtn onClick={() => imprimirCarne(v)} title="Carnê de pagamento" color="#f59e0b"><Receipt size={14} /></IconBtn>}
                                {v.payment_method === 'crediario' && <IconBtn onClick={() => imprimirInstrumentoDivida(v)} title="Instrumento de dívida" color="#a855f7"><Save size={14} /></IconBtn>}
                                <IconBtn onClick={() => imprimirQuitacao(v)} title="Comprovante de quitação" color="#22c55e"><FileText size={14} /></IconBtn>
                                <IconBtn onClick={() => imprimirComprovante(v)} title="Imprimir" color="#6366f1"><Printer size={14} /></IconBtn>
                                {focusAtivo && v.status !== 'cancelada' && (() => {
                                  const nota = notasPorVenda[v.id];
                                  const ocupado = emitindoNota === v.id;
                                  const cfg = nota?.status === 'autorizado'
                                    ? { cor: '#22c55e', texto: 'NFC-e ✓', dica: 'NFC-e autorizada — clique para abrir a nota (DANFE)' }
                                    : nota?.status === 'gerado'
                                    ? { cor: '#f59e0b', texto: 'NFC-e ⏳', dica: 'NFC-e em processamento — clique para verificar' }
                                    : nota?.status === 'erro'
                                    ? { cor: '#f87171', texto: 'NFC-e ↻', dica: 'Última tentativa falhou: ' + (nota.erro_mensagem || '') + ' — clique para tentar de novo' }
                                    : { cor: '#10b981', texto: 'Emitir NFC-e', dica: 'Emitir nota fiscal (NFC-e) desta venda' };
                                  return (
                                    <IconBtn onClick={() => !ocupado && emitirNota(v)} title={cfg.dica} color={cfg.cor}>
                                      <span style={{ fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{ocupado ? 'Emitindo…' : cfg.texto}</span>
                                    </IconBtn>
                                  );
                                })()}
                                <IconBtn onClick={() => excluirVenda(v)} title="Excluir venda" color="#f87171"><Trash2 size={14} /></IconBtn>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div style={{ padding: '10px 16px', fontSize: 13, color: 'var(--text-muted)', borderTop: '1px solid var(--border)' }}>
                  {filtered.length} venda(s) | Total: {formatBRL(filtered.reduce((s, v) => s + v.total, 0))} — Pag. {pagina}/{Math.ceil(filtered.length/POR_PAGINA)}
                  <div style={{ display:'flex', gap:6, marginTop:6, flexWrap:'wrap' }}>
                    <button onClick={() => setPagina(p => Math.max(1,p-1))} disabled={pagina===1} style={{ padding:'3px 10px', borderRadius:6, border:'1px solid var(--border)', background:pagina===1?'transparent':'var(--primary)', color:pagina===1?'var(--text-muted)':'#fff', cursor:pagina===1?'not-allowed':'pointer', fontSize:12 }}>← Ant</button>
                    {Array.from({length:Math.ceil(filtered.length/POR_PAGINA)},(_,i)=>i+1).filter(n=>Math.abs(n-pagina)<=2).map(n=>(<button key={n} onClick={()=>setPagina(n)} style={{ padding:'3px 8px', borderRadius:6, border:'1px solid var(--border)', background:n===pagina?'var(--primary)':'transparent', color:n===pagina?'#fff':'var(--text-muted)', cursor:'pointer', fontWeight:n===pagina?700:400, fontSize:12 }}>{n}</button>))}
                    <button onClick={() => setPagina(p => Math.min(Math.ceil(filtered.length/POR_PAGINA),p+1))} disabled={pagina===Math.ceil(filtered.length/POR_PAGINA)} style={{ padding:'3px 10px', borderRadius:6, border:'1px solid var(--border)', background:pagina===Math.ceil(filtered.length/POR_PAGINA)?'transparent':'var(--primary)', color:pagina===Math.ceil(filtered.length/POR_PAGINA)?'var(--text-muted)':'#fff', cursor:pagina===Math.ceil(filtered.length/POR_PAGINA)?'not-allowed':'pointer', fontSize:12 }}>Prox →</button>
                  </div>
                </div>
              </div>
            )}
        </>
      )}

      {/* Visual novo: o mesmo Caixa do dia do Financeiro (abertura, saidas e fechamento). */}
      {tab === 'caixa' && visualNovo && <CaixaDoDia />}
      {tab === 'caixa' && !visualNovo && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>Caixa do Dia</h2>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '4px 0 0' }}>{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            </div>
            <button className="btn btn-secondary" onClick={loadCaixa}>🔄 Atualizar</button>
          </div>

          {caixaLoading ? (
            <div className="empty-state"><p>Carregando...</p></div>
          ) : caixaData.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon"><Receipt size={40} /></div>
              <h3>Nenhum recebimento hoje ainda.</h3>
            </div>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 14, marginBottom: 20 }}>
                {Object.entries(caixaPorForma).map(([forma, valor]) => {
                  const info = FORMA_LABELS[forma] || { label: forma, icon: '💰' };
                  return (
                    <div key={forma} className="card" style={{ padding: 16, borderTop: '3px solid #6366f1' }}>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>{info.icon} {info.label}</div>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#22c55e' }}>{formatBRL(valor)}</div>
                    </div>
                  );
                })}
                <div className="card" style={{ padding: 16, borderTop: '3px solid #22c55e', background: 'rgba(34,197,94,.06)' }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>TOTAL DO DIA</div>
                  <div style={{ fontSize: 22, fontWeight: 900, color: '#22c55e' }}>{formatBRL(caixaTotal)}</div>
                </div>
              </div>

              <div className="card">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left' }}>Hora</th>
                        <th style={{ textAlign: 'left' }}>Descrição</th>
                        <th style={{ textAlign: 'left' }}>Categoria</th>
                        <th style={{ textAlign: 'center' }}>Forma</th>
                        <th style={{ textAlign: 'right' }}>Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {caixaData.map((t: any) => {
                        const info = FORMA_LABELS[t.payment_method] || { label: t.payment_method || '--', icon: '' };
                        return (
                          <tr key={t.id}>
                            <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t.paid_at ? new Date(t.paid_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '--'}</td>
                            <td style={{ fontSize: 13 }}>{t.description}</td>
                            <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t.category || '--'}</td>
                            <td style={{ textAlign: 'center', fontSize: 12 }}>{info.icon} {info.label}</td>
                            <td style={{ textAlign: 'right', fontWeight: 700, color: '#22c55e' }}>{formatBRL(Number(t.amount || 0))}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'pdv' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 400px', gap: 20, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="card" style={{ padding: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 14 }}>Dados Principais</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 14 }}>
                <div><label className="form-label">Data da Venda</label><input className="form-input" type="date" value={saleDate} onChange={e => setSaleDate(e.target.value)} /></div>
                <div>
                  <label className="form-label">Funcionário / Vendedor</label>
                  <select className="form-input" value={funcionario} onChange={e => setFuncionario(e.target.value)} style={{ cursor: 'pointer' }}>
                    <option value="">— Selecione o vendedor —</option>
                    {profissionais.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
                  </select>
                </div>
                <div><label className="form-label">Filial / Unidade</label><input className="form-input" defaultValue="Matriz" /></div>
              </div>

              <div style={{ position: 'relative', marginBottom: 14 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <FileText size={13} style={{ color: '#6366f1' }} /> Importar Ordem de Serviço * <span style={{ fontSize: 11, color: '#f87171', fontWeight: 600 }}>— obrigatório</span>
                </label>
                <input className="form-input" placeholder="Nº da OS ou nome do cliente..." value={osSearch} onChange={e => { setOsSearch(e.target.value); setShowOsSug(true); }} onFocus={() => setShowOsSug(true)} style={{ background: 'rgba(99,102,241,.05)', borderColor: osVinculada ? 'rgba(34,197,94,.5)' : 'rgba(99,102,241,.3)' }} />
                {showOsSug && (
                  <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, maxHeight: 240, overflowY: 'auto', boxShadow: '0 8px 24px rgba(0,0,0,.4)', marginTop: 2 }}>
                    {filteredOS.length === 0 ? <div style={{ padding: '12px 16px', color: 'var(--text-muted)', fontSize: 13 }}>Nenhuma OS encontrada</div>
                    : filteredOS.map(os => (
                      <div key={os.id} onClick={() => importarOS(os)} style={{ padding: '10px 16px', cursor: 'pointer', borderBottom: '1px solid var(--border)', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'rgba(99,102,241,.08)')} onMouseLeave={e => (e.currentTarget.style.background = '')}>
                        <div>
                          <span style={{ color: '#6366f1', fontWeight: 700, marginRight: 10 }}>OS #{String(os.os_number).padStart(4, '0')}</span>
                          <span style={{ fontWeight: 500 }}>{os.customer_name}</span>
                          {os.frame_brand && <span style={{ color: 'var(--text-muted)', marginLeft: 8, fontSize: 12 }}>{os.frame_brand}</span>}
                        </div>
                        <span style={{ color: '#22c55e', fontWeight: 700 }}>{formatBRL(os.total || 0)}</span>
                      </div>
                    ))}
                    <div onClick={() => setShowOsSug(false)} style={{ padding: '8px 16px', cursor: 'pointer', fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', borderTop: '1px solid var(--border)' }}>Fechar</div>
                  </div>
                )}
                {osVinculada && (
                  <div style={{ marginTop: 8, padding: '8px 12px', background: 'rgba(34,197,94,.08)', border: '1px solid rgba(34,197,94,.2)', borderRadius: 8, fontSize: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#22c55e' }}>✓ OS #{String(osVinculada.os_number).padStart(4, '0')} — {osVinculada.customer_name}</span>
                    <button onClick={() => { setOsVinculada(null); setCartItems([]); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#f87171', fontSize: 11 }}>Remover</button>
                  </div>
                )}
              </div>

              <div>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Users size={13} style={{ color: '#06b6d4' }} /> Cliente *</label>
                {visualNovo ? (
                  // Visual novo (Fase 7): um campo so, com sugestoes - antes era uma lista com os 5 mil clientes (tela pesada).
                  <div style={{ position: 'relative' }}>
                    <input className="form-input" placeholder="Digite o nome do cliente..." value={customerName} autoComplete="off"
                      onChange={e => { setCustomerName(e.target.value); setSelectedCustomer(''); }}
                      style={{ borderColor: selectedCustomer ? 'rgba(34,197,94,.5)' : undefined }} />
                    {selectedCustomer
                      ? <div style={{ fontSize: 11, color: '#22c55e', marginTop: 4 }}>✓ Cliente cadastrado</div>
                      : customerName.trim().length > 1 && (
                        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, maxHeight: 220, overflowY: 'auto', boxShadow: '0 8px 24px rgba(0,0,0,.4)' }}>
                          {customers.filter(c => norm(c.name).includes(norm(customerName))).slice(0, 8).map(c => (
                            <div key={c.id} onClick={() => { setSelectedCustomer(c.id); setCustomerName(c.name); }}
                              style={{ padding: '9px 14px', cursor: 'pointer', borderBottom: '1px solid var(--border)', fontSize: 13 }}
                              onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,.05)')}
                              onMouseLeave={e => (e.currentTarget.style.background = '')}>{c.name}</div>
                          ))}
                          {customers.filter(c => norm(c.name).includes(norm(customerName))).length === 0 && (
                            <div style={{ padding: '9px 14px', fontSize: 12, color: 'var(--text-muted)' }}>Nenhum cliente cadastrado com esse nome (a venda fica só com o nome digitado).</div>
                          )}
                        </div>
                      )}
                  </div>
                ) : (
                <div style={{ display: 'flex', gap: 10 }}>
                  <select className="form-input" style={{ flex: 1 }} value={selectedCustomer} onChange={e => { const c = customers.find(c => c.id === e.target.value); setSelectedCustomer(e.target.value); setCustomerName(c?.name || ''); }}>
                    <option value="">Selecionar cliente cadastrado...</option>
                    {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <input className="form-input" style={{ flex: 1 }} placeholder="Ou digite o nome *" value={customerName} onChange={e => { setCustomerName(e.target.value); setSelectedCustomer(''); }} />
                </div>
                )}
                <AvisoDebito customerId={selectedCustomer} />
                <AvisoFeirao customerId={selectedCustomer} />
              </div>
            </div>

            <div className="card" style={{ padding: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 14 }}>Produtos e Serviços</div>
              <div style={{ position: 'relative', marginBottom: 14 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <div className="search-bar" style={{ flex: 1 }}>
                    <Search size={15} />
                    <input className="form-input" placeholder="Pesquise produto por nome, referência ou código de barras..." value={productSearch} onChange={e => { setProductSearch(e.target.value); setShowProductSug(true); }} onFocus={() => setShowProductSug(true)} />
                  </div>
                  <button className="btn btn-primary" style={{ fontSize: 12, padding: '0 16px' }} onClick={() => { if (productSearch.trim()) { const found = products.find(p => p.name.toLowerCase().includes(productSearch.toLowerCase())); if (found) addToCart(found); } }}>+ Incluir Item</button>
                </div>
                {showProductSug && filteredProducts.length > 0 && (
                  <div style={{ position: 'absolute', top: '100%', left: 0, right: 80, zIndex: 50, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, maxHeight: 200, overflowY: 'auto', boxShadow: '0 8px 24px rgba(0,0,0,.4)', marginTop: 2 }}>
                    {filteredProducts.map(p => (
                      <div key={p.id} onClick={() => addToCart(p)} style={{ padding: '10px 16px', cursor: 'pointer', borderBottom: '1px solid var(--border)', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'rgba(99,102,241,.08)')} onMouseLeave={e => (e.currentTarget.style.background = '')}>
                        <div><div style={{ fontWeight: 500 }}>{p.name}</div><div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{p.code ? 'Ref: ' + p.code + ' · ' : ''}{p.brand ? p.brand + ' · ' : ''}Estoque: {p.stock}</div></div>
                        <div style={{ fontWeight: 700, color: '#22c55e' }}>{formatBRL(p.sale_price)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th style={{ textAlign: 'left', fontSize: 11 }}>Referência</th><th style={{ textAlign: 'left', fontSize: 11 }}>Produto / Serviço</th><th style={{ fontSize: 11 }}>Qtde</th><th style={{ fontSize: 11 }}>Val. Unit.</th><th style={{ fontSize: 11 }}>Acrés./Desc.</th><th style={{ fontSize: 11 }}>Val. Total</th><th></th></tr></thead>
                  <tbody>
                    {cartItems.length === 0 ? (
                      <tr><td colSpan={7} style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)', fontSize: 13 }}>Nenhum item adicionado</td></tr>
                    ) : cartItems.map((item, idx) => (
                      <tr key={idx}>
                        <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{products.find(p => p.id === item.product_id)?.code || '—'}</td>
                        <td style={{ fontSize: 13, fontWeight: 500 }}>{item.description}</td>
                        <td><input type="number" min="1" value={item.quantity} onChange={e => updateQty(idx, parseInt(e.target.value) || 1)} style={{ width: 55, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-input)', border: '1px solid var(--border)', color: 'var(--text)', textAlign: 'center', fontSize: 12 }} /></td>
                        <td><input type="number" min="0" step="0.01" value={item.unit_price} onChange={e => updatePrice(idx, parseFloat(e.target.value) || 0)} style={{ width: 85, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-input)', border: '1px solid var(--border)', color: 'var(--text)', fontSize: 12 }} /></td>
                        <td><input type="number" step="0.01" value={item.acrescimo} onChange={e => updateAcrescimo(idx, parseFloat(e.target.value) || 0)} style={{ width: 80, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-input)', border: '1px solid var(--border)', color: item.acrescimo >= 0 ? '#22c55e' : '#f87171', fontSize: 12, textAlign: 'center' }} /></td>
                        <td style={{ fontWeight: 700, color: '#6366f1', fontSize: 13 }}>{formatBRL(item.total + item.acrescimo)}</td>
                        <td><button onClick={() => removeItem(idx)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#f87171', padding: 4 }}><Trash2 size={14} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card" style={{ padding: 20 }}>
              <label className="form-label">Observação</label>
              <textarea className="form-input" rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Observações relevantes..." />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, position: 'sticky', top: 20 }}>
            <div className="card" style={{ padding: 20, borderTop: '3px solid #6366f1' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>TOTAL DA VENDA</div>
              <div style={{ fontSize: 32, fontWeight: 800, color: '#6366f1', marginBottom: 16 }}>{formatBRL(total)}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8 }}><span style={{ color: 'var(--text-muted)' }}>Subtotal</span><span>{formatBRL(subtotal)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Desconto (R$)</span>
                <input type="number" min="0" step="0.01" value={discount} onChange={e => setDiscount(parseFloat(e.target.value) || 0)} style={{ width: 90, padding: '4px 8px', borderRadius: 6, textAlign: 'right', background: 'var(--bg-input)', border: '1px solid var(--border)', color: '#f87171', fontSize: 13 }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Entrada / Sinal (R$)</span>
                <input type="number" min="0" step="0.01" value={entrada} onChange={e => setEntrada(parseFloat(e.target.value) || 0)} style={{ width: 90, padding: '4px 8px', borderRadius: 6, textAlign: 'right', background: 'var(--bg-input)', border: '1px solid var(--border)', color: '#22c55e', fontSize: 13 }} />
              </div>
              {entrada > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(248,113,113,.1)', borderRadius: 8, marginTop: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#f87171' }}>Saldo a Pagar</span>
                  <span style={{ fontSize: 15, fontWeight: 800, color: '#f87171' }}>{formatBRL(saldo)}</span>
                </div>
              )}
            </div>

            <div className="card" style={{ padding: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 12 }}>Dados de Pagamento</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
                {PAGAMENTOS.filter(p => p.value !== 'boleto' || boletoHabilitado).map(p => (
                  <button key={p.value} onClick={() => setPayment(p.value)} style={{ padding: '10px 8px', borderRadius: 8, border: '2px solid', borderColor: payment === p.value ? '#6366f1' : 'var(--border)', background: payment === p.value ? 'rgba(99,102,241,.12)' : 'var(--bg-card)', color: payment === p.value ? '#6366f1' : 'var(--text-muted)', cursor: 'pointer', fontSize: 12, fontWeight: 600, transition: 'all .15s' }}>
                    {p.icon} {p.label}
                  </button>
                ))}
              </div>
              {entrada > 0 && saldo >= 0 && (
                <div style={{ marginBottom: 12 }}>
                  <label className="form-label">A entrada de {formatBRL(entrada)} foi paga em</label>
                  <select className="form-input" value={formaEntradaVenda} onChange={e => setFormaEntradaVenda(e.target.value)}>
                    {PAGAMENTOS.filter(p => !['crediario', 'boleto'].includes(p.value)).map(p => <option key={p.value} value={p.value}>{p.icon} {p.label}</option>)}
                  </select>
                </div>
              )}
              {(payment === 'credito' || payment === 'crediario') && (
                <div style={{ marginBottom: 12 }}>
                  <label className="form-label">Parcelas</label>
                  <select className="form-input" value={installments} onChange={e => { const n=parseInt(e.target.value); setInstallments(n); if(payment==='crediario') setParcelasEdit(gerarParcelasEdit(n,saldo,dueDate)); }}>
                    {[1,2,3,4,5,6,7,8,9,10,11,12].map(n => <option key={n} value={n}>{n}x {formatBRL(saldo/n)}</option>)}
                  </select>
                </div>
              )}
              {payment === 'crediario' && (
                <div style={{ marginBottom: 12 }}>
                  <label className="form-label">1º Vencimento</label>
                  <input className="form-input" type="date" value={dueDate} onChange={e => { setDueDate(e.target.value); setParcelasEdit(gerarParcelasEdit(installments,saldo,e.target.value)); }} />
                </div>
              )}
              {payment === 'crediario' && parcelasEdit.length > 0 && (
                <div style={{ marginBottom:12 }}>
                  <div style={{ fontSize:12, fontWeight:700, color:'var(--text-muted)', marginBottom:6 }}>EDITAR PARCELAS</div>
                  {parcelasEdit.map((p,i) => (
                    <div key={i} style={{ display:'flex', gap:6, alignItems:'center', marginBottom:6 }}>
                      <span style={{ fontSize:12, fontWeight:700, color:'#6366f1', minWidth:22 }}>{i+1}x</span>
                      <input type="number" step="0.01" value={p.amount} onChange={e => { const novoVal=parseFloat(e.target.value)||0; setParcelasEdit(prev => { const totAntes=prev.slice(0,i).reduce((s,x)=>s+x.amount,0); const resto=saldo-totAntes-novoVal; const restoParcelas=prev.length-i-1; const novaParc=restoParcelas>0?Math.round((resto/restoParcelas)*100)/100:0; return prev.map((x,j)=>j===i?{...x,amount:novoVal}:j>i?{...x,amount:novaParc}:x); }); }} style={{ width:90, padding:'4px 8px', borderRadius:6, border:'1px solid var(--border)', background:'var(--bg-input)', color:'var(--text)', fontSize:12 }}/>
                      <input type="date" value={p.due_date} onChange={e => { const novaData=e.target.value; setParcelasEdit(prev => prev.map((x,j) => { if(j===i) return {...x,due_date:novaData}; if(j>i && novaData){ const d=somarMeses(new Date(novaData+'T12:00:00'),j-i); return {...x,due_date:toLocalDateStr(d)}; } return x; })); }} style={{ flex:1, padding:'4px 8px', borderRadius:6, border:'1px solid var(--border)', background:'var(--bg-input)', color:'var(--text)', fontSize:12 }}/>
                    </div>
                  ))}
                </div>
              )}
              {payment === 'dinheiro' && (
                <div style={{ marginBottom: 12 }}>
                  <label className="form-label">Valor Recebido (R$)</label>
                  <input className="form-input" type="number" min="0" step="0.01" value={received || ''} onChange={e => setReceived(parseFloat(e.target.value) || 0)} placeholder="0,00" />
                  {received >= saldo && saldo > 0 && <div style={{ marginTop: 8, padding: '8px 12px', borderRadius: 8, background: 'rgba(34,197,94,.12)', color: '#22c55e', fontSize: 14, fontWeight: 700 }}>Troco: {formatBRL(troco)}</div>}
                </div>
              )}
              <div style={{ marginBottom: 12 }}>
                <label className="form-label">Cód. Autorização</label>
                <input className="form-input" placeholder="0001" />
              </div>
            </div>

            {payment === 'boleto' ? (
              <button onClick={gerarBoleto} disabled={saving || cartItems.length === 0} style={{ width: '100%', padding: '16px', borderRadius: 12, border: 'none', background: cartItems.length === 0 ? 'rgba(99,102,241,.3)' : '#f59e0b', color: 'white', fontSize: 15, fontWeight: 700, cursor: cartItems.length === 0 ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                📄 {saving ? 'Gerando boleto...' : 'Gerar Boleto — ' + formatBRL(saldo || total)}
              </button>
            ) : (
            <button onClick={finalizeSale} disabled={saving || cartItems.length === 0} style={{ width: '100%', padding: '16px', borderRadius: 12, border: 'none', background: cartItems.length === 0 ? 'rgba(99,102,241,.3)' : '#6366f1', color: 'white', fontSize: 15, fontWeight: 700, cursor: cartItems.length === 0 ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Receipt size={18} /> {saving ? 'Finalizando...' : 'Receber Pagamento — ' + formatBRL(saldo || total)}
            </button>
            )}
            <button onClick={clearCart} style={{ width: '100%', padding: '10px', borderRadius: 10, border: '1px solid var(--border)', background: 'none', color: 'var(--text-muted)', fontSize: 13, cursor: 'pointer' }}>🗑️ Limpar carrinho</button>
            <button onClick={() => setTab('lista')} style={{ width: '100%', padding: '10px', borderRadius: 10, border: '1px solid var(--border)', background: 'none', color: 'var(--text-muted)', fontSize: 13, cursor: 'pointer' }}>← Voltar</button>
          </div>
        </div>
      )}

      {viewSale && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: 520, width: '95%' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Venda #{String(viewSale.sale_number).padStart(4, '0')}</h2>
              <button onClick={() => setViewSale(null)}><X size={18} /></button>
            </div>
            <div className="modal-body">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {[
                  ['Cliente', viewSale.customer_name], ['Vendedor', viewSale.vendedor || '—'],
                  ['Pagamento', PAGAMENTOS.find(p => p.value === viewSale.payment_method)?.label || viewSale.payment_method],
                  ['Parcelas', viewSale.installments + 'x'], ['Subtotal', formatBRL(viewSale.subtotal)],
                  ['Desconto', '-' + formatBRL(viewSale.discount)], ['Entrada', formatBRL(viewSale.entrada || 0)],
                  ['TOTAL', formatBRL(viewSale.total)], ['Status', viewSale.status], ['Data', formatDate(viewSale.created_at)],
                ].map(([label, val]) => (
                  <div key={label + val} style={{ padding: '10px 14px', background: 'var(--bg-card)', borderRadius: 8 }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 3 }}>{label}</div>
                    <div style={{ fontSize: 14, fontWeight: label === 'TOTAL' ? 700 : 500, color: label === 'TOTAL' ? '#6366f1' : 'inherit' }}>{val}</div>
                  </div>
                ))}
              </div>
              {viewSale.notes && (
                <div style={{ marginTop: 10, padding: '10px 14px', background: 'var(--bg-card)', borderRadius: 8 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 3 }}>Observações</div>
                  <div style={{ fontSize: 13 }}>{viewSale.notes}</div>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
                <button className="btn btn-secondary" onClick={() => imprimirComprovante(viewSale)} style={{ fontSize: 12 }}><FileText size={13} /> Comprovante</button>
                <button className="btn btn-secondary" onClick={() => imprimirCarne(viewSale)} style={{ fontSize: 12 }}><Receipt size={13} /> Carnê</button>
                <button className="btn btn-secondary" onClick={() => imprimirInstrumentoDivida(viewSale)} style={{ fontSize: 12 }}><Save size={13} /> Instr. Dívida</button>
                <button className="btn btn-secondary" onClick={() => imprimirQuitacao(viewSale)} style={{ fontSize: 12 }}><Printer size={13} /> Quitação</button>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setViewSale(null)}>Fechar</button>
            </div>
          </div>
        </div>
      )}

      {notaParaEmitir && (() => {
        const v = notaParaEmitir;
        const entrada = v.entrada || 0;
        const temEntrada = entrada > 0 && v.payment_method === 'crediario';
        const pag = PAGAMENTOS.find(p => p.value === v.payment_method);
        return (
          <div className="modal-overlay">
            <div className="modal" style={{ maxWidth: 440, width: '95%' }} onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h2 className="modal-title">Emitir NFC-e — Venda #{String(v.sale_number).padStart(4, '0')}</h2>
                <button onClick={() => setNotaParaEmitir(null)}><X size={18} /></button>
              </div>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  Cliente: <strong style={{ color: 'inherit' }}>{v.customer_name || 'Consumidor'}</strong><br />
                  Pagamento: <strong style={{ color: 'inherit' }}>{pag?.label || v.payment_method}</strong>
                </div>

                <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: cpfClienteNota ? 'pointer' : 'default', fontSize: 14 }}>
                  <input type="checkbox" checked={incluirCpf} disabled={!cpfClienteNota}
                    onChange={e => setIncluirCpf(e.target.checked)} style={{ marginTop: 3 }} />
                  <span>
                    O cliente pediu <strong>CPF na nota</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {cpfClienteNota ? `CPF cadastrado: ${cpfClienteNota}` : 'Cliente sem CPF no cadastro — a nota sai sem CPF.'}
                    </div>
                  </span>
                </label>

                {temEntrada && (
                  <div>
                    <label className="form-label">A entrada de {formatBRL(entrada)} foi paga em</label>
                    <select className="form-input" value={formaEntrada} onChange={e => setFormaEntrada(e.target.value)}>
                      {PAGAMENTOS.filter(p => p.value !== 'crediario').map(p => <option key={p.value} value={p.value}>{p.icon} {p.label}</option>)}
                    </select>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>O restante vai na nota como Crédito Loja (crediário).</div>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button className="btn btn-secondary" onClick={() => setNotaParaEmitir(null)}>Cancelar</button>
                <button className="btn btn-primary" onClick={() => emitirNota(v, { incluir_cpf: incluirCpf, forma_entrada: formaEntrada })}>Emitir NFC-e</button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
