// Configuração do site do Japan Cell Reparos (vendas, área da loja e painel).
// A chave abaixo é a "publishable" do Supabase: pode ficar pública. NUNCA coloque a service key aqui.
window.JC_CONFIG = {
  supabaseUrl: 'https://bygepjyfvaxaqegmiupk.supabase.co',
  supabaseKey: 'sb_publishable_FKRkdOA4oprI3XqKZ1mNlg_IJfBRsOr',
  publicUrl: 'https://luanullmann.github.io/info3dcartuchos/japancell'
};
window.JC_SITE = {
  whatsapp: '5521993731181',          // WhatsApp de vendas e suporte (com 55 e DDD)
  suporteNome: 'Luan Ullmann',
  // 'testes' = fase de testes com lojas convidadas (sem preços, botão "Quero participar").
  // 'vendas' = página de vendas normal com planos e preços.
  fase: 'testes',
  versao: '1.2.0',
  // Link do instalador (o npm run release atualiza sozinho). Release com a tag japancell-<versão>.
  download: 'https://github.com/luanullmann/info3dcartuchos/releases/download/japancell-1.2.0/JapanCell-Reparos-Setup.exe',
  // Preços dos planos (texto livre). Deixe '' para mostrar "Consulte no WhatsApp".
  precos: { mensal: '', trimestral: '', anual: '' }
};
