// Vídeos de ajuda (16/12/2026). Os arquivos ficam no servidor do Carlos (VPS), não no Vercel nem no Supabase:
// https://financeiro.centofin.com.br/optiflow-videos/<slug>.mp4 (+ <slug>.jpg de capa).
// Abre pelo link "▶ Vídeos de ajuda" no pé do menu; o vídeo da tela de onde a pessoa veio aparece primeiro.
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { X, PlayCircle } from 'lucide-react';

const BASE = 'https://financeiro.centofin.com.br/optiflow-videos/';

type Video = { slug: string; titulo: string; seg: number; telas: string[] };

const GRUPOS: { nome: string; videos: Video[] }[] = [
  { nome: 'Comece aqui', videos: [
    { slug: 'comece-aqui-1-primeiro-acesso', titulo: 'Primeiro acesso', seg: 58, telas: ['/dashboard', '/configuracao'] },
    { slug: 'comece-aqui-2-primeiro-cliente', titulo: 'Primeiro cliente', seg: 45, telas: ['/clientes'] },
    { slug: 'comece-aqui-3-primeira-venda-e-pedido', titulo: 'Primeira venda e pedido', seg: 57, telas: ['/vendas', '/os'] },
  ] },
  { nome: 'Vendas e pedidos', videos: [
    { slug: 'pedido-os-do-comeco-a-entrega', titulo: 'Pedido (OS) do começo à entrega', seg: 62, telas: ['/os'] },
    { slug: 'orcamento', titulo: 'Orçamento', seg: 46, telas: ['/os'] },
    { slug: 'medidas-pela-foto-dnp-e-aco', titulo: 'Medidas pela foto (DNP e ACO)', seg: 72, telas: ['/os'] },
    { slug: 'vitrine-de-lentes', titulo: 'Vitrine de lentes', seg: 99, telas: ['/os'] },
    { slug: 'documentos-da-venda', titulo: 'Documentos da venda', seg: 41, telas: ['/vendas'] },
    { slug: 'nota-fiscal-nfc-e-e-nf-e', titulo: 'Nota fiscal (NFC-e e NF-e)', seg: 54, telas: ['/nfe', '/vendas'] },
    { slug: 'ficha-do-cliente', titulo: 'Ficha do cliente', seg: 54, telas: ['/clientes'] },
  ] },
  { nome: 'Crediário e cobrança', videos: [
    { slug: 'venda-no-crediario-e-o-carne', titulo: 'Venda no crediário e o carnê', seg: 60, telas: ['/crediario', '/vendas'] },
    { slug: 'receber-parcela-e-cobrar-pelo-whatsapp', titulo: 'Receber parcela e cobrar pelo WhatsApp', seg: 62, telas: ['/crediario'] },
    { slug: 'cobranca-pelo-whatsapp-acordos-e-comprovantes', titulo: 'Cobrança pelo WhatsApp (acordos e comprovantes)', seg: 84, telas: ['/crediario'] },
    { slug: 'renegociar-divida-e-negativar', titulo: 'Renegociar dívida e negativar', seg: 55, telas: ['/crediario'] },
  ] },
  { nome: 'Caixa e financeiro', videos: [
    { slug: 'caixa-do-dia-e-fechar-o-caixa', titulo: 'Caixa do dia e fechar o caixa', seg: 50, telas: ['/vendas'] },
    { slug: 'contas-a-pagar-e-contas-fixas', titulo: 'Contas a pagar e contas fixas', seg: 60, telas: ['/financeiro'] },
    { slug: 'ler-o-extrato-do-banco', titulo: 'Ler o extrato do banco', seg: 53, telas: ['/financeiro'] },
    { slug: 'relatorios', titulo: 'Relatórios', seg: 61, telas: ['/relatorios'] },
    { slug: 'saude-da-loja', titulo: 'Saúde da loja', seg: 63, telas: ['/saude'] },
  ] },
  { nome: 'Estoque e lentes', videos: [
    { slug: 'estoque-entrada-e-produtos', titulo: 'Estoque, entrada e produtos', seg: 73, telas: ['/estoque', '/produtos'] },
    { slug: 'lentes-por-grau', titulo: 'Lentes por grau', seg: 58, telas: ['/lentes'] },
    { slug: 'contagem-do-estoque-com-leitor-de-codigo-de-barras', titulo: 'Contagem com leitor de código de barras', seg: 59, telas: ['/lentes', '/estoque'] },
    { slug: 'repor-o-que-comprar', titulo: 'Repor (o que comprar)', seg: 51, telas: ['/repor'] },
  ] },
  { nome: 'WhatsApp', videos: [
    { slug: 'caixa-de-mensagens-do-whatsapp', titulo: 'Caixa de mensagens do WhatsApp', seg: 54, telas: ['/mensagens'] },
    { slug: 'mensagens-automaticas-pelo-whatsapp', titulo: 'Mensagens automáticas pelo WhatsApp', seg: 62, telas: ['/mensagens'] },
  ] },
  { nome: 'Consultório', videos: [
    { slug: 'consultorio-agendar-e-atender-pela-fila', titulo: 'Agendar e atender pela fila', seg: 55, telas: ['/consulta', '/agenda'] },
    { slug: 'consultorio-consulta-e-receita-pelo-whatsapp', titulo: 'Consulta e receita pelo WhatsApp', seg: 44, telas: ['/consulta'] },
    { slug: 'consultorio-da-consulta-para-o-pedido', titulo: 'Da consulta para o pedido', seg: 48, telas: ['/consulta'] },
    { slug: 'consultorio-financeiro-do-consultorio', titulo: 'Financeiro do consultório', seg: 49, telas: ['/consulta'] },
  ] },
  { nome: 'Configurações', videos: [
    { slug: 'funcionarios-e-permissoes', titulo: 'Funcionários e permissões', seg: 53, telas: ['/cadastros'] },
    { slug: 'importar-dados-de-outro-sistema', titulo: 'Importar dados de outro sistema', seg: 57, telas: ['/importacao'] },
    { slug: 'assinatura-e-pagar-a-mensalidade-pix', titulo: 'Assinatura e pagar a mensalidade (Pix)', seg: 50, telas: ['/planos'] },
  ] },
];

