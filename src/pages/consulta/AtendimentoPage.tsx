import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useVisualNovo } from '../../lib/visualNovo';
import { supabase } from '../../lib/supabase';
import {
  Eye, ClipboardList, FileText,
  Save, Printer, ArrowLeft, CheckCircle, User, History, ShoppingBag,
  Paperclip, Upload, Plus, X as XIcon
} from 'lucide-react';
import toast from 'react-hot-toast';
import { bloco, linhas, tabela, esc, htmlExames, CSS_FICHA_PAGINAS, PAGINAR_FICHA, TONO_TECNICAS, TONO_PADRAO } from './fichaExames';
import { carregarFormasPagamento, comFormaAtual } from './formasPagamento';
import { receituarioFaixa, fichaFaixa, documentoFaixa, type ModeloImpressao } from './modeloFaixa';
import EscolherAvaliacoes, { SECAO_KEY_MAP } from './EscolherAvaliacoes';
import { abrirDocumentoImprimivel, getCabecalhoLoja, tintColor, CABECALHO_COR_PADRAO, type DadosLoja } from '../../utils/printDoc';
import {
  type Section, type Accordion,
  inp, num, fmtRx, validateRxField, validateRxRow,
  RxInput, Field, FInput, FTextarea, AccordionSection, OdOeGrid, ColHeader, RxTable,
} from './atendimentoUI';

