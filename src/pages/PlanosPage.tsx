import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';
import { Check, QrCode, X, Loader2, CheckCircle, Copy, MessageCircle } from 'lucide-react';
import { PLANO_OTICA, PLANO_CONSULTORIO } from '../constants/planos';
import GerarPixMensalidade from '../components/GerarPixMensalidade';

const WHATSAPP = '5592992779106';

// Qual dos dois planos mostrar depende dos modulos que o inquilino tem
// liberados (tenants.modulo_otica_ativo) -- mesmo criterio usado pela Edge
// Function create-asaas-subscription pra decidir o valor cobrado. Nao
// pedimos pro usuario escolher aqui: a tela so mostra o plano que ja
// corresponde ao que o tenant dele tem habilitado.

// Carrega a mesma biblioteca de QR Code (qrcodejs via CDN) ja usada para
// desenhar o Pix do carne (ver src/pages/VendasPage.tsx / printDoc.ts),
// so que aqui direto na tela, sem precisar abrir uma janela de impressao.
function carregarQrCodeLib(): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as any).QRCode) { resolve(); return; }
    const existente = document.getElementById('qrcodejs-lib') as HTMLScriptElement | null;
    if (existente) { existente.addEventListener('load', () => resolve()); return; }
    const script = document.createElement('script');
    script.id = 'qrcodejs-lib';
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Falha ao carregar biblioteca de QR Code'));
    document.head.appendChild(script);
  });
}

type AssinaturaResposta = {
  authorization_id: string;
  status: string;
  qr_payload: string | null;
  qr_image: string | null;
};

