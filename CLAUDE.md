# OptiFlow - Contexto do Projeto

## Visao Geral
Sistema SaaS multi-tenant para oticas (gestao de clientes, vendas, OS, crediario, estoque, financeiro).
- Frontend: React + TypeScript + Vite
- Backend: Supabase (Postgres + Auth + Storage + Edge Functions)
- Repo: https://github.com/carlosevideo1211/OptiFlow.git
- Tenant principal de testes: Otica Evangelista Castanho (tenant_id: 2ca58112-4498-4dfa-b6d1-550630d5c4a4)
- Usuario master: Carlos Video (dono da Otica Evangelista Castanho)

## Convencoes Importantes

### Multi-tenant
- TODA query no banco deve filtrar por .eq(tenant_id, tenantId).
- tenantId vem do AuthContext (useAuth()), via effectiveTenantId.
- AuthContext usa admin_viewing_tenant no localStorage SOMENTE quando user.role === system_admin.
  Para qualquer outro role, esse valor e limpo automaticamente do localStorage no login (evita
  vazamento de tenant_id entre sessoes de Admin e usuarios normais).

### Listagens sem limite (IMPORTANTE)
- O Supabase/PostgREST tem limite padrao de 1000 linhas por consulta.
- Para QUALQUER lista que pode crescer (clientes, produtos, vendas, OS, crediario, etc),
  use a funcao fetchAllRows em src/lib/fetchAll.ts:

  import { fetchAllRows } from '../lib/fetchAll';

  const data = await fetchAllRows<Tipo>((from, to) =>
    supabase.from(tabela).select(*).eq(tenant_id, tenantId).order(campo).range(from, to)
  );

  Ja aplicado em: ClientesPage, ProdutosPage, VendasPage (produtos e clientes),
  OrdemServicoPage (OS, produtos, clientes), CrediarioPage (crediario e clientes),
  AgendaPage (clientes), NovaConsultaModal (clientes), RelatoriosPage (vendas, clientes,
  OS, financeiro, itens de venda).
- Queries com { count: exact, head: true } (so contagem) NAO sao afetadas pelo limite.
- Pendente/baixo risco: DashboardPage salesHistory (vendas do periodo do grafico) -
  so seria um problema com mais de 1000 vendas em um unico mes.

## Layout - Aba Vendas e OS (Detalhes do Cliente)
- total na tabela sales/service_orders representa o SALDO DEVEDOR (ja com desconto e entrada
  subtraidos), nao o valor bruto do produto.
- Na OS, o calculo de totalCalculado em OrdemServicoPage.tsx e:
  Math.max(0, totalItens - discount - entrada).

