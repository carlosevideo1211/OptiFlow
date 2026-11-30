-- Tipo de tonometria da consulta (pedido do Marcos Nain / The Opto, 30/11/2026). Vazio = Transpalpebral (como era fixo).
alter table public.consultations add column if not exists tono_tecnica text;
notify pgrst, 'reload schema';
