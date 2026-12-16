import { useState, useMemo, useEffect, useRef, type ReactNode } from 'react';
import { X, Check, ChevronLeft, EyeOff, Sun, MonitorSmartphone, ShieldCheck, CloudFog } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';

const TRATAMENTOS = [
  { id: 'antirreflexo', name: 'Antirreflexo', Icon: EyeOff, desc: 'Reduz reflexos, melhora a nitidez à noite e no computador.' },
  { id: 'fotossensivel', name: 'Fotossensível', Icon: Sun, desc: 'Escurece no sol e volta ao normal em ambiente fechado.' },
  { id: 'blue', name: 'Filtro Luz Azul', Icon: MonitorSmartphone, desc: 'Filtra luz azul de telas, reduz o cansaço visual.' },
  { id: 'antirrisco', name: 'Antirrisco', Icon: ShieldCheck, desc: 'Camada protetora que reduz riscos no dia a dia.' },
  { id: 'antiembacante', name: 'Antiembaçante', Icon: CloudFog, desc: 'Evita embaçamento da lente em dias frios, chuva ou troca de ambiente.' },
];

// índices que a vendedora pode comparar com a resina 1.50 (tela Espessura)
const INDICES = [1.53, 1.56, 1.59, 1.61, 1.67, 1.74];

// Espessura minima de seguranca por tipo de lente (confirmado com Carlos 22/07/2026):
// lente negativa (miopia) -> minimo no CENTRO e 1.5mm (a borda fica mais grossa)
// lente positiva (hipermetropia) -> minimo na BORDA e 1.0mm (o centro fica mais grosso)
const MIN_CENTRO_NEGATIVA = 1.5;
const MIN_BORDA_POSITIVA = 1.0;

const CATEGORIAS_LENTE = ['Lente de Grau', 'Lente Solar'];

// Silhueta estilizada de lente (recorte usado nas cenas comparativas)
const LENS_PATH = 'M20,110 Q22,42 100,28 Q220,10 298,55 Q316,110 298,165 Q220,210 100,192 Q22,178 20,110 Z';

interface ProdutoLente {
  id: string;
  name: string;
  brand?: string;
  category: string;
  sale_price: number;
  refractive_index?: number;
}

function fmtMm(v: number) { return v.toFixed(2).replace('.', ',') + ' mm'; }
function fmtD(v: number) { return (v >= 0 ? '+' : '') + v.toFixed(2).replace('.', ','); }
function fmtBRL(v: number) { return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }

// ── Cenas com foto real + filtro sobreposto (mesma foto nos dois lados) ────
// As fotos ficam em public/vitrine/*.jpg (livres para uso comercial, baixadas
// pelo lojista de Pexels/Unsplash/Pixabay). O efeito do tratamento e um filtro
// desenhado por cima da MESMA foto — nao sao fotos diferentes lado a lado.

const FOTOS: Record<string, string> = {
  antirreflexo: '/vitrine/antirreflexo.jpg',
  fotossensivel: '/vitrine/fotossensivel.jpg',
  blue: '/vitrine/blue.jpg',
  antirrisco: '/vitrine/antirrisco.jpg',
  antiembacante: '/vitrine/antiembacante.jpg',
};

function FotoBase({ id }: { id: string }) {
  return <image href={FOTOS[id]} x={0} y={0} width={320} height={220} preserveAspectRatio="xMidYMid slice" />;
}

function CenaAntirreflexo({ resolvido }: { resolvido: boolean }) {
  return (
    <g>
      <FotoBase id="antirreflexo" />
      {!resolvido && <rect x={0} y={0} width={320} height={220} fill="url(#glareGrad)" />}
    </g>
  );
}

function CenaFotossensivel({ resolvido, cor }: { resolvido: boolean; cor?: string }) {
  return (
    <g>
      <FotoBase id="fotossensivel" />
      {resolvido && <rect x={0} y={0} width={320} height={220} fill={cor || '#3b2f22'} opacity={0.68} />}
    </g>
  );
}

function CenaLuzAzul({ resolvido }: { resolvido: boolean }) {
  return (
    <g>
      <FotoBase id="blue" />
      <rect x={0} y={0} width={320} height={220} fill="#2a5bd6" opacity={resolvido ? 0.08 : 0.32} />
    </g>
  );
}

// Riscos na superficie da lente (posicoes fixas, nao aleatorias -- consistentes entre renders)
const RISCOS = [
  [15, 40, 90, 95], [140, 30, 200, 75], [40, 120, 110, 165],
  [180, 100, 250, 145], [230, 165, 290, 145], [70, 170, 130, 150],
];

function CenaAntirrisco({ resolvido }: { resolvido: boolean }) {
  return (
    <g>
      <FotoBase id="antirrisco" />
      {!resolvido && RISCOS.map((r, i) => (
        <line key={i} x1={r[0]} y1={r[1]} x2={r[2]} y2={r[3]} stroke="#ffffff" strokeWidth={1.3} opacity={0.55} />
      ))}
    </g>
  );
}