export default function PlanosPage() {
  const { tenantId, signOut } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [assinatura, setAssinatura] = useState<AssinaturaResposta | null>(null);
  const [confirmado, setConfirmado] = useState(false);
  // Depois de esperar bastante e o webhook ainda nao ter confirmado (ver
  // useEffect abaixo) - nao significa que deu errado, so que ta demorando
  // mais que o normal pra chegar.
  const [demorando, setDemorando] = useState(false);
  // NOT NULL DEFAULT true no banco; comeca em true (plano Otica) ate a busca
  // abaixo responder, seguindo o mesmo padrao defensivo do Shell.tsx.
  const [moduloOticaAtivo, setModuloOticaAtivo] = useState<boolean>(true);
  // 28/11/2026: a tela nao tinha saida (o cliente ficava preso nela mesmo com o acesso liberado).
  // null = ainda carregando; true = acesso vencido/cancelado (so pode assinar, falar no WhatsApp ou sair).
  const [bloqueado, setBloqueado] = useState<boolean | null>(null);
  const qrRef = useRef<HTMLDivElement>(null);
  const [pixAnual, setPixAnual] = useState(false);
  const [pixMensal, setPixMensal] = useState(false);
  const plano = moduloOticaAtivo ? PLANO_OTICA : PLANO_CONSULTORIO;

  useEffect(() => {
    if (!tenantId) return;
    let cancelado = false;
    const buscarModulo = async () => {
      const { data } = await supabase
        .from('tenants')
        .select('modulo_otica_ativo, status, plan, trial_end_date')
        .eq('id', tenantId)
        .maybeSingle();
      if (cancelado) return;
      setModuloOticaAtivo(data?.modulo_otica_ativo !== false);
      // Mesma regra do AuthContext que manda para esta tela.
      const venceuTeste = data?.status === 'trial' && data?.plan === 'trial' && !!data?.trial_end_date && new Date(data.trial_end_date) < new Date();
      setBloqueado(venceuTeste || data?.status === 'cancelado' || data?.plan === 'cancelado');
    };
    buscarModulo();
    return () => { cancelado = true; };
  }, [tenantId]);

  const assinarComPix = async () => {
    if (!tenantId) { toast.error('Faca login primeiro'); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('create-asaas-subscription', {
        body: { tenant_id: tenantId },
      });
      if (error) {
        // O erro do supabase.functions.invoke() por padrao so traz uma
        // mensagem generica ("Edge Function returned a non-2xx status
        // code"). O motivo real vem no corpo da resposta (error.context),
        // que precisamos ler manualmente.
        let mensagemReal = error.message;
        try {
          const corpo = await error.context?.json?.();
          if (corpo?.error) mensagemReal = corpo.error;
        } catch { /* corpo nao era JSON, mantem a mensagem generica */ }
        throw new Error(mensagemReal);
      }
      if (data?.error) throw new Error(data.error);
      if (!data?.qr_payload) {
        console.warn('Autorizacao criada mas sem QR Code no formato esperado. Resposta crua:', data?.debug_raw);
        toast.error('Assinatura criada, mas nao conseguimos gerar o QR Code automaticamente. Entre em contato com o suporte informando o codigo: ' + data?.authorization_id);
        return;
      }
      setAssinatura(data);
      setConfirmado(false);
      setDemorando(false);
    } catch (e: any) {
      const msg = e?.message || 'Erro ao iniciar assinatura';
      toast.error(msg, msg.includes('CPF/CNPJ') ? { duration: 7000 } : undefined);
    } finally {
      setLoading(false);
    }
  };

  // Desenha o QR Code assim que o modal abre com um payload valido.
  useEffect(() => {
    if (!assinatura?.qr_payload || !qrRef.current) return;
    let cancelado = false;
    carregarQrCodeLib().then(() => {
      if (cancelado || !qrRef.current) return;
      qrRef.current.innerHTML = '';
      new (window as any).QRCode(qrRef.current, {
        text: assinatura.qr_payload,
        width: 220,
        height: 220,
        colorDark: '#000',
        colorLight: '#fff',
      });
    }).catch(() => toast.error('Nao foi possivel desenhar o QR Code. Use o botao de copiar o codigo abaixo.'));
    return () => { cancelado = true; };
  }, [assinatura?.qr_payload]);

  // Enquanto o modal esta aberto e ainda nao confirmou, verifica de tempos em
  // tempos se o webhook da Asaas ja ativou ESSA autorizacao especifica.
  // Importante: NAO basta olhar tenants.status==='ativo', porque um tenant
  // que ja estava ativo por outro motivo (fora do fluxo de trial) faria essa
  // checagem "confirmar" na hora, sem pagamento nenhum ter acontecido. O
  // sinal confiavel e o webhook PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED
  // setando plan='assinatura_pix_automatico' e mantendo o asaas_authorization_id
  // igual ao desta autorizacao que acabamos de criar.
  useEffect(() => {
    if (!assinatura || confirmado || !tenantId) return;
    let cancelado = false;
    const inicio = Date.now();
    // Validado em producao (28/08/2026): o caminho todo - pagador confirma
    // no banco dele, o banco avisa a Asaas, a Asaas chama nosso webhook -
    // pode levar bem mais que os 80s que tinhamos antes (num teste real
    // levou uns 5 minutos). Por isso agora esperamos ate 10 minutos: rapido
    // (a cada 3s) nos primeiros 2 minutos, depois mais espacado (a cada 15s)
    // pra nao ficar martelando o banco a toa numa espera longa.
    const DURACAO_MAXIMA_MS = 10 * 60 * 1000;
    const JANELA_RAPIDA_MS = 2 * 60 * 1000;

    const verificar = async () => {
      if (cancelado) return;
      const { data } = await supabase
        .from('tenants')
        .select('status, plan, asaas_authorization_id')
        .eq('id', tenantId)
        .maybeSingle();
      const ativouEssaAssinatura =
        data?.plan === 'assinatura_pix_automatico' &&
        data?.asaas_authorization_id === assinatura.authorization_id &&
        data?.status === 'ativo';
      if (ativouEssaAssinatura) {
        setConfirmado(true);
        setTimeout(() => navigate('/dashboard'), 2500);
        return;
      }
      const decorrido = Date.now() - inicio;
      if (decorrido >= DURACAO_MAXIMA_MS) {
        // Nao confirmou a tempo, mas isso nao quer dizer que falhou - o
        // webhook pode chegar depois mesmo com a tela fechada. So paramos
        // de fazer a pessoa esperar olhando pra tela.
        setDemorando(true);
        return;
      }
      const proximoIntervalo = decorrido < JANELA_RAPIDA_MS ? 3000 : 15000;
      if (!cancelado) setTimeout(verificar, proximoIntervalo);
    };
    verificar();
    return () => { cancelado = true; };
  }, [assinatura, confirmado, tenantId, navigate]);

  const copiarCodigo = () => {
    if (!assinatura?.qr_payload) return;
    navigator.clipboard.writeText(assinatura.qr_payload);
    toast.success('Codigo Pix copiado!');
  };

  const falarSobreWhatsAppNfe = () => {
    const msg = encodeURIComponent('Ola! Tenho interesse em envio automatico de WhatsApp e/ou emissao de NF-e no OptiFlow. Pode me passar mais detalhes?');
    window.open(`https://wa.me/${WHATSAPP}?text=${msg}`, '_blank');
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', padding: '40px 20px' }}>
      <div style={{ maxWidth: 460, margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 20 }}>
          {bloqueado === false
            ? <button className="btn btn-secondary" onClick={() => { window.location.href = '/dashboard'; }}>← Voltar ao sistema</button>
            : <span />}
          <button className="btn btn-secondary" onClick={async () => { await signOut(); window.location.href = '/login'; }}>Sair</button>
        </div>
        {bloqueado && (
          <div className="card" style={{ padding: 16, marginBottom: 20, borderLeft: '4px solid #f59e0b', fontSize: 14, color: 'var(--text)' }}>
            Seu período de teste acabou. Para continuar usando, escolha um plano abaixo ou{' '}
            <a href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Ola! Meu acesso ao OptiFlow venceu e quero continuar usando.')}`}
              target="_blank" rel="noreferrer" style={{ color: '#22c55e', fontWeight: 700 }}>fale com a gente no WhatsApp</a>.
          </div>
        )}
        <div style={{ textAlign: 'center', marginBottom: 40 }}>
          <h1 style={{ fontSize: 32, fontWeight: 800, color: 'var(--text)', marginBottom: 8 }}>Assine o OptiFlow</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: 16 }}>Pague por mês ou por ano. Sem pegadinha.</p>
        </div>

        <div className="card" style={{ padding: 32, borderTop: '3px solid #6366f1' }}>
          <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>{plano.nome}</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 20 }}>{plano.descricao}</div>
          <div style={{ marginBottom: 24 }}>
            <span style={{ fontSize: 36, fontWeight: 800, color: '#6366f1' }}>R$ {plano.valor.toFixed(2).replace('.', ',')}</span>
            <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>/mes</span>
          </div>
          <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 20px' }}>
            {plano.features.map((f, i) => (
              <li key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 8, fontSize: 13, color: 'var(--text)' }}>
                <Check size={14} color="#6366f1" style={{ marginTop: 2, flexShrink: 0 }} />{f}
              </li>
            ))}
          </ul>

          <div style={{ background: 'var(--bg-secondary)', borderRadius: 8, padding: 12, marginBottom: 24, fontSize: 12, color: 'var(--text-muted)', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <MessageCircle size={14} style={{ marginTop: 1, flexShrink: 0 }} />
            <span>
              Nao inclui envio automatico de WhatsApp nem emissao de NF-e. Tem interesse em algum dos dois?{' '}
              <button onClick={falarSobreWhatsAppNfe} style={{ background: 'none', border: 'none', padding: 0, color: '#6366f1', textDecoration: 'underline', cursor: 'pointer', fontSize: 12 }}>
                Fale com a gente
              </button>.
            </span>
          </div>

          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>
            Opção 1 · Pix Automático <span style={{ fontSize: 11, color: '#fff', background: '#6366f1', borderRadius: 999, padding: '2px 8px', marginLeft: 4 }}>recomendado</span>
          </div>
          <button
            className="btn btn-primary"
            style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px', fontSize: 14 }}
            onClick={assinarComPix}
            disabled={loading}
          >
            {loading ? <Loader2 size={16} className="spin" /> : <QrCode size={16} />}
            {loading ? 'Gerando cobranca...' : 'Assinar com Pix Automatico'}
          </button>
          <p style={{ textAlign: 'center', marginTop: 12, color: 'var(--text-muted)', fontSize: 12 }}>
            Autorize uma vez no seu banco e não se preocupe mais: o valor sai sozinho todo mês e o acesso é liberado na hora.
          </p>

          <div style={{ borderTop: '1px solid var(--border)', margin: '20px 0 16px' }} />
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>Opção 2 · Pix do mês, na mão</div>
          <button className="btn btn-secondary" style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px', fontSize: 14 }}
            onClick={() => setPixMensal(true)}>
            <QrCode size={16} />Pagar este mês com Pix
          </button>
          <p style={{ textAlign: 'center', marginTop: 12, color: 'var(--text-muted)', fontSize: 12 }}>
            Você paga todo mês, quando quiser. Depois de pagar,{' '}
            <a href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Ola! Paguei a mensalidade do OptiFlow (' + plano.nome + ') no Pix. Segue o comprovante.')}`}
              target="_blank" rel="noreferrer" style={{ color: '#6366f1' }}>mande o comprovante no WhatsApp</a>: liberamos no mesmo dia.
          </p>
        </div>
        <GerarPixMensalidade open={pixMensal} onClose={() => setPixMensal(false)} valor={plano.valor} titulo="Pagar a mensalidade via Pix" />

        <div className="card" style={{ padding: 24, marginTop: 16, borderTop: '3px solid #22c55e' }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>Opção 3 · {plano.nome} · Anual</div>
          <div style={{ marginBottom: 6 }}>
            <span style={{ fontSize: 30, fontWeight: 800, color: '#22c55e' }}>R$ {plano.valorAnual.toFixed(2).replace('.', ',')}</span>
            <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>/ano</span>
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
            Economize R$ {(plano.valor * 12 - plano.valorAnual).toFixed(2).replace('.', ',')} em relação a pagar 12 meses. Pagamento único no Pix.
          </div>
          <button className="btn btn-secondary" style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px', fontSize: 14 }}
            onClick={() => setPixAnual(true)}>
            <QrCode size={16} />Pagar o ano com Pix
          </button>
          <p style={{ textAlign: 'center', marginTop: 12, color: 'var(--text-muted)', fontSize: 12 }}>
            Depois de pagar,{' '}
            <a href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Ola! Paguei o plano anual do OptiFlow (' + plano.nome + '). Segue o comprovante.')}`}
              target="_blank" rel="noreferrer" style={{ color: '#22c55e' }}>mande o comprovante no WhatsApp</a>: liberamos o ano todo no mesmo dia.
          </p>
        </div>
        <GerarPixMensalidade open={pixAnual} onClose={() => setPixAnual(false)} valor={plano.valorAnual} titulo="Pagar o plano anual via Pix" />
      </div>

      {assinatura && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="card" style={{ padding: 32, maxWidth: 420, width: '100%', position: 'relative', textAlign: 'center' }}>
            <button
              onClick={() => setAssinatura(null)}
              style={{ position: 'absolute', top: 12, right: 12, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
            >
              <X size={20} />
            </button>

            {confirmado ? (
              <>
                <CheckCircle size={64} color="#22c55e" style={{ marginBottom: 24 }} />
                <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)', marginBottom: 8 }}>Assinatura confirmada! 🎉</h1>
                <p style={{ color: 'var(--text-muted)' }}>Redirecionando para o dashboard...</p>
              </>
            ) : demorando ? (
              <>
                <Loader2 size={64} color="#f59e0b" style={{ marginBottom: 24 }} />
                <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>Ainda confirmando...</h2>
                <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 20 }}>
                  Isso acontece quando o banco demora mais que o normal pra confirmar o Pix Automatico.
                  Sua assinatura pode ja ter sido ativada nos bastidores - voce ja pode continuar usando o
                  sistema. Se em alguns minutos o plano ainda nao aparecer ativo, entre em contato com o suporte.
                </p>
                <button
                  onClick={() => navigate('/dashboard')}
                  className="btn btn-primary"
                  style={{ padding: '10px 24px' }}
                >
                  Ir para o Dashboard
                </button>
              </>
            ) : (
              <>
                <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>Escaneie para autorizar</h2>
                <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 20 }}>
                  R$ {plano.valor.toFixed(2).replace('.', ',')}/mes via Pix Automatico
                </p>
                <div ref={qrRef} style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }} />
                <button
                  onClick={copiarCodigo}
                  className="btn btn-secondary"
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 16 }}
                >
                  <Copy size={14} />Copiar codigo Pix
                </button>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13 }}>
                  <Loader2 size={14} className="spin" />Aguardando confirmacao do pagamento...
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