## Carne / Canhoto (VendasPage.tsx)
- Cada canhoto (parcela do crediario) mostra: Vencimento -> Valor Cobrado -> Nome do Cliente -> QR Code (centralizado).
- Campo "Valor Recebido" foi removido do canhoto e substituido pelo nome do cliente.
- O nome do cliente aparece em class=sig (estilizado com font-size:11px, fontWeight:700, color:#000).

## Anexar Receitas (ClientesPage.tsx)
- Botao de clipe (Paperclip) nas Acoes da lista de clientes, ao lado do WhatsApp.
- Modal "Receitas Medicas" com upload de PDF/imagem.
- Tabela: customer_attachments (id, tenant_id, customer_id, file_name, file_path, created_at).
- Bucket Supabase Storage: attachments (publico).
- RLS de customer_attachments e storage.objects (bucket attachments) DESABILITADO/com policy
  allow_all para evitar erros 400 no upload.
- Nome de arquivo e sanitizado (safeName = file.name.replace(/[^a-zA-Z0-9._-]/g,_)) antes do upload.
- Modal usa ReactDOM.createPortal para document.getElementById(modal-root) || document.body
  (existe um <div id="modal-root"> no index.html, separado do <div id="root">), para o
  overlay escuro cobrir TODA a tela (incluindo sidebar). Ao abrir, adiciona classe modal-open
  no .app-layout (CSS: .app-layout.modal-open { overflow: visible !important; }) e
  document.body.style.overflow=hidden / document.documentElement.style.overflow=hidden.
  Ao fechar, reverte tudo.

## Foto de Cliente e Produto (ClientesPage.tsx / ProdutosPage.tsx)
- Ambas as telas tem botoes "Camera" e "Importar" no modal de cadastro/edicao.
- NAO faz upload para Supabase Storage: a imagem e convertida em base64 via
  FileReader.readAsDataURL() e salva diretamente no campo photo_url (text) da tabela
  (customers.photo_url e products.photo_url).
- ClientesPage usa capture="user" (camera frontal, padrao para fotografar a pessoa).
- ProdutosPage usa capture="environment" (camera traseira, mais adequado para fotografar
  um objeto/produto fisico).
- O atributo capture so tem efeito em navegadores mobile (abre a camera direto). No
  desktop/Windows, tanto "Camera" quanto "Importar" abrem o mesmo seletor de arquivos do
  sistema operacional - isso e esperado, nao e bug.
- A foto aparece na listagem (avatar circular em Clientes, thumbnail quadrado em Produtos)
  sempre que photo_url estiver preenchido; senao, cai no fallback de iniciais/icone.
- Coluna photo_url em products foi adicionada via:
  alter table products add column if not exists photo_url text;

## Integracao Asaas (cobranca por inquilino)
- Cada inquilino configura sua PROPRIA chave Asaas em Configuracoes -> Integracoes
  (campos: asaas_key, asaas_env [sandbox|production], asaas_enabled na tabela store_settings).
- A Edge Function supabase/functions/create-boleto/index.ts recebe asaas_key e asaas_env
  no body da requisicao (enviados pelo frontend a partir de storeSettings), com fallback para
  variaveis de ambiente do servidor (ASAAS_API_KEY/ASAAS_ENV) se o inquilino nao configurar.
- Se nenhuma chave estiver disponivel, a function lanca erro pedindo para configurar em
  Configuracoes > Integracoes.
- Apos editar a function, fazer deploy: npx supabase functions deploy create-boleto.

## Integracao Asaas (assinatura da propria OptiFlow - Pix Automatico)
- Diferente da secao anterior: aqui e a OptiFlow cobrando o INQUILINO pela mensalidade do
  sistema (R$99,99/mes), e nao o inquilino cobrando os clientes dele. Usa a chave Asaas da
  PLATAFORMA (conta Otica Evangelista, mesmo CNPJ do dono do OptiFlow), nao a do inquilino.
- Fluxo: PlanosPage.tsx (tela /planos) -> Edge Function create-asaas-subscription (cria
  cliente + autorizacao de Pix Automatico na Asaas, devolve QR Code) -> inquilino paga ->
  Asaas chama o webhook asaas-subscription-webhook -> atualiza tenants (status='ativo',
  plan='assinatura_pix_automatico', mrr_value, next_billing) e a tabela asaas_subscriptions.
- Variaveis de ambiente (Supabase secrets, setar com npx supabase secrets set NOME='valor'):
  ASAAS_PLATFORM_ENV (sandbox|production), ASAAS_API_KEY_PROD, ASAAS_API_KEY_TEST,
  ASAAS_WEBHOOK_TOKEN (precisa ser IGUAL ao token cadastrado no webhook, no painel da Asaas
  em Integracoes > Webhooks).
- Tabelas: asaas_subscriptions (uma linha por autorizacao/tentativa de assinatura, historico)
  e asaas_webhook_events (log de idempotencia, evita processar o mesmo evento da Asaas 2x).
- CUIDADO com a Asaas: na chamada POST /pix/automatic/authorizations, os campos
  paymentCreationMode e retryPolicy vao no NIVEL RAIZ do body, e NAO dentro de
  immediateQrCode. Isso ja aconteceu errado e foi corrigido em 28/08/2026 - se voltar a
  acontecer, a autorizacao ativa normalmente mas as cobrancas mensais seguintes nunca sao
  geradas sozinhas (o erro e silencioso, so aparece no mes seguinte).
- O webhook precisa estar cadastrado E ATIVO no painel da Asaas (Integracoes > Webhooks) -
  ja aconteceu de existir um webhook cadastrado mas desativado, e nada era atualizado no
  banco mesmo com o pagamento confirmado e o dinheiro na conta.
- PlanosPage.tsx espera ate 10 minutos pela confirmacao do webhook (pode demorar alguns
  minutos, nao e instantaneo) antes de mostrar a tela de "ainda confirmando".
- Testado de ponta a ponta em producao em 28/08/2026 (autorizacao real de R$5, cancelada
  logo apos confirmar que o fluxo completo funciona sozinho).
- Apos editar as functions, fazer deploy de cada uma separadamente:
  npx supabase functions deploy create-asaas-subscription
  npx supabase functions deploy asaas-subscription-webhook

## Financeiro - Crediario
- Ao finalizar uma venda no crediario (VendasPage.tsx), o sistema lanca em financial_transactions:
  1. A entrada (se houver) como status: pago.
  2. Cada parcela do crediario como status: pendente, categoria Crediario, com
     due_date da parcela - isso alimenta a aba "Contas a Receber" do Financeiro.

## Importacao de Dados (ImportacaoPage.tsx)
- Aba Clientes usa insert() simples (NAO usar upsert com onConflict - causa falha silenciosa).
- CPF vazio e permitido: indice unico customers_tenant_cpf_unique e PARCIAL
  (WHERE cpf IS NOT NULL AND cpf != ), entao multiplos clientes sem CPF nao conflitam.
- tenantId deve vir SEMPRE de useAuth() (nunca usar fallback hardcoded de tenant_id).

## Workflow de Edicao (Windows/PowerShell)
- O usuario edita arquivos via scripts Python embutidos em heredocs do PowerShell
  (@"..."@ | Out-File ... ; python script.py), pois nao tem o Claude Code com edicao direta.
- Apos editar, sempre rodar: npm run build 2>&1 | Select-String "error" | Select-Object -First 3
  para verificar erros de TypeScript antes de testar no navegador.
- Para ver mudancas no navegador: npm run dev (se nao estiver rodando) + Ctrl+Shift+R.
- ATENCAO: dentro de heredocs do PowerShell com aspas duplas (@"..."@), NAO usar backtick (`),
  pois PowerShell interpreta como escape (ex: `u vira erro de unicode). Usar heredoc de aspas
  simples (@'...'@) para conteudo com backtick, ou evitar backtick.
- Cuidado com escaping: strings com aspas dentro de heredocs as vezes precisam de regex (re.sub)
  com \s* no lugar de espacos literais, pois a formatacao do codigo tem espacamento irregular.
- Ao aplicar arquivos gerados pelo Claude, o padrao e baixar do chat e rodar:
  Copy-Item "$env:USERPROFILE\Downloads\NomeDoArquivo.tsx" -Destination "src\caminho\NomeDoArquivo.tsx" -Force
- O usuario as vezes trabalha em mais de uma maquina (ex: PC principal em C:\Users\computador,
  notebook em D:\optiflow). Sempre confirmar em qual maquina/pasta esta antes de gerar comandos
  de Copy-Item, pois o caminho do Downloads muda.
- Para deploy: o projeto usa Vercel com deploy automatico a cada `git push origin main`
  (nao precisa de nenhum comando de deploy manual). Fluxo padrao:
  git add <arquivos especificos> (evitar `git add .` pra nao subir arquivos .backup_* soltos)
  git commit -m "mensagem"
  git push origin main
  O deploy leva 1-3 minutos; confirmar testando em producao com Ctrl+Shift+R.

## Historico de Correcoes Aplicadas
1. Layout Vendas/OS com Desconto, Entrada e Total separados (saldo devedor correto).
2. Canhoto do carne com nome do cliente, QR code centralizado.
3. Modal "Anexar Receitas" com upload para Supabase Storage.
4. Chave Asaas configuravel por inquilino (Configuracoes > Integracoes).
5. CPF vazio nao bloqueia novo cadastro de cliente.
6. Parcelas do crediario aparecem em Financeiro > Contas a Receber.
7. Correcao do tenant_id na importacao (AuthContext limpa admin_viewing_tenant para nao-admins).
8. Importacao de clientes usa insert simples (sem upsert com onConflict).
9. Remocao do limite de 1000 registros em todas as listagens (fetchAllRows).


## Autenticacao e Seguranca
- profileLoadedRef e resetado no SIGNED_OUT para permitir login com outro inquilino apos logout.
- loadProfile: se user_profiles nao tem tenant_id, faz logout silencioso (supabase.auth.signOut()).
- signIn: apos autenticar, verifica se user_profiles existe e tem tenant_id. Se nao, faz logout e lanca erro "Conta sem acesso ao sistema. Use o painel administrativo."
- Email do Admin (carlosevideo28@gmail.com) so acessa via /admin-login. Nao tem user_profiles, entao e bloqueado no /login normal com mensagem clara.
- Trigger handle_new_user no Supabase cria user_profiles automaticamente para novos usuarios Auth. Se o email do admin for usado no /login, o trigger cria um perfil — deve ser deletado manualmente via SQL: delete from user_profiles where id = '<uid do admin>';
- Site URL no Supabase deve ser https://app.visionproerp.com.br para que emails de reset de senha funcionem corretamente.
- Redirect URLs no Supabase: https://app.visionproerp.com.br/** e http://localhost:5173/**
- IMPORTANTE: o campo role do perfil do Admin em user_profiles precisa ser EXATAMENTE
  'system_admin' (nao 'master' nem outro valor). O AuthContext so preserva o
  admin_viewing_tenant do localStorage quando user.role === 'system_admin'; qualquer
  outro valor faz o sistema apagar esse localStorage e cair de volta no tenant_id
  proprio do perfil do admin, fazendo o Admin "ver como" a empresa errada ao clicar em
  Acessar Loja. Se isso acontecer, corrigir com:
  update user_profiles set role = 'system_admin' where email = 'carlosevideo28@gmail.com';

## CPF
- Campo CPF no cadastro de clientes usa maskCPF() (src/utils/format.ts) para mascarar progressivamente sem padding de zeros.
- formatCPF() e usado apenas para exibicao/banco (dados vindos do banco ou importacao), nunca em onChange de input.

## Cache / Atualizacao
- public/_headers configurado para no-cache no HTML e cache longo em JS/CSS/imagens (Vite gera hash no nome dos arquivos).

## Importacao Centralizada
- Todos os botoes "Importar" foram removidos das paginas individuais (ClientesPage, ProdutosPage).
- Importacao centralizada em /importacao com abas: Clientes, Consultas, Vendas, Crediario, OS, Produtos.

## Carne de Pagamento
- Cabecalho do carne exibe: nome da loja, CNPJ, endereco e telefone (igual ao Instrumento de Divida).
- Variaveis usadas: sCnpj, sAddr, sCity, sState, sPhone (vindas de storeSettings).
- Classe CSS .csi: font-size:10px, color:rgba(255,255,255,.8), margin-top:2px.

## Tenant hotmail (carlosevideo@hotmail.com)
- tenant_id corrigido para Otica Teste (378918f9-34fe-40ad-80c9-240dde5c10fe) via UPDATE em user_profiles.
- Antes estava apontando para Otica Evangelista por engano.


## Sessao 22-23/Jun/2026 - Importacoes e Correcoes

### Paginacao (50 registros por pagina)
Implementada em TODAS as telas: Clientes, Vendas, Crediario, Consultas, OS.
Padrao: estado `pagina` + `POR_PAGINA = 50` + `.slice((pagina-1)*POR_PAGINA, pagina*POR_PAGINA)` no map + botoes Ant/Prox no footer.

### Importacao de Vendas (formato duas linhas)
O arquivo do VisionProERP exporta vendas em duas linhas: linha 1 = cliente/data, linhas seguintes = itens.
Corrigido em ImportacaoPage.tsx: agrupa linhas por cliente (linha com Nome_Cliente inicia novo grupo).
Tipo VendaGrupo criado para acumular itens antes de inserir.

### Vendas sem filtro de data padrao
VendasPage.tsx: dateFrom e dateTo iniciam vazios (antes iniciavam no primeiro dia do mes).
Permite ver todas as 12.635+ vendas sem precisar limpar o filtro.
(Ver tambem Sessao 13/Jul/2026 - a busca por nome/OS/ID agora ignora esse filtro de data.)

### Crediario - Desconto no pagamento
Modal Receber Parcela: campo verde "Desconto (R$)" que subtrai do valor a pagar.
- payForm tem campo desconto: '0'
- total = Math.max(0, p.amount + juros - desconto)
- Valor Recebido atualiza em tempo real ao digitar desconto
- Na lista: exibe paid_amount quando diferente do amount original

### Badge Crediario no menu
Shell.tsx: antes contava so parcelas status='vencida' (que nao existe no banco).
Corrigido para .neq('status','pago').neq('status','cancelado') - conta todas em aberto.

### Dashboard - Parcelas Vencidas
DashboardPage.tsx: antes usava .eq('status','vencida') que nao existe.
Corrigido para .eq('status','pendente').lt('due_date', today).

### Consultas sem limit
ConsultaPage.tsx: removido .limit(100), substituido por fetchAllRows para todos os inquilinos.

### OS - Paginacao
OrdemServicoPage.tsx: adicionada paginacao igual as outras telas.

### Renegociacao de Dividas (CrediarioPage.tsx)
Botao "Renego" em cada parcela nao paga. Modal com:
- Resumo do cliente e total em aberto
- Novo valor total (digitado manualmente)
- Numero de parcelas e data da 1a parcela
- Opcao do que fazer com o carne original (cancelar/quitado/manter)
Cria novo crediario + parcelas. Fundo escuro com blur.

### Conversao de arquivos VisionProERP para OptiFlow
Funcao de leitura de xlsx via zipfile+xml (openpyxl falha com alguns arquivos).
Arquivos convertidos:
- clientes_para_importar.xlsx (3519 clientes)
- receitas_para_importar.xlsx (1152 receitas)
- os_para_importar.xlsx (1603 OS Filial Autazes)
- os_evangelista_para_importar.xlsx (6347 OS Otica Evangelista)
- vendas_autazes_para_importar.xlsx (1605 vendas Filial Autazes)
- crediario_ssOtica_importacao.xlsx (987 carnes ssOtica)
- Carnes para importar.xlsx (36 carnes gerados dos prints do VisionProERP)

### Inquilinos cadastrados
- Otica Evangelista Castanho: tenant 2ca58112-4498-4dfa-b6d1-550630d5c4a4, email oticaevangelistaam@gmail.com
- Josue Neto (Otica Solar / Filial Autazes): tenant 8ac30fca-4663-4bd3-8bca-122d18945443
- Otica Teste (Carlos Eduardo): tenant 378918f9-34fe-40ad-80c9-240dde5c10fe, email carlosevideo@hotmail.com
- Admin: carlosevideo28@gmail.com - SO acessa /admin-login, bloqueado no /login normal

### Seguranca - loadProfile
Se user_profiles nao tem tenant_id: logout silencioso.
Se signIn apos autenticar nao encontra perfil com tenant_id: logout + erro "Conta sem acesso ao sistema."
Trigger handle_new_user cria user_profiles automaticamente - se email do admin logar no /login,
deletar manualmente: delete from user_profiles where id = 'd316d550-8b58-4427-88ab-8b81a41b815d';

## Sessao 25-26/Jun/2026 - Importacoes, DNS, Seguranca e Busca

### Inquilinos atualizados
- Otica Evangelista Altazes: tenant e58b3f3a-683f-4fec-be95-c825220a3b22, email (Marcio Goncalves)
- Otica Solar: tenant 8ac30fca-4663-4bd3-8bca-122d18945443, email oticasolar01@gmail.com (Josue Neto)

### Importacao de Crediario via SQL direto
O sistema de importacao pelo frontend falhava silenciosamente (RLS bloqueava inserts apos certo numero
de requisicoes no plano Micro do Supabase). Solucao definitiva: gerar SQL com todos os dados e rodar
direto no SQL Editor do Supabase (1 chamada ao banco, sem limite de conexoes).

Policies RLS do crediario e crediario_parcelas foram separadas:
- SELECT: isolado por tenant (tenant_id = get_tenant_id())
- INSERT: with check (true) - qualquer autenticado pode inserir (tenant_id vem do codigo)
- UPDATE/DELETE: isolado por tenant

Dados importados:
- Otica Evangelista Castanho: 1048 carnes, 3507 parcelas (SSOtica + VisionProERP)
- Otica Solar: 524 carnes, 1913 parcelas (SSOtica Filial Autazes + VisionProERP)
- Otica Evangelista Altazes: 163 carnes, 585 parcelas (SSOtica + VisionProERP)
Total: 1735 carnes, 6005 parcelas

### DNS - Dominio personalizado no Vercel
Problema: app.visionproerp.com.br apontava para Hostinger (ALIAS @ -> cdn.hstgr.net).
Solucao aplicada na Hostinger (DNS do app.visionproerp.com.br):
- ALIAS @ alterado para: cname.vercel-dns.com
- CNAME app adicionado com valor: ae14de5db47d4049.vercel-dns-016.com (recomendado pelo Vercel)
Resultado: dominio adicionado no Vercel com "DNS Change Recommended" (funciona, mas usa registro antigo).
A partir de agora, todo git push para main atualiza automaticamente o app.visionproerp.com.br.

### Seguranca aplicada
1. Hash SHA-256 nas senhas de funcionarios:
   - Funcao hashPassword() usando Web Crypto API (crypto.subtle.digest) adicionada em:
     AuthContext.tsx, CadastrosPage.tsx, CrediarioPage.tsx
   - Login aceita senha antiga (texto puro) E nova (hash) - migracao gradual sem perder acesso
   - CadastrosPage: ao salvar funcionario, senha e hasheada antes de ir ao banco
   - CrediarioPage: ao verificar senha do operador no recebimento, compara hash

2. Console.logs removidos de producao:
   - CrediarioPage.tsx, ClientesPage.tsx, ImportacaoPage.tsx, VendasPage.tsx
   - Dados sensiveis (CPF, tenant_id, dados de crediario) nao aparecem mais no F12

3. Rota /admin protegida:
   - AdminPanelPage.tsx: useEffect que verifica sessao Supabase ao montar
   - Se nao autenticado, redireciona para /admin-login

4. Arquivos de debug removidos do repositorio:
   - src/utils/debug.py, fix_search.py, fix2.py, fix3.py, fix4.py

5. Catch silencioso corrigido no CrediarioPage:
   - } catch(e) {} substituido por } catch(e: any) { console.error('Erro:', e); }