// Gotas de chuva / embacado na lente (posicoes fixas)
const GOTAS = [
  [30, 40, 6], [70, 90, 8], [110, 35, 5], [150, 110, 9], [190, 55, 6],
  [225, 130, 7], [260, 70, 5], [45, 150, 7], [280, 40, 6], [130, 170, 8],
  [200, 175, 6], [20, 100, 5],
];

function CenaAntiembacante({ resolvido }: { resolvido: boolean }) {
  return (
    <g>
      <FotoBase id="antiembacante" />
      {!resolvido && (
        <>
          <rect x={0} y={0} width={320} height={220} fill="#ffffff" opacity={0.12} />
          {GOTAS.map(([cx, cy, r], i) => (
            <g key={i}>
              <ellipse cx={cx} cy={cy} rx={r} ry={r * 1.25} fill="#bcd7ee" opacity={0.35} />
              <ellipse cx={cx} cy={cy} rx={r} ry={r * 1.25} fill="none" stroke="#eaf4ff" strokeWidth={0.7} opacity={0.5} />
              <ellipse cx={cx - r * 0.3} cy={cy - r * 0.4} rx={r * 0.3} ry={r * 0.4} fill="#ffffff" opacity={0.6} />
            </g>
          ))}
        </>
      )}
    </g>
  );
}

const CENAS: Record<string, React.ComponentType<{ resolvido: boolean; cor?: string }>> = {
  antirreflexo: CenaAntirreflexo,
  fotossensivel: CenaFotossensivel,
  blue: CenaLuzAzul,
  antirrisco: CenaAntirrisco,
  antiembacante: CenaAntiembacante,
};

