// Foto do paciente com Camera e Importar (30/11/2026, pedido do Marcos Nain / The Opto). Quem tem so o consultorio
// nao ve a tela Clientes, entao a foto fica aqui (Nova Consulta e ficha do paciente). Igual a tela Clientes, a foto
// vai em base64 para customers.photo_url, mas reduzida antes (foto de celular tem varios MB).
import { useState } from 'react';
import { Camera, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';

const LADO_MAX = 600;

function reduzirFoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const escala = Math.min(1, LADO_MAX / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * escala));
      canvas.height = Math.max(1, Math.round(img.height * escala));
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('canvas')); return; }
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagem')); };
    img.src = url;
  });
}

export function AvatarPaciente({ nome, foto, tamanho = 56 }: { nome?: string; foto?: string | null; tamanho?: number }) {
  return (
    <div style={{ width: tamanho, height: tamanho, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: 'linear-gradient(135deg,#6366f1,#06b6d4)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: Math.round(tamanho / 3), fontWeight: 800, color: 'white' }}>
      {foto ? <img src={foto} alt="Foto do paciente" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : (nome || '?').slice(0, 2).toUpperCase()}
    </div>
  );
}

export default function FotoPaciente({ nome, foto, onChange }: { nome?: string; foto?: string | null; onChange: (foto: string) => void }) {
  const [lendo, setLendo] = useState(false);

  const escolher = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setLendo(true);
    try { onChange(await reduzirFoto(file)); }
    catch { toast.error('Não foi possível abrir essa foto. Use uma imagem JPG ou PNG.'); }
    finally { setLendo(false); input.value = ''; }
  };

  const botao: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      <AvatarPaciente nome={nome} foto={foto} tamanho={64} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label style={{ ...botao, background: 'rgba(99,102,241,.15)', color: '#6366f1', border: '1px solid rgba(99,102,241,.3)' }}>
          <Camera size={15} /> {lendo ? 'Abrindo...' : 'Câmera'}
          <input type="file" accept="image/*" capture="user" style={{ display: 'none' }} disabled={lendo} onChange={escolher} />
        </label>
        <label style={{ ...botao, background: 'rgba(255,255,255,.06)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
          <Upload size={15} /> Importar
          <input type="file" accept="image/*" style={{ display: 'none' }} disabled={lendo} onChange={escolher} />
        </label>
        {foto && (
          <button type="button" title="Remover foto" onClick={() => onChange('')}
            style={{ ...botao, background: 'rgba(248,113,113,.1)', color: '#f87171', border: '1px solid rgba(248,113,113,.3)' }}><X size={14} /></button>
        )}
      </div>
    </div>
  );
}