### Busca por nome de cliente (ClientesPage.tsx)
Problema raiz: search nao estava nas dependencias do useMemo.
Correcoes aplicadas:
1. Adicionado search, cityFilter, dateFrom, dateTo nas dependencias do useMemo
2. Logica de busca reescrita sem depender do import norm (que falhava silenciosamente):
   - norm() definida localmente dentro do useMemo
   - Busca por nome: normaliza acentos e compara com includes()
   - Busca por CPF/telefone: extrai so numeros e compara
   - Nao mistura busca de texto com busca de numero (bug anterior: "adail port 32011"
     so filtrava pelo 32011, ignorando "adail port")

Codigo atual do filtro (ClientesPage.tsx):
  if (search.trim()) {
    const norm = (str: string) => (str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const s = norm(search);
    list = list.filter(c => {
      const somenteNumeros = s.replace(/[^0-9]/g, '');
      return norm(c.name).includes(s) ||
             (somenteNumeros && (c.cpf || '').replace(/[^0-9]/g,'').includes(somenteNumeros)) ||
             (somenteNumeros && (c.phone || '').replace(/[^0-9]/g,'').includes(somenteNumeros));
    });
  }

### Busca sem acento em todo o sistema
Arquivo src/utils/normalize.ts criado com funcao norm().
Aplicado em: CadastrosPage, ProdutosPage, OrdemServicoPage, VendasPage, FinanceiroPage,
AgendaPage, BaixasTab, ConsultaPage, NovaConsultaModal.
(ClientesPage usa implementacao local por confiabilidade - ver acima)

### Commits desta sessao
- 3808f1b: Security: remove console.logs e debug files
- a57ff38: Security: hash SHA-256 senhas funcionarios, protege admin
- 859b688: Fix: adicionar search e filtros nas dependencias do useMemo clientes
- 48b7963: Fix: reescrever busca cliente sem depender de norm import
- 8eff53b: Fix: corrigir logica busca cliente por nome e cpf

## Sessao 26/Jun/2026 - Correcoes RLS e Seguranca

### Policies RLS faltando em varias tabelas
Problema: tabelas com RLS habilitado mas sem nenhuma policy bloqueavam inserts.
Tabelas corrigidas no Supabase:
- funcionarios: policy funcionarios_all (tenant_id = get_tenant_id())
- professionals: policy professionals_all (tenant_id = get_tenant_id())
- suppliers: policy suppliers_all (tenant_id = get_tenant_id())
- audit_log, crediario_backup_20260624, crediario_parcelas_backup_20260624,
  nfe_itens, os_itens, tenant_backups: policy com using(true)
- nfe, stock_movements: policy com tenant_id = get_tenant_id()

### Hash senha funcionario via trigger no banco
Problema: hashPassword() no frontend quebrava o insert por causa do RLS.
Solucao: trigger no banco que faz hash automaticamente antes de salvar.
- Funcao: hash_funcionario_password() usando digest(senha, sha256)
- Trigger: trigger_hash_password BEFORE INSERT OR UPDATE OF access_password ON funcionarios
- Frontend: envia senha em texto puro, banco converte automaticamente
- Login: frontend calcula hash e compara com banco (aceita texto puro para senhas antigas)

## Sessao 26/Jun/2026 - Melhorias e Preparacao para Comercializacao

### Itens tecnicos corrigidos
1. console.log removido de RegisterPage.tsx
2. Confirmacao dupla adicionada no botao Zerar (ClientesPage e ProdutosPage)
3. Limite de 5 tentativas de login (bloqueio 15 min) em AuthContext.tsx via localStorage
4. Verificacao de plano/trial no loadProfile - redireciona para /trial-expirado se expirado ou cancelado
5. npm audit fix - reducao de 9 para 3 vulnerabilidades (xlsx sem fix disponivel)
6. Code splitting no vite.config.ts - bundle dividido em chunks: vendor-react(244KB), vendor-supabase(196KB), vendor-xlsx(421KB), vendor-charts, vendor-ui
7. Paginas de Termos de Uso (/termos) e Politica de Privacidade (/privacidade) criadas (LGPD)
8. Links para Termos e Privacidade adicionados na pagina de login

### Rotas publicas adicionadas
- /termos -> TermosPage.tsx
- /privacidade -> PrivacidadePage.tsx

### Pendencias nao tecnicas (dependem do dono)
- Contrato formal com cada inquilino
- CNPJ ativo para cobranca
- Revisar Termos e Privacidade com advogado se necessario

### Status do sistema apos correcoes
- Funcionalidade: 95%
- Seguranca: 88%
- Limpeza: 98%
- Pronto para venda com clientes conhecidos: SIM
- Pronto para venda aberta ao publico: SIM (com ressalva de contrato formal)

### Receituario Optico - impressao nas consultas do cliente
- Botao Imprimir adicionado em cada consulta na aba Consultas do cliente
- Abre nova aba com receituario formatado e dialogo de impressao
- Formatacao padrao optico:
  - ESF/CIL: sinal obrigatorio (+/-) com 2 casas decimais. Ex: +2,00 / -1,25
  - EIXO: numero inteiro sem sinal com simbolo grau. Ex: 85 graus
  - DNP: 1 casa decimal sem sinal. Ex: 32,5
  - Adicao: 2 casas decimais sem sinal (sempre positivo). Ex: 3,00
- Duas funcoes fmtGrau: uma global (tela) e uma local fg() (receituario impresso)

### Outras correcoes
- Baixas Crediario: policy select adicionada no Supabase
- Baixas Crediario: restrito a role master e cargo Gerente

### DNP correcao final
- DNP na tela de consultas estava sendo chamado sem tipo, usando formato padrao com sinal
- Corrigido: fmtGrau(co.rx_re_dnp,'dnp') e fmtGrau(co.rx_le_dnp,'dnp')
- DNP agora exibe 32,5 sem sinal em toda a aplicacao

### Correcoes desta sessao
- Icone editar data de vencimento de parcela no Crediario
  - Botao calendario ao lado de cada parcela nao paga
  - Abre input de data inline com botoes OK e X
  - Salva diretamente no Supabase sem excluir o carne
- Correcao de inconsistencia nos carnes importados
  - Campo installments estava errado em 350 carnes (Otica Solar) e 81 (Altazes)
  - Corrigido via SQL: UPDATE crediario SET installments = max(parcela)
- Planos atualizados no painel admin:
  - profissional -> Pro (R$ 147/mes)
  - clinica -> Premium (R$ 197/mes)
  - lancamento adicionado (R$ 110/mes)
  - Atualizado em: PLANS, PLAN_LABELS, PLAN_PRICES, PLAN_PRICES_MAP

## Sessao 13/Jul/2026 - Bug do Admin, Login de Inquilino, Reconstrucao de Carnes, Baixar PDF e Foto de Produto

### Bug: Admin "Acessar Loja" abria a empresa errada
Sintoma: ao clicar em "Acessar Loja" em uma empresa no Painel Admin, o sistema abria sempre a
Otica Solar, independente de qual empresa fosse clicada.
Causa raiz: o role do perfil do admin (carlosevideo28@gmail.com) em user_profiles estava
como 'master' em vez de 'system_admin'. O AuthContext so preserva o admin_viewing_tenant
do localStorage quando user.role === 'system_admin' — com qualquer outro valor, essa linha
apaga o localStorage na mesma renderizacao (if (user && user.role !== 'system_admin')
localStorage.removeItem('admin_viewing_tenant')), fazendo o sistema cair de volta no
tenant_id proprio do perfil do admin (que estava preso na Solar).
Correcao: update user_profiles set role = 'system_admin' where email = 'carlosevideo28@gmail.com';
(ver secao Autenticacao e Seguranca acima).

### Bug: login da Otica do Povo falhando ("Invalid login credentials")
Investigacao descartou tenant_id incorreto (estava correto) e usuario nao confirmado
(email_confirmed_at preenchido). Causa mais provavel: senha incorreta. Resolvido resetando
a senha diretamente no banco:
  update auth.users set encrypted_password = crypt('NovaSenha', gen_salt('bf'))
  where email = 'valeriadvideo@gmail.com';

### Reconstrucao de 51 carnes de crediario ausentes
Sintoma: vendas com payment_method='crediario' sem nenhum registro correspondente em
crediario/crediario_parcelas (ex: venda da Rebecca Lima Cabral, Otica Solar).
Diagnostico: 75 vendas do sistema inteiro estavam nessa situacao. Formula de reconstrucao
validada com casos que ja funcionavam: valor da parcela = total / installments (total ja e
o saldo devedor). Vencimento: nao ha como recuperar a data exata combinada com o cliente
(e escolhida manualmente na venda, nao decorre da data da venda) - usado 30 dias apos a
venda como estimativa, com nota no campo notes do crediario pedindo confirmacao com o
cliente e ajuste manual (tela de Crediario ja tem icone de calendario para isso).
Das 75, 51 tinham dados completos (total>0 e customer_id valido) e foram reconstruidas via
SQL direto. As outras 24 (quase todas da Otica Evangelista, entre 01/06 e 19/06/2026) tinham
subtotal/desconto/entrada/total todos zerados - nao sao o mesmo bug, ficaram pendentes de
revisao do dono (possveis vendas de teste ou incompletas).

### Novo utilitario central: src/utils/printDoc.ts
Todas as telas do sistema que geravam impressao abrindo uma janela nova e chamando
window.print() automaticamente foram migradas para um padrao unico: window.open() +
barra fixa no topo com dois botoes, "Imprimir" e "Baixar PDF" (em vez de imprimir sozinho).

Como funciona (abrirDocumentoImprimivel(opts)):
- Recebe { title, filename, css, body, extraScripts?, windowFeatures? }.
- Body deve vir SEM as tags <html>/<head>/<body> - so o conteudo.
- Se o documento tiver mais de uma pagina fisica (ex: carne), cada pagina deve ser
  envolvida em <div class="print-page">...</div>. Sem isso, o documento inteiro vira
  uma pagina unica automaticamente no PDF.
- O botao "Baixar PDF" carrega html2canvas + jsPDF via CDN (cdnjs.cloudflare.com) sob
  demanda, dentro da propria janela do documento - nao precisa de nenhuma lib nova
  instalada no projeto (mesmo padrao ja usado pelo carne para desenhar o QR Code do Pix).
- CSS do utilitario forca #__pd_content e .print-page para width:210mm, garantindo que a
  proporcao capturada pelo html2canvas bata com uma pagina A4 real.
- Ao adaptar uma funcao de impressao existente para esse padrao: remover o
  window.open()/win.document.write()/win.print() manual, extrair o CSS (sem as tags
  <style>) e o HTML do body separadamente, e chamar abrirDocumentoImprimivel({...}) no
  lugar. Scripts extras que precisem rodar apos abrir a janela (ex: gerar QR Code) vao
  no campo extraScripts, usando a funcao __pd_loadScript ja definida internamente pelo
  utilitario para carregar bibliotecas via CDN.

Telas/documentos migrados nesta sessao (13 documentos ao todo, em 5 arquivos):
- VendasPage.tsx: Comprovante, Carne, Instrumento de Divida, Quitacao.
- CrediarioPage.tsx: Recibo parcial (imprimirReciboParcial), Comprovante de parcela
  (imprimirCarneIndividual), Carne completo (imprimirCarneCompleto).
- OrdemServicoPage.tsx: impressao da OS (printOS).
- src/pages/consulta/AtendimentoPage.tsx: Ficha Clinica/Receituario (handlePrint) +
  5 documentos em imprimirDocumento (Atestado, Laudo Optometrico, Declaracao, Termo de
  Autorizacao, Encaminhamento).
- ContratoPage.tsx: Contrato de Servicos (handlePrint).
Pendente/nao verificado: o "Imprimir" do Receituario dentro de ClientesPage.tsx (dentro
da aba Consultas, funcao inline no viewTab==='consultas') ainda usa o padrao antigo
(window.open + win.print() direto) - nao foi migrado nesta sessao.

### Bug: busca de vendas nao encontrava vendas fora do periodo de data selecionado
Sintoma: o filtro de data em Vendas/PDV vem por padrao com "hoje". Ao digitar o nome de um
cliente que so tem vendas em outras datas, a busca nao retornava nada (a venda existia, mas
ficava escondida pelo filtro de data aplicado junto).
Correcao em VendasPage.tsx (funcao filtered, useMemo): quando ha um termo de busca ativo
(search.trim().length > 0), o filtro de dateFrom/dateTo passa a ser IGNORADO - a busca por
nome/OS/ID sempre varre todas as vendas, independente do periodo selecionado na tela. Sem
busca ativa, o filtro de data volta a funcionar normalmente (mostrando so o periodo, com
"hoje" como padrao).

### Foto de Produto (ProdutosPage.tsx)
Adicionados os mesmos botoes "Camera" e "Importar" que ja existiam em ClientesPage, com o
mesmo padrao de salvar a imagem como base64 direto no campo photo_url (ver secao "Foto de
Cliente e Produto" acima). Requereu adicionar a coluna no banco:
  alter table products add column if not exists photo_url text;
A foto aparece como thumbnail quadrado na listagem de produtos, no lugar do icone generico
de caixa, quando o produto tiver photo_url preenchido.
Pendente: a busca de produto no PDV (VendasPage.tsx) e em OrdemServicoPage.tsx ainda nao
mostra a foto do produto nas sugestoes de busca - só a listagem em /produtos foi ajustada.

### Deploy
Commit b824d0d (branch main): "Adiciona botao Baixar PDF em todas as impressoes; corrige
busca de vendas para ignorar filtro de data; adiciona foto em produtos" - 7 arquivos
alterados (6 modificados + src/utils/printDoc.ts novo). Deploy automatico via Vercel
(git push origin main), confirmado funcionando em producao.

## Sessao 17-18/Jul/2026 - Bug critico: cliente pagante bloqueado apos 30 dias

### Bug: Plano e Status dessincronizados bloqueavam cliente ja pago
Sintoma: dois inquilinos pagaram (Pix, comprovante confirmado) e foram liberados manualmente
no Painel Admin, mas apos ~30 dias voltaram a ver a tela de trial expirado. A propria tela
de Admin tambem passou a piscar, caindo na tela de planos ao carregar.
Causa raiz: no Painel Admin, "Plano" e "Status" eram dois campos independentes (dois
<select> separados, cada um chamando updateField isoladamente). A verificacao de bloqueio em
AuthContext.tsx so olhava tenant.plan === 'trial' (ignorava tenant.status). Ao liberar um
cliente, o Status era trocado para "Ativo" mas o campo Plano continuava em "Trial" - o
sistema so parecia funcionar enquanto trial_end_date nao vencia; ao vencer, o bloqueio
disparava mesmo com o cliente pago (Status Ativo).

### Correcao 1 - AuthContext.tsx (rede de seguranca)
A condicao de expirado agora exige status E plan em 'trial' ao mesmo tempo:
  const expired = tenant.status === 'trial' && tenant.plan === 'trial' && tenant.trial_end_date && new Date(tenant.trial_end_date) < new Date();
Assim, mesmo que os campos fiquem dessincronizados de novo no futuro, um tenant com
Status "Ativo" nunca e bloqueado, independente do campo Plano.

### Correcao 2 - AdminPanelPage.tsx (updateField sincronizado)
- Ao mudar o campo Plano para qualquer plano pago (diferente de 'trial' e 'cancelado'), o
  Status e setado para 'ativo' automaticamente, com next_billing +30 dias, e o MRR calculado
  via PLAN_PRICES_MAP - tudo na mesma acao.
- Ao mudar o Plano para 'cancelado', o Status tambem vira 'cancelado' automaticamente.
- Se alguem tentar mudar o Status para 'ativo' manualmente enquanto o Plano ainda esta em
  'trial', a acao e BLOQUEADA com um toast de erro pedindo para selecionar o plano pago
  primeiro (evita repetir o mesmo bug por esse caminho).

### Dados corrigidos retroativamente
Dois tenants estavam com Status Ativo e Plano preso em Trial (MRR contando R$0 errado):
- Otica Solar (tenant 8ac30fca-4663-4bd3-8bca-122d18945443)
- Otica Teste (tenant 378918f9-34fe-40ad-80c9-240dde5c10fe)
Corrigidos via Painel Admin (dropdown Plano alterado para Lancamento - R$110/mes cada).
MRR (Ativos) corrigido de R$ 550,00 para R$ 770,00.

### Confirmado
- Tela de Admin parou de piscar/redirecionar para planos apos as correcoes.
- Trava de bloqueio de ativacao sem plano pago testada e funcionando.

## Sessao 23/Set/2026 - WhatsApp oficial (Meta) ativado na Castanho
- Numero +55 92 7400-6215 (WABA "Otica Evangelista Castanho" 2124840844909179, phone_number_id
  1526138743916926, app Meta "OptiFlow", usuario do sistema "OptiFlow Integracao") ficou 2+ semanas
  "Pendente" porque faltava o passo /register da Cloud API (PIN de 6 digitos da verificacao em duas
  etapas). Registrado via Graph API Explorer em 23/09 -> status "Conectado".
- Verificacao da empresa (CARLOS E DOS S.VIDEO) aprovada em 18/09/2026. Os 9 modelos estao Ativos.
- Castanho: store_settings.wa_phone_id = 1526138743916926 e tenants.whatsapp_canal = 'meta'
  (confirmado no banco em 23/09). As outras oticas continuam em 'evolution'.
- Secret META_WHATSAPP_TOKEN configurado no Supabase em 11/09.
- As Edge Functions whatsapp-manage e send-whatsapp-triggers publicadas sao a versao dual-canal
  (ver Claude outputs/ESTADO_ATUAL_OPTIFLOW.md). Em 23/09 o codigo publicado foi baixado com
  "npx supabase functions download" e copiado para supabase/functions/ - antes disso o repositorio
  tinha a versao antiga so-Evolution (publicar dela apagaria o canal Meta).
- Forma de pagamento cadastrada em 23/09/2026 na conta do WhatsApp (Visa final 9754, padrao),
  faturamento em nome de CARLOS E DOS S VIDEO, CNPJ 51.426.084/0001-60, moeda BRL. Alerta de
  "Nenhuma forma de pagamento valida" sumiu.
- Testes de envio em 23/09 (Graph API Explorer, para o celular do Carlos 5592992779106, wa_id
  559292779106): 1) modelo hello_world logo apos cadastrar o cartao -> "accepted" mas NAO
  entregue; 2) texto livre depois do Carlos mandar "Oi" -> entregue; 3) hello_world de novo
  (com a janela de 24h aberta) -> entregue. Falta confirmar entrega de modelo FORA da janela de
  24h (caso real das mensagens automaticas) - repetir o hello_world em 24/09+ sem mandar "Oi" antes.