const duracao = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function Cartao({ v, abrir }: { v: Video; abrir: (v: Video) => void }) {
  return (
    <button onClick={() => abrir(v)} className="card"
      style={{ padding: 0, overflow: 'hidden', cursor: 'pointer', textAlign: 'left', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text)' }}>
      <div style={{ position: 'relative', aspectRatio: '16 / 9', background: '#111' }}>
        <img src={BASE + v.slug + '.jpg'} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        <span style={{ position: 'absolute', right: 6, bottom: 6, background: 'rgba(0,0,0,.75)', color: '#fff', fontSize: 11, padding: '1px 6px', borderRadius: 4 }}>{duracao(v.seg)}</span>
      </div>
      <div style={{ padding: '8px 10px', fontSize: 13, fontWeight: 600, lineHeight: 1.3 }}>{v.titulo}</div>
    </button>
  );
}

export default function AjudaPage() {
  const location = useLocation();
  const de = String((location.state as any)?.de || '');
  const [aberto, setAberto] = useState<Video | null>(null);
  const todos = GRUPOS.flatMap(g => g.videos);
  const destaTela = de ? todos.filter(v => v.telas.some(t => de === t || de.startsWith(t + '/'))) : [];

  const grade = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 } as const;

  return (
    <div style={{ padding: 20, maxWidth: 1200 }}>
      <h1 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 4px' }}>Vídeos de ajuda</h1>
      <div style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 18 }}>Vídeos curtos, com som, de cada parte do sistema.</div>

      {destaTela.length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Da tela onde você estava</div>
          <div style={grade}>{destaTela.map(v => <Cartao key={v.slug} v={v} abrir={setAberto} />)}</div>
        </div>
      )}

      {GRUPOS.map(g => (
        <div key={g.nome} style={{ marginBottom: 24 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>{g.nome}</div>
          <div style={grade}>{g.videos.map(v => <Cartao key={v.slug} v={v} abrir={setAberto} />)}</div>
        </div>
      ))}

      {aberto && (
        <div onClick={() => setAberto(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(0,0,0,.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 1000, position: 'relative' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#fff', marginBottom: 8 }}>
              <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}><PlayCircle size={18} /> {aberto.titulo}</div>
              <button onClick={() => setAberto(null)} aria-label="Fechar" style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={22} /></button>
            </div>
            <video key={aberto.slug} src={BASE + aberto.slug + '.mp4'} poster={BASE + aberto.slug + '.jpg'} controls autoPlay playsInline
              style={{ width: '100%', borderRadius: 8, background: '#000', display: 'block' }} />
          </div>
        </div>
      )}
    </div>
  );
}
