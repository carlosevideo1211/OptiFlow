import { useState, useEffect } from 'react';
import { useTheme, THEMES } from '../hooks/useTheme';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import {
  Settings, Save, Store, Phone, Mail, MapPin, Key,
  MessageCircle, Camera, Upload, X, Building2
} from 'lucide-react';
import toast from 'react-hot-toast';
import WhatsAppAutomatico from '../components/WhatsAppAutomatico';
import CentofinIntegracao from '../components/CentofinIntegracao';
import { useVisualNovo } from '../lib/visualNovo';

interface StoreSettings {
  id?: string; tenant_id: string; name: string; cnpj: string;
  phone: string; email: string; address: string; city: string; state: string;
  logo_url: string; pix_key: string; wa_phone_id: string; wa_number: string;
  asaas_key: string; asaas_env: string; asaas_enabled: boolean;
}
// wa_token (Token de Acesso da Meta Cloud API) foi removido daqui de
// proposito, 10/09/2026: esse token dava acesso a mandar mensagem por
// QUALQUER numero de WhatsApp atribuido ao mesmo usuario de sistema da Meta
// (nao so o desta otica), entao deixa-lo visivel/editavel numa tela que
// qualquer Master de QUALQUER tenant pode abrir era um vazamento entre
// inquilinos. Ele agora mora como segredo do backend (variavel de ambiente
// META_WHATSAPP_TOKEN nas Edge Functions), nao em store_settings. O Phone
// ID continua aqui pois sozinho ele nao da acesso a nada.

const ESTADOS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