- A conta da Meta NAO tem webhook configurado: quando uma mensagem falha, o motivo nao chega a
  lugar nenhum. Se houver falhas de entrega, configurar webhook (campo "messages") para ver os
  status/erros.
- ATENCAO: o CNPJ correto da Otica e 51.426.084/0001-60 (digitos verificadores conferidos). Em
  23/09 a tela Configuracao -> Dados da Loja da Castanho mostrava 51.428.084/0001-60 (invalido),
  que sai impresso em carnes/comprovantes - pedido ao Carlos para corrigir.
- Numero de chip novo (qualquer sistema): NUNCA instalar o app WhatsApp nele; cadastrar na Meta,
  confirmar por SMS, criar PIN em Mais -> Verificacao em duas etapas, e fazer o /register.
- DECISAO 23/09/2026 (Carlos): cada inquilino no plano Meta deve conectar o PROPRIO numero (self-service,
  nome da otica como remetente, coexistencia com o app WhatsApp Business no celular) e TODO custo da Meta
  e pago pelo OptiFlow (embutido na mensalidade) - os inquilinos vieram do SSOtica, que funciona assim;
  pedir cartao ao inquilino esta fora de questao. Caminho: OptiFlow vira Tech Provider na Meta + parceria
  (Multi-Partner Solution) com um Solution Partner/BSP que compartilha linha de credito (Infobip, 360dialog,
  Gupshup, Twilio...) e fatura o OptiFlow. Em andamento: comparativo de BSPs e pedido de propostas.
  Solar/Povo/Autazes continuam como estao ate o botao "Conectar WhatsApp oficial" existir.

## Sessao 25/Set/2026 - Carne sem parcelas (Larissa, Otica Solar)
- Sintoma: venda no crediario com carne criado mas SEM parcelas (Crediario nao mostra o cliente; imprimir
  carne diz "nao foi possivel carregar as parcelas"). Casos: #27459 Maria da Conceicao Kato Medeiros e
  #27480 Mikaele Souza da Silva (ago/2026). Nos dois, as parcelas do Financeiro tambem falharam -> dado
  invalido na lista de parcelas (provavel data apagada/incompleta na lista editavel, que o input date
  devolve como "").
- Correcao (commit 42dfa0a, VendasPage.tsx): finalizeSale monta e confere as parcelas ANTES de gravar
  (problemaNasParcelas: data AAAA-MM-DD valida entre 2020-2100, valor > 0, soma = saldo +-0,05); crediario
  exige cliente selecionado; 2a tentativa no insert; toast mostra o erro real. Financeiro usa a MESMA lista
  (antes o fallback descontava o desconto 2x). CrediarioPage: renegociacao desfaz o carne novo se as
  parcelas falharem (antes cancelava o original e a divida sumia).