function LensCompare({ tratamentoId, big, cor }: { tratamentoId: string; big?: boolean; cor?: string }) {
  const Cena = CENAS[tratamentoId];
  const svgRef = useRef<SVGSVGElement>(null);
  const [divisor, setDivisor] = useState(160);
  const draggingRef = useRef(false);

  const moverPara = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * 320;
    setDivisor(Math.max(20, Math.min(300, relX)));
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => { if (draggingRef.current) moverPara(e.clientX); };
    const onUp = () => { draggingRef.current = false; };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  }, []);

  if (!Cena) return null;
  const clipId = `lensclip-${tratamentoId}`;
  const revealId = `revealclip-${tratamentoId}`;
  return (
    <div style={{ background: '#0b1120', borderRadius: 12, overflow: 'hidden', touchAction: 'none' }}>
      <svg ref={svgRef} viewBox="0 0 320 220" style={{ width: '100%', height: big ? 440 : 340, display: 'block', cursor: 'ew-resize' }}
        onPointerDown={e => { draggingRef.current = true; moverPara(e.clientX); }}>
        <defs>
          <clipPath id={clipId}><path d={LENS_PATH} /></clipPath>
          <clipPath id={revealId}><rect x={0} y={0} width={divisor} height={220} /></clipPath>
          <radialGradient id="glareGrad" cx="50%" cy="55%" r="65%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity={0.55} />
            <stop offset="100%" stopColor="#ffffff" stopOpacity={0} />
          </radialGradient>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <Cena resolvido={true} cor={cor} />
          <g clipPath={`url(#${revealId})`}><Cena resolvido={false} cor={cor} /></g>
        </g>
        <path d={LENS_PATH} fill="none" stroke="rgba(255,255,255,.6)" strokeWidth={2} />
        <line x1={divisor} y1={14} x2={divisor} y2={206} stroke="#ffffff" strokeWidth={2} />
        <circle cx={divisor} cy={110} r={13} fill="#ffffff" />
        <path d={`M${divisor - 5},105 L${divisor - 10},110 L${divisor - 5},115 M${divisor + 5},105 L${divisor + 10},110 L${divisor + 5},115`}
          stroke="#0b1120" strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <text x={Math.max(35, divisor - 40)} y={200} fontSize={12} fill="#ffffffcc" textAnchor="middle" style={{ paintOrder: 'stroke', stroke: '#0b1120', strokeWidth: 3 }}>Sem</text>
        <text x={Math.min(285, divisor + 40)} y={200} fontSize={12} fill="#ffffffcc" textAnchor="middle" style={{ paintOrder: 'stroke', stroke: '#0b1120', strokeWidth: 3 }}>Com</text>
      </svg>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// VITRINE NOVA (16/12/2026, desenho aprovado pelo Carlos): tela cheia "para o cliente ver",
// botões grandes no início; cada tela tem UMA ação principal; a escolha (com preço do estoque) vai para o pedido.
// Cores fixas escuras: é um modo de apresentação, igual em qualquer tema.
// ═══════════════════════════════════════════════════════════════════════════

const C = { fundo: '#0b1020', card: 'rgba(30,41,59,.75)', borda: '#263248', texto: '#e5e7eb', fraco: '#94a3b8', roxo: '#6366f1', ciano: '#67e8f9' };

type Tela = 'inicio' | 'multifocal' | 'simples' | 'espessura' | 'tratamentos' | 'foto';
type Nivel = 'comum' | 'intermediaria' | 'premium';
interface Escolha { nome: string; produto?: ProdutoLente; obs?: string }

const ehMultifocal = (p: ProdutoLente) => /multifoc|progress/i.test(p.name);
const ehAsferica = (p: ProdutoLente) => /asf[eé]ric/i.test(p.name);
function indiceDe(p: ProdutoLente): number | null {
  if (p.refractive_index) return Number(p.refractive_index);
  const m = p.name.match(/\b1[.,](50|5|53|56|59|60|6|61|67|74)\b/);
  return m ? parseFloat(m[0].replace(',', '.')) : null;
}
const maisBarato = (l: ProdutoLente[]): ProdutoLente | undefined => [...l].sort((a, b) => a.sale_price - b.sale_price)[0];

function espessura(grau: number, n: number, diametro = 52) {
  const r = diametro / 2;
  const delta = (Math.abs(grau) * r * r) / (2000 * (n - 1));
  return grau <= 0 ? { centro: MIN_CENTRO_NEGATIVA, borda: MIN_CENTRO_NEGATIVA + delta } : { centro: MIN_BORDA_POSITIVA + delta, borda: MIN_BORDA_POSITIVA };
}

// azul (fina) → verde → amarelo → laranja → vermelho (grossa)
const CALOR = ['#38bdf8', '#4ade80', '#facc15', '#f97316', '#ef4444'];
function calor(t: number) {
  const x = Math.max(0, Math.min(1, t)) * (CALOR.length - 1), i = Math.min(CALOR.length - 2, Math.floor(x)), f = x - i;
  const a = CALOR[i], b = CALOR[i + 1];
  const c = (k: number) => Math.round(parseInt(a.slice(k, k + 2), 16) * (1 - f) + parseInt(b.slice(k, k + 2), 16) * f).toString(16).padStart(2, '0');
  return '#' + c(1) + c(3) + c(5);
}

function CorteLente({ id, centro, borda, maior }: { id: string; centro: number; borda: number; maior: number }) {
  const k = Math.min(16, 120 / maior), m = 90;
  const y0 = m - (borda * k) / 2, ym = m - (centro * k) / 2, y0b = m + (borda * k) / 2, ymb = m + (centro * k) / 2;
  const t = (e: number) => (maior > 1 ? (e - 1) / (maior - 1) : 0);
  const meio = calor(t((borda + centro) / 2));
  return (
    <svg viewBox="0 0 400 190" style={{ width: '100%', height: 190 }}>
      <defs><linearGradient id={id} x1="0" x2="1">
        <stop offset="0" stopColor={calor(t(borda))} /><stop offset=".25" stopColor={meio} />
        <stop offset=".5" stopColor={calor(t(centro))} /><stop offset=".75" stopColor={meio} />
        <stop offset="1" stopColor={calor(t(borda))} /></linearGradient></defs>
      <path d={`M40 ${y0} Q200 ${2 * ym - y0} 360 ${y0} L360 ${y0b} Q200 ${2 * ymb - y0b} 40 ${y0b} Z`} fill={`url(#${id})`} fillOpacity={0.88} stroke="#e2e8f0" strokeWidth={1.5} />
      <text x={200} y={182} fill={C.fraco} fontSize={13} textAnchor="middle">centro {fmtMm(centro)} · borda {fmtMm(borda)}</text>
    </svg>
  );
}

// Cena "longe · meio · perto" desenhada (sem foto): prédios, computador, livro.
function CenaMultifocal() {
  return (
    <g>
      <rect width="400" height="150" fill="#bae6fd" /><rect width="400" height="40" fill="#7dd3fc" />
      <rect x="30" y="70" width="40" height="80" fill="#64748b" /><rect x="80" y="50" width="34" height="100" fill="#475569" />
      <rect x="290" y="60" width="44" height="90" fill="#475569" /><rect x="340" y="82" width="36" height="68" fill="#64748b" />
      <g fill="#fef08a"><rect x="38" y="80" width="8" height="8" /><rect x="54" y="80" width="8" height="8" /><rect x="88" y="62" width="8" height="8" /><rect x="300" y="72" width="8" height="8" /><rect x="316" y="72" width="8" height="8" /></g>
      <rect y="150" width="400" height="110" fill="#e2e8f0" />
      <rect x="125" y="160" width="150" height="88" rx="6" fill="#1e293b" /><rect x="133" y="168" width="134" height="72" fill="#38bdf8" />
      <g fill="#e0f2fe"><rect x="141" y="178" width="70" height="6" /><rect x="141" y="192" width="110" height="6" /><rect x="141" y="206" width="90" height="6" /><rect x="141" y="220" width="60" height="6" /></g>
      <rect y="260" width="400" height="140" fill="#d6a978" />
      <rect x="120" y="282" width="160" height="104" rx="4" fill="#fffbeb" /><path d="M200 282 V386" stroke="#d6d3d1" strokeWidth="2" />
      <g fill="#57534e"><rect x="132" y="298" width="56" height="4" /><rect x="132" y="310" width="50" height="4" /><rect x="132" y="322" width="56" height="4" /><rect x="132" y="334" width="44" height="4" /><rect x="212" y="298" width="56" height="4" /><rect x="212" y="310" width="52" height="4" /><rect x="212" y="322" width="56" height="4" /><rect x="212" y="334" width="40" height="4" /></g>
    </g>
  );
}
const ARO_MF = 'M30 70 Q200 0 370 70 L352 330 Q200 410 48 330 Z';
// laterais embaçadas: quanto melhor a lente, mais baixo começa o embaçado e mais largo é o corredor
const EMBACADO: Record<Nivel, string> = {
  comum: 'M0 150 Q140 175 175 260 L160 400 L0 400 Z M400 150 Q260 175 225 260 L240 400 L400 400 Z',
  intermediaria: 'M0 185 Q115 210 140 295 L128 400 L0 400 Z M400 185 Q285 210 260 295 L272 400 L400 400 Z',
  premium: 'M0 215 Q90 250 110 330 L95 400 L0 400 Z M400 215 Q310 250 290 330 L305 400 L400 400 Z',
};
function LenteMultifocal({ nivel }: { nivel: Nivel }) {
  const id = 'mf-' + nivel;
  return (
    <svg viewBox="0 0 400 400" style={{ width: '100%', height: 'min(46vh, 400px)' }}>
      <defs>
        <filter id={id + '-emb'}><feGaussianBlur stdDeviation="7" /></filter>
        <clipPath id={id + '-aro'}><path d={ARO_MF} /></clipPath>
        <mask id={id + '-m'}><rect width="400" height="400" fill="#000" /><path d={EMBACADO[nivel]} fill="#fff" filter={`url(#${id}-emb)`} /></mask>
      </defs>
      <g clipPath={`url(#${id}-aro)`}>
        <CenaMultifocal />
        <g mask={`url(#${id}-m)`}><g filter={`url(#${id}-emb)`}><CenaMultifocal /></g><rect width="400" height="400" fill="#94a3b8" fillOpacity={0.35} /></g>
      </g>
      <path d={ARO_MF} fill="none" stroke="#e2e8f0" strokeWidth={5} />
    </svg>
  );
}

// Visão simples: grade vista por uma lente comum (curva nas bordas) x asférica (quase reta)
function LenteGrade({ curva }: { curva: number }) {
  const linhas: string[] = [];
  const pt = (x: number, y: number) => {
    const dx = (x - 200) / 200, dy = (y - 150) / 150, f = 1 + curva * (dx * dx + dy * dy);
    return `${(200 + dx * 200 * f).toFixed(1)},${(150 + dy * 150 * f).toFixed(1)}`;
  };
  for (let i = 0; i <= 10; i++) {
    const v: string[] = [], h: string[] = [];
    for (let j = 0; j <= 20; j++) { v.push(pt(i * 40, j * 15)); h.push(pt(j * 20, i * 30)); }
    linhas.push(v.join(' '), h.join(' '));
  }
  const id = 'vs-' + String(curva).replace('.', '');
  return (
    <svg viewBox="0 0 400 300" style={{ width: '100%', height: 'min(38vh, 300px)' }}>
      <defs><clipPath id={id}><ellipse cx="200" cy="150" rx="185" ry="135" /></clipPath></defs>
      <rect width="400" height="300" fill="#f8fafc" clipPath={`url(#${id})`} />
      <g clipPath={`url(#${id})`}>{linhas.map((l, i) => <polyline key={i} points={l} fill="none" stroke="#1e293b" strokeWidth={2} />)}</g>
      <ellipse cx="200" cy="150" rx="185" ry="135" fill="none" stroke="#e2e8f0" strokeWidth={5} />
    </svg>
  );
}

const CORES_FOTO = [
  { nome: 'Marrom', cor: '#3b2f22' }, { nome: 'Cinza', cor: '#2f3337' }, { nome: 'Verde', cor: '#1d3f35' },
  { nome: 'Azul', cor: '#1f2f4f' }, { nome: 'Roxo', cor: '#3a2747' }, { nome: 'Âmbar', cor: '#5a3a12' },
];

function Botao({ children, onClick, sec, off }: { children: ReactNode; onClick?: () => void; sec?: boolean; off?: boolean }) {
  return (
    <button type="button" onClick={off ? undefined : onClick} disabled={off}
      style={{ border: sec ? '1px solid #334155' : 0, borderRadius: 12, padding: '13px 24px', fontSize: 16, fontWeight: 700,
        color: sec ? '#cbd5e1' : '#fff', background: sec ? 'transparent' : C.roxo, display: 'inline-flex', gap: 8, alignItems: 'center',
        cursor: off ? 'default' : 'pointer', opacity: off ? 0.5 : 1 }}>{children}</button>
  );
}
function Chip({ on, children, onClick }: { on?: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} style={{ border: `1px solid ${on ? C.roxo : '#334155'}`, background: on ? C.roxo : 'transparent',
      color: on ? '#fff' : '#cbd5e1', borderRadius: 999, padding: '8px 16px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{children}</button>
  );
}
function Lado({ titulo, sub, sel, onClick, children }: { titulo: string; sub?: string; sel?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <div onClick={onClick} style={{ background: 'rgba(15,23,42,.55)', border: `${sel ? 2 : 1}px solid ${sel ? C.roxo : '#1e293b'}`, borderRadius: 22,
      padding: '16px 20px', textAlign: 'center', cursor: onClick ? 'pointer' : 'default' }}>
      <div style={{ fontSize: 19, fontWeight: 700 }}>{titulo}{sub && <span style={{ color: C.fraco, fontWeight: 500, fontSize: 14, marginLeft: 8 }}>{sub}</span>}</div>
      {children}
    </div>
  );
}
const btnGrau: React.CSSProperties = { width: 44, height: 44, borderRadius: 12, background: '#1e293b', border: '1px solid #334155', color: '#cbd5e1', fontSize: 26, fontWeight: 700, cursor: 'pointer' };
const grade2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 24, padding: '18px 32px' };
const NOME_NIVEL: Record<Nivel, string> = { comum: 'Multifocal comum', intermediaria: 'Multifocal intermediária', premium: 'Multifocal premium' };
const FRASE_NIVEL: Record<Nivel, ReactNode> = {
  comum: <>Visão nítida num <b style={{ color: C.ciano }}>corredor estreito</b>: o cliente mexe mais a cabeça.</>,
  intermediaria: <>Corredor <b style={{ color: C.ciano }}>mais largo</b> no computador.</>,
  premium: <>Campo <b style={{ color: C.ciano }}>bem mais largo</b> no computador e na leitura.</>,
};

const ICONES: Record<string, ReactNode> = {
  multifocal: <svg viewBox="0 0 80 80" fill="none"><path d="M10 30 Q40 8 70 30 L66 58 Q40 74 14 58 Z" stroke="#818cf8" strokeWidth="3" /><path d="M33 26 Q40 40 36 64 M47 26 Q40 40 44 64" stroke="#22d3ee" strokeWidth="3" /></svg>,
  simples: <svg viewBox="0 0 80 80" fill="none"><path d="M10 30 Q40 8 70 30 L66 58 Q40 74 14 58 Z" stroke="#818cf8" strokeWidth="3" /><circle cx="40" cy="42" r="12" stroke="#22d3ee" strokeWidth="3" /></svg>,
  espessura: <svg viewBox="0 0 80 80" fill="none"><path d="M12 22 Q26 40 12 58 L22 58 Q30 40 22 22 Z" fill="#ef4444" fillOpacity=".35" stroke="#f87171" strokeWidth="2.5" /><path d="M50 22 Q60 40 50 58 L56 58 Q63 40 56 22 Z" fill="#22d3ee" fillOpacity=".3" stroke="#22d3ee" strokeWidth="2.5" /><path d="M30 40 H44 M40 35 L45 40 L40 45" stroke="#94a3b8" strokeWidth="2.5" /></svg>,
  tratamentos: <svg viewBox="0 0 80 80" fill="none"><path d="M10 30 Q40 8 70 30 L66 58 Q40 74 14 58 Z" stroke="#818cf8" strokeWidth="3" /><path d="M40 16 V68" stroke="#fff" strokeWidth="2.5" /><path d="M22 34 L30 30 M20 46 L32 40 M24 56 L30 53" stroke="#fde68a" strokeWidth="2.5" /></svg>,
  foto: <svg viewBox="0 0 80 80" fill="none"><circle cx="58" cy="20" r="8" fill="#fbbf24" /><path d="M10 34 Q40 14 70 34 L66 60 Q40 74 14 60 Z" fill="#334155" stroke="#818cf8" strokeWidth="3" /></svg>,
  medidas: <svg viewBox="0 0 80 80" fill="none"><circle cx="40" cy="34" r="18" stroke="#818cf8" strokeWidth="3" /><rect x="22" y="28" width="15" height="11" rx="3" stroke="#22d3ee" strokeWidth="2.5" /><rect x="43" y="28" width="15" height="11" rx="3" stroke="#22d3ee" strokeWidth="2.5" /><path d="M20 66 H60 M20 62 V70 M60 62 V70" stroke="#f472b6" strokeWidth="2.5" /></svg>,
};
const TILES: { id: Tela | 'medidas'; nome: string; sub: string }[] = [
  { id: 'multifocal', nome: 'Multifocal', sub: 'longe, meio e perto' },
  { id: 'simples', nome: 'Visão simples', sub: 'comum x asférica' },
  { id: 'espessura', nome: 'Espessura', sub: 'quanto fica mais fina' },
  { id: 'tratamentos', nome: 'Tratamentos', sub: 'antirreflexo, luz azul...' },
  { id: 'foto', nome: 'Fotossensível', sub: 'escurece no sol, cores' },
  { id: 'medidas', nome: 'Medidas', sub: 'DNP e altura pela foto' },
];

interface Props {
  onClose: () => void;
  onConfirm: (data: { descricao: string; obsLab: string; produto?: ProdutoLente }) => void;
  grauInicial?: number;          // grau esférico do pedido (OD): a tela Espessura já abre nele
  onMedidas?: () => void;        // abre as Medidas pela foto do pedido
}

export default function VitrineLentes({ onClose, onConfirm, grauInicial, onMedidas }: Props) {
  const { tenantId } = useAuth();
  const [produtos, setProdutos] = useState<ProdutoLente[]>([]);
  const [tela, setTela] = useState<Tela>('inicio');
  const [escolha, setEscolha] = useState<Escolha | null>(null);
  const [tratamentos, setTratamentos] = useState<Set<string>>(new Set());
  const [foco, setFoco] = useState('antirreflexo');
  const [grau, setGrau] = useState(grauInicial != null && isFinite(grauInicial) && grauInicial !== 0 ? grauInicial : -2);
  const [indice, setIndice] = useState(1.67);
  const [comparar, setComparar] = useState<'intermediaria' | 'premium'>('premium');
  const [lado, setLado] = useState<'esq' | 'dir'>('dir');
  const [corFoto, setCorFoto] = useState(CORES_FOTO[0]);

  useEffect(() => {
    if (!tenantId) return;
    (async () => {
      const { data } = await supabase.from('products').select('id,name,brand,category,sale_price,refractive_index')
        .eq('tenant_id', tenantId).eq('active', true).in('category', CATEGORIAS_LENTE).order('name');
      setProdutos((data as ProdutoLente[]) || []);
    })();
  }, [tenantId]);

  const grauLentes = useMemo(() => produtos.filter(p => p.category === 'Lente de Grau'), [produtos]);
  const multis = useMemo(() => grauLentes.filter(ehMultifocal).sort((a, b) => a.sale_price - b.sale_price), [grauLentes]);
  const mf: Record<Nivel, ProdutoLente | undefined> = {
    // só 1 multifocal no estoque: ele aparece como a opção "premium" (é a que a vendedora quer mostrar)
    comum: multis.length >= 2 ? multis[0] : undefined,
    intermediaria: multis.length >= 3 ? multis[Math.floor(multis.length / 2)] : undefined,
    premium: multis[multis.length - 1],
  };
  const simples = grauLentes.filter(p => !ehMultifocal(p));
  const vs = { comum: maisBarato(simples.filter(p => !ehAsferica(p))), asferica: maisBarato(simples.filter(ehAsferica)) };
  const porIndice = (n: number) => maisBarato(grauLentes.filter(p => { const i = indiceDe(p); return i != null && Math.abs(i - n) < 0.006; }));

  const ir = (t: Tela) => { setTela(t); setLado('dir'); };
  const escolher = (e: Escolha) => { setEscolha(e); setTela('inicio'); };
  const preco = (p?: ProdutoLente) => (p ? fmtBRL(p.sale_price) : '');
  const nomeP = (p: ProdutoLente | undefined, padrao: string) => (p ? p.name + (p.brand ? ' — ' + p.brand : '') : padrao);
  const nomesTrat = TRATAMENTOS.filter(t => tratamentos.has(t.id)).map(t => t.name);
  const resumo = [escolha?.nome, ...nomesTrat].filter(Boolean).join(' + ');

  const levar = () => onConfirm({ descricao: resumo, obsLab: escolha?.obs || '', produto: escolha?.produto });
  const toggleTrat = (id: string) => setTratamentos(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const cabecalho = (titulo: string, direita?: ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, padding: '22px 32px 0', flexWrap: 'wrap' }}>
      <div>
        <button type="button" onClick={() => setTela('inicio')} style={{ background: 'none', border: 0, color: '#cbd5e1', fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', padding: 0 }}>
          <ChevronLeft size={18} /> Vitrine</button>
        <div style={{ fontSize: 30, fontWeight: 800, marginTop: 4 }}>{titulo}</div>
      </div>
      {direita}
    </div>
  );

  let corpo: ReactNode, acao: ReactNode;

  if (tela === 'inicio') {
    corpo = (
      <div style={{ padding: '10px 32px 24px', textAlign: 'center' }}>
        <div style={{ fontSize: 34, fontWeight: 800 }}>O que vamos mostrar?</div>
        <div style={{ color: C.fraco, fontSize: 16, marginTop: 6 }}>Toque em uma opção e vire a tela para o cliente.</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 22, maxWidth: 960, margin: '30px auto 0' }}>
          {TILES.filter(t => t.id !== 'medidas' || onMedidas).map(t => (
            <button key={t.id} type="button" onClick={() => (t.id === 'medidas' ? onMedidas?.() : ir(t.id))}
              style={{ height: 180, borderRadius: 22, background: C.card, border: `1px solid ${C.borda}`, color: C.texto, cursor: 'pointer',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <span style={{ width: 72, height: 72, display: 'block' }}>{ICONES[t.id]}</span>
              <b style={{ fontSize: 21 }}>{t.nome}</b><span style={{ fontSize: 14, color: C.fraco }}>{t.sub}</span>
            </button>
          ))}
        </div>
      </div>
    );
    acao = <Botao sec={!resumo} off={!resumo} onClick={levar}><Check size={17} /> Levar para o pedido</Botao>;
  } else if (tela === 'espessura') {
    const a = espessura(grau, 1.5), b = espessura(grau, indice);
    const maior = Math.max(a.borda, a.centro, b.borda, b.centro);
    const naBorda = grau <= 0;
    const va = naBorda ? a.borda : a.centro, vb = naBorda ? b.borda : b.centro;
    const ganho = va > 0 ? Math.round((1 - vb / va) * 100) : 0;
    const pA = porIndice(1.5), pB = porIndice(indice);
    const mudaGrau = (d: number) => setGrau(g => Math.max(-12, Math.min(12, Math.round((g + d) * 4) / 4)));
    const numero = (v: number) => (
      <div style={{ color: C.fraco, fontSize: 15 }}>{naBorda ? 'Borda' : 'Centro'} <b style={{ fontSize: 32, color: '#f8fafc', margin: '0 4px' }}>{v.toFixed(1).replace('.', ',')}</b> mm</div>
    );
    corpo = (<>
      {cabecalho('Espessura da lente', (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, background: C.card, border: `1px solid ${C.borda}`, borderRadius: 16, padding: '8px 12px' }}>
          <button type="button" onClick={() => mudaGrau(-0.25)} style={btnGrau}>−</button>
          <div style={{ textAlign: 'center' }}><div style={{ color: C.fraco, fontSize: 12 }}>Grau do cliente</div><div style={{ fontSize: 28, fontWeight: 800, minWidth: 110 }}>{fmtD(grau)}</div></div>
          <button type="button" onClick={() => mudaGrau(0.25)} style={btnGrau}>+</button>
        </div>
      ))}
      <div style={grade2}>
        <Lado titulo="Resina 1.50" sub={pA ? 'a mais comum · ' + preco(pA) : 'a mais comum'} sel={lado === 'esq'} onClick={() => setLado('esq')}>
          <CorteLente id="esp-a" centro={a.centro} borda={a.borda} maior={maior} />
          {numero(va)}
        </Lado>
        <Lado titulo={'Índice ' + indice.toFixed(2)} sub={pB ? pB.name + ' · ' + preco(pB) : undefined} sel={lado === 'dir'} onClick={() => setLado('dir')}>
          <CorteLente id="esp-b" centro={b.centro} borda={b.borda} maior={maior} />
          {numero(vb)}
          {ganho > 0 && <div style={{ display: 'inline-block', marginTop: 8, background: 'rgba(34,211,238,.12)', color: C.ciano, borderRadius: 999, padding: '6px 16px', fontWeight: 700 }}>
            {ganho}% mais fina {naBorda ? 'na borda' : 'no centro'}</div>}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 12, flexWrap: 'wrap' }}>
            {INDICES.map(n => <Chip key={n} on={indice === n} onClick={() => { setIndice(n); setLado('dir'); }}>{n.toFixed(2)}</Chip>)}
          </div>
        </Lado>
      </div>
      <div style={{ textAlign: 'center', color: C.fraco, fontSize: 13, paddingBottom: 12 }}>Diâmetro 52 mm · estimativa para conversar com o cliente, não substitui o cálculo do laboratório.</div>
    </>);
    const n = lado === 'esq' ? 1.5 : indice, p = lado === 'esq' ? pA : pB, e = lado === 'esq' ? a : b;
    acao = <Botao onClick={() => escolher({ nome: nomeP(p, 'Lente índice ' + n.toFixed(2)), produto: p,
      obs: `Espessura estimada (índice ${n.toFixed(2)}, ${fmtD(grau)}, diâmetro 52mm): centro ${fmtMm(e.centro)} / borda ${fmtMm(e.borda)}.` })}>
      <Check size={17} /> Escolher esta lente</Botao>;
  } else if (tela === 'multifocal') {
    const lados: Nivel[] = ['comum', comparar];
    corpo = (<>
      {cabecalho('Multifocal: longe, meio e perto', (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Chip on={comparar === 'intermediaria'} onClick={() => setComparar('intermediaria')}>Comum x Intermediária</Chip>
          <Chip on={comparar === 'premium'} onClick={() => setComparar('premium')}>Comum x Premium</Chip>
        </div>
      ))}
      <div style={grade2}>
        {lados.map((nv, i) => (
          <Lado key={nv} titulo={NOME_NIVEL[nv]} sub={mf[nv] ? mf[nv]!.name + ' · ' + preco(mf[nv]) : undefined}
            sel={(i === 0 ? 'esq' : 'dir') === lado} onClick={() => setLado(i === 0 ? 'esq' : 'dir')}>
            <LenteMultifocal nivel={nv} />
            <div style={{ fontSize: 15, color: '#cbd5e1' }}>{FRASE_NIVEL[nv]}</div>
          </Lado>
        ))}
      </div>
    </>);
    const nv: Nivel = lado === 'esq' ? 'comum' : comparar;
    acao = <Botao onClick={() => escolher({ nome: nomeP(mf[nv], NOME_NIVEL[nv]), produto: mf[nv] })}><Check size={17} /> Escolher esta lente</Botao>;
  } else if (tela === 'simples') {
    corpo = (<>
      {cabecalho('Visão simples: comum x asférica')}
      <div style={grade2}>
        <Lado titulo="Lente comum" sub={vs.comum ? vs.comum.name + ' · ' + preco(vs.comum) : undefined} sel={lado === 'esq'} onClick={() => setLado('esq')}>
          <LenteGrade curva={0.16} />
          <div style={{ fontSize: 15, color: '#cbd5e1' }}>As linhas <b style={{ color: C.ciano }}>entortam nas bordas</b> e a lente fica mais curva.</div>
        </Lado>
        <Lado titulo="Lente asférica" sub={vs.asferica ? vs.asferica.name + ' · ' + preco(vs.asferica) : undefined} sel={lado === 'dir'} onClick={() => setLado('dir')}>
          <LenteGrade curva={0.02} />
          <div style={{ fontSize: 15, color: '#cbd5e1' }}>Visão <b style={{ color: C.ciano }}>reta até a borda</b>, lente mais plana e bonita no rosto.</div>
        </Lado>
      </div>
    </>);
    const p = lado === 'esq' ? vs.comum : vs.asferica;
    acao = <Botao onClick={() => escolher({ nome: nomeP(p, lado === 'esq' ? 'Visão simples comum' : 'Visão simples asférica'), produto: p })}><Check size={17} /> Escolher esta lente</Botao>;
  } else if (tela === 'tratamentos') {
    corpo = (<>
      {cabecalho('Tratamentos')}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, padding: '16px 32px 0' }}>
        {TRATAMENTOS.map(t => {
          const on = tratamentos.has(t.id), Icon = t.Icon;
          return (
            <button key={t.id} type="button" onClick={() => { setFoco(t.id); toggleTrat(t.id); }}
              style={{ borderRadius: 16, padding: '14px 10px', cursor: 'pointer', color: C.texto, textAlign: 'center',
                background: on ? 'rgba(99,102,241,.16)' : C.card, border: on ? `2px solid ${C.roxo}` : `1px solid ${C.borda}` }}>
              <Icon size={26} color="#818cf8" style={{ margin: '0 auto' }} />
              <div style={{ fontWeight: 700, fontSize: 15, margin: '6px 0 2px' }}>{on ? '✓ ' : ''}{t.name}</div>
              <div style={{ fontSize: 12, color: C.fraco }}>{t.desc}</div>
            </button>
          );
        })}
      </div>
      <div style={{ padding: '16px 32px', maxWidth: 900, margin: '0 auto' }}>
        <LensCompare tratamentoId={foco} big />
        <div style={{ textAlign: 'center', color: C.fraco, fontSize: 14, marginTop: 8 }}>Arraste a barra branca para mostrar sem e com {TRATAMENTOS.find(t => t.id === foco)?.name.toLowerCase()}.</div>
      </div>
    </>);
    acao = <Botao onClick={() => setTela('inicio')}><Check size={17} /> Pronto</Botao>;
  } else {
    const on = tratamentos.has('fotossensivel');
    corpo = (<>
      {cabecalho('Fotossensível: escurece no sol', (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {CORES_FOTO.map(c => <Chip key={c.nome} on={corFoto.nome === c.nome} onClick={() => setCorFoto(c)}>{c.nome}</Chip>)}
        </div>
      ))}
      <div style={{ padding: '18px 32px', maxWidth: 900, margin: '0 auto' }}>
        <LensCompare tratamentoId="fotossensivel" big cor={corFoto.cor} />
        <div style={{ textAlign: 'center', color: C.fraco, fontSize: 14, marginTop: 8 }}>Arraste a barra: de um lado a lente clara, do outro escurecida no sol ({corFoto.nome.toLowerCase()}).</div>
      </div>
    </>);
    acao = <Botao onClick={() => {
      if (!on) toggleTrat('fotossensivel');
      setEscolha(e => (e ? { ...e, obs: [e.obs, 'Fotossensível cor ' + corFoto.nome + '.'].filter(Boolean).join(' ') } : e));
      setTela('inicio');
    }}><Check size={17} /> {on ? 'Pronto' : 'Quero fotossensível'}</Botao>;
  }

  // portal no <body>: fica por cima do menu lateral e do próprio pedido
  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 5000, background: `radial-gradient(ellipse at top, #1b2342 0%, ${C.fundo} 60%)`, color: C.texto,
      display: 'flex', flexDirection: 'column' }}>
      {tela === 'inicio' && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 32px 0' }}>
          <div style={{ fontWeight: 700, color: C.fraco, fontSize: 14 }}>Vitrine de lentes</div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: '1px solid #334155', color: C.fraco, borderRadius: 999, padding: '8px 16px', fontSize: 14, cursor: 'pointer', display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <X size={15} /> Sair da vitrine</button>
        </div>
      )}
      <div style={{ flex: 1, overflowY: 'auto' }}>{corpo}</div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '14px 32px',
        background: 'rgba(15,23,42,.95)', borderTop: '1px solid #1e293b', flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, color: C.fraco, minWidth: 0 }}>Escolha do cliente: <b style={{ color: '#f8fafc' }}>{resumo || 'nenhuma ainda'}</b>
          {escolha?.produto && <span style={{ color: '#a5b4fc', fontWeight: 700, marginLeft: 8 }}>{preco(escolha.produto)}</span>}</div>
        {acao}
      </div>
    </div>,
    document.body,
  );
}