// ─── página principal ─────────────────────────────────────────────────────────
export default function AtendimentoPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const isNew = id === 'novo' || !id;
  const newData = location.state as any;
  const { tenantId, user } = useAuth();
  const navigate = useNavigate();
  const visualNovo = useVisualNovo(tenantId);

  const [consultation, setConsultation] = useState<any>(null);
  // Telefone do cliente: documentos (receita, atestado...) com botao "Enviar ao cliente no WhatsApp" (C3, 26/10/2026).
  const [foneCliente, setFoneCliente] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const creatingRef = useRef(false);
  const [gerandoOS, setGerandoOS] = useState(false);
  const [section, setSection] = useState<Section>('prescricao_oculos');
  useEffect(() => {
    const cid = consultation?.customer_id || newData?.customerId;
    if (!tenantId || !cid) return;
    supabase.from('customers').select('phone,whatsapp,birth_date').eq('id', cid).eq('tenant_id', tenantId).maybeSingle()
      .then(({ data }) => {
        setFoneCliente(String(data?.whatsapp || data?.phone || '').replace(/\D/g, ''));
        setNascimento(data?.birth_date ? String(data.birth_date).slice(0, 10) : '');
      });
  }, [tenantId, consultation?.customer_id]);  // eslint-disable-line react-hooks/exhaustive-deps
  // Idade do paciente na data da consulta (pedido do Carlos, 03/12/2026), pela data de nascimento do cadastro.
  const [nascimento, setNascimento] = useState('');
  const whatsDoc = (descricao: string) => foneCliente
    ? { whatsapp: { phone: foneCliente, customer_name: consultation?.customer_name || 'cliente', descricao } } : {};
  const [open, setOpen] = useState<Record<Accordion, boolean>>({
    anamnese: false, ult_prescricao: false, acuidade: false, biomicroscopia: false,
    ceratometria: false, tonometria: false, forometria: false, oftalmoscopia: false,
    retin_din: false, retin_est: false, aval_motora: false, rx_final: true,
    amplitude: false, afinamento: false, dx: false, flexibilidade: false,
    adicao: false, ppc: false, reflexos: false, reservas: false,
    subjetivo: false, ambulatorial: false
  });
  const [secaoOrder, setSecaoOrder] = useState<Accordion[]>([]);
  // Modelo proprio de receita e ficha da clinica (so quem tem ficha_layout.modelo_impressao; hoje a The Opto).
  const [modeloDoc, setModeloDoc] = useState<ModeloImpressao | null>(null);
  const [rodapeConfig, setRodapeConfig] = useState<{ ativo: boolean; html: string }>({ ativo: false, html: '' });
  const secOrder = (a: Accordion) => { const i = secaoOrder.indexOf(a); return i === -1 ? 999 : i; };
  const secVisible = (a: Accordion) => secaoOrder.length === 0 || secaoOrder.includes(a);

  const [queixa, setQueixa] = useState('');
  const [ultExameData, setUltExameData] = useState('');
  const [anamneseObs, setAnamneseObs] = useState('');
  const [sintomas, setSintomas] = useState<string[]>([]);
  const [doencasOculares, setDoencasOculares] = useState<string[]>([]);
  const [doencasSistemicas, setDoencasSistemicas] = useState<string[]>([]);
  const [medicamentos, setMedicamentos] = useState<string[]>([]);
  const [usaOculos, setUsaOculos] = useState(false);
  const [usaLC, setUsaLC] = useState(false);
  const [antFamiliares, setAntFamiliares] = useState<string[]>([]);
  const [antObs, setAntObs] = useState('');

  const [ultRx, setUltRx] = useState({
    re_esf: '', re_cil: '', re_eixo: '', re_adicao: '', re_dnp: '',
    le_esf: '', le_cil: '', le_eixo: '', le_adicao: '', le_dnp: '', lente: ''
  });

  const [av, setAv] = useState({
    sc_od_vl: '', sc_oe_vl: '', sc_ao_vl: '', cc_od_vl: '', cc_oe_vl: '', cc_ao_vl: '',
    sc_od_vp: '', sc_oe_vp: '', cc_od_vp: '', cc_oe_vp: '', ph_od: '', ph_oe: ''
  });

  const [bio, setBio] = useState<Record<string, string>>({});
  const setBioField = (f: string, v: string) => setBio(p => ({ ...p, [f]: v }));
  const [cerat, setCerat] = useState({ od: '', oe: '', miras: '' });
  const [tono, setTono] = useState({ od: '', oe: '', hora: '' });
  // Tipo da tonometria (era fixo em Transpalpebral). 'Outro' abre um campo para escrever a tecnica.
  const [tonoTecnica, setTonoTecnica] = useState(TONO_PADRAO);
  const [tonoOutra, setTonoOutra] = useState('');
  const tonoTecnicaFinal = tonoTecnica === 'Outro' ? (tonoOutra.trim() || 'Outro') : tonoTecnica;
  const [foro, setForo] = useState({ tecnica: '', longe_sc: '', longe_cc: '', cm40_sc: '', cm40_cc: '', cm20_sc: '', cm20_cc: '' });
  const [oftal, setOftal] = useState<Record<string, string>>({});
  const setOftalField = (f: string, v: string) => setOftal(p => ({ ...p, [f]: v }));
  const [reflex, setReflex] = useState<Record<string, string>>({});
  const setReflexField = (f: string, v: string) => setReflex(p => ({ ...p, [f]: v }));
  const [motor, setMotor] = useState<Record<string, string>>({});
  const setMotorField = (f: string, v: string) => setMotor(p => ({ ...p, [f]: v }));
  const [ppc, setPpc] = useState({ or: '', luz: '', fv: '', obs: '' });
  const [reservas, setReservas] = useState({ rfn_perto: '', rfp_perto: '', rfn_longe: '', rfp_longe: '', obs: '' });
  const [subjOd, setSubjOd] = useState<Record<string, string>>({ ESF: '', CIL: '', EIXO: '', AV: '' });
  const [subjOe, setSubjOe] = useState<Record<string, string>>({ ESF: '', CIL: '', EIXO: '', AV: '' });
  const [subjObs, setSubjObs] = useState('');
  const [afin, setAfin] = useState<Record<string, string>>({});
  const setAfinField = (f: string, v: string) => setAfin(p => ({ ...p, [f]: v }));
  const [adic, setAdic] = useState({ valor_od: '', valor_oe: '', av_od: '', av_oe: '', distancia: '', obs: '' });
  const [ampl, setAmpl] = useState({ od: '', oe: '', metodo: '', obs: '' });
  const [flex, setFlex] = useState({ lente: '', resultado_od: '', resultado_oe: '', facilidade_bino: '', facilidade_mono: '', obs: '' });
  const [ambul, setAmbul] = useState({
    worth_resultado: '', worth_distancia: '', cores_laminas: '', cores_resultado: '',
    estereopsia_valor: '', estereopsia_teste: '', obs: '',
  });
  const [retinDin, setRetinDin] = useState({ od: '', oe: '', av_od: '', av_oe: '' });
  const [retinEst, setRetinEst] = useState({ od: '', oe: '', av_od: '', av_oe: '' });

  const [rxOd, setRxOd] = useState<Record<string, string>>({ ESF: '', CIL: '', EIXO: '', AV: '', PRISMA: '', DNP: '' });
  const [rxOe, setRxOe] = useState<Record<string, string>>({ ESF: '', CIL: '', EIXO: '', AV: '', PRISMA: '', DNP: '' });
  const [rxAdicao, setRxAdicao] = useState('');
  const [rxAvPerto, setRxAvPerto] = useState('');
  const [rxTipoLente, setRxTipoLente] = useState('');
  const [rxTratamento, setRxTratamento] = useState('');
  const [rxRetorno, setRxRetorno] = useState('');

  const [dxRefrativo, setDxRefrativo] = useState('');
  const [dxMotor, setDxMotor] = useState('');
  const [dxOcular, setDxOcular] = useState('');
  const [dxConduta, setDxConduta] = useState<string[]>([]);
  const [dxControle, setDxControle] = useState('');
  const [dxObs, setDxObs] = useState('');

  const [lcOd, setLcOd] = useState<Record<string, string>>({ ESF: '', CIL: '', EIXO: '', AV: '' });
  const [lcOe, setLcOe] = useState<Record<string, string>>({ ESF: '', CIL: '', EIXO: '', AV: '' });
  const [lcLente, setLcLente] = useState('');
  const [lcObs, setLcObs] = useState('');
  const [status, setStatus] = useState('realizada');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);

  // ── estado extra para documentos ────────────────────────────────────────────
  const [docValorExame, setDocValorExame] = useState('');
  const [docCpf, setDocCpf] = useState('');
  const [docRg, setDocRg] = useState('');
  const [docIdade, setDocIdade] = useState('');
  const idadeAnos = (() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nascimento)) return null;
    const ref = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : new Date().toLocaleDateString('sv-SE');
    const [an, mn, dn] = nascimento.split('-').map(Number), [ar, mr, dr] = ref.split('-').map(Number);
    if (nascimento >= ref) return -1;
    return ar - an - (mr < mn || (mr === mn && dr < dn) ? 1 : 0);
  })();
  const [docCidade, setDocCidade] = useState('');
  const [docProfissional, setDocProfissional] = useState('');
  const [partnerships, setPartnerships] = useState<any[]>([]);
  const [partnershipId, setPartnershipId] = useState('');
  // Cadastro rápido de Parceria (ex: "Cortesia") direto daqui — pedido da
  // Samara, que não sabia onde cadastrar uma opção de atendimento cortesia.
  const [novaParceria, setNovaParceria] = useState<string | null>(null);
  const [salvandoParceria, setSalvandoParceria] = useState(false);
  const salvarNovaParceria = async () => {
    const nome = (novaParceria || '').trim();
    if (!nome) { toast.error('Digite o nome da parceria'); return; }
    setSalvandoParceria(true);
    const { data, error } = await supabase.from('partnerships').insert([{
      tenant_id: tenantId, name: nome, active: true,
    }]).select('id,name,commission_percent').single();
    setSalvandoParceria(false);
    if (error || !data) { toast.error('Erro ao cadastrar parceria'); return; }
    setPartnerships((list: any[]) => [...list, data].sort((a, b) => a.name.localeCompare(b.name)));
    setPartnershipId(data.id);
    setNovaParceria(null);
    toast.success('Parceria cadastrada!');
  };
  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [paymentMethod, setPaymentMethod] = useState('');
  const [anexos, setAnexos] = useState<any[]>([]);
  const [uploadingAnexo, setUploadingAnexo] = useState(false);

  // Dados da clínica (logo, nome, cor de marca) para dar identidade visual
  // própria aos documentos impressos (receituário, atestado, laudo, ficha
  // clínica etc.) em vez de um cabeçalho genérico "OPTOMETRIA" igual pra todo mundo.
  const [clinicaBranding, setClinicaBranding] = useState<DadosLoja | null>(null);
  useEffect(() => {
    if (!tenantId) return;
    (async () => {
      const [{ data }, { data: loja }] = await Promise.all([
        supabase.from('clinic_settings')
          .select('clinic_name,clinic_document,clinic_phone,clinic_email,clinic_address,clinic_city,clinic_state,logo_url,brand_color')
          .eq('tenant_id', tenantId).maybeSingle(),
        supabase.from('store_settings').select('name,cnpj,phone,email,address,city,state,logo_url').eq('tenant_id', tenantId).maybeSingle(),
      ]);
      // Visual novo (consulta como parte da otica, 26/10/2026): os documentos saem com os dados da LOJA (Configuracoes >
      // Dados da Loja). Antes saiam com o cadastro da clinica, que na Castanho estava "CliniOlhos", CNPJ 00.000.000/00.
      const usarLoja = (visualNovo && loja) || (!data && loja);
      const b = usarLoja
        ? { name: loja!.name, cnpj: loja!.cnpj, phone: loja!.phone, email: loja!.email, address: loja!.address,
            city: loja!.city, state: loja!.state, logo_url: loja!.logo_url, brand_color: data?.brand_color }
        : data ? { name: data.clinic_name, cnpj: data.clinic_document, phone: data.clinic_phone, email: data.clinic_email,
            address: data.clinic_address, city: data.clinic_city, state: data.clinic_state, logo_url: data.logo_url,
            brand_color: data.brand_color } : null;
      if (!b) return;
      setClinicaBranding(b as DadosLoja);
      // Cidade dos documentos: era fixa em "Rio de Janeiro" para todas as lojas.
      const cid = [b.city, b.state].filter(Boolean).join(' - ');
      if (cid) setDocCidade(c => (!c || c === 'Rio de Janeiro') ? cid : c);
    })();
  }, [tenantId, visualNovo]);

  useEffect(() => {
    if (!tenantId) return;
    supabase.from('clinic_settings').select('ficha_layout').eq('tenant_id', tenantId).maybeSingle()
      .then(({ data }) => {
        const fl = (data as any)?.ficha_layout;
        setModeloDoc(fl?.modelo_impressao?.nome === 'faixa' ? fl.modelo_impressao : null);
        if (fl && Array.isArray(fl.secoes)) {
          const ordem = fl.secoes.filter((s: any) => s.ativo).map((s: any) => SECAO_KEY_MAP[s.key]).filter(Boolean) as Accordion[];
          setSecaoOrder(ordem);
          setRodapeConfig({ ativo: !!fl.rodape_ativo, html: fl.rodape_html || '' });
        }
      });
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    supabase.from('partnerships').select('id,name,commission_percent').eq('tenant_id', tenantId).eq('active', true).order('name')
      .then(({ data }) => setPartnerships(data || []));
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    carregarFormasPagamento(tenantId).then(setPaymentMethods);
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    if (isNew) {
      if (newData) {
        setConsultation({ customer_name: newData.customerName, professional_name: newData.professionalName, date: newData.date, status: newData.status });
        setDate(newData.date || new Date().toISOString().split('T')[0]);
        setStatus(newData.status || 'realizada');
        // Pré-preenche "Prescrição do Último Exame" com o RX Final da consulta
        // mais recente já registrada para esse paciente (se houver histórico).
        // Evita digitação manual repetida do que o sistema já sabe.
        if (newData.customerId) {
          supabase.from('consultations')
            .select('date,rx_re_esf,rx_re_cil,rx_re_eixo,rx_adicao,rx_re_dnp,rx_le_esf,rx_le_cil,rx_le_eixo,rx_le_dnp,rx_tipo_lente')
            .eq('tenant_id', tenantId).eq('customer_id', newData.customerId)
            .order('date', { ascending: false }).limit(1).maybeSingle()
            .then(({ data: ultima }) => {
              if (!ultima) return;
              setUltRx({
                re_esf: fmtRx(ultima.rx_re_esf), re_cil: fmtRx(ultima.rx_re_cil), re_eixo: inp(ultima.rx_re_eixo),
                re_adicao: inp(ultima.rx_adicao), re_dnp: inp(ultima.rx_re_dnp),
                le_esf: fmtRx(ultima.rx_le_esf), le_cil: fmtRx(ultima.rx_le_cil), le_eixo: inp(ultima.rx_le_eixo),
                le_adicao: inp(ultima.rx_adicao), le_dnp: inp(ultima.rx_le_dnp), lente: inp(ultima.rx_tipo_lente)
              });
              if (ultima.date) setUltExameData(ultima.date);
            });
        }
      }
      setLoading(false);
      return;
    }
    if (!id) return;
    const load = async () => {
      setLoading(true);
      const { data, error } = await supabase.from('consultations').select('*').eq('id', id).eq('tenant_id', tenantId).single();
      if (error || !data) { toast.error('Consulta não encontrada'); navigate('/consulta'); return; }
      setConsultation(data);
      populate(data);
      if (data.partnership_id) setPartnershipId(data.partnership_id);
      if (data.payment_method) setPaymentMethod(data.payment_method);
      if (data.valor_cobrado != null) {
        setDocValorExame(String(Number(data.valor_cobrado).toFixed(2)).replace('.', ','));
      } else if (data.procedure_id) {
        const { data: proc } = await supabase.from('procedures').select('default_price').eq('id', data.procedure_id).maybeSingle();
        if (proc?.default_price != null) setDocValorExame(String(Number(proc.default_price).toFixed(2)).replace('.', ','));
      }
      const { data: anexosData } = await supabase.from('customer_attachments')
        .select('id,file_name,file_path,created_at').eq('consultation_id', id).order('created_at', { ascending: false });
      setAnexos(anexosData || []);
      setLoading(false);
    };
    load();
  }, [id, tenantId]);

  const handleUploadAnexo = async (file: File) => {
    if (!tenantId || !consultation) return;
    setUploadingAnexo(true);
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `receitas/${consultation.customer_id}/${Date.now()}_${safeName}`;
      const { error: upErr } = await supabase.storage.from('attachments').upload(path, file);
      if (upErr) throw upErr;
      const { error: insErr } = await supabase.from('customer_attachments').insert([{
        tenant_id: tenantId, customer_id: consultation.customer_id, consultation_id: id,
        file_name: file.name, file_path: path,
      }]);
      if (insErr) throw insErr;
      toast.success('Arquivo anexado!');
      const { data: anexosData } = await supabase.from('customer_attachments')
        .select('id,file_name,file_path,created_at').eq('consultation_id', id).order('created_at', { ascending: false });
      setAnexos(anexosData || []);
    } catch (e: any) {
      toast.error(e.message || 'Erro ao anexar arquivo');
    } finally {
      setUploadingAnexo(false);
    }
  };

  const abrirAnexoAtendimento = async (a: any) => {
    const { data } = await supabase.storage.from('attachments').createSignedUrl(a.file_path, 60);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
    else toast.error('Não foi possível abrir o arquivo');
  };

  function populate(d: any) {
    setQueixa(inp(d.queixa_principal));
    setUltExameData(inp(d.ultimo_exame_data));
    setAnamneseObs(inp(d.anamnese_obs));
    setSintomas(d.sintomas ?? []);
    setDoencasOculares(d.doencas_oculares ?? []);
    setDoencasSistemicas(d.doencas_sistemicas ?? []);
    setMedicamentos(d.medicamentos ?? []);
    setUsaOculos(d.usa_oculos ?? false);
    setUsaLC(d.usa_lente_contato ?? false);
    setAntFamiliares(d.antecedentes_familiares ?? []);
    setAntObs(inp(d.antecedentes_obs));
    setUltRx({
      re_esf: fmtRx(d.ult_re_esf), re_cil: fmtRx(d.ult_re_cil), re_eixo: inp(d.ult_re_eixo),
      re_adicao: inp(d.ult_re_adicao), re_dnp: inp(d.ult_re_dnp),
      le_esf: fmtRx(d.ult_le_esf), le_cil: fmtRx(d.ult_le_cil), le_eixo: inp(d.ult_le_eixo),
      le_adicao: inp(d.ult_le_adicao), le_dnp: inp(d.ult_le_dnp), lente: inp(d.ult_lente)
    });
    setAv({
      sc_od_vl: inp(d.av_sc_od_vl), sc_oe_vl: inp(d.av_sc_oe_vl), sc_ao_vl: inp(d.av_sc_ao_vl),
      cc_od_vl: inp(d.av_cc_od_vl), cc_oe_vl: inp(d.av_cc_oe_vl), cc_ao_vl: inp(d.av_cc_ao_vl),
      sc_od_vp: inp(d.av_sc_od_vp), sc_oe_vp: inp(d.av_sc_oe_vp),
      cc_od_vp: inp(d.av_cc_od_vp), cc_oe_vp: inp(d.av_cc_oe_vp),
      ph_od: inp(d.av_ph_od), ph_oe: inp(d.av_ph_oe)
    });
    setBio({
      cilios_od: inp(d.bio_cilios_od), cilios_oe: inp(d.bio_cilios_oe),
      sobrancelhas_od: inp(d.bio_sobrancelhas_od), sobrancelhas_oe: inp(d.bio_sobrancelhas_oe),
      palpebras_od: inp(d.bio_palpebras_od), palpebras_oe: inp(d.bio_palpebras_oe),
      conjuntiva_od: inp(d.bio_conjuntiva_od), conjuntiva_oe: inp(d.bio_conjuntiva_oe),
      esclerotica_od: inp(d.bio_esclerotica_od), esclerotica_oe: inp(d.bio_esclerotica_oe),
      cornea_od: inp(d.bio_cornea_od), cornea_oe: inp(d.bio_cornea_oe),
      iris_od: inp(d.bio_iris_od), iris_oe: inp(d.bio_iris_oe),
      pupila_od: inp(d.bio_pupila_od), pupila_oe: inp(d.bio_pupila_oe),
      cristalino_od: inp(d.bio_cristalino_od), cristalino_oe: inp(d.bio_cristalino_oe),
      camara_od: inp(d.bio_camara_od), camara_oe: inp(d.bio_camara_oe),
      obs_od: inp(d.bio_obs_od), obs_oe: inp(d.bio_obs_oe),
    });
    setCerat({ od: inp(d.cerat_od), oe: inp(d.cerat_oe), miras: inp(d.cerat_miras) });
    setTono({ od: inp(d.tono_od), oe: inp(d.tono_oe), hora: inp(d.tono_hora) });
    const tecnica = inp(d.tono_tecnica) || TONO_PADRAO;
    const daLista = TONO_TECNICAS.includes(tecnica);
    setTonoTecnica(daLista ? tecnica : 'Outro');
    setTonoOutra(daLista || tecnica === 'Outro' ? '' : tecnica);
    setForo({ tecnica: inp(d.foro_tecnica), longe_sc: inp(d.foro_longe_sc), longe_cc: inp(d.foro_longe_cc), cm40_sc: inp(d.foro_40cm_sc), cm40_cc: inp(d.foro_40cm_cc), cm20_sc: inp(d.foro_20cm_sc), cm20_cc: inp(d.foro_20cm_cc) });
    setOftal({ bruckner: inp(d.oftal_bruckner), papila_od: inp(d.oftal_papila_od), papila_oe: inp(d.oftal_papila_oe), escavacao_od: inp(d.oftal_escavacao_od), escavacao_oe: inp(d.oftal_escavacao_oe), macula_od: inp(d.oftal_macula_od), macula_oe: inp(d.oftal_macula_oe), fixacao_od: inp(d.oftal_fixacao_od), fixacao_oe: inp(d.oftal_fixacao_oe), cor_od: inp(d.oftal_cor_od), cor_oe: inp(d.oftal_cor_oe), relacao_od: inp(d.oftal_relacao_od), relacao_oe: inp(d.oftal_relacao_oe), obs_od: inp(d.oftal_obs_od), obs_oe: inp(d.oftal_obs_oe) });
    setReflex({
      fotomotor_od: inp(d.reflex_fotomotor_od), fotomotor_oe: inp(d.reflex_fotomotor_oe),
      acomodativo_od: inp(d.reflex_acomodativo_od), acomodativo_oe: inp(d.reflex_acomodativo_oe),
      swinging: inp(d.reflex_swinging), obs: inp(d.reflex_obs),
    });
    setMotor({
      kappa_od: inp(d.motor_kappa_od), kappa_oe: inp(d.motor_kappa_oe),
      hirschberg: inp(d.motor_hirschberg),
      ducoes_od: inp(d.motor_ducoes_od), ducoes_oe: inp(d.motor_ducoes_oe),
      versoes_od: inp(d.motor_versoes_od), versoes_oe: inp(d.motor_versoes_oe),
      obs: inp(d.motor_obs),
    });
    setPpc({ or: inp(d.ppc_or), luz: inp(d.ppc_luz), fv: inp(d.ppc_fv), obs: inp(d.ppc_obs) });
    setReservas({
      rfn_perto: inp(d.reservas_rfn_perto), rfp_perto: inp(d.reservas_rfp_perto),
      rfn_longe: inp(d.reservas_rfn_longe), rfp_longe: inp(d.reservas_rfp_longe),
      obs: inp(d.reservas_obs),
    });
    setSubjOd({ ESF: fmtRx(d.subj_re_esf), CIL: fmtRx(d.subj_re_cil), EIXO: inp(d.subj_re_eixo), AV: inp(d.subj_re_av) });
    setSubjOe({ ESF: fmtRx(d.subj_le_esf), CIL: fmtRx(d.subj_le_cil), EIXO: inp(d.subj_le_eixo), AV: inp(d.subj_le_av) });
    setSubjObs(inp(d.subj_obs));
    setAfin({
      eixo_od: inp(d.afin_eixo_od), eixo_oe: inp(d.afin_eixo_oe),
      cil_od: inp(d.afin_cil_od), cil_oe: inp(d.afin_cil_oe),
      esf_od: inp(d.afin_esf_od), esf_oe: inp(d.afin_esf_oe),
      bicromatico_od: inp(d.afin_bicromatico_od), bicromatico_oe: inp(d.afin_bicromatico_oe),
      obs: inp(d.afin_obs),
    });
    setAdic({
      valor_od: inp(d.adic_valor_od), valor_oe: inp(d.adic_valor_oe),
      av_od: inp(d.adic_av_od), av_oe: inp(d.adic_av_oe),
      distancia: inp(d.adic_distancia), obs: inp(d.adic_obs),
    });
    setAmpl({ od: inp(d.ampl_od), oe: inp(d.ampl_oe), metodo: inp(d.ampl_metodo), obs: inp(d.ampl_obs) });
    setFlex({
      lente: inp(d.flex_lente), resultado_od: inp(d.flex_resultado_od), resultado_oe: inp(d.flex_resultado_oe),
      facilidade_bino: inp(d.flex_facilidade_bino), facilidade_mono: inp(d.flex_facilidade_mono), obs: inp(d.flex_obs),
    });
    setAmbul({
      worth_resultado: inp(d.ambul_worth_resultado), worth_distancia: inp(d.ambul_worth_distancia),
      cores_laminas: inp(d.ambul_cores_laminas), cores_resultado: inp(d.ambul_cores_resultado),
      estereopsia_valor: inp(d.ambul_estereopsia_valor), estereopsia_teste: inp(d.ambul_estereopsia_teste),
      obs: inp(d.ambul_obs),
    });
    setRetinDin({ od: inp(d.retin_din_od), oe: inp(d.retin_din_oe), av_od: inp(d.retin_din_av_od), av_oe: inp(d.retin_din_av_oe) });
    setRetinEst({ od: inp(d.retin_est_od), oe: inp(d.retin_est_oe), av_od: inp(d.retin_est_av_od), av_oe: inp(d.retin_est_av_oe) });
    setRxOd({ ESF: fmtRx(d.rx_re_esf), CIL: fmtRx(d.rx_re_cil), EIXO: inp(d.rx_re_eixo), AV: inp(d.rx_re_av), PRISMA: inp(d.rx_re_prisma), DNP: inp(d.rx_re_dnp) });
    setRxOe({ ESF: fmtRx(d.rx_le_esf), CIL: fmtRx(d.rx_le_cil), EIXO: inp(d.rx_le_eixo), AV: inp(d.rx_le_av), PRISMA: inp(d.rx_le_prisma), DNP: inp(d.rx_le_dnp) });
    setRxAdicao(d.rx_adicao != null ? String(Number(d.rx_adicao).toFixed(2)).replace('.', ',') : '');
    setRxAvPerto(inp(d.rx_av_perto));
    setRxTipoLente(inp(d.rx_tipo_lente));
    setRxTratamento(inp(d.rx_tratamento));
    setRxRetorno(inp(d.rx_retorno));
    setDxRefrativo(inp(d.dx_refrativo));
    setDxMotor(inp(d.dx_motor));
    setDxOcular(inp(d.dx_ocular));
    setDxConduta(d.dx_conduta ?? []);
    setDxControle(inp(d.dx_controle));
    setDxObs(inp(d.dx_obs));
    setLcOd({ ESF: fmtRx(d.lc_re_esf), CIL: fmtRx(d.lc_re_cil), EIXO: inp(d.lc_re_eixo), AV: inp(d.lc_re_av) });
    setLcOe({ ESF: fmtRx(d.lc_le_esf), CIL: fmtRx(d.lc_le_cil), EIXO: inp(d.lc_le_eixo), AV: inp(d.lc_le_av) });
    setLcLente(inp(d.lc_lente));
    setLcObs(inp(d.lc_obs));
    setStatus(inp(d.status) || 'realizada');
    setDate(inp(d.date) || new Date().toISOString().split('T')[0]);
    // dados extras para documentos vindos do banco se existirem
    if (d.customer_cpf) setDocCpf(inp(d.customer_cpf));
    if (d.customer_rg) setDocRg(inp(d.customer_rg));
    if (d.customer_age) setDocIdade(inp(d.customer_age));
    if (d.professional_name) setDocProfissional(inp(d.professional_name));
  }

  const toggle = (id: Accordion) => setOpen(p => {
    const allClosed = Object.fromEntries(Object.keys(p).map(k => [k, false])) as Record<Accordion, boolean>;
    return { ...allClosed, [id]: !p[id] };
  });

  const toggleCheck = (list: string[], setList: (v: string[]) => void, val: string) => {
    setList(list.includes(val) ? list.filter(x => x !== val) : [...list, val]);
  };

  function validateAllRx(): string[] {
    const errors: string[] = [];
    const odErr = validateRxRow(rxOd.ESF, rxOd.CIL, rxOd.EIXO);
    const oeErr = validateRxRow(rxOe.ESF, rxOe.CIL, rxOe.EIXO);
    if (odErr) errors.push('RX OD: ' + odErr);
    if (oeErr) errors.push('RX OE: ' + oeErr);
    if (rxAdicao !== '') {
      const adicaoErr = validateRxField(rxAdicao, 'adicao');
      if (adicaoErr) errors.push('Adição: ' + adicaoErr);
    }
    return errors;
  }

  // ── helpers para documentos ─────────────────────────────────────────────────
  // Cor de marca do tenant (configurada em Configurações → Dados da Clínica);
  // cai no azul padrão de antes quando o tenant ainda não configurou nenhuma.
  const corDoc = clinicaBranding?.brand_color || CABECALHO_COR_PADRAO;
  const corDocClara = tintColor(corDoc);

  const cabecalhoDoc = () => getCabecalhoLoja(clinicaBranding, 'OPTOMETRIA');

  const rodapeDoc = (cidade: string, dt: string) => {
    if (rodapeConfig.ativo && rodapeConfig.html) {
      const hoje = new Date();
      const meses = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
      const prof = docProfissional || consultation?.professional_name || '';
      const htmlFinal = rodapeConfig.html
        .replace(/\{profissional\.nome\}/g, prof)
        .replace(/\{profissional\.conselho\}/g, '')
        .replace(/\{clinica\.cidade\}/g, docCidade || cidade)
        .replace(/\{dia\}/g, String(hoje.getDate()))
        .replace(/\{mes\}/g, meses[hoje.getMonth()])
        .replace(/\{ano\}/g, String(hoje.getFullYear()));
      return `<div style="position:fixed; bottom:40px; left:40px; right:40px; border-top:1px solid #ccc; padding-top:8px; font-size:10px; color:#888; text-align:center; line-height:1.5;">${htmlFinal}</div>`;
    }
    return `
    <div style="position:fixed; bottom:40px; left:40px; right:40px; border-top:1px solid #ccc; padding-top:8px; font-size:9px; color:#888; text-align:center; line-height:1.5;">
      O presente exame realizado pelo optometrista tem por finalidade a correção dos defeitos refrativos, a avaliação sensorial e motora, através da indicação de lentes corretivas e/ou exercícios ortópticos. O diagnóstico de doenças oculares e seu tratamento são de competência do profissional médico.
      <br/><div style="margin-top:4px; border-top:1px solid #ddd; padding-top:4px;">${docCidade || cidade}</div>
    </div>`;
  };

  // Nota do rodape nos documentos do modelo proprio: a da clinica (Ficha Clinica > Rodape) ou a padrao; rodape ligado e vazio = sem nota.
  const notaDoc = (cidade: string): string => {
    const doc = document.createElement('div');
    doc.innerHTML = rodapeDoc(cidade, '');
    const caixa = doc.firstElementChild as HTMLElement | null;
    if (!caixa || !caixa.textContent?.trim()) return '';
    if (!(rodapeConfig.ativo && rodapeConfig.html)) return esc((caixa.firstChild?.textContent || '').trim());
    return caixa.innerHTML;
  };

  const assinaturaDoc = (prof: string, dt: string) => `
    <div style="margin-top:60px; text-align:center;">
      <div style="border-top:2px solid ${corDoc}; width:220px; margin:0 auto 6px;"></div>
      <div style="font-size:13px; font-weight:700;">${prof || 'Optometrista'}</div>
      <div style="font-size:11px; color:#555; margin-top:2px;">${dt}</div>
    </div>`;

  const styleDoc = `
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { font-family: Arial, sans-serif; padding: 40px 40px 120px; color: #111; font-size: 13px; line-height: 1.6; }
      h2 { text-align: center; font-size: 15px; font-weight: 800; margin-bottom: 24px; letter-spacing: 0.08em; color: ${corDoc}; }
      p { margin-bottom: 12px; }
      table { width: 100%; border-collapse: collapse; margin: 12px 0; }
      th, td { border: 1px solid #bbb; padding: 7px 10px; text-align: center; font-size: 12px; }
      th { background: ${corDocClara}; font-weight: 700; color: ${corDoc}; }
      td.label-cell { font-weight: 700; text-align: left; background: #f5f5f5; }
      @media print { body { padding: 30px 30px 110px; } }
    </style>`;

  // ── imprimir documentos ─────────────────────────────────────────────────────
  const imprimirDocumento = (tipo: string) => {
    const nome = consultation?.customer_name ?? '';
    const prof = docProfissional || consultation?.professional_name || user?.full_name || '';
    const cpf = docCpf || consultation?.customer_cpf || '';
    const rg = docRg || consultation?.customer_rg || '';
    const idade = docIdade || consultation?.customer_age || (idadeAnos != null && idadeAnos >= 0 ? String(idadeAnos) : '');
    const cidade = docCidade || '';
    const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    // formata data extenso: "19 de maio de 2026"
    const dtISO = date || new Date().toISOString().split('T')[0];
    const dtObj = new Date(dtISO + 'T12:00:00');
    const dtCurta = dtObj.toLocaleDateString('pt-BR'); // DD/MM/AAAA
    const dtExtenso = dtObj.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
    // ex: "Rio de Janeiro, 19 de maio de 2026"
    const cidadeData = `${cidade}, ${dtExtenso}`;

    // Modelo proprio da clinica (The Opto): mesmos textos, visual da receita. A hora e a da consulta, nao a da impressao.
    if (modeloDoc) {
      const p = (t: string) => `<p>${t}</p>`, b = (t: string) => `<strong>${esc(t)}</strong>`;
      const idDoc = [rg ? `portador(a) do RG: ${b(rg)},` : '', cpf ? `CPF: ${b(cpf)}` : ''].filter(Boolean).join(' ');
      const textos: Record<string, string> = {
        atestado: p(`Atesto para os devidos fins, que o(a) Sr(a) ${b(nome)}${cpf ? `, inscrito(a) no CPF: ${b(cpf)},` : ','} paciente sob meus cuidados, foi atendido(a) no dia ${b(dtCurta)} às ${b(String(consultation?.time || '').slice(0, 5) || hora)}, onde realizou exames para diagnosticar e tratar alterações do sistema visual e motor.`),
        declaracao: p(`Eu, ${b(nome)}, brasileiro(a)${idDoc ? ', ' + idDoc : ''}, declaro para devidos fins que recebi as informações devidas referente à realização do serviço optométrico prestado a mim (exame de vista), onde o mesmo custa o valor de ${docValorExame ? `R$ ${b(docValorExame)}` : 'o valor acordado'}, e que a prescrição óptica estará à minha disposição mediante o pagamento da mesma. Sendo assim, fica esclarecido que a eventual compra de algum produto na ÓTICA foi de inteira escolha minha, isentando a empresa de qualquer intenção de ferir o código de defesa do consumidor.`) + p('Assino abaixo e subscrevo.'),
        termo: p('Recebi instruções sobre cuidado visual e me foi explicado os resultados do exame. Sou ciente de que o exame é praticado por um profissional da área da saúde não médico: Optometrista, o qual é o fisiologista visual, encarregado de prevenir, diagnosticar e tratar alterações do sistema visual e motor.'),
        encaminhamento: p('Declaro ter sido orientado(a) a procurar um profissional médico por suspeita de alteração patológica, detectada no exame do Optometrista/Ortoptista/NeuroOptometrista e que a responsabilidade pela conduta clínica ficará a cargo do profissional médico escolhido por mim.'),
      };
      abrirDocumentoImprimivel({
        title: tipo + ' — ' + nome,
        filename: tipo + '-' + slugPaciente(nome) + '.pdf',
        ...documentoFaixa(modeloDoc, clinicaBranding, {
          tipo, nome, profissional: prof, data: dtCurta, cidadeData: [cidade, dtExtenso].filter(Boolean).join(', '),
          idade: idade ? (/\D/.test(String(idade)) ? String(idade) : `${idade} ${String(idade) === '1' ? 'ano' : 'anos'}`) : '',
          texto: textos[tipo] || '', nota: notaDoc(cidade), av, avRx: { od: rxOd.AV, oe: rxOe.AV, perto: rxAvPerto },
        }),
        windowFeatures: 'width=880,height=1000',
        ...whatsDoc('documento da consulta (' + tipo + ')'),
      });
      return;
    }

    let body = '';

    // ── 1. ATESTADO ────────────────────────────────────────────────────────────
    if (tipo === 'atestado') {
      const cpfTxt = cpf ? `, inscrito(a) no CPF: <strong>${cpf}</strong>,` : ',';
      body = `
        ${cabecalhoDoc()}
        <h2>ATESTADO</h2>
        <p>
          Atesto para os devidos fins, que o(a) Sr(a) <strong>${nome}</strong>${cpfTxt}
          paciente sob meus cuidados, foi atendido(a) no dia <strong>${dtCurta}</strong>
          às <strong>${hora}</strong>, onde realizou exames para diagnosticar e tratar
          alterações do sistema visual e motor.
        </p>
        ${assinaturaDoc(prof, cidadeData)}
        ${rodapeDoc(cidade, dtCurta)}`;
    }

    // ── 2. LAUDO OPTOMÉTRICO ───────────────────────────────────────────────────
    if (tipo === 'laudo') {
      const idadeTxt = idade ? `<span style="float:right">Idade: <strong>${idade} anos</strong></span>` : '';
      body = `
        ${cabecalhoDoc()}
        <h2>LAUDO OPTOMÉTRICO</h2>
        <p style="margin-bottom:16px;">
          Paciente: <strong>${nome}</strong>${idadeTxt}
        </p>
        <table>
          <thead>
            <tr>
              <th style="width:80px;"></th>
              <th colspan="2">LONGE</th>
              <th colspan="2">PERTO</th>
            </tr>
            <tr>
              <th></th>
              <th>S/C</th>
              <th>C/C</th>
              <th>S/C</th>
              <th>C/C</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="label-cell">OD</td>
              <td>${av.sc_od_vl || ''}</td>
              <td>${av.cc_od_vl || ''}</td>
              <td>${av.sc_od_vp || ''}</td>
              <td>${av.cc_od_vp || ''}</td>
            </tr>
            <tr>
              <td class="label-cell">OE</td>
              <td>${av.sc_oe_vl || ''}</td>
              <td>${av.cc_oe_vl || ''}</td>
              <td>${av.sc_oe_vp || ''}</td>
              <td>${av.cc_oe_vp || ''}</td>
            </tr>
          </tbody>
        </table>
        ${assinaturaDoc(prof, dtExtenso)}
        ${rodapeDoc(cidade, dtCurta)}`;
    }

    // ── 3. DECLARAÇÃO ──────────────────────────────────────────────────────────
    if (tipo === 'declaracao') {
      const rgTxt = rg ? `portador(a) do RG: <strong>${rg}</strong>, ` : '';
      const cpfTxt = cpf ? `CPF: <strong>${cpf}</strong>` : '';
      const idDoc = [rgTxt, cpfTxt].filter(Boolean).join(' ');
      const valorTxt = docValorExame
        ? `R$ <strong>${docValorExame}</strong>`
        : 'o valor acordado';
      body = `
        ${cabecalhoDoc()}
        <h2>DECLARAÇÃO</h2>
        <p>
          Eu, <strong>${nome}</strong>, brasileiro(a)${idDoc ? ', ' + idDoc : ''},
          declaro para devidos fins que recebi as informações devidas referente à
          realização do serviço optométrico prestado a mim (exame de vista), onde o
          mesmo custa o valor de ${valorTxt}, e que a prescrição óptica estará à minha
          disposição mediante o pagamento da mesma. Sendo assim, fica esclarecido que
          a eventual compra de algum produto na ÓTICA foi de inteira escolha minha,
          isentando a empresa de qualquer intenção de ferir o código de defesa do
          consumidor.
        </p>
        <p>Assino abaixo e subscrevo.</p>
        <div style="margin-top:60px; text-align:center;">
          <div style="font-size:12px; color:#555; margin-bottom:40px;">${cidadeData}</div>
          <div style="border-top:1px solid #000; width:220px; margin:0 auto 6px;"></div>
          <div style="font-size:13px; font-weight:600;">${nome}</div>
        </div>
        ${rodapeDoc(cidade, dtCurta)}`;
    }

    // ── 4. TERMO DE AUTORIZAÇÃO ────────────────────────────────────────────────
    if (tipo === 'termo') {
      body = `
        ${cabecalhoDoc()}
        <h2>TERMO DE AUTORIZAÇÃO</h2>
        <p>
          Recebi instruções sobre cuidado visual e me foi explicado os resultados do
          exame. Sou ciente de que o exame é praticado por um profissional da área da
          saúde não médico: Optometrista, o qual é o fisiologista visual, encarregado
          de prevenir, diagnosticar e tratar alterações do sistema visual e motor.
        </p>
        <p style="margin-top:32px;">Data: <strong>${dtCurta}</strong></p>
        <p>Assinatura: <span style="display:inline-block;width:200px;border-bottom:1px solid #000;">&nbsp;</span></p>
        ${rodapeDoc(cidade, dtCurta)}`;
    }

    // ── 5. ENCAMINHAMENTO ──────────────────────────────────────────────────────
    if (tipo === 'encaminhamento') {
      body = `
        ${cabecalhoDoc()}
        <h2>ENCAMINHAMENTO</h2>
        <p>
          Declaro ter sido orientado(a) a procurar um profissional médico por suspeita
          de alteração patológica, detectada no exame do
          Optometrista/Ortoptista/NeuroOptometrista e que a responsabilidade pela
          conduta clínica ficará a cargo do profissional médico escolhido por mim.
        </p>
        <p style="margin-top:32px;">Data: <strong>${dtCurta}</strong></p>
        <p>Assinatura: <span style="display:inline-block;width:200px;border-bottom:1px solid #000;">&nbsp;</span></p>
        ${rodapeDoc(cidade, dtCurta)}`;
    }

    const css = styleDoc.replace('<style>', '').replace('</style>', '');
    const slug = (nome || 'paciente').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    abrirDocumentoImprimivel({
      title: tipo + ' — ' + nome,
      filename: tipo + '-' + slug + '.pdf',
      css,
      body,
      windowFeatures: 'width=800,height=1000',
      ...whatsDoc('documento da consulta (' + tipo + ')'),
    });
  };

  // ── Fase 6: lançamentos financeiros automáticos ───────────────────────────────
  const syncLancamentosFinanceiros = async (consultationId: string, statusFinal: string) => {
    // Idempotente: sempre limpa os lançamentos antigos desta consulta antes de
    // recriar, assim salvar de novo (ex: corrigindo valor) não duplica nada.
    await supabase.from('clinic_financial_entries').delete().eq('consultation_id', consultationId);

    // Visual novo (Consultas item 4, 26/10/2026): consulta cobrada entra tambem no Financeiro da LOJA (e no Caixa do dia),
    // como "Consultas". Mesma ideia de idempotencia: a descricao leva o codigo da consulta e e recriada a cada salvamento.
    const descLoja = 'Consulta ' + consultationId.slice(0, 8) + ' — ' + (consultation?.customer_name || newData?.customerName || '');
    if (visualNovo) await supabase.from('financial_transactions').delete().eq('tenant_id', tenantId).like('description', 'Consulta ' + consultationId.slice(0, 8) + ' —%');

    const valor = num(docValorExame);
    if (valor == null || valor <= 0 || statusFinal !== 'realizada') return;

    if (visualNovo) {
      const pm = String(paymentMethod || '').toLowerCase();
      const forma = /pix/.test(pm) ? 'pix' : /dinheiro|esp[eé]cie/.test(pm) ? 'dinheiro' : /d[eé]bito/.test(pm) ? 'debito'
        : /cr[eé]dito|cart[aã]o/.test(pm) ? 'credito' : /transf/.test(pm) ? 'transferencia' : (pm || null);
      const { error: errLoja } = await supabase.from('financial_transactions').insert([{
        tenant_id: tenantId, type: 'receita', category: 'Consultas', description: descLoja, amount: valor,
        due_date: date || new Date().toLocaleDateString('sv-SE'),
        status: forma ? 'pago' : 'pendente', paid_at: forma ? new Date().toISOString() : null, payment_method: forma,
      }]);
      if (errLoja) toast.error('A consulta foi salva, mas o valor não entrou no Financeiro da loja: ' + errLoja.message);
    }

    const entries: any[] = [{
      tenant_id: tenantId, type: 'receita', category: 'consulta',
      description: 'Receita de atendimento', amount: valor,
      due_date: date || null, status: 'pendente',
      consultation_id: consultationId, partnership_id: partnershipId || null,
      payment_method: paymentMethod || null,
      procedure_id: consultation?.procedure_id || null,
      professional_id: consultation?.professional_id || null,
    }];

    if (partnershipId) {
      const partner = partnerships.find(p => p.id === partnershipId);
      if (partner?.commission_percent) {
        entries.push({
          tenant_id: tenantId, type: 'despesa', category: 'comissao_convenio',
          description: 'Comissão da parceria', amount: valor * partner.commission_percent / 100,
          due_date: date || null, status: 'pendente',
          consultation_id: consultationId, partnership_id: partnershipId,
        });
      }
    }

    const profId = consultation?.professional_id;
    if (profId) {
      const { data: prof } = await supabase.from('professionals').select('tipo_pagamento,valor_fixo,percentual_comissao').eq('id', profId).maybeSingle();
      if (prof?.tipo_pagamento === 'fixo' && prof.valor_fixo) {
        entries.push({
          tenant_id: tenantId, type: 'despesa', category: 'comissao_profissional',
          description: 'Comissão do profissional (fixo)', amount: prof.valor_fixo,
          due_date: date || null, status: 'pendente',
          consultation_id: consultationId, professional_id: profId,
        });
      } else if (prof?.tipo_pagamento === 'comissao' && prof.percentual_comissao) {
        entries.push({
          tenant_id: tenantId, type: 'despesa', category: 'comissao_profissional',
          description: 'Comissão do profissional', amount: valor * prof.percentual_comissao / 100,
          due_date: date || null, status: 'pendente',
          consultation_id: consultationId, professional_id: profId,
        });
      }
    }

    await supabase.from('clinic_financial_entries').insert(entries);
  };

  // ── salvar ──────────────────────────────────────────────────────────────────
  // finalizando=true (botão "Finalizar atendimento") força status para 'realizada'.
  // Os botões "Salvar" de cada seção continuam respeitando o status escolhido em Ajustes.
  //
  // buildFullPayload() reúne TODOS os campos da ficha (RX, Anamnese, Tonometria,
  // Acuidade Visual, Biomicroscopia, Ceratometria, Forometria, Oftalmoscopia,
  // Retinoscopia, DX, Lentes de Contato). É usado tanto no INSERT de criação
  // quanto no UPDATE — assim os dois caminhos nunca voltam a ficar dessincronizados
  // (bug corrigido em 02/08: o INSERT antigo só gravava RX Final + parte da
  // Anamnese, perdendo o resto se preenchido antes do primeiro Salvar).
  const buildFullPayload = (statusFinal: string) => ({
    queixa_principal: queixa || null, ultimo_exame_data: ultExameData || null, anamnese_obs: anamneseObs || null,
    sintomas, doencas_oculares: doencasOculares, doencas_sistemicas: doencasSistemicas, medicamentos,
    usa_oculos: usaOculos, usa_lente_contato: usaLC, antecedentes_familiares: antFamiliares, antecedentes_obs: antObs || null,
    ult_re_esf: num(ultRx.re_esf), ult_re_cil: num(ultRx.re_cil), ult_re_eixo: num(ultRx.re_eixo),
    ult_re_adicao: num(ultRx.re_adicao), ult_re_dnp: num(ultRx.re_dnp),
    ult_le_esf: num(ultRx.le_esf), ult_le_cil: num(ultRx.le_cil), ult_le_eixo: num(ultRx.le_eixo),
    ult_le_adicao: num(ultRx.le_adicao), ult_le_dnp: num(ultRx.le_dnp), ult_lente: ultRx.lente || null,
    av_sc_od_vl: av.sc_od_vl||null, av_sc_oe_vl: av.sc_oe_vl||null, av_sc_ao_vl: av.sc_ao_vl||null,
    av_cc_od_vl: av.cc_od_vl||null, av_cc_oe_vl: av.cc_oe_vl||null, av_cc_ao_vl: av.cc_ao_vl||null,
    av_sc_od_vp: av.sc_od_vp||null, av_sc_oe_vp: av.sc_oe_vp||null,
    av_cc_od_vp: av.cc_od_vp||null, av_cc_oe_vp: av.cc_oe_vp||null,
    av_ph_od: av.ph_od||null, av_ph_oe: av.ph_oe||null,
    bio_cilios_od: bio.cilios_od||null, bio_cilios_oe: bio.cilios_oe||null,
    bio_sobrancelhas_od: bio.sobrancelhas_od||null, bio_sobrancelhas_oe: bio.sobrancelhas_oe||null,
    bio_palpebras_od: bio.palpebras_od||null, bio_palpebras_oe: bio.palpebras_oe||null,
    bio_conjuntiva_od: bio.conjuntiva_od||null, bio_conjuntiva_oe: bio.conjuntiva_oe||null,
    bio_esclerotica_od: bio.esclerotica_od||null, bio_esclerotica_oe: bio.esclerotica_oe||null,
    bio_cornea_od: bio.cornea_od||null, bio_cornea_oe: bio.cornea_oe||null,
    bio_iris_od: bio.iris_od||null, bio_iris_oe: bio.iris_oe||null,
    bio_pupila_od: bio.pupila_od||null, bio_pupila_oe: bio.pupila_oe||null,
    bio_cristalino_od: bio.cristalino_od||null, bio_cristalino_oe: bio.cristalino_oe||null,
    bio_camara_od: bio.camara_od||null, bio_camara_oe: bio.camara_oe||null,
    bio_obs_od: bio.obs_od||null, bio_obs_oe: bio.obs_oe||null,
    cerat_od: cerat.od||null, cerat_oe: cerat.oe||null, cerat_miras: cerat.miras||null,
    tono_od: tono.od||null, tono_oe: tono.oe||null, tono_hora: tono.hora||null,
    tono_tecnica: (tono.od || tono.oe || tono.hora) ? tonoTecnicaFinal : null,
    foro_tecnica: foro.tecnica||null, foro_longe_sc: foro.longe_sc||null, foro_longe_cc: foro.longe_cc||null,
    foro_40cm_sc: foro.cm40_sc||null, foro_40cm_cc: foro.cm40_cc||null,
    foro_20cm_sc: foro.cm20_sc||null, foro_20cm_cc: foro.cm20_cc||null,
    oftal_bruckner: oftal.bruckner||null, oftal_papila_od: oftal.papila_od||null, oftal_papila_oe: oftal.papila_oe||null,
    oftal_escavacao_od: oftal.escavacao_od||null, oftal_escavacao_oe: oftal.escavacao_oe||null,
    oftal_macula_od: oftal.macula_od||null, oftal_macula_oe: oftal.macula_oe||null,
    oftal_fixacao_od: oftal.fixacao_od||null, oftal_fixacao_oe: oftal.fixacao_oe||null,
    oftal_cor_od: oftal.cor_od||null, oftal_cor_oe: oftal.cor_oe||null,
    oftal_relacao_od: oftal.relacao_od||null, oftal_relacao_oe: oftal.relacao_oe||null,
    oftal_obs_od: oftal.obs_od||null, oftal_obs_oe: oftal.obs_oe||null,
    reflex_fotomotor_od: reflex.fotomotor_od||null, reflex_fotomotor_oe: reflex.fotomotor_oe||null,
    reflex_acomodativo_od: reflex.acomodativo_od||null, reflex_acomodativo_oe: reflex.acomodativo_oe||null,
    reflex_swinging: reflex.swinging||null, reflex_obs: reflex.obs||null,
    motor_kappa_od: motor.kappa_od||null, motor_kappa_oe: motor.kappa_oe||null,
    motor_hirschberg: motor.hirschberg||null,
    motor_ducoes_od: motor.ducoes_od||null, motor_ducoes_oe: motor.ducoes_oe||null,
    motor_versoes_od: motor.versoes_od||null, motor_versoes_oe: motor.versoes_oe||null,
    motor_obs: motor.obs||null,
    ppc_or: ppc.or||null, ppc_luz: ppc.luz||null, ppc_fv: ppc.fv||null, ppc_obs: ppc.obs||null,
    reservas_rfn_perto: reservas.rfn_perto||null, reservas_rfp_perto: reservas.rfp_perto||null,
    reservas_rfn_longe: reservas.rfn_longe||null, reservas_rfp_longe: reservas.rfp_longe||null,
    reservas_obs: reservas.obs||null,
    subj_re_esf: num(subjOd.ESF), subj_re_cil: num(subjOd.CIL), subj_re_eixo: num(subjOd.EIXO), subj_re_av: subjOd.AV||null,
    subj_le_esf: num(subjOe.ESF), subj_le_cil: num(subjOe.CIL), subj_le_eixo: num(subjOe.EIXO), subj_le_av: subjOe.AV||null,
    subj_obs: subjObs||null,
    afin_eixo_od: afin.eixo_od||null, afin_eixo_oe: afin.eixo_oe||null,
    afin_cil_od: afin.cil_od||null, afin_cil_oe: afin.cil_oe||null,
    afin_esf_od: afin.esf_od||null, afin_esf_oe: afin.esf_oe||null,
    afin_bicromatico_od: afin.bicromatico_od||null, afin_bicromatico_oe: afin.bicromatico_oe||null,
    afin_obs: afin.obs||null,
    adic_valor_od: adic.valor_od||null, adic_valor_oe: adic.valor_oe||null,
    adic_av_od: adic.av_od||null, adic_av_oe: adic.av_oe||null,
    adic_distancia: adic.distancia||null, adic_obs: adic.obs||null,
    ampl_od: ampl.od||null, ampl_oe: ampl.oe||null, ampl_metodo: ampl.metodo||null, ampl_obs: ampl.obs||null,
    flex_lente: flex.lente||null, flex_resultado_od: flex.resultado_od||null, flex_resultado_oe: flex.resultado_oe||null,
    flex_facilidade_bino: flex.facilidade_bino||null, flex_facilidade_mono: flex.facilidade_mono||null, flex_obs: flex.obs||null,
    ambul_worth_resultado: ambul.worth_resultado||null, ambul_worth_distancia: ambul.worth_distancia||null,
    ambul_cores_laminas: ambul.cores_laminas||null, ambul_cores_resultado: ambul.cores_resultado||null,
    ambul_estereopsia_valor: ambul.estereopsia_valor||null, ambul_estereopsia_teste: ambul.estereopsia_teste||null,
    ambul_obs: ambul.obs||null,
    retin_din_od: retinDin.od||null, retin_din_oe: retinDin.oe||null,
    retin_din_av_od: retinDin.av_od||null, retin_din_av_oe: retinDin.av_oe||null,
    retin_est_od: retinEst.od||null, retin_est_oe: retinEst.oe||null,
    retin_est_av_od: retinEst.av_od||null, retin_est_av_oe: retinEst.av_oe||null,
    rx_re_esf: num(rxOd.ESF), rx_re_cil: num(rxOd.CIL), rx_re_eixo: num(rxOd.EIXO),
    rx_re_av: rxOd.AV||null, rx_re_prisma: rxOd.PRISMA||null, rx_re_dnp: rxOd.DNP||null,
    rx_le_esf: num(rxOe.ESF), rx_le_cil: num(rxOe.CIL), rx_le_eixo: num(rxOe.EIXO),
    rx_le_av: rxOe.AV||null, rx_le_prisma: rxOe.PRISMA||null, rx_le_dnp: rxOe.DNP||null,
    rx_adicao: num(rxAdicao), rx_av_perto: rxAvPerto||null,
    rx_tipo_lente: rxTipoLente||null, rx_tratamento: rxTratamento||null, rx_retorno: rxRetorno||null,
    dx_refrativo: dxRefrativo||null, dx_motor: dxMotor||null, dx_ocular: dxOcular||null,
    dx_conduta: dxConduta, dx_controle: dxControle||null, dx_obs: dxObs||null,
    lc_re_esf: num(lcOd.ESF), lc_re_cil: num(lcOd.CIL), lc_re_eixo: num(lcOd.EIXO), lc_re_av: lcOd.AV||null,
    lc_le_esf: num(lcOe.ESF), lc_le_cil: num(lcOe.CIL), lc_le_eixo: num(lcOe.EIXO), lc_le_av: lcOe.AV||null,
    lc_lente: lcLente||null, lc_obs: lcObs||null, status: statusFinal, date: date||null,
    partnership_id: partnershipId || null,
    payment_method: paymentMethod || null,
    valor_cobrado: num(docValorExame),
  });

  const handleSave = async (finalizando: boolean = false): Promise<boolean> => {
    if (creatingRef.current) return false;
    const rxErrors = validateAllRx();
    if (rxErrors.length > 0) {
      rxErrors.forEach(e => toast.error(e, { duration: 5000 }));
      setOpen(p => ({ ...p, rx_final: true }));
      return false;
    }
    setSaving(true);
    try {
      if (isNew && newData) {
        creatingRef.current = true;
        const statusFinalCreate = finalizando ? 'realizada' : (status || newData.status);
        const { data: created, error: createErr } = await supabase.from('consultations').insert([{
          tenant_id: tenantId, customer_id: newData.customerId, customer_name: newData.customerName,
          professional_id: newData.professionalId, professional_name: newData.professionalName,
          ...buildFullPayload(statusFinalCreate),
          date: date || newData.date,
        }]).select().single();
        if (createErr) throw createErr;
        await syncLancamentosFinanceiros(created.id, statusFinalCreate);
        toast.success(finalizando ? 'Atendimento finalizado!' : 'Consulta salva!');
        setSaving(false);
        navigate('/consulta/atendimento/' + created.id, { replace: true });
        return true;
      }
      if (!id || id === 'novo') { setSaving(false); return false; }
      const statusFinal = finalizando ? 'realizada' : status;
      const payload = buildFullPayload(statusFinal);
      const { error } = await supabase.from('consultations').update(payload).eq('id', id);
      if (error) throw error;
      await syncLancamentosFinanceiros(id, statusFinal);
      if (finalizando) setStatus('realizada');
      toast.success(finalizando ? 'Atendimento finalizado!' : 'Salvo com sucesso!');
      return true;
    } catch (err: any) {
      creatingRef.current = false;
      toast.error('Erro ao salvar: ' + err.message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  // C1 (visual novo): termina o atendimento e abre o pedido ja com o cliente e o grau desta consulta.
  const fazerPedido = async () => {
    if (isNew || !id) { toast.error('Salve o atendimento antes de fazer o pedido'); return; }
    const ok = await handleSave(true);
    if (ok) navigate('/os', { state: { prefillConsultationId: id } });
  };

  const handleGerarOS = async () => {
      if (gerandoOS) return;
      if (!consultation) return;
      setGerandoOS(true);
      try {
        const { data, error } = await supabase.from('service_orders').insert([{
          tenant_id: tenantId,
          customer_id: consultation.customer_id || (isNew ? newData?.customerId : null),
          customer_name: consultation.customer_name, consultation_id: isNew ? null : id,
          lens_type: rxTipoLente||null, lens_brand: null, lens_material: null,
          frame_brand: null, frame_model: null, frame_color: null,
          frame_price: 0, lens_price: 0, discount: 0, total: 0,
          status: 'orcamento', notes: rxTratamento||null,
        }]).select().single();
        if (error) { toast.error('Erro ao gerar OS: ' + error.message); return; }
        toast.success('OS gerada com sucesso!');
        navigate('/os');
      } finally {
        setGerandoOS(false);
      }
    };

  const slugPaciente = (n: string) => (n || 'paciente').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  const handlePrint = () => {
    const nome = consultation?.customer_name ?? '';
    const prof = docProfissional || consultation?.professional_name || '';
    const dt = date ? new Date(date + 'T12:00:00').toLocaleDateString('pt-BR') : '';
    const validade = date ? new Date(new Date(date+'T12:00:00').setFullYear(new Date(date+'T12:00:00').getFullYear()+1)).toLocaleDateString('pt-BR') : '—';

    if (modeloDoc) {
      abrirDocumentoImprimivel({
        title: 'Ficha Clínica — ' + nome,
        filename: 'ficha-clinica-' + slugPaciente(nome) + '.pdf',
        ...fichaFaixa(modeloDoc, clinicaBranding, {
          nome, data: dt, validade: date ? validade : '', profissional: prof,
          anamnese: { queixa, ultimoExame: ultExameData ? new Date(ultExameData+'T12:00:00').toLocaleDateString('pt-BR') : '', sintomas: sintomas.join(', '),
            ocular: doencasOculares.join(', '), sistemicas: doencasSistemicas.join(', '), medicamentos: medicamentos.join(', '), familiares: antFamiliares.join(', '),
            oculos: usaOculos ? 'Sim' : 'Não', lc: usaLC ? 'Sim' : 'Não', obs: anamneseObs },
          exames: { ultRx, av, bio, cerat, tono, tonoTecnica: tonoTecnicaFinal, foro, oftal, reflex, motor, ppc, reservas,
            subjOd, subjOe, subjObs, afin, adic, ampl, flex, ambul, retinDin, retinEst },
          rxOd, rxOe, adicao: rxAdicao, lc: { od: lcOd, oe: lcOe, lente: lcLente, obs: lcObs },
          dx: { refrativo: dxRefrativo, motor: dxMotor, ocular: dxOcular, conduta: dxConduta.join(', '), controle: dxControle, obs: dxObs },
        }),
        windowFeatures: 'width=880,height=1000',
      });
      return;
    }

    const secao = (titulo: string) => `<div class="secao">${titulo}</div>`;

    const css = `
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: Arial, sans-serif; color: #111; font-size: 12px; }
        ${CSS_FICHA_PAGINAS}
        h1 { text-align: center; font-size: 13px; font-weight: 800; letter-spacing: 0.1em; color: #888; margin-bottom: 14px; }
        .cabecalho { text-align: center; font-size: 12px; color: #444; margin-bottom: 16px; border-bottom: 2px solid #ddd; padding-bottom: 10px; }
        .secao { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; background: ${corDocClara}; color: ${corDoc}; padding: 5px 10px; margin: 14px 0 6px; border-left: 4px solid ${corDoc}; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 12px; }
        th, td { border: 1px solid #ccc; padding: 5px 8px; }
        th { background: ${corDocClara}; color: ${corDoc}; font-size: 11px; text-align: center; font-weight: 700; }
        td.lbl { font-weight: 600; width: 160px; background: #fafafa; }
        .rx-table td { text-align: center; }
        .rx-label { text-align: left !important; font-weight: 700; }
        .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px; }
        .box { border: 1px solid #ccc; border-radius: 4px; padding: 8px 10px; }
        .box-label { font-size: 10px; font-weight: 700; color: #666; text-transform: uppercase; margin-bottom: 3px; }
        .footer { margin-top: 40px; text-align: center; border-top: 1px solid #ccc; padding-top: 16px; }
        .assinatura { border-top: 2px solid ${corDoc}; width: 220px; margin: 0 auto 4px; }
      `;

    const body = `
      <div class="print-page">
      ${getCabecalhoLoja(clinicaBranding)}
      <h1>FICHA CLÍNICA — OPTOMETRIA</h1>
      <div class="cabecalho">
        Paciente: <strong>${nome}</strong> &nbsp;|&nbsp;
        Profissional: <strong>${prof}</strong> &nbsp;|&nbsp;
        Data: <strong>${dt}</strong> &nbsp;|&nbsp;
        Receita válida até: <strong>${validade}</strong>
      </div>

      ${bloco('Anamnese', linhas([
        ['Queixa Principal', queixa],
        ['Último Exame', ultExameData ? new Date(ultExameData+'T12:00:00').toLocaleDateString('pt-BR') : ''],
        ['Sintomas', sintomas.join(', ')], ['Doenças Oculares', doencasOculares.join(', ')],
        ['Doenças Sistêmicas', doencasSistemicas.join(', ')], ['Medicamentos', medicamentos.join(', ')],
        ['Antec. Familiares', antFamiliares.join(', ')],
        ['Usa Óculos', usaOculos ? 'Sim' : 'Não'], ['Usa Lente de Contato', usaLC ? 'Sim' : 'Não'],
        ['Observações', anamneseObs],
      ]))}

      ${htmlExames({ ultRx, av, bio, cerat, tono, tonoTecnica: tonoTecnicaFinal, foro, oftal, reflex, motor, ppc, reservas,
        subjOd, subjOe, subjObs, afin, adic, ampl, flex, ambul, retinDin, retinEst })}

      ${[...Object.values(rxOd), ...Object.values(rxOe), rxAdicao].some(v => v) ? `<div class="bloco">
      ${secao('RX Final — Prescrição para Óculos')}
      <table class="rx-table">
        <tr><th></th><th>Esférico</th><th>Cilíndrico</th><th>Eixo</th><th>AV</th><th>Prisma</th><th>DNP</th></tr>
        <tr>
          <td class="rx-label">OD</td>
          <td>${rxOd.ESF||'—'}</td><td>${rxOd.CIL||'—'}</td><td>${rxOd.EIXO ? rxOd.EIXO+'°' : '—'}</td>
          <td>${rxOd.AV||'—'}</td><td>${rxOd.PRISMA||'—'}</td><td>${rxOd.DNP||'—'}</td>
        </tr>
        <tr>
          <td class="rx-label">OE</td>
          <td>${rxOe.ESF||'—'}</td><td>${rxOe.CIL||'—'}</td><td>${rxOe.EIXO ? rxOe.EIXO+'°' : '—'}</td>
          <td>${rxOe.AV||'—'}</td><td>${rxOe.PRISMA||'—'}</td><td>${rxOe.DNP||'—'}</td>
        </tr>
        ${rxAdicao ? `<tr><td class="rx-label">Adição</td><td colspan="6">${rxAdicao}</td></tr>` : ''}
      </table>
      </div>` : ''}

      ${bloco('Prescrição de Lentes de Contato',
        tabela(['Esférico', 'Cilíndrico', 'Eixo', 'AV'], [['OD', lcOd.ESF, lcOd.CIL, lcOd.EIXO, lcOd.AV], ['OE', lcOe.ESF, lcOe.CIL, lcOe.EIXO, lcOe.AV]])
        + linhas([['Lente', lcLente], ['Observações', lcObs]]))}
      ${bloco('Diagnóstico e Conduta', linhas([['Refrativo', dxRefrativo], ['Motor', dxMotor], ['Ocular', dxOcular],
        ['Conduta', dxConduta.join(', ')], ['Controle', dxControle], ['Obs.', dxObs]]))}

      <div class="bloco"><div class="footer">
        <div class="assinatura"></div>
        <div style="font-weight:700">${prof}</div>
        <div style="font-size:11px;color:#555;margin-top:2px">Optometrista</div>
      </div></div>
      </div>
    `;

    const slug = (nome || 'paciente').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    abrirDocumentoImprimivel({
      title: 'Ficha Clínica — ' + nome,
      filename: 'ficha-clinica-' + slug + '.pdf',
      css,
      body,
      extraScripts: PAGINAR_FICHA,
      windowFeatures: 'width=800,height=1000',
    });
  };

  // ── Receituário compacto ────────────────────────────────────────────────────
  // Documento separado da Ficha Clínica: só o essencial pra entregar ao
  // paciente (RX pra óculos), com visual mais parecido com uma receita
  // profissional de verdade — inspirado no exemplo que a Samara mandou.
  const gerarReceituario = () => {
    const nome = consultation?.customer_name ?? '';
    const prof = docProfissional || consultation?.professional_name || '';
    const dt = date ? new Date(date + 'T12:00:00').toLocaleDateString('pt-BR') : '';
    const dataBase = date ? new Date(date + 'T12:00:00') : new Date();
    const validade = new Date(dataBase);
    validade.setFullYear(validade.getFullYear() + 1);
    const validadeTxt = validade.toLocaleDateString('pt-BR');
    const cidade = docCidade || '';

    if (modeloDoc) {
      abrirDocumentoImprimivel({
        title: 'Receituário — ' + nome,
        filename: 'receituario-' + slugPaciente(nome) + '.pdf',
        ...receituarioFaixa(modeloDoc, clinicaBranding, {
          nome, data: dt, validade: validadeTxt, profissional: prof,
          idade: docIdade || (idadeAnos != null && idadeAnos >= 0 ? `${idadeAnos} ${idadeAnos === 1 ? 'ano' : 'anos'}` : ''),
          rxOd, rxOe, adicao: rxAdicao, tipoLente: rxTipoLente, tratamento: rxTratamento, obs: anamneseObs,
        }),
        windowFeatures: 'width=880,height=1000',
        ...whatsDoc('receituário de óculos'),
      });
      return;
    }

    const linhaRx = (olho: string, rx: Record<string, string>) => `
      <tr>
        <td class="rx-olho">${olho}</td>
        <td>${rx.ESF || '—'}</td>
        <td>${rx.CIL || '—'}</td>
        <td>${rx.EIXO ? rx.EIXO + '°' : '—'}</td>
        <td>${rx.DNP || '—'}</td>
      </tr>`;

    const css = `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { font-family: Arial, sans-serif; padding: 36px 40px; color: #1a1a1a; font-size: 13px; }
      .topo { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 3px solid ${corDoc}; padding-bottom: 16px; margin-bottom: 24px; }
      .marca { display: flex; align-items: center; gap: 12px; }
      .marca img { max-height: 54px; max-width: 180px; object-fit: contain; }
      .marca-nome { font-size: 17px; font-weight: 800; color: ${corDoc}; text-transform: uppercase; letter-spacing: .02em; }
      .marca-sub { font-size: 10px; color: #999; margin-top: 2px; }
      .doc-titulo { text-align: right; font-size: 12px; font-weight: 800; letter-spacing: .14em; color: #999; white-space: nowrap; }
      .info-paciente { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px 24px; margin-bottom: 22px; font-size: 12.5px; }
      .info-paciente span { color: #777; }
      table.rx { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
      table.rx th { background: ${corDocClara}; color: ${corDoc}; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; padding: 9px 6px; border: 1px solid #ddd; }
      table.rx td { border: 1px solid #ddd; padding: 12px 6px; text-align: center; font-size: 15px; font-weight: 600; }
      td.rx-olho { font-weight: 800; background: #fafafa; width: 60px; color: #444; }
      .secao-mini { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-bottom: 22px; }
      .secao-mini .box { border: 1px solid #ddd; border-radius: 6px; padding: 10px 12px; }
      .secao-mini .box-label { font-size: 10px; text-transform: uppercase; color: #888; font-weight: 700; margin-bottom: 3px; }
      .secao-mini .box-val { font-size: 13px; font-weight: 600; }
      .obs { font-size: 12px; color: #333; margin-bottom: 30px; }
      .rodape-doc { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 46px; }
      .validade { font-size: 11px; color: #666; line-height: 1.6; }
      .assinatura { text-align: center; }
      .assinatura .linha { border-top: 2px solid ${corDoc}; width: 220px; margin: 0 auto 6px; }
      .legal { margin-top: 34px; border-top: 1px solid #e5e5e5; padding-top: 10px; font-size: 9px; color: #999; text-align: center; line-height: 1.5; }
      @media print { body { padding: 26px 30px; } }
    `;

    const body = `
      <div class="topo">
        <div class="marca">
          ${clinicaBranding?.logo_url ? `<img src="${clinicaBranding.logo_url}" />` : ''}
          <div>
            <div class="marca-nome">${clinicaBranding?.name || 'Óptica'}</div>
            <div class="marca-sub">OPTOMETRIA</div>
          </div>
        </div>
        <div class="doc-titulo">RECEITUÁRIO<br>OPTOMÉTRICO</div>
      </div>

      <div class="info-paciente">
        <div><span>Paciente:</span> <strong>${nome}</strong></div>
        <div><span>Data:</span> <strong>${dt}</strong></div>
      </div>

      <table class="rx">
        <tr><th></th><th>Esférico</th><th>Cilíndrico</th><th>Eixo</th><th>DNP</th></tr>
        ${linhaRx('OD', rxOd)}
        ${linhaRx('OE', rxOe)}
      </table>

      <div class="secao-mini">
        <div class="box"><div class="box-label">Adição</div><div class="box-val">${rxAdicao || '—'}</div></div>
        <div class="box"><div class="box-label">Tipo de lente</div><div class="box-val">${rxTipoLente || '—'}</div></div>
        <div class="box"><div class="box-label">Tratamento</div><div class="box-val">${rxTratamento || '—'}</div></div>
      </div>

      ${anamneseObs ? `<div class="obs"><strong>Obs.:</strong> ${anamneseObs}</div>` : ''}

      <div class="rodape-doc">
        <div class="validade">Receita válida por 1 ano<br>Validade: <strong>${validadeTxt}</strong></div>
        <div class="assinatura">
          <div class="linha"></div>
          <div style="font-weight:700; font-size:13px">${prof || 'Optometrista'}</div>
          <div style="font-size:11px; color:#555">Optometrista</div>
        </div>
      </div>

      <div class="legal">
        O presente receituário foi emitido por profissional Optometrista, responsável pela correção dos defeitos refrativos através da indicação de lentes corretivas.
        <br>${cidade}, ${dt}
      </div>
    `;

    const slug = (nome || 'paciente').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    abrirDocumentoImprimivel({
      title: 'Receituário — ' + nome,
      filename: 'receituario-' + slug + '.pdf',
      css,
      body,
      windowFeatures: 'width=800,height=1000',
      ...whatsDoc('receituário de óculos'),
    });
  };

  function CheckGroup({ items, selected, onToggle }: { items: string[]; selected: string[]; onToggle: (v: string) => void }) {
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
        {items.map(item => (
          <label key={item} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={selected.includes(item)} onChange={() => onToggle(item)} />
            {item}
          </label>
        ))}
      </div>
    );
  }

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh' }}>
      <div style={{ color: 'var(--text-muted)' }}>Carregando atendimento...</div>
    </div>
  );
  if (!consultation) return null;

  const sideItems: { id: Section; label: string }[] = [
    { id: 'prescricao_oculos', label: 'Prescrição para Óculos' },
    { id: 'prescricao_lc', label: 'Prescrição Lentes de Contato' },
    { id: 'anamnese', label: 'Anamnese e Ficha Clínica' },
    { id: 'atestados', label: 'Atestados e Documentos' },
    { id: 'anexos', label: 'Anexos' },
    { id: 'ajustes', label: 'Ajustes' },
  ];

  const rxErrors = validateAllRx();
  const hasRxErrors = rxErrors.length > 0 && (rxOd.ESF !== '' || rxOe.ESF !== '');

  // ── cores por tipo de documento ─────────────────────────────────────────────
  const docList = [
    { tipo: 'atestado',       label: 'Atestado',            desc: 'Atestado de comparecimento à consulta',       color: '#6366f1', icon: '📋' },
    { tipo: 'laudo',          label: 'Laudo Optométrico',   desc: 'Laudo com acuidade visual S/C e C/C',          color: '#06b6d4', icon: '👁' },
    { tipo: 'declaracao',     label: 'Declaração',          desc: 'Declaração de recebimento de informações',     color: '#22c55e', icon: '📄' },
    { tipo: 'termo',          label: 'Termo de Autorização',desc: 'Termo de ciência do paciente',                 color: '#f59e0b', icon: '✍️' },
    { tipo: 'encaminhamento', label: 'Encaminhamento',      desc: 'Encaminhamento para profissional médico',      color: '#f87171', icon: '🏥' },
  ];

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      {/* ── topo ── */}
      <div style={{ background: 'var(--bg-card)', borderBottom: '1px solid var(--border)', padding: '16px 28px', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <button onClick={() => navigate('/consulta')} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, marginBottom: 8 }}>
            <ArrowLeft size={14} /> Voltar às consultas
          </button>
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px' }}>{consultation.customer_name}</h2>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <span>Atendido por: <strong>{consultation.professional_name || user?.full_name}</strong></span>
            <span>Procedimento: <strong style={{ color: '#06b6d4' }}>CONSULTA</strong></span>
            <span>Data: <strong>{date ? new Date(date + 'T12:00:00').toLocaleDateString('pt-BR') : '—'}</strong></span>
            {idadeAnos == null
              ? <span title="Preencha a data de nascimento no cadastro do paciente">Idade: <strong style={{ color: '#f59e0b' }}>sem data de nascimento</strong></span>
              : idadeAnos < 0
                ? <span title={'Data de nascimento no cadastro: ' + new Date(nascimento + 'T12:00:00').toLocaleDateString('pt-BR')}>Idade: <strong style={{ color: '#f59e0b' }}>confira a data de nascimento</strong></span>
                : <span title={'Nascimento: ' + new Date(nascimento + 'T12:00:00').toLocaleDateString('pt-BR')}>Idade: <strong>{idadeAnos} {idadeAnos === 1 ? 'ano' : 'anos'}</strong></span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={() => navigate('/consulta')} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><User size={14} /> Cadastro</button>
          <button className="btn btn-secondary" onClick={() => { const cid = consultation?.customer_id || newData?.customerId; if (cid) navigate('/consulta/historico/' + cid); else toast.error('Paciente não identificado'); }} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><History size={14} /> Histórico</button>
          <button className="btn btn-secondary" onClick={() => { const cid = consultation?.customer_id || newData?.customerId; if (cid) navigate('/consulta/prontuario/' + cid); else toast.error('Paciente não identificado'); }} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><FileText size={14} /> Prontuário</button>
          {visualNovo
            ? <button className="btn btn-primary" onClick={fazerPedido} disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#22c55e' }}><ShoppingBag size={14} /> Fazer pedido com este grau</button>
            : <button className="btn btn-secondary" onClick={() => navigate('/os', { state: { prefillConsultationId: id } })} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><ShoppingBag size={14} /> Gerar OS</button>}
          <button className="btn btn-primary" onClick={() => handleSave(true)} disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <CheckCircle size={14} /> {saving ? 'Salvando...' : 'Finalizar atendimento'}
          </button>
        </div>
      </div>

      {/* Visual novo (Consultas item 5, 26/10/2026): todos os documentos da consulta num lugar so, no topo - cada um abre
          com Imprimir / Baixar PDF / Enviar ao cliente no WhatsApp. Antes ficavam espalhados em secoes diferentes. */}
      {visualNovo && !isNew && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '10px 28px', background: 'var(--bg-card)', borderBottom: '1px solid var(--border)' }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginRight: 4 }}>📄 Documentos:</span>
          <button className="btn btn-secondary" style={{ fontSize: 12, padding: '6px 12px' }} onClick={gerarReceituario}>🖨 Receita de óculos</button>
          {docList.map(doc => (
            <button key={doc.tipo} className="btn btn-secondary" style={{ fontSize: 12, padding: '6px 12px', borderTop: `2px solid ${doc.color}` }} onClick={() => imprimirDocumento(doc.tipo)}>
              {doc.icon} {doc.label}
            </button>
          ))}
          <button className="btn btn-secondary" style={{ fontSize: 12, padding: '6px 12px' }} onClick={handlePrint}>🗂 Ficha clínica</button>
        </div>
      )}

      <div style={{ display: 'flex', height: 'calc(100vh - 120px)', overflowY: 'auto' }}>
        {/* ── sidebar ── */}
        <aside style={{ width: 220, flexShrink: 0, background: 'var(--bg-card)', borderRight: '1px solid var(--border)', padding: '12px 0' }}>
          {sideItems.map(item => (
            <button key={item.id} onClick={() => setSection(item.id)} style={{ width: '100%', textAlign: 'left', padding: '11px 20px', background: section === item.id ? 'rgba(99,102,241,.15)' : 'none', border: 'none', borderLeft: section === item.id ? '3px solid #6366f1' : '3px solid transparent', cursor: 'pointer', fontSize: 13, fontWeight: section === item.id ? 600 : 400, color: section === item.id ? '#a5b4fc' : 'var(--text-muted)', transition: 'all .15s' }}>
              {item.label}
            </button>
          ))}
        </aside>

        <main style={{ flex: 1, overflowY: 'auto', padding: '0 0 40px' }}>

          {/* ══ PRESCRIÇÃO ÓCULOS ══ */}
          {section === 'prescricao_oculos' && (
            <div>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}><Eye size={16} /> Prescrição para Óculos</h3>
                <div style={{ display: 'flex', gap: 8 }}>
                  {tenantId && <EscolherAvaliacoes tenantId={tenantId} aoSalvar={ordem => setSecaoOrder(ordem as Accordion[])} />}
                  <button className="btn btn-secondary" onClick={handlePrint} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}><Printer size={13} /> Imprimir</button>
                  <button className="btn btn-primary" onClick={() => handleSave()} disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}><Save size={13} /> {saving ? 'Salvando...' : 'Salvar'}</button>
                </div>
              </div>

              <div style={{ margin: '12px 16px', padding: '10px 14px', background: 'rgba(99,102,241,.08)', borderLeft: '3px solid #6366f1', borderRadius: 4, fontSize: 12, color: 'var(--text-muted)' }}>
                <strong style={{ color: '#a5b4fc' }}>Formato obrigatório:</strong> ESF com sinal (+0,50 / -0,50) · CIL sempre negativo (-1,00) · EIXO entre 1–180 · Adição sem sinal (2,75)
              </div>

              <div style={{ display: 'flex', flexDirection: 'column' }}>

              <AccordionSection id="anamnese" label="Anamnese" open={open.anamnese} toggle={toggle} order={secOrder('anamnese')} hidden={!secVisible('anamnese')}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                  <Field label="Motivo principal da consulta"><FTextarea value={queixa} onChange={setQueixa} rows={2} /></Field>
                  <Field label="Data do último exame"><FInput type="date" value={ultExameData} onChange={setUltExameData} /></Field>
                </div>
                <Field label="Observações Gerais"><FTextarea value={anamneseObs} onChange={setAnamneseObs} rows={6} /></Field>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 16, marginTop: 12 }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>Sintomas</div>
                    <CheckGroup items={['Prurido','Fotofobia','Hiperemia','Ptérigo','Epífora','Trauma','Vermelhidão','Ardência','Dor Ocular','Lacrimejamento','Força a Visão','Cansaço Visual','Sensibilidade a Luz']} selected={sintomas} onToggle={v => toggleCheck(sintomas, setSintomas, v)} />
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>Doença Ocular</div>
                    <CheckGroup items={['Glaucoma','Catarata','Ptérigo','Ceratocone','Estrabismo','Conjuntivite']} selected={doencasOculares} onToggle={v => toggleCheck(doencasOculares, setDoencasOculares, v)} />
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>Doença Sistêmica</div>
                    <CheckGroup items={['Hipertensão','Diabetes','Colesterol','Asma','Depressão','Rinite','Sinusite','Alergias','Reumatismo']} selected={doencasSistemicas} onToggle={v => toggleCheck(doencasSistemicas, setDoencasSistemicas, v)} />
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>Medicamento</div>
                    <CheckGroup items={['Losartana','Metformina','Glibenclamida','Atenolol','Nifedipino','Propranolol','Potassmine','Hidroclorotiazida','Omeprazol','Sinvastatina','AAS']} selected={medicamentos} onToggle={v => toggleCheck(medicamentos, setMedicamentos, v)} />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 20, marginTop: 12 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}><input type="checkbox" checked={usaOculos} onChange={e => setUsaOculos(e.target.checked)} /> Usa Óculos</label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}><input type="checkbox" checked={usaLC} onChange={e => setUsaLC(e.target.checked)} /> Usa Lente de Contato</label>
                </div>
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>Antecedentes Familiares</div>
                  <CheckGroup items={['Diabetes','Estrabismo','Glaucoma','Pressão Alta','Catarata','Alguém usa óculos?']} selected={antFamiliares} onToggle={v => toggleCheck(antFamiliares, setAntFamiliares, v)} />
                </div>
              </AccordionSection>

              <AccordionSection id="ult_prescricao" label="Prescrição do Último Exame" open={open.ult_prescricao} toggle={toggle} order={secOrder('ult_prescricao')} hidden={!secVisible('ult_prescricao')}>
                <RxTable
                  cols={['ESF', 'CIL', 'EIXO', 'ADIÇÃO', 'DNP']}
                  od={{ ESF: ultRx.re_esf, CIL: ultRx.re_cil, EIXO: ultRx.re_eixo, ADIÇÃO: ultRx.re_adicao, DNP: ultRx.re_dnp }}
                  oe={{ ESF: ultRx.le_esf, CIL: ultRx.le_cil, EIXO: ultRx.le_eixo, ADIÇÃO: ultRx.le_adicao, DNP: ultRx.le_dnp }}
                  onChange={(eye, col, v) => {
                    const map: Record<string, string> = { ESF: eye==='od'?'re_esf':'le_esf', CIL: eye==='od'?'re_cil':'le_cil', EIXO: eye==='od'?'re_eixo':'le_eixo', ADIÇÃO: eye==='od'?'re_adicao':'le_adicao', DNP: eye==='od'?'re_dnp':'le_dnp' };
                    setUltRx(p => ({ ...p, [map[col]]: v }));
                  }}
                />
                <Field label="Lentes"><FInput value={ultRx.lente} onChange={(v: string) => setUltRx(p => ({ ...p, lente: v }))} /></Field>
              </AccordionSection>

              <AccordionSection id="acuidade" label="Acuidade Visual" open={open.acuidade} toggle={toggle} order={secOrder('acuidade')} hidden={!secVisible('acuidade')}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr>
                        <th style={{ padding: '6px 8px' }}></th>
                        <th style={{ padding: '6px 8px', color: 'var(--text-muted)' }} colSpan={3}>VL</th>
                        <th style={{ padding: '6px 8px', color: 'var(--text-muted)' }} colSpan={2}>VP</th>
                        <th style={{ padding: '6px 8px', color: 'var(--text-muted)' }} colSpan={2}>PH</th>
                      </tr>
                      <tr>
                        <th style={{ padding: '4px 8px' }}></th>
                        {['OD','OE','AO','OD','OE','OD','OE'].map((l,i) => <th key={i} style={{ padding: '4px 8px', color: 'var(--text-muted)', fontWeight: 600 }}>{l}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td style={{ padding: '4px 8px', fontWeight: 700, fontSize: 11 }}>S/C</td>
                        {[['sc_od_vl'],['sc_oe_vl'],['sc_ao_vl'],['sc_od_vp'],['sc_oe_vp'],['ph_od'],['ph_oe']].map(([k]) => (
                          <td key={k} style={{ padding: '3px 4px' }}><input className="form-input" value={(av as any)[k]} onChange={e => setAv(p => ({ ...p, [k]: e.target.value }))} style={{ textAlign: 'center', padding: '4px 5px', fontSize: 12, width: 70 }} /></td>
                        ))}
                      </tr>
                      <tr>
                        <td style={{ padding: '4px 8px', fontWeight: 700, fontSize: 11 }}>C/C</td>
                        {[['cc_od_vl'],['cc_oe_vl'],['cc_ao_vl'],['cc_od_vp'],['cc_oe_vp'],['ph_od',''],['ph_oe','']].map(([k, skip], i) => (
                          skip !== undefined ? <td key={i} /> :
                          <td key={k} style={{ padding: '3px 4px' }}><input className="form-input" value={(av as any)[k]} onChange={e => setAv(p => ({ ...p, [k]: e.target.value }))} style={{ textAlign: 'center', padding: '4px 5px', fontSize: 12, width: 70 }} /></td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </AccordionSection>

              <AccordionSection id="biomicroscopia" label="Biomicroscopia" open={open.biomicroscopia} toggle={toggle} order={secOrder('biomicroscopia')} hidden={!secVisible('biomicroscopia')}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr>
                        <th style={{ width: 130, padding: '6px 8px', textAlign: 'left', color: 'var(--text-muted)', fontWeight: 600 }}>Estrutura</th>
                        <th style={{ padding: '6px 8px', color: 'var(--text-muted)', fontWeight: 600 }}>OD</th>
                        <th style={{ padding: '6px 8px', color: 'var(--text-muted)', fontWeight: 600 }}>OE</th>
                      </tr>
                    </thead>
                    <tbody>
                      {['cilios','sobrancelhas','palpebras','conjuntiva','esclerotica','cornea','iris','pupila','cristalino','camara'].map(struct => (
                        <tr key={struct}>
                          <td style={{ padding: '4px 8px', fontSize: 12, textTransform: 'capitalize' }}>{struct.replace('_',' ')}</td>
                          <td style={{ padding: '3px 4px' }}><input className="form-input" value={bio[`${struct}_od`]??''} onChange={e => setBioField(`${struct}_od`, e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                          <td style={{ padding: '3px 4px' }}><input className="form-input" value={bio[`${struct}_oe`]??''} onChange={e => setBioField(`${struct}_oe`, e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                        </tr>
                      ))}
                      <tr>
                        <td style={{ padding: '4px 8px', fontSize: 12 }}>Obs.</td>
                        <td style={{ padding: '3px 4px' }}><textarea className="form-input" rows={2} value={bio.obs_od??''} onChange={e => setBioField('obs_od', e.target.value)} style={{ padding: '5px 8px', fontSize: 12, resize: 'vertical' }} /></td>
                        <td style={{ padding: '3px 4px' }}><textarea className="form-input" rows={2} value={bio.obs_oe??''} onChange={e => setBioField('obs_oe', e.target.value)} style={{ padding: '5px 8px', fontSize: 12, resize: 'vertical' }} /></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </AccordionSection>

              <AccordionSection id="ceratometria" label="Ceratometria" open={open.ceratometria} toggle={toggle} order={secOrder('ceratometria')} hidden={!secVisible('ceratometria')}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>Técnica: AutoRefratômetro</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                  <Field label="OD"><FInput value={cerat.od} onChange={(v:string)=>setCerat(p=>({...p,od:v}))} /></Field>
                  <Field label="OE"><FInput value={cerat.oe} onChange={(v:string)=>setCerat(p=>({...p,oe:v}))} /></Field>
                  <Field label="Miras"><FInput value={cerat.miras} onChange={(v:string)=>setCerat(p=>({...p,miras:v}))} /></Field>
                </div>
              </AccordionSection>

              <AccordionSection id="tonometria" label="Tonometria" open={open.tonometria} toggle={toggle} order={secOrder('tonometria')} hidden={!secVisible('tonometria')}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
                  <Field label="Tipo de tonometria">
                    <select className="form-input" value={tonoTecnica} onChange={e => setTonoTecnica(e.target.value)}>
                      {[...TONO_TECNICAS, 'Outro'].map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </Field>
                  {tonoTecnica === 'Outro' && <Field label="Qual?"><FInput value={tonoOutra} onChange={setTonoOutra} placeholder="Nome da técnica" /></Field>}
                  <Field label="OD"><FInput value={tono.od} onChange={(v:string)=>setTono(p=>({...p,od:v}))} /></Field>
                  <Field label="OE"><FInput value={tono.oe} onChange={(v:string)=>setTono(p=>({...p,oe:v}))} /></Field>
                  <Field label="Hora"><FInput value={tono.hora} onChange={(v:string)=>setTono(p=>({...p,hora:v}))} /></Field>
                </div>
              </AccordionSection>

              <AccordionSection id="forometria" label="Forometria" open={open.forometria} toggle={toggle} order={secOrder('forometria')} hidden={!secVisible('forometria')}>
                <Field label="Técnica"><FInput value={foro.tecnica} onChange={(v:string)=>setForo(p=>({...p,tecnica:v}))} /></Field>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginTop: 12 }}>
                  <thead><tr><th style={{ padding: '6px 8px', textAlign: 'left', color: 'var(--text-muted)' }}></th><th style={{ padding: '6px 8px', color: 'var(--text-muted)' }}>S/C</th><th style={{ padding: '6px 8px', color: 'var(--text-muted)' }}>C/C</th></tr></thead>
                  <tbody>
                    {[['Longe','longe_sc','longe_cc'],['40 cm','cm40_sc','cm40_cc'],['20 cm','cm20_sc','cm20_cc']].map(([label,sc,cc]) => (
                      <tr key={label}>
                        <td style={{ padding: '4px 8px', fontWeight: 600 }}>{label}</td>
                        <td style={{ padding: '3px 6px' }}><input className="form-input" value={(foro as any)[sc]} onChange={e=>setForo(p=>({...p,[sc]:e.target.value}))} style={{ textAlign: 'center', padding: '5px 8px', fontSize: 12 }} /></td>
                        <td style={{ padding: '3px 6px' }}><input className="form-input" value={(foro as any)[cc]} onChange={e=>setForo(p=>({...p,[cc]:e.target.value}))} style={{ textAlign: 'center', padding: '5px 8px', fontSize: 12 }} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </AccordionSection>

              <AccordionSection id="oftalmoscopia" label="Oftalmoscopia" open={open.oftalmoscopia} toggle={toggle} order={secOrder('oftalmoscopia')} hidden={!secVisible('oftalmoscopia')}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>Técnica: Direta</div>
                <Field label="Reflexo de Bruckner"><FTextarea value={oftal.bruckner??''} onChange={(v:string)=>setOftalField('bruckner',v)} rows={2} /></Field>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 12 }}>
                  <thead><tr><th style={{ width: 120, padding: '6px 8px', textAlign: 'left', color: 'var(--text-muted)' }}></th><th style={{ padding: '6px', color: 'var(--text-muted)' }}>OD</th><th style={{ padding: '6px', color: 'var(--text-muted)' }}>OE</th></tr></thead>
                  <tbody>
                    {['papila','escavacao','macula','fixacao','cor','relacao'].map(f => (
                      <tr key={f}>
                        <td style={{ padding: '4px 8px', fontSize: 12, textTransform: 'capitalize' }}>{f.replace('_',' ')}</td>
                        <td style={{ padding: '3px 4px' }}><input className="form-input" value={oftal[`${f}_od`]??''} onChange={e=>setOftalField(`${f}_od`,e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                        <td style={{ padding: '3px 4px' }}><input className="form-input" value={oftal[`${f}_oe`]??''} onChange={e=>setOftalField(`${f}_oe`,e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                      </tr>
                    ))}
                    <tr>
                      <td style={{ padding: '4px 8px', fontSize: 12 }}>Obs.</td>
                      <td style={{ padding: '3px 4px' }}><textarea className="form-input" rows={2} value={oftal.obs_od??''} onChange={e=>setOftalField('obs_od',e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                      <td style={{ padding: '3px 4px' }}><textarea className="form-input" rows={2} value={oftal.obs_oe??''} onChange={e=>setOftalField('obs_oe',e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                    </tr>
                  </tbody>
                </table>
              </AccordionSection>

              <AccordionSection id="reflexos" label="Reflexos Pupilares" open={open.reflexos} toggle={toggle} order={secOrder('reflexos')} hidden={!secVisible('reflexos')}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead><tr><th style={{ width: 120, padding: '6px 8px', textAlign: 'left', color: 'var(--text-muted)' }}></th><th style={{ padding: '6px', color: 'var(--text-muted)' }}>OD</th><th style={{ padding: '6px', color: 'var(--text-muted)' }}>OE</th></tr></thead>
                  <tbody>
                    {[['fotomotor','Fotomotor (Direto/Consensual)'],['acomodativo','Acomodativo']].map(([f,label]) => (
                      <tr key={f}>
                        <td style={{ padding: '4px 8px', fontSize: 12 }}>{label}</td>
                        <td style={{ padding: '3px 4px' }}><input className="form-input" placeholder="PR" value={reflex[`${f}_od`]??''} onChange={e=>setReflexField(`${f}_od`,e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                        <td style={{ padding: '3px 4px' }}><input className="form-input" placeholder="PR" value={reflex[`${f}_oe`]??''} onChange={e=>setReflexField(`${f}_oe`,e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12, marginTop: 12 }}>
                  <Field label="Swinging Flashlight Test (Marcus Gunn)">
                    <FInput value={reflex.swinging??''} onChange={(v:string)=>setReflexField('swinging',v)} placeholder="Normal / DPAR OD / DPAR OE" />
                  </Field>
                  <Field label="Obs."><FTextarea value={reflex.obs??''} onChange={(v:string)=>setReflexField('obs',v)} rows={2} /></Field>
                </div>
              </AccordionSection>

              <AccordionSection id="aval_motora" label="Avaliação Motora" open={open.aval_motora} toggle={toggle} order={secOrder('aval_motora')} hidden={!secVisible('aval_motora')}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead><tr><th style={{ width: 120, padding: '6px 8px', textAlign: 'left', color: 'var(--text-muted)' }}></th><th style={{ padding: '6px', color: 'var(--text-muted)' }}>OD</th><th style={{ padding: '6px', color: 'var(--text-muted)' }}>OE</th></tr></thead>
                  <tbody>
                    {[['kappa','Ângulo Kappa','+ / - / 0'],['ducoes','Ducções','SPEC'],['versoes','Versões','C / hipo / hiper']].map(([f,label,ph]) => (
                      <tr key={f}>
                        <td style={{ padding: '4px 8px', fontSize: 12 }}>{label}</td>
                        <td style={{ padding: '3px 4px' }}><input className="form-input" placeholder={ph} value={motor[`${f}_od`]??''} onChange={e=>setMotorField(`${f}_od`,e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                        <td style={{ padding: '3px 4px' }}><input className="form-input" placeholder={ph} value={motor[`${f}_oe`]??''} onChange={e=>setMotorField(`${f}_oe`,e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12, marginTop: 12 }}>
                  <Field label="Hirschberg">
                    <FInput value={motor.hirschberg??''} onChange={(v:string)=>setMotorField('hirschberg',v)} placeholder="Centrado / descentrado + grau + lado (ex: HDT 15° OE)" />
                  </Field>
                  <Field label="Obs."><FTextarea value={motor.obs??''} onChange={(v:string)=>setMotorField('obs',v)} rows={2} /></Field>
                </div>
              </AccordionSection>

              <AccordionSection id="ppc" label="PPC" open={open.ppc} toggle={toggle} order={secOrder('ppc')} hidden={!secVisible('ppc')}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>Ponto Próximo de Convergência — Adulto: OR 10-12 / Luz 12-14 / FV 14-16 cm · Criança: OR 8-10 / Luz 10-12 / FV 12-14 cm</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                  <Field label="Com Objeto Real (O.R)"><FInput value={ppc.or} onChange={(v:string)=>setPpc(p=>({...p,or:v}))} placeholder="cm" /></Field>
                  <Field label="Com Luz"><FInput value={ppc.luz} onChange={(v:string)=>setPpc(p=>({...p,luz:v}))} placeholder="cm" /></Field>
                  <Field label="Com Filtro Vermelho (F.V)"><FInput value={ppc.fv} onChange={(v:string)=>setPpc(p=>({...p,fv:v}))} placeholder="cm" /></Field>
                </div>
                <Field label="Obs."><FTextarea value={ppc.obs} onChange={(v:string)=>setPpc(p=>({...p,obs:v}))} rows={2} /></Field>
              </AccordionSection>

              <AccordionSection id="reservas" label="Reservas Fusionais" open={open.reservas} toggle={toggle} order={secOrder('reservas')} hidden={!secVisible('reservas')}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>Formato: valor que borra / valor que recupera a fusão — Perto: RFN 8-10, RFP 20-25 · Longe: RFN 10-12, RFP 35-45</div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead><tr><th style={{ width: 100, padding: '6px 8px', textAlign: 'left', color: 'var(--text-muted)' }}></th><th style={{ padding: '6px', color: 'var(--text-muted)' }}>RFN (base nasal)</th><th style={{ padding: '6px', color: 'var(--text-muted)' }}>RFP (base temporal)</th></tr></thead>
                  <tbody>
                    <tr>
                      <td style={{ padding: '4px 8px', fontSize: 12, fontWeight: 600 }}>Perto (40cm)</td>
                      <td style={{ padding: '3px 4px' }}><input className="form-input" placeholder="borra/recupera" value={reservas.rfn_perto} onChange={e=>setReservas(p=>({...p,rfn_perto:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                      <td style={{ padding: '3px 4px' }}><input className="form-input" placeholder="borra/recupera" value={reservas.rfp_perto} onChange={e=>setReservas(p=>({...p,rfp_perto:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                    </tr>
                    <tr>
                      <td style={{ padding: '4px 8px', fontSize: 12, fontWeight: 600 }}>Longe (6m)</td>
                      <td style={{ padding: '3px 4px' }}><input className="form-input" placeholder="borra/recupera" value={reservas.rfn_longe} onChange={e=>setReservas(p=>({...p,rfn_longe:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                      <td style={{ padding: '3px 4px' }}><input className="form-input" placeholder="borra/recupera" value={reservas.rfp_longe} onChange={e=>setReservas(p=>({...p,rfp_longe:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                    </tr>
                  </tbody>
                </table>
                <Field label="Obs."><FTextarea value={reservas.obs} onChange={(v:string)=>setReservas(p=>({...p,obs:v}))} rows={2} /></Field>
              </AccordionSection>

              <AccordionSection id="subjetivo" label="Subjetivo" open={open.subjetivo} toggle={toggle} order={secOrder('subjetivo')} hidden={!secVisible('subjetivo')}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>Dial Astigmático — eixo e afinamento a partir da condição de AMC (astigmatismo miópico composto)</div>
                <RxTable
                  cols={['ESF','CIL','EIXO','AV']}
                  od={subjOd} oe={subjOe}
                  onChange={(eye,col,v) => eye==='od' ? setSubjOd(p=>({...p,[col]:v})) : setSubjOe(p=>({...p,[col]:v}))}
                />
                <Field label="Obs."><FTextarea value={subjObs} onChange={setSubjObs} rows={2} /></Field>
              </AccordionSection>

              <AccordionSection id="afinamento" label="Afinamento" open={open.afinamento} toggle={toggle} order={secOrder('afinamento')} hidden={!secVisible('afinamento')}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>Técnica: Cilindro Cruzado de Jackson (CCJ) — eixo, potência cilíndrica e esférica</div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead><tr><th style={{ width: 140, padding: '6px 8px', textAlign: 'left', color: 'var(--text-muted)' }}></th><th style={{ padding: '6px', color: 'var(--text-muted)' }}>OD</th><th style={{ padding: '6px', color: 'var(--text-muted)' }}>OE</th></tr></thead>
                  <tbody>
                    {[['eixo','Eixo'],['cil','Potência Cilíndrica'],['esf','Potência Esférica'],['bicromatico','Teste Bicromático']].map(([f,label]) => (
                      <tr key={f}>
                        <td style={{ padding: '4px 8px', fontSize: 12 }}>{label}</td>
                        <td style={{ padding: '3px 4px' }}><input className="form-input" placeholder={f==='bicromatico'?'Vermelho / Verde':''} value={afin[`${f}_od`]??''} onChange={e=>setAfinField(`${f}_od`,e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                        <td style={{ padding: '3px 4px' }}><input className="form-input" placeholder={f==='bicromatico'?'Vermelho / Verde':''} value={afin[`${f}_oe`]??''} onChange={e=>setAfinField(`${f}_oe`,e.target.value)} style={{ padding: '5px 8px', fontSize: 12 }} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Field label="Obs."><FTextarea value={afin.obs??''} onChange={(v:string)=>setAfinField('obs',v)} rows={2} /></Field>
              </AccordionSection>

              <AccordionSection id="adicao" label="Adição" open={open.adicao} toggle={toggle} order={secOrder('adicao')} hidden={!secVisible('adicao')}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>Referência por idade: 40-45a +1,00/+1,50 · 46-50a +1,50/+2,00 · 51-55a +2,00/+2,50 · 56a+ +2,50/+3,00</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
                  <Field label="Adição OD"><FInput value={adic.valor_od} onChange={(v:string)=>setAdic(p=>({...p,valor_od:v}))} /></Field>
                  <Field label="Adição OE"><FInput value={adic.valor_oe} onChange={(v:string)=>setAdic(p=>({...p,valor_oe:v}))} /></Field>
                  <Field label="AV Perto OD"><FInput value={adic.av_od} onChange={(v:string)=>setAdic(p=>({...p,av_od:v}))} /></Field>
                  <Field label="AV Perto OE"><FInput value={adic.av_oe} onChange={(v:string)=>setAdic(p=>({...p,av_oe:v}))} /></Field>
                </div>
                <Field label="Distância do teste"><FInput value={adic.distancia} onChange={(v:string)=>setAdic(p=>({...p,distancia:v}))} placeholder="33cm / 40cm" /></Field>
                <Field label="Obs."><FTextarea value={adic.obs} onChange={(v:string)=>setAdic(p=>({...p,obs:v}))} rows={2} /></Field>
              </AccordionSection>

              <AccordionSection id="amplitude" label="Amplitude de Acomodação" open={open.amplitude} toggle={toggle} order={secOrder('amplitude')} hidden={!secVisible('amplitude')}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>Referência por idade (D): 10a 14 · 20a 10 · 30a 7 · 40a 4,5 · 50a 2,5 · 60a 1</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                  <Field label="OD (D)"><FInput value={ampl.od} onChange={(v:string)=>setAmpl(p=>({...p,od:v}))} /></Field>
                  <Field label="OE (D)"><FInput value={ampl.oe} onChange={(v:string)=>setAmpl(p=>({...p,oe:v}))} /></Field>
                  <Field label="Método"><FInput value={ampl.metodo} onChange={(v:string)=>setAmpl(p=>({...p,metodo:v}))} placeholder="Sheard / Donders / Jackson / Hofstetter" /></Field>
                </div>
                <Field label="Obs."><FTextarea value={ampl.obs} onChange={(v:string)=>setAmpl(p=>({...p,obs:v}))} rows={2} /></Field>
              </AccordionSection>

              <AccordionSection id="flexibilidade" label="Flexibilidade e Facilidade de Acomodação" open={open.flexibilidade} toggle={toggle} order={secOrder('flexibilidade')} hidden={!secVisible('flexibilidade')}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>Facilidade: padrão Bino 8 c/m, Mono 11 c/m</div>
                <Field label="Lente usada"><FInput value={flex.lente} onChange={(v:string)=>setFlex(p=>({...p,lente:v}))} placeholder="+3,00/-3,00 (33cm) ou +2,50/-2,50 (40cm)" /></Field>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Field label="Resultado OD"><FInput value={flex.resultado_od} onChange={(v:string)=>setFlex(p=>({...p,resultado_od:v}))} placeholder="Normal / Não relaxa / Não acomoda" /></Field>
                  <Field label="Resultado OE"><FInput value={flex.resultado_oe} onChange={(v:string)=>setFlex(p=>({...p,resultado_oe:v}))} placeholder="Normal / Não relaxa / Não acomoda" /></Field>
                  <Field label="Facilidade Binocular (c/m)"><FInput value={flex.facilidade_bino} onChange={(v:string)=>setFlex(p=>({...p,facilidade_bino:v}))} /></Field>
                  <Field label="Facilidade Monocular (c/m)"><FInput value={flex.facilidade_mono} onChange={(v:string)=>setFlex(p=>({...p,facilidade_mono:v}))} /></Field>
                </div>
                <Field label="Obs."><FTextarea value={flex.obs} onChange={(v:string)=>setFlex(p=>({...p,obs:v}))} rows={2} /></Field>
              </AccordionSection>

              <AccordionSection id="ambulatorial" label="Teste Ambulatorial" open={open.ambulatorial} toggle={toggle} order={secOrder('ambulatorial')} hidden={!secVisible('ambulatorial')}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>Luzes de Worth</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                  <Field label="Resultado"><FInput value={ambul.worth_resultado} onChange={(v:string)=>setAmbul(p=>({...p,worth_resultado:v}))} placeholder="Fusão / Supressão OD / Supressão OE / Diplopia Cruzada / Diplopia Descruzada" /></Field>
                  <Field label="Distância"><FInput value={ambul.worth_distancia} onChange={(v:string)=>setAmbul(p=>({...p,worth_distancia:v}))} placeholder="6m / 40cm" /></Field>
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>Visão de Cores (Ishihara)</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                  <Field label="Lâminas identificadas"><FInput value={ambul.cores_laminas} onChange={(v:string)=>setAmbul(p=>({...p,cores_laminas:v}))} placeholder="0-24 — ≥9 normal, ≤5 deficiente" /></Field>
                  <Field label="Resultado"><FInput value={ambul.cores_resultado} onChange={(v:string)=>setAmbul(p=>({...p,cores_resultado:v}))} placeholder="Normal / Deficiente (Protanomalia, Deuteranomalia...)" /></Field>
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>Estereopsia</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Field label="Valor (segundos de arco)"><FInput value={ambul.estereopsia_valor} onChange={(v:string)=>setAmbul(p=>({...p,estereopsia_valor:v}))} placeholder="Normal: 80'-40'" /></Field>
                  <Field label="Teste usado"><FInput value={ambul.estereopsia_teste} onChange={(v:string)=>setAmbul(p=>({...p,estereopsia_teste:v}))} placeholder="Titmus Fly / Círculos / Animais" /></Field>
                </div>
                <Field label="Obs."><FTextarea value={ambul.obs} onChange={(v:string)=>setAmbul(p=>({...p,obs:v}))} rows={2} /></Field>
              </AccordionSection>

              <AccordionSection id="retin_din" label="Retinoscopia Dinâmica" open={open.retin_din} toggle={toggle} order={secOrder('retin_din')} hidden={!secVisible('retin_din')}>
                <OdOeGrid>
                  <ColHeader labels={['Rx','AV']} />
                  <div style={{ fontWeight: 700, fontSize: 12 }}>OD</div>
                  <input className="form-input" value={retinDin.od} onChange={e=>setRetinDin(p=>({...p,od:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} />
                  <input className="form-input" value={retinDin.av_od} onChange={e=>setRetinDin(p=>({...p,av_od:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} />
                  <div style={{ fontWeight: 700, fontSize: 12 }}>OE</div>
                  <input className="form-input" value={retinDin.oe} onChange={e=>setRetinDin(p=>({...p,oe:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} />
                  <input className="form-input" value={retinDin.av_oe} onChange={e=>setRetinDin(p=>({...p,av_oe:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} />
                </OdOeGrid>
              </AccordionSection>

              <AccordionSection id="retin_est" label="Retinoscopia Estática" open={open.retin_est} toggle={toggle} order={secOrder('retin_est')} hidden={!secVisible('retin_est')}>
                <OdOeGrid>
                  <ColHeader labels={['Rx','AV']} />
                  <div style={{ fontWeight: 700, fontSize: 12 }}>OD</div>
                  <input className="form-input" value={retinEst.od} onChange={e=>setRetinEst(p=>({...p,od:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} />
                  <input className="form-input" value={retinEst.av_od} onChange={e=>setRetinEst(p=>({...p,av_od:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} />
                  <div style={{ fontWeight: 700, fontSize: 12 }}>OE</div>
                  <input className="form-input" value={retinEst.oe} onChange={e=>setRetinEst(p=>({...p,oe:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} />
                  <input className="form-input" value={retinEst.av_oe} onChange={e=>setRetinEst(p=>({...p,av_oe:e.target.value}))} style={{ padding: '5px 8px', fontSize: 12 }} />
                </OdOeGrid>
              </AccordionSection>

              <AccordionSection id="rx_final" label="RX Final" open={open.rx_final} toggle={toggle} order={secOrder('rx_final')} hidden={!secVisible('rx_final')}>
                {hasRxErrors && (
                  <div style={{ marginBottom: 12, padding: '8px 12px', background: 'rgba(239,68,68,.1)', border: '1px solid #ef4444', borderRadius: 6 }}>
                    {rxErrors.map((e, i) => <div key={i} style={{ fontSize: 12, color: '#ef4444' }}>⚠ {e}</div>)}
                  </div>
                )}
                <RxTable
                  cols={['ESF','CIL','EIXO','AV','PRISMA','DNP']}
                  od={rxOd} oe={rxOe}
                  onChange={(eye,col,v) => eye==='od' ? setRxOd(p=>({...p,[col]:v})) : setRxOe(p=>({...p,[col]:v}))}
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
                  <Field label="Adição — sem sinal (ex: 2,75)">
                    <RxInput value={rxAdicao} onChange={setRxAdicao} type="adicao" placeholder="2,75" />
                  </Field>
                  <Field label="AV Perto"><FInput value={rxAvPerto} onChange={setRxAvPerto} /></Field>
                  <Field label="Tipo de Lente"><FInput value={rxTipoLente} onChange={setRxTipoLente} /></Field>
                  <Field label="Tratamento"><FInput value={rxTratamento} onChange={setRxTratamento} /></Field>
                  <Field label="Retorno em"><FInput type="date" value={rxRetorno} onChange={setRxRetorno} /></Field>
                </div>
                <div style={{ marginTop: 12 }}>
                  <Field label="Observações Gerais (mesmo campo da Anamnese)">
                    <FTextarea value={anamneseObs} onChange={setAnamneseObs} rows={4} />
                  </Field>
                </div>
              </AccordionSection>

              <AccordionSection id="dx" label="DX" open={open.dx} toggle={toggle} order={secOrder('dx')} hidden={!secVisible('dx')}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 12 }}>
                  <Field label="Refrativo"><FInput value={dxRefrativo} onChange={setDxRefrativo} /></Field>
                  <Field label="Motor"><FInput value={dxMotor} onChange={setDxMotor} /></Field>
                  <Field label="Ocular"><FInput value={dxOcular} onChange={setDxOcular} /></Field>
                </div>
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>Conduta</div>
                  <CheckGroup items={['LC','RX','Encaminhamento','Pleóptica','Ortóptica']} selected={dxConduta} onToggle={v=>toggleCheck(dxConduta,setDxConduta,v)} />
                </div>
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>Controle</div>
                  <CheckGroup items={['1 Semana','1 Mês','6 Meses','1 Ano']} selected={dxControle?[dxControle]:[]} onToggle={v=>setDxControle(dxControle===v?'':v)} />
                </div>
                <Field label="Obs."><FTextarea value={dxObs} onChange={setDxObs} rows={3} /></Field>
              </AccordionSection>

              </div>

              <div style={{ padding: '20px 16px', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn btn-secondary" onClick={gerarReceituario} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Printer size={14} /> Imprimir Receita</button>
                <button className="btn btn-primary" onClick={() => handleSave()} disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Save size={14} /> {saving ? 'Salvando...' : 'Salvar'}</button>
              </div>
            </div>
          )}

          {/* ══ PRESCRIÇÃO LC ══ */}
          {section === 'prescricao_lc' && (
            <div style={{ padding: '20px' }}>
              <h3 style={{ margin: '0 0 20px', fontSize: 15 }}>Prescrição Lentes de Contato</h3>
              <RxTable cols={['ESF','CIL','EIXO','AV']} od={lcOd} oe={lcOe} onChange={(eye,col,v)=>eye==='od'?setLcOd(p=>({...p,[col]:v})):setLcOe(p=>({...p,[col]:v}))} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 16 }}>
                <Field label="Lente"><FInput value={lcLente} onChange={setLcLente} /></Field>
              </div>
              <Field label="Observações"><FTextarea value={lcObs} onChange={setLcObs} rows={4} /></Field>
              <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end' }}>
                <button className="btn btn-primary" onClick={() => handleSave()} disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Save size={14} /> {saving ? 'Salvando...' : 'Salvar'}</button>
              </div>
            </div>
          )}

          {/* ══ ANAMNESE ══ */}
          {section === 'anamnese' && (
            <div style={{ padding: '20px' }}>
              <h3 style={{ margin: '0 0 20px', fontSize: 15 }}>Anamnese e Ficha Clínica</h3>
              <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Use a seção "Prescrição para Óculos" e expanda o accordion "Anamnese" para preencher todos os dados clínicos.</p>
              <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => { setSection('prescricao_oculos'); setOpen(p => ({ ...p, anamnese: true })); }}>Ir para Anamnese</button>
            </div>
          )}

          {/* ══ ATESTADOS E DOCUMENTOS ══ */}
          {section === 'atestados' && (
            <div style={{ padding: '24px' }}>
              <h3 style={{ margin: '0 0 6px', fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
                <FileText size={16} /> Atestados e Documentos
              </h3>
              <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 20 }}>
                Preencha os dados complementares abaixo antes de imprimir, se necessário.
              </p>

              {/* ── campos complementares ── */}
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10, padding: '16px 18px', marginBottom: 24 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Dados para os documentos
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12 }}>
                  <Field label="CPF do paciente">
                    <FInput value={docCpf} onChange={setDocCpf} placeholder="000.000.000-00" />
                  </Field>
                  <Field label="RG do paciente">
                    <FInput value={docRg} onChange={setDocRg} placeholder="0000000-0" />
                  </Field>
                  <Field label="Idade">
                    <FInput value={docIdade} onChange={setDocIdade} placeholder="Ex: 35" />
                  </Field>
                  <Field label="Valor do exame (R$)">
                    <FInput value={docValorExame} onChange={setDocValorExame} placeholder="Ex: 80,00" />
                  </Field>
                  <Field label="Parceria/Ótica (opcional)">
                    {novaParceria === null ? (
                      <>
                        <select className="form-input" value={partnershipId} onChange={e => setPartnershipId(e.target.value)}>
                          <option value="">Particular</option>
                          {partnerships.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        <button type="button" onClick={() => setNovaParceria('')}
                          style={{ background:'none', border:'none', cursor:'pointer', color:'#6366f1', fontSize:11, fontWeight:600, display:'flex', alignItems:'center', gap:3, padding:'3px 0 0' }}>
                          <Plus size={11}/> Nova parceria
                        </button>
                      </>
                    ) : (
                      <div style={{ display:'flex', gap:6 }}>
                        <input className="form-input" autoFocus value={novaParceria} onChange={e => setNovaParceria(e.target.value)}
                          placeholder="Ex: Cortesia" onKeyDown={e => { if (e.key === 'Enter') salvarNovaParceria(); if (e.key === 'Escape') setNovaParceria(null); }} />
                        <button type="button" className="btn btn-primary" disabled={salvandoParceria} onClick={salvarNovaParceria} style={{ padding:'0 10px', fontSize:12 }}>
                          {salvandoParceria ? '...' : 'OK'}
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => setNovaParceria(null)} style={{ padding:'0 8px', fontSize:12 }}>
                          <XIcon size={12}/>
                        </button>
                      </div>
                    )}
                  </Field>
                  <Field label="Forma de pagamento">
                    <select className="form-input" value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}>
                      <option value="">Selecione...</option>
                      {comFormaAtual(paymentMethods, paymentMethod).map(p => <option key={p.id} value={p.nome}>{p.nome}</option>)}
                    </select>
                  </Field>
                  <Field label="Cidade">
                    <FInput value={docCidade} onChange={setDocCidade} placeholder="Ex: Manaus - AM" />
                  </Field>
                  <Field label="Nome do profissional">
                    <FInput value={docProfissional} onChange={setDocProfissional} placeholder="Nome do optometrista" />
                  </Field>
                </div>
              </div>

              {/* ── cards dos documentos ── */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 14 }}>
                {docList.map(doc => (
                  <button
                    key={doc.tipo}
                    onClick={() => imprimirDocumento(doc.tipo)}
                    style={{
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border)',
                      borderTop: `3px solid ${doc.color}`,
                      borderRadius: 10,
                      padding: '18px 16px',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all .15s',
                    }}
                    onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,.05)'; e.currentTarget.style.transform = 'translateY(-2px)'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'var(--bg-card)'; e.currentTarget.style.transform = 'none'; }}
                  >
                    <div style={{ fontSize: 22, marginBottom: 8 }}>{doc.icon}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: doc.color, marginBottom: 4 }}>{doc.label}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>{doc.desc}</div>
                    <div style={{ marginTop: 14, fontSize: 11, color: doc.color, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Printer size={11} /> Imprimir
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ══ ANEXOS ══ */}
          {section === 'anexos' && (
            <div style={{ padding: '20px' }}>
              <h3 style={{ margin: '0 0 16px', fontSize: 15 }}>Anexos deste atendimento</h3>
              <div className="card" style={{ padding: 18 }}>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {anexos.length === 0 && (
                    <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Nenhum anexo ainda.</div>
                  )}
                  {anexos.map(a => (
                    <div key={a.id} onClick={() => abrirAnexoAtendimento(a)} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(255,255,255,.04)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', fontSize: 12, cursor: 'pointer' }}>
                      <Paperclip size={13} /> {a.file_name}
                    </div>
                  ))}
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'none', border: '1px dashed var(--border)', color: '#818cf8', borderRadius: 8, padding: '8px 12px', fontSize: 12, cursor: 'pointer', marginTop: 12 }}>
                  <Upload size={13} /> {uploadingAnexo ? 'Enviando...' : 'Anexar arquivo'}
                  <input type="file" accept="image/*,.pdf" style={{ display: 'none' }} disabled={uploadingAnexo}
                    onChange={e => { if (e.target.files?.[0]) handleUploadAnexo(e.target.files[0]); }} />
                </label>
              </div>
            </div>
          )}

          {/* ══ AJUSTES ══ */}
          {section === 'ajustes' && (
            <div style={{ padding: '20px' }}>
              <h3 style={{ margin: '0 0 16px', fontSize: 15 }}>Configurações da Consulta</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, maxWidth: 500 }}>
                <Field label="Data da consulta"><FInput type="date" value={date} onChange={setDate} /></Field>
                <Field label="Status">
                  <select className="form-input" value={status} onChange={e=>setStatus(e.target.value)} style={{ padding: '6px 10px', fontSize: 13 }}>
                    <option value="realizada">Realizada</option>
                    <option value="agendada">Agendada</option>
                    <option value="cancelada">Cancelada</option>
                  </select>
                </Field>
              </div>
              <div style={{ marginTop: 16 }}>
                <button className="btn btn-primary" onClick={() => handleSave()} disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Save size={14} /> {saving ? 'Salvando...' : 'Salvar'}</button>
              </div>
            </div>
          )}

        </main>
      </div>
    </div>
  );
}