- Dados: parcelas das 2 vendas recriadas via SQL (mesmo dia da venda nos meses seguintes, 160,00 x6 e
  148,35 + 5x148,33), com lancamentos em financial_transactions vinculados por crediario_parcela_id e nota
  no carne pedindo confirmacao das datas com o cliente.
- Pendente: 61 carnes vazios duplicados (cliente ja tem outro carne com parcelas); o apagamento em massa
  foi bloqueado pela protecao do Claude Code e fica a criterio do Carlos. Outros 12 vazios sem carne
  substituto ficam para analise. Altazes (vendas 97-113 de 15/06): Financeiro tem
  parcelas "pendentes" desses carnes vazios alem das do carne refeito -> possivel Contas a Receber em dobro.

## Sessao 23/Set/2026 - NFC-e pela Focus NFe (Castanho)
- Focus NFe: empresa CARLOS E DOS S.VIDEO / OTICA EVANGELISTA (CNPJ 51.426.084/0001-60, IE 054583578)
  com certificado A1 valido ate 26/02/2027, NFC-e ligada, CSC ID 000001 (Homologacao e Producao),
  serie 1 / proximo numero 1 nos dois ambientes (confirmar numeracao de Producao com o contador).
- fiscal_config da Castanho criada pela tela NF-e -> Configuracao Fiscal (endereco do CNPJ em Manaus,
  cod. IBGE 1302603, Simples Nacional, ambiente '2' Homologacao) + focus_nfe_token de Homologacao.
- DECISAO do Carlos: a NFC-e NAO e automatica. Cada venda tem o botao "Emitir NFC-e" em Vendas/PDV
  (vira "NFC-e ✓" com link do DANFE quando autorizada). fiscal_config.emissao_automatica_ativa hoje
  significa "integracao Focus ligada" (so mostra o botao).
- emitir-nfce agora versionada em supabase/functions/emitir-nfce. Deploy:
  npx supabase functions deploy emitir-nfce --project-ref fkwamdnstrbvgheosalz
- 1o teste (venda #27630) deu "Erro na validacao do Schema XML" porque o NCM ia em "ncm" (certo:
  "codigo_ncm"). Corrigido em 23/09, falta repetir o teste. Para Producao: trocar ambiente para '1' e o
  focus_nfe_token para o token de Producao, conferir CSOSN (400) e NCM (90049000) com o contador.
- Seguranca (corrigido 24/09): NfePage.tsx carrega fiscal_config por lista explicita de colunas (sem
  focus_nfe_token/certificado_*) e o Salvar nao grava esses campos.
- 23/09 (fim do dia): NFC-e de teste AUTORIZADA (Homologacao, venda #27630, nota 1 serie 1), DANFE abre e
  imprime. Codigo do produto na nota = products.code (ou numero do item). Carlos vai levar ao contador
  (resposta prevista 24/09): regime (Simples x MEI/CRT 4), CSOSN 400 x 102, CFOP 5102/5101, NCM por tipo
  (hoje tudo 9004.90.00), CST PIS/COFINS (hoje 07), IBS/CBS 2026 (CST 000/000001, 0,9%/0,1%), percentual
  Lei 12.741, numeracao da NFC-e em Producao, endereco (nota sai com CNPJ de Manaus mas a loja fica em
  Careiro Castanho - pode exigir filial), crediario como "05 Credito Loja" com entrada em dinheiro,
  CPF sempre ou so quando o cliente pede. Depois: ajustar emitir-nfce e trocar ambiente/token p/ Producao.
- 24/09 RESPOSTAS DO CONTADOR (aplicadas no commit 8f251ae): ME-Simples Nacional (CRT 1); CSOSN 102;
  CFOP 5102 (vende oculos montados p/ todo AM); NCM por produto (products.ncm, campo novo no cadastro,
  padrao por categoria em src/utils/ncm.ts e no emitir-nfce: armacao 90031100 plastico / 90031910 metal /
  90031990 outros; lente vidro 90014000 / outros materiais 90015000; contato 90013000; sol 90041000;
  oculos correcao 90049010; estojo plastico 42023200); oculos completo: discriminar lente e armacao
  como itens separados; PIS/COFINS CST 99; IBS/CBS CST 000 + cClassTrib 000001 corretos, parametrizar
  de verdade p/ Simples a partir de 01/2027; Lei 12.741 pela tabela IBPT (a Focus calcula sozinha pelo
  NCM - conferir se aparece no DANFE); ULTIMA NFC-e EMITIDA = 83 em 04/05/2026 -> em Producao o
  proximo numero e 84 (confirmar a serie); emitir com o CNPJ de Manaus as vendas originadas do endereco
  Padre Francisco 4276 (filial em Castanho e decisao do Carlos); forma de pagamento real de cada venda;
  CPF so quando o cliente pede (janela de emissao pergunta).
- 24/09: nota de teste nº 2 autorizada com CSOSN 102/CST 99/CPF opcional. Na Focus: Producao NFC-e serie 1,
  proximo numero 84 (ultima emitida 83 em 04/05/2026); ligado "(NFe, NFCe) Discrimina impostos" na aba
  Configuracoes da empresa (Lei 12.741 - "Tributos Totais Incidentes" saia em branco). Falta: 1 venda de
  teste p/ conferir os tributos no DANFE e trocar para Producao (ambiente '1' + token de Producao).
- 24/09 ~19h: Castanho virou PRODUCAO (fiscal_config.ambiente='1' + token de Producao via SQL). Proxima
  nota real = nº 84. Nota de teste nº 3 confirmou "Tributos Totais Incidentes" (IBPT) preenchido.
- 24/09 18:33: PRIMEIRA NFC-e REAL AUTORIZADA em Producao - nº 84 serie 1, venda #27627 (Daniel Ribeiro de
  Brito, "Vs Foto Ar" R$ 680,00, Credito Loja, tributos IBPT R$ 227,40). Integracao NFC-e da Castanho
  CONCLUIDA. (Na 1a tentativa o SQL foi rodado com o texto de exemplo no lugar do token -> "Access token
  invalido"; conferir sempre com length(focus_nfe_token)=32 e sem 'COLE%'.)

## Sessao 29/Set-01/Out/2026 - WhatsApp automatico religado, canal por loja, crediario (busca/datas) e check-trial
- WhatsApp automatico ficou PARADO de 06/09 a 29/09: send-whatsapp-triggers tinha sido publicada com verify_jwt=true e o
  cron (pg_cron job 2, */15 12-23 UTC, header x-cron-secret) recebia 401. Corrigido: [functions.send-whatsapp-triggers]
  verify_jwt=false no supabase/config.toml e deploy SEMPRE com:
  npx supabase functions deploy send-whatsapp-triggers --project-ref fkwamdnstrbvgheosalz --no-verify-jwt
- Nova coluna tenants.whatsapp_auto_ativo (default true). Painel Admin tem o seletor "WhatsApp auto: Off/Meta/Evolution"
  por loja. DECISAO do Carlos: quem paga Meta usa Meta, quem paga Evolution usa Evolution. Castanho = Meta; as demais
  = Evolution (ligadas; so enviam quando o QR Code estiver conectado - o robo confere connectionState e pula as
  desconectadas). Conectadas em 29/09: Castanho (teste-otica1) e Solar; Souza ficou em "connecting" (refazer o QR).
- Sem webhook da Meta: "success" no log = aceito pela Meta, nao necessariamente entregue.
- Aviso de risco de bloqueio (numero exclusivo da loja, max 30 msg/dia) na tela Integracoes > WhatsApp Automatico
  para lojas no canal Evolution (WhatsAppAutomatico.tsx).
- Material em Documents\OptiFlow - WhatsApp\: mensagem para as lojas conectarem o QR e guia Tech Provider + BSP
  (360dialog, Gupshup, Infobip, Twilio, Zenvia, Blip, Sinch) com rascunhos de e-mail (nada enviado).
- Crediario (pedido da Valeria, Otica do Povo, 01/10): cliente aparecia em Clientes > Crediario mas nao na tela
  Crediario. Duas causas: (1) ano digitado errado no vencimento (0026 / 2202) - o carne com ano 0026 caia no
  "Arquivo (5+ anos)"; (2) crediario.customer_name fica congelado na venda - se o cadastro do cliente e renomeado
  depois, a busca pelo nome novo nao achava. Correcao (commit c309a8e): CrediarioPage mostra/busca pelo nome ATUAL do
  cadastro e tambem pelo nome antigo do carne (mostra "no carne: ..."), busca sem acento; dataVencimentoValida()
  (crediarioTypes.ts, ano 2020-2100) no editar data, renegociacao e saldo de pagamento parcial; data invalida nao
  arquiva mais o carne. Varredura 01/10: 2 carnes com ano errado (ambos Otica do Povo: Alberto Vieira 0026/0027 e
  Abigail Damares 2202) e 18 carnes com nome diferente do cadastro (7 Castanho, 5 Solar, 4 Povo, 1 Altazes, 1 Teste).
- check-trial (pg_cron job 3, 13h UTC): estava com o header placeholder '<valor do CRON_SECRET aqui>' (401 todo dia).
  Corrigido em 01/10 copiando o segredo do job 2 via cron.alter_job. A funcao virou ALERTA PARA O CARLOS: um e-mail por
  dia (Resend, onboarding@resend.dev -> carlosevideo28@gmail.com) so quando ha loja com status E plan = 'trial'
  vencendo em ate 3 dias. Avisar a propria loja exige dominio proprio no Resend (nao feito).
- 01/10/2026: lembrete de parcela ANTES do vencimento passou de 5 dias para 1 DIA antes (pedido da Larissa/Solar e
  decisao do Carlos, vale para todas as lojas e os dois canais). send-whatsapp-triggers: DIAS_ANTES_LEMBRETE = 1
  (o texto e o modelo da Meta dizem so "vence em <data>", nao precisou de modelo novo). Sequencia atual: 1 dia antes,
  no dia, 5 dias depois, 30+ dias. Tela Crediario: filtro "Vence amanha". Datas do Alberto e da Abigail (Otica do
  Povo) corrigidas via SQL para 2026/2027.
- 01/10/2026 (tarde): PIX NA COBRANCA do WhatsApp (pedido do Carlos: "QR Code junto, como no carne"). Usa a chave Pix
  da loja (store_settings.pix_key, Configuracao > Dados da Loja) e o mesmo pixEMV do carne.
  - Canal EVOLUTION (robo send-whatsapp-triggers e botao "cobrar" do sistema em whatsapp-manage/send_collection):
    manda 1) imagem do QR Code (gerada na propria function com npm:qrcode, endpoint /message/sendMedia) com o texto da
    cobranca na legenda e 2) o codigo "copia e cola" sozinho numa segunda mensagem. Vale para as mensagens de PARCELA:
    1 dia antes, no dia, 5 dias depois e atraso 30+ dias. Sem chave Pix cadastrada, ou se a imagem falhar, segue so o
    texto como antes. Divida de mais de 1 ano (negociacao/negativacao) NAO leva Pix.
  - Botao que abre o WhatsApp manualmente (wa.me, CrediarioPage.abrirWhatsApp): acrescenta o copia e cola no texto.
  - Canal META (Castanho): AINDA NAO - modelo aprovado e fixo; precisa criar/aprovar modelos novos com imagem.
  - Teste sem enviar: POST .../send-whatsapp-triggers?teste_qr=1 com o x-cron-secret (devolve o codigo e o tamanho do PNG).
  - Em 01/10 tinham chave Pix: Castanho, Solar, Povo, Altazes, Mallu, Black Coringa, Laboratorio, Teste. Souza e as
    demais NAO (sem chave = cobranca vai sem Pix).