export default function ConfiguracaoPage() {
  const { tenantId } = useAuth();
  const visualNovo = useVisualNovo(tenantId);
  // Visual novo: Phone ID da Meta (dado tecnico) fica escondido em "Avancado".
  const [avancado, setAvancado] = useState(false);
  const { theme, setTheme } = useTheme();
  const [loading, setLoading]     = useState(true);
  const [saving, setSaving]       = useState(false);
  const [tab, setTab]             = useState<'loja'|'integracoes'|'tema'>('loja');
  const [form, setForm] = useState<StoreSettings>({
    tenant_id: tenantId||'', name:'', cnpj:'', phone:'', email:'',
    address:'', city:'', state:'', logo_url:'',
    pix_key:'', wa_phone_id:'', wa_number:'',
    asaas_key:'', asaas_env:'sandbox', asaas_enabled:false
  });

  useEffect(() => {
    if (!tenantId) return;
    setForm(f => ({...f, tenant_id: tenantId}));
    // Corrigido 06/09/2026 (Achado 7 da auditoria): .single() lanca erro
    // (inofensivo, mas desnecessario) pra tenant novo sem store_settings
    // salvo ainda; .maybeSingle() so retorna null nesse caso.
    //
    // Corrigido 10/09/2026: trocado "select('*')" por uma lista explicita de
    // colunas, SEM wa_token. Antes o "*" trazia o token da Meta Cloud API
    // pro navegador de qualquer Master que abrisse essa tela — mesmo sem
    // mostrar ele na interface, ele ja tinha vazado pro cliente (visivel via
    // devtools/network). Selecionar so o que a tela realmente usa garante
    // que o token nunca sai do backend.
    supabase.from('store_settings')
      .select('id,tenant_id,name,cnpj,phone,email,address,city,state,logo_url,pix_key,wa_phone_id,wa_number,asaas_key,asaas_env,asaas_enabled')
      .eq('tenant_id', tenantId).maybeSingle()
      .then(({ data }) => {
        if (data) setForm({...data, asaas_key: (data as any).asaas_key||'', asaas_env: (data as any).asaas_env||'sandbox', asaas_enabled: (data as any).asaas_enabled||false} as StoreSettings);
        setLoading(false);
      });
  }, [tenantId]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const { error } = form.id
        ? await supabase.from('store_settings').update(form).eq('id', form.id)
        : await supabase.from('store_settings').insert([form]);
      if (error) throw error;
      toast.success('Configurações salvas!');
      window.dispatchEvent(new Event('optiflow:marca-alterada')); // atualiza a logo do menu na hora
    } catch (err: any) { toast.error(err.message||'Erro ao salvar'); }
    finally { setSaving(false); }
  };

  const set = (k: string, v: string) => setForm(p => ({...p,[k]:v}));

  const handleLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => set('logo_url', ev.target?.result as string);
    reader.readAsDataURL(file);
  };

  if (loading) return <div className="empty-state"><p>Carregando...</p></div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title" style={{ display:'flex', alignItems:'center', gap:8 }}>
            <Settings size={22}/> Configuração
          </h1>
          <p className="page-sub">Dados da loja e integrações</p>
        </div>
        <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
          <Save size={15}/> {saving ? 'Salvando...' : 'Salvar Configurações'}
        </button>
      </div>

      {/* Tabs */}
      <div style={{ display:'flex', gap:4, marginBottom:24, borderBottom:'1px solid var(--border)' }}>
        {[{k:'loja',l:'🏪 Dados da Loja'},{k:'integracoes',l:'🔗 Integrações'},{k:'tema',l:'🎨 Aparência'}].map(t => (
          <button key={t.k} onClick={() => setTab(t.k as any)}
            style={{ padding:'10px 20px', background:'none', border:'none', cursor:'pointer',
              fontSize:14, fontWeight:600,
              color: tab===t.k ? '#6366f1' : 'var(--text-muted)',
              borderBottom: tab===t.k ? '2px solid #6366f1' : '2px solid transparent' }}>
            {t.l}
          </button>
        ))}
      </div>

      {/* ── TEMA ── */}
      {tab === 'tema' && (
        <div>
          <div className="card" style={{padding:24,marginBottom:20}}>
            <h3 style={{fontSize:15,fontWeight:700,marginBottom:6,display:'flex',alignItems:'center',gap:8}}>
              🎨 Personalização Visual
            </h3>
            <p style={{fontSize:13,color:'var(--text-muted)',marginBottom:24}}>Escolha o tema que melhor se adapta ao seu estilo de trabalho.</p>
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))',gap:16}}>
              {THEMES.map(t => (
                <div key={t.id} onClick={()=>setTheme(t.id as any)}
                  style={{cursor:'pointer',border:'2px solid',borderColor:theme===t.id?'var(--primary)':'var(--border)',borderRadius:12,overflow:'hidden',transition:'all 0.2s',transform:theme===t.id?'scale(1.02)':'scale(1)'}}>
                  <div style={{height:80,background:t.id==='dark'?'#0B1120':t.id==='light'?'#F1F5F9':t.id==='purple'?'#0D0A1E':t.id==='ocean'?'#0A1628':t.id==='emerald'?'#071A12':'#1A0A0A',display:'flex',alignItems:'center',justifyContent:'center',fontSize:32}}>
                    {t.icon}
                  </div>
                  <div style={{padding:'12px 14px',background:'var(--bg2)'}}>
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                      <div>
                        <div style={{fontSize:13,fontWeight:700}}>{t.name}</div>
                        <div style={{fontSize:11,color:'var(--text-muted)',marginTop:2}}>{t.desc}</div>
                      </div>
                      {theme===t.id && <div style={{width:20,height:20,borderRadius:'50%',background:'var(--primary)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:11,color:'white'}}>✓</div>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="card" style={{padding:24}}>
            <h3 style={{fontSize:15,fontWeight:700,marginBottom:6}}>👁️ Preview do Tema Atual</h3>
            <p style={{fontSize:13,color:'var(--text-muted)',marginBottom:16}}>Tema selecionado: <strong style={{color:'var(--primary)'}}>{THEMES.find(t=>t.id===theme)?.name}</strong></p>
            <div style={{display:'flex',gap:12,flexWrap:'wrap'}}>
              <div style={{padding:'8px 16px',background:'var(--primary)',borderRadius:8,color:'white',fontSize:13,fontWeight:600}}>Botão Primário</div>
              <div style={{padding:'8px 16px',background:'var(--accent)',borderRadius:8,color:'white',fontSize:13,fontWeight:600}}>Destaque</div>
              <div style={{padding:'8px 16px',background:'var(--bg3)',border:'1px solid var(--border)',borderRadius:8,fontSize:13}}>Card</div>
              <div style={{padding:'8px 16px',background:'var(--success)',borderRadius:8,color:'white',fontSize:13,fontWeight:600}}>Sucesso</div>
              <div style={{padding:'8px 16px',background:'var(--danger)',borderRadius:8,color:'white',fontSize:13,fontWeight:600}}>Erro</div>
            </div>
          </div>
        </div>
      )}
      {/* ── DADOS DA LOJA ── */}
      {tab === 'loja' && (
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:20 }}>

          {/* Logo */}
          <div className="card" style={{ padding:24, gridColumn:'1/-1' }}>
            <h3 style={{ fontSize:15, fontWeight:700, marginBottom:20, display:'flex', alignItems:'center', gap:8 }}>
              <Building2 size={16} style={{color:'#6366f1'}}/> Logo da Empresa
            </h3>
            <div style={{ display:'flex', alignItems:'center', gap:20 }}>
              <div style={{ width:96, height:96, borderRadius:12, background:'rgba(99,102,241,.1)',
                border:'2px dashed rgba(99,102,241,.3)', display:'flex', alignItems:'center',
                justifyContent:'center', overflow:'hidden', flexShrink:0 }}>
                {form.logo_url ? (
                  <img src={form.logo_url} alt="logo" style={{ width:'100%', height:'100%', objectFit:'contain' }}/>
                ) : (
                  <Building2 size={32} style={{ color:'rgba(99,102,241,.4)' }}/>
                )}
              </div>
              <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
                <label style={{ display:'flex', alignItems:'center', gap:6, padding:'8px 16px', borderRadius:8,
                  background:'rgba(99,102,241,.15)', color:'#6366f1', fontSize:13, fontWeight:600,
                  cursor:'pointer', border:'1px solid rgba(99,102,241,.3)' }}>
                  <Upload size={15}/> Importar Logo
                  <input type="file" accept="image/*" style={{ display:'none' }} onChange={handleLogo}/>
                </label>
                <label style={{ display:'flex', alignItems:'center', gap:6, padding:'8px 16px', borderRadius:8,
                  background:'rgba(255,255,255,.06)', color:'var(--text-muted)', fontSize:13, fontWeight:600,
                  cursor:'pointer', border:'1px solid rgba(255,255,255,.1)' }}>
                  <Camera size={15}/> Câmera
                  <input type="file" accept="image/*" capture="environment" style={{ display:'none' }} onChange={handleLogo}/>
                </label>
                {form.logo_url && (
                  <button onClick={() => set('logo_url','')}
                    style={{ padding:'8px 12px', borderRadius:8, border:'1px solid rgba(248,113,113,.3)',
                      background:'rgba(248,113,113,.1)', color:'#f87171', cursor:'pointer',
                      display:'flex', alignItems:'center', gap:6, fontSize:13 }}>
                    <X size={14}/> Remover
                  </button>
                )}
              </div>
            </div>
            <p style={{ fontSize:12, color:'var(--text-muted)', marginTop:12 }}>
              A logo aparece nos comprovantes, carnês e documentos impressos. Formatos: JPG, PNG. Tamanho recomendado: 200x200px.
            </p>
          </div>

          {/* Dados básicos */}
          <div className="card" style={{ padding:24 }}>
            <h3 style={{ fontSize:15, fontWeight:700, marginBottom:20, display:'flex', alignItems:'center', gap:8 }}>
              <Store size={16} style={{color:'#6366f1'}}/> Dados da Empresa
            </h3>
            <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
              <div>
                <label className="form-label">Nome da Empresa *</label>
                <input className="form-input" value={form.name} onChange={e=>set('name',e.target.value)} placeholder="Nome da sua ótica"/>
              </div>
              <div>
                <label className="form-label">CNPJ</label>
                <input className="form-input" value={form.cnpj} onChange={e=>set('cnpj',e.target.value)} placeholder="00.000.000/0000-00"/>
              </div>
              <div>
                <label className="form-label">E-mail</label>
                <input className="form-input" type="email" value={form.email} onChange={e=>set('email',e.target.value)} placeholder="contato@empresa.com"/>
              </div>
              <div>
                <label className="form-label">Telefone</label>
                <input className="form-input" value={form.phone} onChange={e=>set('phone',e.target.value)} placeholder="(92) 99999-0000"/>
              </div>
            </div>
          </div>

          {/* Endereço */}
          <div className="card" style={{ padding:24 }}>
            <h3 style={{ fontSize:15, fontWeight:700, marginBottom:20, display:'flex', alignItems:'center', gap:8 }}>
              <MapPin size={16} style={{color:'#22c55e'}}/> Endereço
            </h3>
            <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
              <div>
                <label className="form-label">Endereço</label>
                <input className="form-input" value={form.address} onChange={e=>set('address',e.target.value)} placeholder="Rua, número, bairro"/>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
                <div>
                  <label className="form-label">Cidade</label>
                  <input className="form-input" value={form.city} onChange={e=>set('city',e.target.value)}/>
                </div>
                <div>
                  <label className="form-label">Estado</label>
                  <select className="form-input" value={form.state} onChange={e=>set('state',e.target.value)}>
                    <option value="">Selecione...</option>
                    {ESTADOS.map(e => <option key={e} value={e}>{e}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="form-label">Chave PIX</label>
                <input className="form-input" value={form.pix_key} onChange={e=>set('pix_key',e.target.value)} placeholder="CPF, CNPJ, e-mail ou telefone"/>
              </div>
            </div>
          </div>

          {/* Preview */}
          <div className="card" style={{ padding:24, gridColumn:'1/-1' }}>
            <h3 style={{ fontSize:15, fontWeight:700, marginBottom:16, display:'flex', alignItems:'center', gap:8 }}>
              👁 Preview — Como aparece nos documentos
            </h3>
            <div style={{ background:'#fff', borderRadius:8, padding:20, color:'#333', maxWidth:500 }}>
              <div style={{ display:'flex', alignItems:'center', gap:16, borderBottom:'2px solid #1a56db', paddingBottom:12, marginBottom:12 }}>
                {form.logo_url ? (
                  <img src={form.logo_url} alt="logo" style={{ width:56, height:56, objectFit:'contain', borderRadius:6 }}/>
                ) : (
                  <div style={{ width:56, height:56, background:'#e5e7eb', borderRadius:6, display:'flex', alignItems:'center', justifyContent:'center', fontSize:10, color:'#9ca3af' }}>LOGO</div>
                )}
                <div>
                  <div style={{ fontSize:18, fontWeight:700, color:'#1a56db' }}>{form.name||'Nome da Empresa'}</div>
                  {form.cnpj && <div style={{ fontSize:12, color:'#666' }}>CNPJ: {form.cnpj}</div>}
                  {form.address && <div style={{ fontSize:12, color:'#666' }}>{form.address}{form.city?', '+form.city:''}{form.state?' - '+form.state:''}</div>}
                  {form.phone && <div style={{ fontSize:12, color:'#666' }}>Tel: {form.phone}</div>}
                  {form.pix_key && <div style={{ fontSize:12, color:'#666' }}>PIX: {form.pix_key}</div>}
                </div>
              </div>
              <div style={{ fontSize:11, color:'#9ca3af', textAlign:'center' }}>Este é o cabeçalho que aparece nos comprovantes e carnês</div>
            </div>
          </div>
          <ContaLabLiga tenantId={tenantId} />
        </div>
      )}

      {/* ── INTEGRAÇÕES ── */}
      {tab === 'integracoes' && visualNovo && (
        // Fase 6 (visual novo, 26/10/2026): um bloco de WhatsApp so. A chave Pix fica apenas em Dados da Loja.
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(340px,1fr))', gap:20 }}>
          <div className="card" style={{ padding:24 }}>
            <h3 style={{ fontSize:15, fontWeight:700, marginBottom:8, display:'flex', alignItems:'center', gap:8 }}>
              <MessageCircle size={16} style={{color:'#22c55e'}}/> WhatsApp da loja
            </h3>
            <p style={{ fontSize:13, color:'var(--text-muted)', marginBottom:14 }}>
              Número usado nos botões de WhatsApp do sistema (abre o WhatsApp com a mensagem pronta).
            </p>
            <label className="form-label">Número WhatsApp da loja</label>
            <input className="form-input" type="tel" inputMode="numeric" name="wa_number_loja" autoComplete="off" value={form.wa_number} onChange={e=>set('wa_number',e.target.value.replace(/\D/g,''))} placeholder="5592999990000"/>
            <div style={{ fontSize:11, color:'var(--text-muted)', marginTop:4 }}>55 + DDD + número, sem espaços. Depois clique em "Salvar Configurações".</div>
            {form.wa_number && (
              <button type="button" className="btn btn-secondary" style={{ marginTop:12, color:'#22c55e' }}
                onClick={() => window.open('https://wa.me/'+form.wa_number+'?text=Teste+do+OptiFlow', '_blank')}>
                <MessageCircle size={14}/> Testar
              </button>
            )}
            <div style={{ marginTop:16, padding:'10px 14px', borderRadius:8, fontSize:13,
              background: form.wa_phone_id ? 'rgba(34,197,94,.08)' : 'rgba(255,255,255,.04)', color:'var(--text-muted)' }}>
              {form.wa_phone_id ? '✅ WhatsApp oficial (Meta) ligado nesta loja.' : 'WhatsApp oficial (Meta) não configurado.'}
              <button type="button" onClick={() => setAvancado(v => !v)}
                style={{ marginLeft:8, background:'none', border:'none', color:'#6366f1', cursor:'pointer', fontSize:12, textDecoration:'underline' }}>
                {avancado ? 'ocultar avançado' : 'avançado'}
              </button>
              {avancado && (
                <div style={{ marginTop:10 }}>
                  <label className="form-label">Phone ID (Meta) — só mexa com o suporte</label>
                  <input className="form-input" value={form.wa_phone_id} onChange={e=>set('wa_phone_id',e.target.value)} placeholder="ID do número no Meta"/>
                </div>
              )}
            </div>
          </div>
          <WhatsAppAutomatico />
          <CentofinIntegracao />
          {/* Asaas */}
          <div className="card" style={{ padding:24, gridColumn:'1/-1' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
              <h3 style={{ fontSize:15, fontWeight:700, display:'flex', alignItems:'center', gap:8 }}>
                <Key size={16} style={{color:'#f59e0b'}}/> Asaas — Cobrança Automática
              </h3>
              <label style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer' }}>
                <span style={{ fontSize:13, color:'var(--text-muted)' }}>{form.asaas_enabled ? 'Ativado' : 'Desativado'}</span>
                <div onClick={() => setForm(p=>({...p, asaas_enabled:!p.asaas_enabled}))}
                  style={{ width:44, height:24, borderRadius:12, background:form.asaas_enabled?'#22c55e':'var(--border)',
                    cursor:'pointer', position:'relative', transition:'all 0.2s' }}>
                  <div style={{ position:'absolute', top:2, left:form.asaas_enabled?20:2, width:20, height:20,
                    borderRadius:'50%', background:'#fff', transition:'all 0.2s' }}/>
                </div>
              </label>
            </div>
            <p style={{ fontSize:13, color:'var(--text-muted)', marginBottom:16 }}>
              Configure sua chave do Asaas para gerar boletos e PIX. Os pagamentos cairão direto na sua conta.
            </p>
            {form.asaas_enabled && (
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
                <div>
                  <label className="form-label">Chave de API do Asaas</label>
                  <input className="form-input" value={form.asaas_key} onChange={e=>set('asaas_key',e.target.value)} placeholder="..."/>
                  <div style={{ fontSize:11, color:'var(--text-muted)', marginTop:4 }}>Encontre em Minha Conta → Integrações no Asaas</div>
                </div>
                <div>
                  <label className="form-label">Ambiente</label>
                  <select className="form-input" value={form.asaas_env} onChange={e=>set('asaas_env',e.target.value)}>
                    <option value="sandbox">Sandbox (Testes)</option>
                    <option value="production">Produção</option>
                  </select>
                </div>
              </div>
            )}
            {!form.asaas_enabled && (
              <div style={{ padding:'12px 16px', borderRadius:8, background:'rgba(245,158,11,.08)', fontSize:13, color:'var(--text-muted)' }}>
                ⚠️ Cobrança automática desativada. Ative para gerar boletos e PIX pelo Asaas.
              </div>
            )}
          </div>
        </div>
      )}
      {tab === 'integracoes' && !visualNovo && (
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:20 }}>

          {/* WhatsApp Normal */}
          <div className="card" style={{ padding:24 }}>
            <h3 style={{ fontSize:15, fontWeight:700, marginBottom:8, display:'flex', alignItems:'center', gap:8 }}>
              <MessageCircle size={16} style={{color:'#22c55e'}}/> WhatsApp Normal
            </h3>
            <p style={{ fontSize:13, color:'var(--text-muted)', marginBottom:16 }}>
              Envio via link direto. Sem necessidade de API ou configuração extra. Funciona em qualquer número.
            </p>
            <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
              <div>
                <label className="form-label">Número WhatsApp da Loja</label>
                <input className="form-input" type="tel" inputMode="numeric" name="wa_number_loja" autoComplete="off" value={form.wa_number} onChange={e=>set('wa_number',e.target.value.replace(/\D/g,''))} placeholder="5592999990000"/>
                <div style={{ fontSize:11, color:'var(--text-muted)', marginTop:4 }}>DDD + número sem espaços ou caracteres especiais</div>
              </div>
            </div>
            <div style={{ marginTop:16, padding:'12px 16px', borderRadius:8, background:'rgba(34,197,94,.08)', fontSize:13, color:'var(--text-muted)' }}>
              ✅ Abre o WhatsApp do operador com a mensagem pré-preenchida. Não requer API.
            </div>
            {form.wa_number && (
              <div style={{ marginTop:12 }}>
                <button type="button"
                  onClick={() => window.open('https://wa.me/'+form.wa_number+'?text=Teste+do+OptiFlow', '_blank')}
                  style={{ padding:'8px 16px', borderRadius:8, border:'none', background:'#22c55e',
                    color:'#fff', fontSize:13, fontWeight:600, cursor:'pointer',
                    display:'flex', alignItems:'center', gap:6 }}>
                  <MessageCircle size={14}/> Testar WhatsApp
                </button>
              </div>
            )}
          </div>

          {/* WhatsApp Business API */}
          <div className="card" style={{ padding:24 }}>
            <h3 style={{ fontSize:15, fontWeight:700, marginBottom:8, display:'flex', alignItems:'center', gap:8 }}>
              <MessageCircle size={16} style={{color:'#6366f1'}}/> WhatsApp Business API
            </h3>
            <p style={{ fontSize:13, color:'var(--text-muted)', marginBottom:16 }}>
              Envio automático e em massa. Requer conta Meta Business verificada.
            </p>
            <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
              <div>
                <label className="form-label">Phone ID</label>
                <input className="form-input" value={form.wa_phone_id} onChange={e=>set('wa_phone_id',e.target.value)} placeholder="ID do número no Meta"/>
              </div>
              <div>
                <label className="form-label">Chave PIX (QR Code nos carnês)</label>
                <input className="form-input" value={form.pix_key} onChange={e=>set('pix_key',e.target.value)} placeholder="CPF, CNPJ, e-mail ou telefone"/>
              </div>
            </div>
            <div style={{ marginTop:16, padding:'12px 16px', borderRadius:8, background:'rgba(99,102,241,.08)', fontSize:13, color:'var(--text-muted)' }}>
              💡 O Token de Acesso não fica mais nesta tela — ele é configurado uma única vez no backend (fala com o suporte técnico) e vale pra todos os números cadastrados.
            </div>
          </div>

          {/* WhatsApp Automático (Evolution API) */}
          <WhatsAppAutomatico />

          {/* Centofin (MEI / Empresas) */}
          <CentofinIntegracao />

          {/* Asaas */}
          <div className="card" style={{ padding:24, gridColumn:'1/-1' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
              <h3 style={{ fontSize:15, fontWeight:700, display:'flex', alignItems:'center', gap:8 }}>
                <Key size={16} style={{color:'#f59e0b'}}/> Asaas — Cobrança Automática
              </h3>
              <label style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer' }}>
                <span style={{ fontSize:13, color:'var(--text-muted)' }}>{form.asaas_enabled ? 'Ativado' : 'Desativado'}</span>
                <div onClick={() => setForm(p=>({...p, asaas_enabled:!p.asaas_enabled}))}
                  style={{ width:44, height:24, borderRadius:12, background:form.asaas_enabled?'#22c55e':'var(--border)',
                    cursor:'pointer', position:'relative', transition:'all 0.2s' }}>
                  <div style={{ position:'absolute', top:2, left:form.asaas_enabled?20:2, width:20, height:20,
                    borderRadius:'50%', background:'#fff', transition:'all 0.2s' }}/>
                </div>
              </label>
            </div>
            <p style={{ fontSize:13, color:'var(--text-muted)', marginBottom:16 }}>
              Configure sua chave do Asaas para gerar boletos e PIX. Os pagamentos cairão direto na sua conta.
            </p>
            {form.asaas_enabled && (
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
                <div>
                  <label className="form-label">Chave de API do Asaas</label>
                  <input className="form-input" value={form.asaas_key} onChange={e=>set('asaas_key',e.target.value)} placeholder="..."/>
                  <div style={{ fontSize:11, color:'var(--text-muted)', marginTop:4 }}>Encontre em Minha Conta → Integrações no Asaas</div>
                </div>
                <div>
                  <label className="form-label">Ambiente</label>
                  <select className="form-input" value={form.asaas_env} onChange={e=>set('asaas_env',e.target.value)}>
                    <option value="sandbox">Sandbox (Testes)</option>
                    <option value="production">Produção</option>
                  </select>
                </div>
              </div>
            )}
            {!form.asaas_enabled && (
              <div style={{ padding:'12px 16px', borderRadius:8, background:'rgba(245,158,11,.08)', fontSize:13, color:'var(--text-muted)' }}>
                ⚠️ Cobrança automática desativada. Ative para gerar boletos e PIX pelo Asaas.
              </div>
            )}
          </div>

        </div>
      )}
    </div>
  );
}


// 16/12/2026 (pedido do Carlos): liga/desliga a "Conta separada do laboratório" (store_settings.conta_lab_ativa).
// Ligado: o "Ler extrato" mostra "Conta do laboratório" e "Passei para o laboratório". Salva na hora.
function ContaLabLiga({ tenantId }: { tenantId: string | null | undefined }) {
  const [ligado, setLigado] = useState<boolean | null>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    if (!tenantId) return;
    supabase.from('store_settings').select('conta_lab_ativa').eq('tenant_id', tenantId).maybeSingle()
      .then(({ data }) => setLigado(!!(data as any)?.conta_lab_ativa));
  }, [tenantId]);
  const trocar = async () => {
    if (!tenantId || ligado === null || salvando) return;
    setSalvando(true);
    const novo = !ligado;
    const { error } = await supabase.from('store_settings').update({ conta_lab_ativa: novo }).eq('tenant_id', tenantId);
    setSalvando(false);
    if (error) { toast.error('Não foi possível salvar: ' + error.message); return; }
    setLigado(novo);
    toast.success(novo ? 'Conta do laboratório ligada' : 'Conta do laboratório desligada');
  };
  if (ligado === null) return null;
  return (
    <div className="card" style={{ padding:24, display:'flex', alignItems:'center', justifyContent:'space-between', gap:16 }}>
      <div>
        <h3 style={{ fontSize:15, fontWeight:700, marginBottom:4 }}>🔬 Conta separada do laboratório</h3>
        <div style={{ fontSize:13, color:'var(--text-muted)' }}>Ligado: o "Ler extrato" mostra a conta do laboratório.</div>
      </div>
      <button type="button" onClick={trocar} disabled={salvando} aria-pressed={ligado} title={ligado ? 'Desligar' : 'Ligar'}
        style={{ flexShrink:0, width:52, height:28, borderRadius:14, border:'none', cursor:'pointer', position:'relative',
          background: ligado ? '#22c55e' : 'rgba(148,163,184,.35)', transition:'background .2s' }}>
        <span style={{ position:'absolute', top:3, left: ligado ? 27 : 3, width:22, height:22, borderRadius:11, background:'#fff', transition:'left .2s' }}/>
      </button>
    </div>
  );
}