- 01/10/2026 (fim da tarde): PIX NO CANAL META. Criados via API (function administrativa meta-modelos-pix, so com o
  x-cron-secret: ?acao=status | ?acao=criar) 4 modelos na WABA da Castanho, categoria UTILITY, cabecalho IMAGEM +
  corpo + botao ORDER_DETAILS (o texto do botao TEM que ser "Copy Pix code"): vencimento_proximo_pix,
  vencimento_hoje_pix, vencimento_atraso5_pix, cobranca_atraso_pix - status PENDING em 01/10. O robo ja tenta
  "<modelo>_pix" quando a loja tem chave Pix (sobe o PNG do QR em /{phone_id}/media e manda order_details com
  pix_dynamic_code); se nao estiver aprovado ou falhar, cai no modelo de texto de sempre. Teste (manda de verdade):
  ?teste_meta_pix=<numero>&tenant=<tenant_id>. O botao manual (whatsapp-manage) no canal Meta ainda usa o modelo sem Pix.
  Esses modelos servem para qualquer loja que entrar no canal Meta DENTRO da mesma WABA; em outra WABA precisam ser
  criados de novo (rodar a function com META_WABA_ID da outra conta).
- 01/10/2026 (noite): TELA "MENSAGENS" (caixa de entrada do WhatsApp oficial). Pedido do Carlos: ler as respostas dos
  clientes no canal Meta.
  - Tabela whatsapp_mensagens (migrations/20261001_whatsapp_mensagens.sql): in/out, phone (digitos com 55), texto,
    meta_message_id unico, status, lida. RLS: select/update por tenant; insert so pelo servidor.
  - Edge Function whatsapp-webhook (verify_jwt=false): GET confere META_WEBHOOK_VERIFY_TOKEN; POST grava as mensagens
    recebidas (acha a loja por store_settings.wa_phone_id) e atualiza entregue/lida/falhou das respostas enviadas.
    Se META_APP_SECRET estiver configurado, confere a assinatura X-Hub-Signature-256 (sem ele aceita qualquer POST -
    CONFIGURAR). URL: https://fkwamdnstrbvgheosalz.supabase.co/functions/v1/whatsapp-webhook
  - whatsapp-manage action "send_reply" {phone, text}: texto livre (Meta: so ate 24h apos a ultima mensagem do
    cliente; erro 131047 vira aviso amigavel) e grava a resposta na tabela.
  - Frontend: src/pages/MensagensPage.tsx (rota /mensagens), menu "Mensagens" so para tenants com
    whatsapp_canal='meta', com contador de nao lidas (Shell.tsx). Atualiza a cada 20s.
  - App Meta "OptiFlow" (id 952549707891083) ja inscrito na WABA da Castanho (subscribed_apps, via
    meta-modelos-pix?acao=webhook). FALTA o Carlos: no developers.facebook.com > app OptiFlow > WhatsApp >
    Configuracao, cadastrar a URL acima + token de verificacao e assinar o campo "messages"; e setar os secrets
    META_WEBHOOK_VERIFY_TOKEN e META_APP_SECRET.
  - Teste de 01/10: POST simulado gravou a mensagem na Castanho (apagada depois). Tela so conferida por build.
  - Teste Evolution com Pix para o numero do Carlos: OK (imagem + copia e cola). O Evolution as vezes leva ~60s e
    falha ao subir midia (stream error 503 do WhatsApp) - por isso o limite de 25s com volta para o texto.
- 02/10/2026: webhook da Meta CONFIGURADO. Secrets META_APP_SECRET (conferido valido na Meta) e
  META_WEBHOOK_VERIFY_TOKEN setados pelo Carlos; URL cadastrada no app OptiFlow (Casos de uso > WhatsApp > Etapa 2 >
  Configurar webhooks) e campo "messages" assinado via API (meta-modelos-pix?acao=assinar_messages; conferir com
  ?acao=assinaturas e ?acao=segredo). ATENCAO: o app esta "Nao publicado" - nesse modo a Meta so entrega webhooks
  de teste/administradores; para receber respostas de clientes reais e preciso PUBLICAR o app (decisao do Carlos).
  Dica: Read-Host -MaskInput nao aceitou Ctrl+V (gravou so o caractere 0x16); para colar segredo use Get-Clipboard
  (colar o comando ANTES de copiar o segredo). Depois de trocar secret, redeployar a function para ela enxergar.
- 02/10/2026: tela Mensagens testada pelo Carlos (ida e volta OK; chegou tambem audio de cliente real). Corrigido erro
  falso "Unexpected end of JSON input" no send_reply (insert sem Prefer return=representation). MIDIA: colunas
  whatsapp_mensagens.media_id/media_mime (migrations/20261002...), o webhook guarda o id da midia e a tela tem
  "Ouvir audio / Ver imagem" via whatsapp-manage action get_media (baixa da Meta com o token e devolve base64; a Meta
  guarda a midia ~30 dias; limite 12 MB). Mensagens de midia recebidas ANTES de 02/10 ~10h nao tem media_id (nao da
  para recuperar). A tela funciona tambem no navegador do celular.
- 02/10/2026 (tarde): AVISO NO CELULAR + APP INSTALAVEL.
  - Aviso: quando um cliente responde no WhatsApp oficial, o whatsapp-webhook manda um alerta (texto com nome, trecho
    e link /mensagens) para store_settings.wa_alerta_numero, saindo pelo WhatsApp da loja no Evolution
    (tenants.whatsapp_instance_name). Max. 1 aviso por cliente a cada 10 min; nao avisa se quem escreveu e o proprio
    numero de aviso. Campo "Avisar no WhatsApp" no topo da tela Mensagens. Castanho: configurado com o numero do
    Carlos (92 99277-9106). So funciona em loja que tem os DOIS canais (Meta + Evolution conectado), como a Castanho.
  - PWA: public/manifest.webmanifest, public/sw.js (sem cache, so para permitir instalar), icones em public/icons
    (olho branco em fundo indigo/azul, gerados com PIL), tags no index.html, registro do SW em main.tsx (so producao),
    botao "Instalar no celular" (src/components/InstalarApp.tsx) no rodape do menu lateral - usa beforeinstallprompt
    no Android/desktop e mostra o passo a passo no iPhone; some quando ja esta instalado.

## Sessao 04/10/2026 - Integracao com o Centofin e Castanho como loja do dono
- Castanho (2ca58112-...) virou a LOJA DO CARLOS, sem cobranca: status ativo, next_billing 2099-12-31, mrr_value 0,
  valor_mensal_customizado null (antes: mrr 199.99, personalizado 199.96, next_billing 2026-10-07). Nao conta no MRR.
- INTEGRACAO OPTIFLOW -> CENTOFIN (mao unica): Edge Function centofin-sync (verify_jwt=false, x-cron-secret; pg_cron
  job 4 "centofin-sync", 7,22,37,52 * * * *). Para cada loja com store_settings.centofin_ativo e centofin_chave
  (colunas novas: centofin_ativo/chave/desde/url/ultimo_envio/ultimo_status - migrations/20261004_centofin_integracao.sql)
  manda desde centofin_desde (padrao dia 1 do mes, horario de Manaus): financial_transactions PAGAS sem
  crediario_parcela_id (ext "ft:<id>"), cada crediario_parcelas paga no periodo (ext "parcpg:<id>", "Parcela n/N · Cliente")
  e as parcelas dos carnes criados no periodo (recebiveis no Centofin, com baixa). O Centofin
  (/api/integracao/optiflow/sync, chave "cfn_..." gerada em Centofin > Integracoes, guardada so como hash) faz upsert
  pelo id e apaga o que sumiu. Itens do OptiFlow ficam travados no Centofin. Teste sem enviar:
  centofin-sync?simular=1&tenant=<id>. Tela: Configuracao > Integracoes > Centofin (src/components/CentofinIntegracao.tsx;
  a chave salva nunca volta para a tela). Simulacao de out/2026 da Castanho: 35 lancamentos (R$ 8.987,33) + 1 carne (4 parcelas).

## Sessao 09/10/2026 - Comprovante pelo WhatsApp
- Janela do comprovante de parcela PAGA (CrediarioPage, icone recibo verde), do Termo de Quitacao do crediario e do Termo de Quitacao da venda (VendasPage) tem o botao "Enviar ao cliente no WhatsApp": gera o PDF na propria janela (printDoc.ts, opcao whatsapp) e chama window.opener.__optiflowEnviarComprovante -> whatsapp-manage action send_document.
- Evolution: /message/sendMedia (document). Meta: sobe o PDF em /{phone_id}/media e manda document direto (janela de 24h); fora da janela usa o modelo comprovante_pagamento (HEADER DOCUMENT + corpo {{1}} nome, {{2}} loja, {{3}} descricao), criado em 09/10 via meta-modelos-pix?acao=criar_comprovante (PENDING na criacao).
- O envio fica registrado em whatsapp_mensagens (tipo document) e aparece na tela Mensagens.

## Sessao 13/10/2026 - NFC-e emitidas sem clicar (Castanho)
- Contadora viu R$ 15.240 em NFC-e de setembro na Sefaz (notas 84-97). 84 foi o teste do Carlos (24/09); 85-88 (25/09) e 89-97 (30/09) sairam no MESMO minuto de cada venda, sem ninguem clicar: um computador da loja estava com a pagina de Vendas aberta desde a versao antiga (16-23/09, commit 63738f8) que emitia sozinha ao fechar a venda. Depois de 30/09 nenhuma nota (26 vendas sem nota).
- Nota 96 (Francinildo, R$ 1.380) e DUPLICADA: venda apagada e refeita 3 min depois (nota 97). Vendas reais com nota: R$ 13.860. Nenhuma foi no cartao (12 crediario + 1 dinheiro).
- Trava (commit 59f572a): emitir-nfce recusa action=emitir sem o campo incluir_cpf (so a janela "Emitir NFC-e" manda) - pagina antiga aberta nao consegue mais emitir.
- Lista para a contadora: Documents\Centofin\Centofin - Contador\NFC-e setembro 2026 - conferencia.csv. Cancelamento/ajuste da 96 fica com a contadora (prazo de cancelamento de NFC-e ja passou).

## Sessao 16/10/2026 - Contas a Receber com parcelas ja pagas (todas as lojas)
- Pedido da Mayana (Altazes): "clientes que ja pagaram aparecem como se nao tivessem dado baixa". O Crediario estava
  certo; o problema era o Financeiro > Contas a Receber: lancamentos "pendente" criados nas vendas de jun-set/2026 SEM
  crediario_parcela_id (antes do vinculo existir) nunca recebiam baixa quando a parcela era paga.
- Correcao via SQL em todas as lojas (backup em financial_transactions_backup_20261016, 2216 linhas): cada lancamento
  foi casado com a parcela (nome do cliente + numero da parcela + valor, desempate pelo vencimento). Parcela paga com
  lancamento pago ja existente -> o pendente (duplicado) foi apagado; parcela paga sem lancamento -> virou pago com a
  data/valor/forma da parcela; parcela em aberto -> ganhou o vinculo (proximas baixas atualizam sozinhas). Lancamentos
  de carnes refeitos (mesmo vencimento, parcela ja com lancamento) foram apagados. Sobraram 133 sem par claro (nome do
  cliente mudou ou valor diferente) - revisar manualmente se aparecer reclamacao.
- 3 parcelas tinham o recebimento lancado 2-3x no Financeiro (clique duplo em Confirmar Baixa): copias apagadas (backup
  em financial_transactions_dup_backup_20261016) e CrediarioPage ganhou trava por useRef (payingRef) no handleConfirmPay.
- Letra maior na tela da Mayana: nada mudou no sistema; orientado Ctrl+0 (zoom do navegador).

## Sessao 19/10/2026 - Renegociacao identificada na baixa
- Carne de renegociacao = crediario.notes 'Renegociacao:<id do carne original>' (ja era assim). Agora CrediarioPage carrega
  notes e marca Parcela.renegociacao: selo "🔁 RENEGOCIAÇÃO" na lista de parcelas, aviso no topo da janela Receber
  Parcela, recibo "Recibo de Pagamento de Parcela · Renegociação" e descricao do Financeiro "(renegociação)".
- baixas_log.renegociacao (boolean, coluna nova via SQL; 2 baixas antigas marcadas retroativamente) -> selo em
  Baixas (BaixasTab) e no historico de pagamentos do cliente (ClientesPage). Em 19/10 havia 5 carnes renegociados.
- 19/10 (cont.): renegociacao tambem reconhecida pelo NOME do cliente/carne com "RENEGOCIA" (sistemas antigos criavam um
  cadastro "FULANO (RENEGOCIAÇÃO)"): Solar tem 218 cadastros assim (112 com carne) e Altazes 224 (nenhum com carne).
  baixas_log marcadas retroativamente (11 no total). Caso Edimilson de Souza Brandao (Solar): o cadastro "(RENEGOCIAÇÃO)"
  (CPF 444.525.352-91) ficou sem carnes; os carnes estao no cadastro sem CPF (8x R$ 2.120 importado VisionProERP + 7x
  R$ 1.260 venda de 25/09) e ha um carne importado duplicado vazio (b8c2d0f0). Carlos confirmou: o 8x (9522def1) e a
  renegociacao. Feito via SQL (backup em merge_clientes_backup_20261019): tudo passou para o cadastro com CPF (renomeado sem
  "(RENEGOCIAÇÃO)"), o outro ficou inativo "(duplicado - juntado em 19/10)", carne 8x com notes 'Renegociacao:VisionProERP...'
  e o carne vazio b8c2d0f0 cancelado (nao apagado).

## Sessao 30/10 e 03/11/2026 - Login unico do Admin e mensagens repetidas no WhatsApp
- Admin (carlosevideo28@gmail.com) entra pela tela /login normal e vai direto para /admin. "Sair" do admin e
  qualquer acesso ao admin sem sessao voltam para /login; /admin-login so redireciona para /login.
- BUG GRAVE (03/11, Larissa/Otica Solar): o registro do envio (whatsapp_triggers_log) falhava calado e o robo
  repetia a mesma mensagem a cada 15 min (um cliente recebeu 131 cobrancas de 26 a 28/10; aviso de exame 10x
  em 03/11). Causas: (1) retorno_exame, aviso_negativacao e negociacao_debito_antigo fora do CHECK de
  trigger_type (migration 20261103_triggers_log_tipos.sql); (2) UNIQUE (tenant_id, trigger_type, reference_id)
  + insert com ignore-duplicates: o reenvio da cobranca de atraso nunca ficava registrado.
  Correcao em send-whatsapp-triggers/logTrigger: upsert (on_conflict + merge-duplicates, atualiza sent_at) e,
  se o registro falhar, a execucao PARA (throw) em vez de seguir mandando. Ao criar um trigger_type novo,
  incluir no CHECK da tabela.
- Regras combinadas com o Carlos (03/11): no maximo UMA mensagem automatica por cliente por dia (todos os
  tipos somados); cobranca de atraso (30-365 dias) e UMA por cliente com todas as parcelas juntas, a cada 15
  dias (registro na parcela mais antiga); avisos de vencimento continuam 3 (1 dia antes, no dia, +5 dias).
- Para auditar o que saiu de verdade pelo Evolution: Postgres do container evolution-postgres-1 no VPS
  (tabelas "Message"/"Instance", instancia optiflow-<tenant_id>, key->>'fromMe').

## Sessao 13/11/2026 - Baixar Excel nas impressoes de Lentes por grau
- printDoc.ts (abrirDocumentoImprimivel) ganhou a opcao `excel: { filename, planilhas? }`: mostra o botao verde-escuro
  "Baixar Excel" ao lado do "Baixar PDF". O .xlsx e montado no app principal (import dinamico de 'xlsx'); a janela do
  documento chama window.opener.__optiflowExcel[id](). Com `planilhas` a tela define linhas/celulas (numero, texto ou
  { f: formula, z: formato }), mesclas e larguras; sem `planilhas`, cada <table> do documento vira uma aba
  (numeros com virgula ficam como texto). Pronto para outras impressoes, mas so ligado em Lentes por grau.
- LentesGradePage.tsx (planilhaExcel): "Imprimir" e "Folha de contagem" baixam Lentes_<LENTE>_estoque|contagem_<dd-mm-aaaa>.xlsx
  com o layout da tela: titulo "<LENTE> — ESTOQUE|CONTAGEM" + data; MF = linhas ESF, colunas Adicao com R/L mescladas;
  VS = dois blocos (esferico positivo/negativo) com colunas CIL; ESF como numero (formato +0,00); TOTAL = SUMIF(>0).
  Contagem sai com as casas em branco (o TOTAL soma o que for digitado). Testado no Excel: totais iguais a tela (MF 963, VS 1357).

## Sessao 24/11/2026 - Botao "Contestar comprovante" (Respostas da cobranca)
- Caso real: Rosileia (Castanho) mandou o comprovante de um Pix da irma Mariane, que ja tinha sido usado para dar baixa
  na parcela da propria Mariane (so entrou 1 Pix).
- src/pages/crediario/ContestarComprovante.tsx (BotaoContestar), ligado em RespostasCobranca.tsx so no grupo
  "Disseram que pagaram", ao lado de Ver/Anexar comprovante (fora de "Ja dei baixa"/"Nao pagou", pedido do Carlos).
  Janela com motivo (Pix de outra pessoa / nao caiu na conta / valor menor / outro) e mensagem editavel que cita a
  parcela em aberto MAIS ANTIGA do cliente (crediario_parcelas com crediario!inner(customer_id)). "Enviar e voltar a
  cobranca" manda por whatsapp-manage send_reply e marca a resposta como nao_pago; se o envio falhar, pergunta se marca
  mesmo assim. Testado na tela sem enviar.

## Sessao 30/11/2026 - Consultas: pedidos do Marcos Nain (The Opto, so consultorio) - valem para todas as contas
- Ficha Clinica impressa (AtendimentoPage.handlePrint): sai TUDO que foi preenchido (src/pages/consulta/fichaExames.ts,
  htmlExames; campo em branco fica de fora). Cada exame e um div.bloco e PAGINAR_FICHA (extraScripts) divide em folhas A4
  (.print-page) - sem isso o "Baixar PDF" espremeria tudo em 1 pagina. Exame novo na tela = incluir tambem no htmlExames.
- Tonometria: lista de tipos (Transpalpebral, Goldmann, Sopro, iCare, Outro = texto livre). Coluna nova
  consultations.tono_tecnica (migrations/20261130_consulta_tono_tecnica.sql, APLICADA em 30/11); vazio = Transpalpebral.
- Formas de pagamento (formasPagamento.ts): sem nenhuma ATIVA em clinic_payment_methods, mostra Dinheiro/Pix/Debito/Credito
  (nao grava nada); com alguma ativa, so as da clinica. Ajustes ganhou o tipo Debito, que depende de
  migrations/20261130_formas_pagamento_debito.sql (CHECK do banco so aceitava dinheiro/pix/credito) - APLICADA
  em 30/11 com o OK do Carlos.
- Foto do paciente (FotoPaciente.tsx: Camera/Importar, reduz para 600px JPEG antes de gravar em customers.photo_url) em
  Nova Consulta > Cadastrar novo e em Pacientes > ficha > Editar dados. A tela Clientes nao aparece para so consultorio.
- Testado em 30/11 na Castanho com o cliente TESTE: tipo da tonometria salva e reabre (lista e "Outro"), ficha real com 19
  secoes = 4 folhas no PDF, foto salva/reabre/remove na ficha, formas padrao sem cadastro. Na Castanho so aparece
  "Pix na consulta" (unica forma ativa dela) e Tonometria/Biomicroscopia estao desligadas em Avaliacoes.
- 03/12/2026 (Marcos Nain): "Imprimir Prontuario" (ProntuarioPage) so trazia cadastro + ultima receita + lista. Agora,
  depois da lista, sai CADA consulta (menos canceladas, mais nova primeiro) completa: fichaExames.htmlConsultaCompleta(linha
  do banco) = anamnese + htmlExames + RX final + "Receita (registro importado)" (campos antigos re_esf_longe..., adicao,
  re_dnp, altura, dp, notes, das 8.768 consultas importadas) + lentes de contato + DX. Folhas A4 com PAGINAR_FICHA.
  Testado com uma linha inventada contendo todas as colunas da tabela (so ficam de fora id/nome/profissional/status).
- 03/12/2026: topo do atendimento (AtendimentoPage) mostra "Idade: X anos" na DATA DA CONSULTA, pela customers.birth_date
  (passe o mouse = data de nascimento). Sem data: "sem data de nascimento"; nascimento igual/depois da consulta: "confira a
  data de nascimento" (caso Fernando, The Opto). A idade calculada tambem preenche os documentos se o campo Idade estiver vazio.

## Telas limpas (pedido do Carlos, 06/12/2026, vale para todos os projetos)
- As telas não podem ficar poluídas: uma ação principal por tela, poucas abas (até 4 ou 5), função nova entra num lugar
  que já existe, cor só para problema, uma linha de texto no máximo. Regra completa em `~/.claude/CLAUDE.md`.

## Sessao 07/12/2026 - Admin "Acessar Loja" agia pela loja do PROPRIO perfil (Otica Solar)
- Caso: em 06/12 22:48 o Admin (carlosevideo28, role system_admin, user_profiles.tenant_id = Otica Solar) abriu a The Opto
  pelo "Acessar Loja" e enviou um atestado pelo botao WhatsApp: saiu pelo WhatsApp da SOLAR ("Aqui e da Otica Solar"),
  para o numero da propria The Opto. As Edge Functions pegavam a loja de user_profiles.tenant_id, nao a loja aberta.
  Unico envio assim no log (whatsapp_mensagens.enviado_por = 'Admin OptiFlow').
- Correcao: src/lib/supabase.ts (fetch do cliente) poe admin_tenant_id = localStorage admin_viewing_tenant no corpo JSON
  de toda chamada /functions/v1/. whatsapp-manage, emitir-nfce, create-boleto, ler-envelopes e ler-extrato: se o perfil
  e system_admin, usam admin_tenant_id (uuid) e, sem ele, RECUSAM (403 "Abra a loja pelo Painel Admin"). Para os demais
  usuarios o campo e ignorado. create-asaas-subscription ja bloqueava (exige perfil.tenant_id = tenant_id).
- Funcao nova que descobre a loja pelo perfil: aplicar a mesma regra (ver o bloco "07/12/2026" em whatsapp-manage).

## Sessao 13/12/2026 - Consulta em dobro na The Opto
- Fluxo do Marcos: "Nova Consulta" (NovaConsultaModal: poe na Fila com valor/pagamento, procedure_type 'Consulta') e
  depois Pacientes > "Atender" (PacientesTab: SEMPRE inseria outra consulta, procedimento "Atendimento"), onde ele faz o
  exame. Resultado: 35 pares no mesmo dia (consulta da fila com valor e 23 lancamentos em clinic_financial_entries, sem
  exame; consulta "Atendimento" com o exame, sem valor). Financeiro nao dobrou.
- Correcao: PacientesTab.abrirAtender abre a consulta que o paciente ja tem HOJE (nao cancelada, a mais nova) em vez de
  criar outra; so abre a janela de profissional/procedimento quando nao ha nenhuma.

## Sessao 14/12/2026 - Financeiro reorganizado (pedido do Carlos: "organizar da forma que eu entenda")
- FinanceiroPage: os 3 quadros (Saldo do mes / A receber em <mes> / A pagar em <mes>) SAO o menu (sem abas nem
  botoezinhos). Quadros mostram atrasado + o que vence ate o fim do mes. A receber/A pagar = lista sem tabela em partes
  que abrem: Atrasadas · Vencem no mes · Proximos meses · Ja pagas no mes; linha = nome, "vence 20/12 · daqui a 6 dias",
  valor, "✓ Paguei/Recebi" (parcela do crediario: "baixa no Crediario"); tocar no nome abre o lancamento (Excluir fica
  dentro da janela). Um botao so de anotar ("+ Lancar"). ?aba=pagar|receber abre a lista (aviso "Ver contas" do Inicio).
- Contas fixas (DespesasNovo.ContasFixas): uma linha que abre; cada conta com Alterar e Excluir; "pausar" virou a opcao
  "Pausada" dentro do Alterar. Excluir apaga a conta fixa + as contas dela em aberto (as pagas ficam; conta_fixa_id nao tem FK).
- Lancamentos: busca (em todos os meses) + setas ‹ mes ›; tipo/situacao em "Filtros"; 4 colunas; cor so no vencido.
- Fluxo de caixa REMOVIDO. Resultado do mes foi para a Saude da loja (linha que abre; ResultadoMes semSaude);
  ?aba=resultado redireciona para /saude. "Mais opcoes": Resumo por categoria, Ler extrato, Exportar, Despesa detalhada.
- Caixa do dia (CaixaDoDia.tsx, tambem em Vendas): saida so entra se category 'Saida de caixa' ou paga em dinheiro; contas
  pagas pelo banco viram uma linha "nao entram no caixa" (antes deixavam o Saldo do dia vermelho).
- BUG de data corrigido: totais do mes e "pago em" usam diaManaus(paid_at) (paid_at e UTC; depois das 20h caia no dia/mes
  seguinte). Tambem em despesas.despesasDoMes.
- Conferido no navegador local (dados reais, so olhando). AINDA NAO PUBLICADO (aguarda o ok do Carlos).
- 14/12/2026 (cont.): aba Relatorios > Baixas Crediario (BaixasTab.tsx): antes mostrava so as ULTIMAS 200 baixas
  (parecia que comecava em 09/11). Agora: setas do mes + "Periodo" (De/Ate), carrega tudo do periodo (fetchAllRows,
  created_at pelo dia local), total "N baixas · R$ X recebido", botao "Imprimir / Baixar" (printDoc com Excel; nome da
  loja no topo). Sairam "Atualizar" e as colunas Saldo/Tipo (parcial aparece embaixo do valor pago). PUBLICADO.

## Sessao 14/12/2026 (cont.) - Crediario e Feirao organizados (pedido do Carlos: telas limpas) - PUBLICADO
- Financeiro reorganizado (commit 4e9b531) e Relatorios > Baixas Crediario com periodo/imprimir (commit 6d16ba9): publicados.
- Crediario: 7 abas viraram 4. "Hoje" (so cobranca nova; abre nela) = RespostasCobranca + LigarHoje + Corrigir telefones
  (linha que abre) - crediario/CobrancaHoje.tsx. "Parcelas" abre em "Recentes" (atraso ate 90 dias + vence nos proximos 30;
  busca/datas/status ignoram); cartoes A receber (em dia) / Atrasado (ate 1 ano) / Recebido no mes + linha da divida
  antiga; filtros em "Filtros"; linha da parcela = Dar baixa + WhatsApp + menu "⋯" (cobrar robo, alterar valor/data,
  carne, quitacao, renegociar, desfazer, excluir). "Dividas antigas" = Para negativar | Mais de 5 anos. "Resultado" =
  3 numeros + "Ver detalhes" (PainelCobranca) com a linha "Acordos sem entrada: X de Y pagaram a 1a parcela".
- Numero do menu Crediario (Shell.tsx): era todas as parcelas em aberto (2.962); agora vencem hoje + respostas pendentes +
  acordos esperando Pix.
- Feirao: os 50%/30% a vista JA existiam (decisao de 11/11, sobre o valor original). Aviso no balcao
  (crediario/AvisoFeirao.tsx, rpc cobranca_oferta, ate FIM_FEIRAO 2026-12-31) na ficha do cliente, Vendas e OS.
  Acordos: so Conversar / Mais / Pagamento recebido; "esperando o cliente escolher" virou numero + "ver nomes".
- Ligar hoje (migrations/20261214_ligar_hoje_pix_vencido.sql, APLICADA 14/12 com o ok do Carlos via
  `npx supabase db query --remote --yes -f`): acordo aguardando_pagamento com Pix vencido entra com prioridade 2
  "Aceitou o acordo e não pagou o Pix" (nada marca acordo como 'expirado'); "pagou parte" vem antes na mesma prioridade.
- Nao feito (decisao do Carlos): reenvio da oferta em 24/12 aos ~330 que nao responderam (custo por mensagem; o sistema
  nao guarda se a oferta foi lida).
- Dado de 14/12: dos 4 acordos sem entrada fechados, so 1 pagou a 1a parcela (3 vencidas).
- ULTIMO AVISO DO FEIRAO (ok do Carlos 14/12): cobranca-acordo?acao=lembrete (&simular=1, &limite=50) reenvia o modelo
  oferta_acordo_feirao com os valores do dia a quem LEU a 1a oferta (whatsapp_mensagens.status='read') e segue 'ofertado';
  pula PARAR, quem nao deve mais, resposta pendente e quem ja recebeu mensagem automatica no dia; marca
  cobranca_acordos.obs='lembrete_feirao' (1 vez); grava "[ultimo aviso do Feirão...]" em whatsapp_mensagens. Funcao
  PUBLICADA 14/12. Cron (migrations/20261214_feirao_ultimo_aviso_cron.sql, APLICADA): feirao-ultimo-aviso-15/16/17,
  15, 16 e 17/12 as 9h10 Manaus, 50 por dia (era 24/12; o Carlos pediu para adiantar). Simulacao 14/12: 132 candidatos, 124 receberiam. Depois de 31/12 nao manda.
- TRAVA DO FIM DO FEIRAO (14/12, ok do Carlos): cobranca-acordo nao manda oferta depois de VALIDADE (2026-12-31) - no
  lote diario (devolve feirao_acabou) e no ofertar de 1 cliente; o lembrete ja tinha a trava. PUBLICADA. Simulacao do lote
  em 14/12: 0 candidatos novos (todos os clientes elegiveis ja receberam a oferta).

## Sessao 29/12/2026 - Modelo proprio de receita e ficha (The Opto)
- Marcos Nain mandou o modelo (receituario 1 folha + ficha clinica 3 folhas). src/pages/consulta/modeloFaixa.ts
  (receituarioFaixa, fichaFaixa) + logo em public/modelos/the-opto-logo.png. Vale para "Imprimir Receita"/"Receita de oculos" e
  "Imprimir"/"Ficha clinica" (AtendimentoPage) SO na conta com clinic_settings.ficha_layout.modelo_impressao (jsonb:
  nome 'faixa', cor, logo, frase, frase_autor, contato, endereco, calcular_perto). Sem a chave = documentos de sempre.
  Ligar/desligar: Claude outputs/modelo_the_opto/ligar_modelo_the_opto.sql.
- Tipo de lente e tratamento sao texto livre: lerTipoLente/lerTratamento marcam os quadradinhos; o que sobra sai escrito
  ("Outro: Max lux..."). Exames preenchidos que o modelo nao tem viram a folha "Exames complementares". Texto longo encolhe
  o espacamento da folha (--k) para caber no A4. PERTO: calcular_perto=true (The Opto) = esferico de longe + adicao, mesmo cil/eixo; a DNP de perto sai com traco.
- 29/12 (cont.): atestado, laudo, declaracao, termo, encaminhamento (documentoFaixa), prontuario (prontuarioFaixa) e a receita
  do Historico tambem saem no modelo, so na conta com a chave; textos legais iguais. Prontuario/Historico leem o modelo por
  useModeloDoc.ts. Diferencas so no modelo: atestado usa a HORA DA CONSULTA (o antigo usa a hora da impressao) e o laudo, sem
  acuidade preenchida, puxa a AV do RX Final para a coluna C/C. Tabela maior que a folha continua na seguinte (AJUSTAR).
- 30/12 (retorno do Marcos): a ficha do modelo saia com TODOS os quadros, mesmo vazios. Agora fichaFaixa imprime so exame e
  linha preenchidos, em quantas folhas precisar (1 no caso comum). A assinatura (.bloco.fim) nunca fica sozinha numa folha.
