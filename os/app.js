import { criarBanco, STATUS, soDigitos, comprimirFoto, formatarCNPJ } from "./dados.js?v=1797517954";
import { termoHTML, gerarPDF, baixar, compartilharPDF, podeCompartilharArquivo, nomeArquivo, ajustarNaTela } from "./termo.js?v=1797517954";

const raiz = document.getElementById("raiz");
let banco, loja;
const filtro = { status: "ativas", busca: "" };

// ------------------------------------------------------------ utilidades
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const reais = (n) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const numero = (s) => Number(String(s ?? "").replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")) || 0;
const data = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "");
const dataHora = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const tag = (st) => `<span class="tag ${STATUS[st]?.cor || "cinza"}">${esc(STATUS[st]?.nome || st)}</span>`;
const total = (os) => (os.itens || []).reduce((s, i) => s + numero(i.valor), 0);
const linkCliente = (os) => new URL(`cliente.html?t=${os.token}`, location.href).href;
const linkTermo = (os) => new URL(`termo.html?t=${os.token}`, location.href).href;
const TEM_TERMO = ["conserto", "pronta", "entregue"];
const ACESSORIOS = ["Cabo de força", "Cabo USB", "Fonte", "Tanques com tinta", "Cartuchos", "Caixa"];

function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast";
  t.setAttribute("role", "status");
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}

function telefoneWhats(w) {
  let d = soDigitos(w);
  if (!d) return "";
  if (d.length <= 11) d = "55" + d;
  return d;
}

function montarWhats(whatsapp, texto) {
  return `https://wa.me/${telefoneWhats(whatsapp)}?text=${encodeURIComponent(texto)}`;
}
function abrirWhats(whatsapp, texto) {
  window.open(montarWhats(whatsapp, texto), "_blank", "noopener");
}
// Abre a aba no clique (mantém o "gesto" do usuário) e preenche depois do await,
// senão o navegador abre o WhatsApp sem a mensagem.
function abrirZapDepois(whatsapp, gerarTexto) {
  const win = window.open("", "_blank");
  return (os2) => {
    const url = montarWhats(whatsapp, gerarTexto(os2));
    if (win && !win.closed) win.location.href = url;
    else window.open(url, "_blank");
  };
}

// Nome "RENATA SILVA" -> "Renata"; modelo "EPSON L3150" -> "Epson L3150"
function primeiroNome(n) {
  const p = (n || "").trim().split(/\s+/)[0] || "";
  return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : "";
}
function bonito(t) {
  return (t || "").trim().split(/\s+/).map((w) =>
    /\d/.test(w) || w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}

// Cabeçalho e rodapé com os dados da loja (WhatsApp: *negrito*, _itálico_)
function cabecalhoLoja() {
  return `*${loja.nome}*` + (loja.cnpj ? `\nCNPJ ${loja.cnpj}` : "");
}
function rodapeLoja(tecnico) {
  const l = [];
  if (tecnico) l.push(`🔧 Atendimento: ${tecnico}`);
  if (loja.endereco) l.push(`📍 ${loja.endereco}`);
  if (loja.whatsapp) l.push(`📞 WhatsApp ${loja.whatsapp}`);
  l.push("_Qualquer dúvida, é só responder esta mensagem._");
  return l.join("\n");
}

function saudacaoHora() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "Bom dia";
  if (h >= 12 && h < 18) return "Boa tarde";
  return "Boa noite";
}
// "sua impressora", "seu notebook"... conforme o tipo do aparelho
function aparelhoArtigo(tipo) {
  const t = (tipo || "").toLowerCase();
  if (!t || t.includes("impressora")) return "sua impressora";
  if (t.includes("multifuncional")) return "sua multifuncional";
  if (t.includes("notebook") || t.includes("computador")) return "seu " + t;
  if (t.includes("celular") || t.includes("tablet") || t.includes("monitor")) return "seu " + t;
  return "seu " + t;
}

function mensagem(os) {
  const nome = primeiroNome(os.cliente_nome);
  const ola = `${saudacaoHora()}${nome ? ", " + nome : ""}! Tudo bem?`;
  const ap = bonito(os.modelo) || os.tipo || "impressora";
  const oAp = aparelhoArtigo(os.tipo);
  const rotuloAp = os.tipo || "Impressora";
  const osn = `*Ordem de serviço nº ${os.numero}*\n${rotuloAp}: ${ap}${os.serie ? ` · série ${os.serie}` : ""}`;
  const link = linkCliente(os);
  const sep = "━━━━━━━━━━━━━━";
  const partes = [cabecalhoLoja() + "\n" + sep, ola];

  switch (os.status) {
    case "aprovacao": {
      partes.push(`O orçamento d${oAp.startsWith("sua") ? "a " + oAp.slice(4) : "o " + oAp.slice(4)} está pronto.\n\n${osn}`);
      if (os.laudo) partes.push(`*Diagnóstico*\n${os.laudo.trim()}`);
      const itens = (os.itens || []).filter((i) => (i.desc || "").trim())
        .map((i) => `• ${i.desc.trim()}: ${reais(numero(i.valor))}`).join("\n");
      partes.push(`*Orçamento*\n${itens}\n*Total: ${reais(total(os))}*` +
        (os.garantia_dias ? `\nGarantia: ${os.garantia_dias} dias no serviço` : ""));
      partes.push("*Formas de pagamento*\n" +
        (loja.pix_chave ? "• Pix, pelo link abaixo\n" : "") +
        "• Cartão de débito ou crédito, direto na loja, na retirada" +
        (loja.pix_chave ? "" : "\n• Pix, direto na loja"));
      partes.push(
        "Se estiver tudo certo com os valores acima e você quiser seguir com o serviço, "
        + "é só tocar no link e *aprovar o orçamento*. Assim que aprovar, já pode pagar por "
        + "Pix no mesmo link, ou pessoalmente na loja na hora de retirar. "
        + "Se preferir não seguir, pode recusar pelo mesmo link, sem compromisso.");
      partes.push(`*Aprovar, recusar ou pagar o orçamento:*\n${link}`);
      break;
    }
    case "pronta":
      partes.push(`${oAp[0].toUpperCase() + oAp.slice(1)} está *pronta para retirada*! ✅\n\n${osn}` +
        (total(os) ? `\nValor: *${reais(total(os))}*${os.pago ? " (pago, obrigado!)" : ""}` : ""));
      if (total(os) && !os.pago) partes.push("*Formas de pagamento*\n" +
        (loja.pix_chave ? "• Pix, pelo link abaixo\n" : "") + "• Cartão de débito ou crédito, na loja");
      partes.push(`Acompanhe e veja os detalhes:\n${link}`);
      break;
    case "entregue":
      partes.push(`Obrigado pela confiança! ${oAp[0].toUpperCase() + oAp.slice(1)} foi entregue.\n\n${osn}` +
        (os.garantia_dias ? `\nGarantia: *${os.garantia_dias} dias* a partir da entrega` : ""));
      partes.push(`*Seu termo de garantia* (pode baixar o PDF ou imprimir):\n${linkTermo(os)}`);
      partes.push("Guarde este termo. Se precisar da garantia, é só trazer o aparelho e informar o nº da OS.");
      break;
    case "conserto":
      partes.push(`${oAp[0].toUpperCase() + oAp.slice(1)} já está em conserto. Avisaremos assim que estiver pronta.\n\n${osn}`);
      partes.push(`Acompanhe pelo link:\n${link}`);
      break;
    default:
      partes.push(`Recebemos ${oAp}. Em breve enviaremos o orçamento.\n\n${osn}`);
      partes.push(`Acompanhe pelo link:\n${link}`);
  }
  partes.push(rodapeLoja(os.tecnico));
  return partes.join("\n\n");
}

function mensagemPago(os) {
  return [cabecalhoLoja() + "\n━━━━━━━━━━━━━━",
    `${saudacaoHora()}${primeiroNome(os.cliente_nome) ? ", " + primeiroNome(os.cliente_nome) : ""}!`,
    `Confirmamos o recebimento do pagamento de *${reais(total(os))}* da *Ordem de serviço nº ${os.numero}* (${bonito(os.modelo) || os.tipo}). Obrigado! ✅` +
      (os.status === "pronta" ? `\n${aparelhoArtigo(os.tipo)[0].toUpperCase() + aparelhoArtigo(os.tipo).slice(1)} já está ${aparelhoArtigo(os.tipo).startsWith("sua") ? "pronta" : "pronto"} para retirada.` : ""),
    `Comprovante e andamento:\n${linkCliente(os)}`, rodapeLoja(os.tecnico)].join("\n\n");
}

// ------------------------------------------------------------ estrutura
function casca(ativo, html) {
  const it = (h, t) => `<a href="${h}" class="${ativo === h ? "ativo" : ""}">${t}</a>`;
  raiz.innerHTML = `
  <div class="app">
    <nav class="menu" aria-label="Menu principal">
      <div class="marca"><div class="logo" aria-hidden="true">OS</div>
        <div><b>OS 3D</b><small>${esc(loja.nome)}</small></div></div>
      ${it("#/", "Painel")}
      ${it("#/nova", "Nova OS")}
      ${it("#/caixa", "Caixa")}
      ${it("#/garantia", "Garantia")}
      ${it("#/config", "Minha loja")}
      <div class="rodape">${banco.modo === "demo"
        ? "Modo demonstração: dados só neste navegador."
        : `<button type="button" id="sair">Sair</button>`}</div>
    </nav>
    <main><div class="conteudo">${html}</div></main>
  </div>`;
  $("#sair")?.addEventListener("click", async () => { await banco.sair(); rota(); });
}

// ------------------------------------------------------------ painel
async function painel() {
  const ordens = await banco.listarOS();
  const assinatura = (l) => l.map((o) => o.id + o.atualizado_em).join("|");
  vigiar(async () => {
    const nova = await banco.listarOS();
    if (assinatura(nova) !== assinatura(ordens)) painel();
  });
  const conta = (st) => ordens.filter((o) => o.status === st).length;
  const kpis = [["orcamento", "Aguardando orçamento"], ["aprovacao", "Aguardando aprovação"],
    ["conserto", "Em conserto"], ["pronta", "Prontas p/ retirar"]];
  const chips = [["ativas", "Em aberto"], ...Object.entries(STATUS).map(([k, v]) => [k, v.nome]), ["todas", "Todas"]];

  casca("#/", `
    <div class="topo">
      <div><h1>Painel</h1><div class="sub">${new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</div></div>
      <div class="acoes">
        <label class="sr" for="busca">Buscar</label>
        <input type="search" id="busca" placeholder="Buscar nº, cliente, modelo, série…" value="${esc(filtro.busca)}" style="width:280px">
        <a class="bt prim" href="#/nova">+ Nova OS</a>
      </div>
    </div>
    <div class="kpis">${kpis.map(([k, t]) =>
      `<button type="button" class="kpi" data-st="${k}"><span>${t}</span><b>${conta(k)}</b></button>`).join("")}</div>
    <section class="card" style="padding:0">
      <div class="topo" style="padding:14px 16px">
        <h2 style="margin:0">Ordens de serviço</h2>
        <div class="chips">${chips.map(([k, t]) =>
          `<button type="button" class="chip ${filtro.status === k ? "on" : ""}" data-st="${k}">${esc(t)}</button>`).join("")}</div>
      </div>
      <div class="tabela" id="lista"></div>
    </section>`);

  const desenha = () => {
    const b = filtro.busca.toLowerCase().trim();
    const lista = ordens.filter((o) =>
      (filtro.status === "todas" || (filtro.status === "ativas"
        ? !["entregue", "recusada"].includes(o.status) : o.status === filtro.status)) &&
      (!b || [o.numero, o.cliente_nome, o.cliente_whatsapp, o.modelo, o.serie, o.defeito]
        .some((x) => String(x ?? "").toLowerCase().includes(b))));
    $("#lista").innerHTML = lista.length
      ? `<div class="linha cab"><span>OS</span><span>Cliente</span><span>Aparelho</span><span>Defeito</span><span>Status</span><span>Entrada</span></div>` +
        lista.map((o) => `<a class="linha" href="#/os/${o.id}"><b>#${o.numero}</b><span>${esc(o.cliente_nome)}</span>
          <span>${esc(o.modelo || o.tipo)}</span><span class="sub">${esc(o.defeito)}</span>${tag(o.status)}
          <span class="sub">${data(o.criado_em)}</span></a>`).join("")
      : `<div class="vazio">${ordens.length ? "Nada com esse filtro." : "Nenhuma OS ainda. Clique em <b>+ Nova OS</b>."}</div>`;
  };
  desenha();
  $("#busca").addEventListener("input", (e) => { filtro.busca = e.target.value; desenha(); });
  $$("[data-st]").forEach((b) => b.addEventListener("click", () => { filtro.status = b.dataset.st; painel(); }));
}

// ------------------------------------------------------------ nova OS
async function nova() {
  const tecnicos = (loja.tecnicos || "").split(",").map((s) => s.trim()).filter(Boolean);
  let tecnicoPadrao = "";
  try { tecnicoPadrao = localStorage.getItem("os3d_tecnico") || ""; } catch { /* ignore */ }
  if (!tecnicoPadrao) tecnicoPadrao = tecnicos[0] || "";
  casca("#/nova", `
    <div class="topo"><div><a href="#/" style="text-decoration:none">← Painel</a><h1>Nova OS</h1></div></div>
    <form id="f" class="colunas" autocomplete="off">
      <div class="principal">
        <section class="card">
          <h2>Cliente</h2>
          <div class="grade">
            <label class="campo">WhatsApp<input type="tel" name="whatsapp" placeholder="(21) 9 0000-0000" inputmode="tel"></label>
            <label class="campo">Nome *<input type="text" name="nome" required></label>
            <label class="campo">CPF/CNPJ<input type="text" name="cpf" inputmode="numeric" placeholder="opcional"></label>
          </div>
          <div class="sub" id="cli-info" style="margin-top:8px">Digite o WhatsApp: se já for cliente, o nome e o CPF aparecem sozinhos.</div>
        </section>
        <section class="card">
          <h2>Aparelho</h2>
          <div class="grade">
            <label class="campo">Tipo<select name="tipo"><option>Impressora</option><option>Notebook</option><option>Computador</option><option>Celular</option><option>Outro</option></select></label>
            <label class="campo">Marca / modelo *<input type="text" name="modelo" required placeholder="Epson L3250"></label>
            <label class="campo">Nº de série<input type="text" name="serie"></label>
          </div>
          <label class="campo" style="margin-top:14px">Defeito relatado pelo cliente *<textarea name="defeito" rows="3" required></textarea></label>
          <div style="margin-top:12px"><div style="font-size:13px;font-weight:600">Veio junto</div>
            <div class="checks">${ACESSORIOS.map((a) =>
              `<label class="check"><input type="checkbox" name="acessorios" value="${a}"> ${a}</label>`).join("")}</div></div>
        </section>
        <section class="card">
          <h2>Fotos de entrada</h2>
          <div class="sub" style="margin-bottom:10px">Registre riscos, peças quebradas e a etiqueta. Protege a loja.</div>
          <div class="fotos" id="fotos"></div>
        </section>
      </div>
      <div class="lado">
        <section class="card" style="display:flex;flex-direction:column;gap:14px">
          <h2 style="margin:0">Atendimento</h2>
          <label class="campo">Técnico${tecnicos.length
            ? `<select name="tecnico">${tecnicos.map((t) => `<option ${t === tecnicoPadrao ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`
            : `<input type="text" name="tecnico" value="${esc(tecnicoPadrao)}">`}</label>
          <div class="campo"><label for="previsao">Previsão do orçamento</label>
            <div class="chips" id="atalhos-data">
              <button type="button" class="chip" data-dias="0">Hoje</button>
              <button type="button" class="chip" data-dias="1">Amanhã</button>
              <button type="button" class="chip" data-dias="2">2 dias</button>
              <button type="button" class="chip" data-dias="3">3 dias</button>
            </div>
            <input type="date" name="previsao" id="previsao">
            <span class="sub" id="previsao-txt" style="font-weight:400"></span></div>
          <label class="campo">Taxa de diagnóstico<input type="text" name="taxa" placeholder="R$ 0,00" inputmode="decimal"></label>
          <button class="bt prim" type="submit" id="salvar">Abrir OS</button>
        </section>
      </div>
    </form>`);

  const fotos = [];
  const f = $("#f");
  const desenhaFotos = () => {
    $("#fotos").innerHTML = fotos.map((b) => `<img src="${URL.createObjectURL(b)}" alt="Foto de entrada">`).join("") +
      `<label class="add"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
        Tirar / escolher foto<input type="file" accept="image/*" capture="environment" multiple class="sr" id="arq"></label>`;
    $("#arq").addEventListener("change", async (e) => {
      for (const a of e.target.files) fotos.push(await comprimirFoto(a));
      desenhaFotos();
    });
  };
  desenhaFotos();

  const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const mostraPrevisao = () => {
    const v = f.previsao.value;
    const hoje = isoLocal(new Date());
    $$("#atalhos-data .chip").forEach((b) => {
      const d = new Date(); d.setDate(d.getDate() + Number(b.dataset.dias));
      b.classList.toggle("on", isoLocal(d) === v);
    });
    $("#previsao-txt").textContent = v
      ? new Date(v + "T12:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }) + (v === hoje ? " (hoje)" : "")
      : "";
  };
  $$("#atalhos-data .chip").forEach((b) => b.addEventListener("click", () => {
    const d = new Date(); d.setDate(d.getDate() + Number(b.dataset.dias));
    f.previsao.value = isoLocal(d);
    mostraPrevisao();
  }));
  f.previsao.addEventListener("change", mostraPrevisao);
  f.previsao.value = isoLocal(new Date());
  mostraPrevisao();

  f.whatsapp.addEventListener("blur", async () => {
    const c = await banco.buscarCliente(f.whatsapp.value).catch(() => null);
    if (c) {
      f.nome.value = c.nome;
      if (c.cpf && !f.cpf.value) f.cpf.value = c.cpf;
      const anteriores = (await banco.listarOS()).filter((o) => o.cliente_id === c.id);
      $("#cli-info").textContent = `Cliente já cadastrado · ${anteriores.length} OS anterior(es).`;
    }
  });

  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const bt = $("#salvar");
    bt.disabled = true;
    bt.textContent = "Salvando…";
    try {
      try { if (f.tecnico.value.trim()) localStorage.setItem("os3d_tecnico", f.tecnico.value.trim()); } catch { /* ignore */ }
      const cliente_id = await banco.salvarCliente({ nome: f.nome.value.trim(), whatsapp: f.whatsapp.value, cpf: soDigitos(f.cpf.value) });
      let os = await banco.criarOS({
        cliente_id,
        cliente_nome: f.nome.value.trim(),
        cliente_whatsapp: soDigitos(f.whatsapp.value),
        cliente_cpf: soDigitos(f.cpf.value),
        tipo: f.tipo.value,
        modelo: f.modelo.value.trim(),
        serie: f.serie.value.trim(),
        defeito: f.defeito.value.trim(),
        acessorios: $$("input[name=acessorios]:checked", f).map((c) => c.value),
        tecnico: f.tecnico.value.trim(),
        previsao: f.previsao.value || null,
        taxa: f.taxa.value.trim(),
      });
      if (fotos.length) {
        const urls = [];
        for (const b of fotos) urls.push(await banco.enviarFoto(os.id, b));
        os = await banco.atualizarOS(os.id, { fotos: urls });
      }
      toast(`OS #${os.numero} aberta`);
      location.hash = `#/os/${os.id}`;
    } catch (err) {
      alert("Não consegui salvar: " + err.message);
      bt.disabled = false;
      bt.textContent = "Abrir OS";
    }
  });
}

// ------------------------------------------------------------ detalhe
async function detalhe(id) {
  let os = await banco.obterOS(id);
  if (!os) { casca("", `<div class="vazio">OS não encontrada. <a href="#/">Voltar</a></div>`); return; }
  const itens = (os.itens || []).map((i) => ({ ...i }));

  casca("", `
    <div class="topo nao-imprimir">
      <div>
        <a href="#/" style="text-decoration:none">← Painel</a>
        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><h1>OS #${os.numero} · ${esc(os.modelo || os.tipo)}</h1>${tag(os.status)}</div>
        <div class="sub">${esc(os.cliente_nome)}${os.cliente_whatsapp ? " · " + esc(os.cliente_whatsapp) : ""}${os.cliente_cpf ? " · CPF " + esc(os.cliente_cpf) : ""} · entrada ${dataHora(os.criado_em)}${os.tecnico ? " · técnico " + esc(os.tecnico) : ""}</div>
      </div>
      <div class="acoes">
        <a class="bt" href="#/imprimir/${os.id}">Imprimir via</a>
        ${TEM_TERMO.includes(os.status) ? `<a class="bt" href="#/termo/${os.id}">Termo de garantia</a>` : ""}
        ${["orcamento", "aprovacao"].includes(os.status) ? `<button class="bt" type="button" data-ir="conserto">Aprovar no balcão</button>` : ""}
        ${os.status === "conserto" ? `<button class="bt" type="button" data-ir="pronta">Marcar como pronta</button>` : ""}
        ${os.status === "pronta" ? `<button class="bt" type="button" data-ir="entregue">Entregar</button>` : ""}
        ${!["entregue", "recusada"].includes(os.status) ? `<button class="bt prim" type="button" id="concluir">✓ Concluir e dar baixa</button>` : ""}
      </div>
    </div>
    <div class="colunas">
      <div class="principal">
        <section class="card">
          <h2>Entrada</h2>
          <div class="grade" style="font-size:14px">
            <div><div class="sub">Defeito relatado</div>${esc(os.defeito)}</div>
            <div><div class="sub">Nº de série</div>${esc(os.serie) || "—"}</div>
            <div><div class="sub">Veio junto</div>${esc((os.acessorios || []).join(", ")) || "—"}</div>
            <div><div class="sub">Taxa de diagnóstico</div>${esc(os.taxa) || "—"}</div>
          </div>
          <div class="fotos" style="margin-top:14px" id="fotos"></div>
        </section>
        <section class="card">
          <h2>Diagnóstico e orçamento</h2>
          <label class="campo">Laudo do técnico<textarea id="laudo" rows="3" placeholder="Ex.: Almofada de tinta saturada. Trocar almofada e zerar o contador.">${esc(os.laudo)}</textarea></label>
          <div style="margin-top:14px" id="itens"></div>
          <div class="acoes" style="margin-top:4px"><button class="bt peq" type="button" id="add-item">+ Serviço / peça</button></div>
          <div class="total"><span>Total</span><span id="tot"></span></div>
          <div class="grade" style="margin-top:14px">
            <label class="campo">Garantia (dias)<input type="text" id="garantia" inputmode="numeric" value="${esc(os.garantia_dias ?? 90)}"></label>
            <label class="campo">Status<select id="status">${Object.entries(STATUS).map(([k, v]) =>
              `<option value="${k}" ${k === os.status ? "selected" : ""}>${v.nome}</option>`).join("")}</select></label>
          </div>
          <label class="check" style="margin-top:12px"><input type="checkbox" id="em-garantia" ${os.garantia ? "checked" : ""}> Atendimento <b>em garantia</b> (sem cobrança do cliente)</label>
          <div class="acoes" style="margin-top:16px">
            <button class="bt" type="button" id="salvar">Salvar</button>
            ${["orcamento", "aprovacao"].includes(os.status)
              ? `<button class="bt prim" type="button" id="enviar-orc">Salvar e enviar orçamento no WhatsApp</button>` : ""}
          </div>
        </section>
      </div>
      <div class="lado">
        <section class="card">
          <h2>Mensagem para o cliente</h2>
          <div class="msg" id="msg"></div>
          <div class="acoes" style="margin-top:12px">
            <button class="bt zap" type="button" id="zap" ${os.cliente_whatsapp ? "" : "disabled"}>Enviar no WhatsApp</button>
            <button class="bt peq" type="button" id="copiar">Copiar link do cliente</button>
          </div>
          ${os.cliente_whatsapp ? "" : `<div class="sub" style="margin-top:8px">Cliente sem WhatsApp cadastrado.</div>`}
        </section>
        ${os.garantia ? `<section class="card">
          <h2>Garantia</h2>
          <span class="tag verde">Coberto pela garantia — sem cobrança</span>
          <div class="sub" style="margin-top:6px">Este atendimento não é cobrado do cliente.</div>
        </section>` : total(os) > 0 ? `<section class="card">
          <h2>Pagamento · ${reais(total(os))}</h2>
          <div style="margin-bottom:12px">${os.pago
            ? `<span class="tag verde">Pago</span>`
            : os.pagamento_informado
              ? `<span class="tag laranja">Cliente avisou que pagou por Pix</span><div class="sub" style="margin-top:6px">Confira no app do banco antes de marcar como pago.</div>`
              : `<span class="tag cinza">Pendente</span>`}</div>
          <div class="acoes">${os.pago
            ? `${os.cliente_whatsapp ? `<button class="bt peq zap" type="button" id="pago-zap">Avisar cliente no WhatsApp</button>` : ""}
               <button class="bt peq" type="button" id="pago-nao">Desfazer pagamento</button>`
            : `<button class="bt peq prim" type="button" id="pago-sim">Marcar como pago</button>`}</div>
        </section>` : ""}
        <section class="card">
          <h2>Andamento</h2>
          <div class="tempo">${(os.eventos || []).slice().reverse().map((ev) =>
            `<div><i aria-hidden="true"></i><span>${esc(ev.texto)}<small>${dataHora(ev.em)}</small></span></div>`).join("")}</div>
        </section>
      </div>
    </div>`);

  const desenhaFotos = () => {
    $("#fotos").innerHTML = (os.fotos || []).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Foto da OS"></a>`).join("") +
      `<label class="add">+ Foto<input type="file" accept="image/*" capture="environment" multiple class="sr" id="arq"></label>`;
    $("#arq").addEventListener("change", async (e) => {
      const urls = [...(os.fotos || [])];
      for (const a of e.target.files) urls.push(await banco.enviarFoto(os.id, await comprimirFoto(a)));
      os = await banco.atualizarOS(os.id, { fotos: urls });
      desenhaFotos();
    });
  };
  desenhaFotos();

  const msg = () => {
    // com orçamento preenchido, a prévia já mostra a mensagem de orçamento
    const st = os.status === "orcamento" && itens.some((i) => (i.desc || "").trim()) ? "aprovacao" : os.status;
    const gar = $("#em-garantia") ? $("#em-garantia").checked : os.garantia;
    $("#msg").textContent = mensagem({ ...os, itens, laudo: $("#laudo").value, status: st, garantia: gar });
  };
  const desenhaItens = () => {
    $("#itens").innerHTML = itens.map((i, n) => `
      <div class="item">
        <input type="text" aria-label="Descrição" placeholder="Serviço ou peça" data-n="${n}" data-c="desc" value="${esc(i.desc)}">
        <input type="text" aria-label="Valor" placeholder="R$ 0,00" inputmode="decimal" data-n="${n}" data-c="valor" value="${esc(i.valor)}">
        <button class="bt peq" type="button" aria-label="Remover" data-del="${n}">✕</button>
      </div>`).join("");
    $("#tot").textContent = reais(total({ itens }));
    $$("#itens input").forEach((inp) => inp.addEventListener("input", () => {
      itens[inp.dataset.n][inp.dataset.c] = inp.value;
      $("#tot").textContent = reais(total({ itens }));
      msg();
    }));
    $$("#itens [data-del]").forEach((b) => b.addEventListener("click", () => { itens.splice(b.dataset.del, 1); desenhaItens(); msg(); }));
  };
  if (!itens.length) itens.push({ desc: "", valor: "" });
  desenhaItens();
  msg();
  $("#laudo").addEventListener("input", msg);
  $("#em-garantia")?.addEventListener("change", msg);
  $("#add-item").addEventListener("click", () => { itens.push({ desc: "", valor: "" }); desenhaItens(); });

  const salvar = async (novoStatus) => {
    // relê do banco: o cliente pode ter respondido pelo link enquanto a tela estava aberta
    const atual = (await banco.obterOS(os.id)) || os;
    const mexeuNoStatus = $("#status").value !== os.status;
    const st = novoStatus || (mexeuNoStatus ? $("#status").value : atual.status);
    const ev = [...(atual.eventos || [])];
    if (st !== atual.status) ev.push({ em: new Date().toISOString(), texto: STATUS[st].nome });
    os = await banco.atualizarOS(os.id, {
      laudo: $("#laudo").value.trim(),
      itens: itens.filter((i) => i.desc.trim() || numero(i.valor)),
      garantia_dias: parseInt($("#garantia").value, 10) || 0,
      garantia: $("#em-garantia") ? $("#em-garantia").checked : !!atual.garantia,
      status: st,
      eventos: ev,
    });
    return os;
  };

  vigiar(async () => {
    const atual = await banco.obterOS(os.id);
    if (atual && atual.atualizado_em !== os.atualizado_em) {
      const ultimo = (atual.eventos || []).at(-1);
      toast(ultimo ? ultimo.texto : "OS atualizada");
      detalhe(os.id);
    }
  });

  $("#salvar").addEventListener("click", async () => { await salvar(); toast("Salvo"); detalhe(os.id); });
  $("#enviar-orc")?.addEventListener("click", async () => {
    if (!itens.some((i) => i.desc.trim())) { alert("Coloque pelo menos um serviço ou peça no orçamento."); return; }
    const enviar = os.cliente_whatsapp ? abrirZapDepois(os.cliente_whatsapp, (o) => mensagem(o)) : null;
    await salvar("aprovacao");
    if (enviar) enviar(os);
    else toast("Salvo. Cliente sem WhatsApp: copie o link.");
    detalhe(os.id);
  });
  $$("[data-ir]").forEach((b) => b.addEventListener("click", async () => {
    const destino = b.dataset.ir;
    let enviar = null;
    if (destino === "pronta" && os.cliente_whatsapp &&
        confirm("Avisar o cliente no WhatsApp que está pronta?")) {
      enviar = abrirZapDepois(os.cliente_whatsapp, (o) => mensagem(o));
    }
    await salvar(destino);
    if (enviar) enviar(os);
    if (destino === "entregue") { toast("Entregue. Termo de garantia pronto."); location.hash = `#/termo/${os.id}`; return; }
    detalhe(os.id);
  }));
  $("#concluir")?.addEventListener("click", async () => {
    const itensLimpos = itens.filter((i) => i.desc.trim() || numero(i.valor));
    const t = itensLimpos.reduce((sm, i) => sm + numero(i.valor), 0);
    const pergunta = (!os.garantia && t > 0 && !os.pago)
      ? `Concluir a OS #${os.numero}? Será marcada como PAGA (${reais(t)}) e ENTREGUE.`
      : os.garantia
        ? `Concluir a OS #${os.numero} em garantia (sem cobrança)? Será marcada como ENTREGUE.`
        : `Concluir a OS #${os.numero}? Será marcada como ENTREGUE.`;
    if (!confirm(pergunta)) return;
    const atual = (await banco.obterOS(os.id)) || os;
    const ev = [...(atual.eventos || [])];
    const campos = {
      laudo: $("#laudo").value.trim(),
      itens: itensLimpos,
      garantia_dias: parseInt($("#garantia").value, 10) || 0,
      status: "entregue",
    };
    if (!atual.garantia && t > 0 && !atual.pago) {
      campos.pago = true;
      campos.pago_em = new Date().toISOString();
      ev.push({ em: new Date().toISOString(), texto: `Pagamento recebido no balcão (${reais(t)})` });
    }
    ev.push({ em: new Date().toISOString(), texto: "OS concluída e entregue" });
    campos.eventos = ev;
    os = await banco.atualizarOS(os.id, campos);
    toast("OS concluída. Termo de garantia pronto.");
    location.hash = `#/termo/${os.id}`;
  });
  const marcarPago = async (pago) => {
    const atual = (await banco.obterOS(os.id)) || os;
    const ev = [...(atual.eventos || []), { em: new Date().toISOString(), texto: pago ? `Pagamento recebido (${reais(total(atual))})` : "Pagamento desmarcado" }];
    os = await banco.atualizarOS(os.id, { pago, pagamento_informado: pago ? atual.pagamento_informado : false, eventos: ev });
    toast(pago ? "Marcado como pago" : "Pagamento desmarcado");
    detalhe(os.id);
  };
  $("#pago-sim")?.addEventListener("click", () => marcarPago(true));
  $("#pago-zap")?.addEventListener("click", () => abrirWhats(os.cliente_whatsapp, mensagemPago(os)));
  $("#pago-nao")?.addEventListener("click", () => confirm("Desfazer o pagamento desta OS?") && marcarPago(false));
  $("#zap").addEventListener("click", () => abrirWhats(os.cliente_whatsapp, $("#msg").textContent));
  $("#copiar").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(linkCliente(os)); toast("Link copiado"); }
    catch { prompt("Copie o link:", linkCliente(os)); }
  });
}

// ------------------------------------------------------------ via impressa
async function imprimir(id) {
  const os = await banco.obterOS(id);
  if (!os) { location.hash = "#/"; return; }
  const via = (quem) => `
    <div style="display:flex;justify-content:space-between;gap:16px;align-items:flex-start">
      <div style="display:flex;gap:14px;align-items:center">
        ${loja.logo ? `<img src="${esc(loja.logo)}" alt="Logo" style="max-height:64px;max-width:150px;object-fit:contain">` : ""}
        <div><h1>${esc(loja.nome)}</h1>${loja.cnpj ? `<div>CNPJ ${esc(loja.cnpj)}</div>` : ""}<div>${esc(loja.endereco)}</div><div>${loja.whatsapp ? "WhatsApp " + esc(loja.whatsapp) : ""}</div></div>
      </div>
      <div style="text-align:right"><b style="font-size:18px">OS #${os.numero}</b><div>${dataHora(os.criado_em)}</div><div>${quem}</div></div>
    </div>
    <table>
      <tr><th style="width:25%">Cliente</th><td>${esc(os.cliente_nome)} ${os.cliente_whatsapp ? "· " + esc(os.cliente_whatsapp) : ""}</td></tr>
      <tr><th>Aparelho</th><td>${esc(os.tipo)} · ${esc(os.modelo)} ${os.serie ? "· série " + esc(os.serie) : ""}</td></tr>
      <tr><th>Defeito relatado</th><td>${esc(os.defeito)}</td></tr>
      <tr><th>Veio junto</th><td>${esc((os.acessorios || []).join(", ")) || "Nada"}</td></tr>
      ${os.taxa ? `<tr><th>Taxa de diagnóstico</th><td>${esc(os.taxa)}</td></tr>` : ""}
      ${os.laudo ? `<tr><th>Laudo</th><td>${esc(os.laudo)}</td></tr>` : ""}
      ${(os.itens || []).length ? `<tr><th>Orçamento</th><td>${os.itens.map((i) => `${esc(i.desc)}: ${reais(numero(i.valor))}`).join("<br>")}<br><b>Total: ${reais(total(os))}</b></td></tr>` : ""}
      ${os.garantia_dias ? `<tr><th>Garantia</th><td>${os.garantia_dias} dias após a entrega</td></tr>` : ""}
    </table>
    <div style="font-size:11px">${esc(loja.termos)}</div>
    <div style="font-size:11px;margin-top:4px">Acompanhe pelo celular: ${esc(linkCliente(os))}</div>
    <div class="ass"><div>Cliente</div><div>${esc(loja.nome)}</div></div>`;
  casca("", `
    <div class="acoes nao-imprimir"><a class="bt" href="#/os/${os.id}">← Voltar</a><button class="bt prim" type="button" id="imp">Imprimir</button></div>
    <div class="via"><div class="metade">${via("Via do cliente")}</div><div class="corte nao-tela">✂ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -</div><hr class="nao-imprimir"><div class="metade">${via("Via da loja")}</div></div>`);
  $("#imp").addEventListener("click", () => window.print());
}

// ------------------------------------------------------------ termo de garantia
async function termo(id) {
  const os = await banco.obterOS(id);
  if (!os) { location.hash = "#/"; return; }
  const d = { ...os, loja };
  const entregue = os.status === "entregue";
  const msgTermo = () => mensagem({ ...os, status: "entregue" });
  casca("", `
    <style>@page{size:A4;margin:0}</style>
    <div class="topo nao-imprimir">
      <div><a href="#/os/${os.id}" style="text-decoration:none">← OS #${os.numero}</a><h1>Termo de garantia</h1>
        <div class="sub">${entregue ? "Gerado com os dados da OS. Envie para o cliente e imprima a via para assinar."
          : "A OS ainda não foi entregue: a data de entrega e o fim da garantia saem em branco para preencher à mão."}</div></div>
      <div class="acoes">
        <button class="bt prim" type="button" id="t-imp">Imprimir</button>
        <button class="bt" type="button" id="t-pdf">Baixar PDF</button>
        ${podeCompartilharArquivo() ? `<button class="bt" type="button" id="t-share">Compartilhar PDF</button>` : ""}
        <button class="bt zap" type="button" id="t-zap" ${os.cliente_whatsapp ? "" : "disabled"}>Enviar no WhatsApp</button>
      </div>
    </div>
    <div class="sub nao-imprimir">“Enviar no WhatsApp” manda a mensagem com o link do termo: o cliente abre, vê e baixa o PDF.
      Para mandar o arquivo em si pelo WhatsApp Web, clique em Baixar PDF e arraste o arquivo para a conversa.</div>
    <div class="termo-wrap" id="tw">${termoHTML(d)}</div>`);
  const tw = $("#tw");
  ajustarNaTela(tw);
  const aoMudar = () => (document.body.contains(tw) ? ajustarNaTela(tw) : window.removeEventListener("resize", aoMudar));
  window.addEventListener("resize", aoMudar);
  $("#t-imp").addEventListener("click", () => window.print());
  const comPDF = async (bt, fazer) => {
    const txt = bt.textContent;
    bt.disabled = true; bt.textContent = "Gerando PDF…";
    try { await fazer(await gerarPDF(d)); }
    catch (err) { alert("Não consegui gerar o PDF: " + err.message); }
    finally { bt.disabled = false; bt.textContent = txt; }
  };
  $("#t-pdf").addEventListener("click", (e) => comPDF(e.currentTarget, (b) => baixar(b, nomeArquivo(d))));
  $("#t-share")?.addEventListener("click", (e) => comPDF(e.currentTarget, async (b) => {
    if (!(await compartilharPDF(b, nomeArquivo(d), `Termo de garantia · OS nº ${os.numero}`))) baixar(b, nomeArquivo(d));
  }));
  $("#t-zap").addEventListener("click", () => abrirWhats(os.cliente_whatsapp, msgTermo()));
}

// ------------------------------------------------------------ configurações
async function config() {
  casca("#/config", `
    <div class="topo"><h1>Minha loja</h1></div>
    ${banco.modo === "demo" ? `<div class="aviso">Você está no <b>modo demonstração</b>: as OS ficam só neste navegador e o link do cliente só abre aqui. Para usar de verdade (PC e celular juntos), siga o LEIA-ME para ligar o banco na nuvem.</div>` : ""}
    <form class="card" id="f" style="display:flex;flex-direction:column;gap:14px;max-width:720px">
      <div class="grade">
        <label class="campo">Nome da loja<input type="text" name="nome" value="${esc(loja.nome)}"></label>
        <label class="campo">WhatsApp da loja<input type="tel" name="whatsapp" value="${esc(loja.whatsapp)}"></label>
      </div>
      <div class="grade">
        <label class="campo">CNPJ<input type="text" name="cnpj" inputmode="numeric" placeholder="00.000.000/0000-00" value="${esc(loja.cnpj)}"></label>
        <div class="campo">Logo (sai na via impressa)
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
            <span id="logo-prev">${loja.logo ? `<img src="${esc(loja.logo)}" alt="Logo atual" style="max-height:44px;max-width:120px;object-fit:contain">` : `<span class="sub" style="font-weight:400">Sem logo</span>`}</span>
            <label class="bt peq">Escolher imagem<input type="file" accept="image/*" class="sr" id="logo-arq"></label>
            ${loja.logo ? `<button type="button" class="bt peq" id="logo-tirar">Remover</button>` : ""}
          </div>
        </div>
      </div>
      <label class="campo">Endereço<input type="text" name="endereco" value="${esc(loja.endereco)}"></label>
      <fieldset class="card" style="border-color:var(--borda2);display:flex;flex-direction:column;gap:12px;padding:14px">
        <legend style="font-weight:600;font-size:14px;padding:0 6px">Pix para o cliente pagar pelo link</legend>
        <div class="grade">
          <label class="campo">Tipo de chave<select name="pix_tipo">${[["cnpj", "CNPJ"], ["cpf", "CPF"], ["telefone", "Telefone"], ["email", "E-mail"], ["aleatoria", "Chave aleatória"]]
            .map(([v, t]) => `<option value="${v}" ${loja.pix_tipo === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>
          <label class="campo">Chave Pix<input type="text" name="pix_chave" value="${esc(loja.pix_chave)}" placeholder="Deixe vazio para não oferecer Pix"></label>
          <label class="campo">Cidade (como está no banco)<input type="text" name="pix_cidade" value="${esc(loja.pix_cidade)}" placeholder="Magé"></label>
        </div>
        <div class="sub">O dinheiro cai direto na sua conta, sem taxa do sistema. Confira o primeiro Pix de teste antes de usar com cliente.</div>
      </fieldset>
      <label class="campo">Técnicos (separados por vírgula)<input type="text" name="tecnicos" value="${esc(loja.tecnicos)}" placeholder="Luan, João"></label>
      <label class="campo">Termos que saem na via impressa<textarea name="termos" rows="4">${esc(loja.termos)}</textarea></label>
      <div><button class="bt prim" type="submit">Salvar</button></div>
    </form>`);
  let logo = loja.logo || "";
  $("#logo-arq").addEventListener("change", async (e) => {
    const a = e.target.files[0];
    if (!a) return;
    try {
      logo = await banco.enviarLogo(await comprimirFoto(a, 500, "image/png"));
      $("#logo-prev").innerHTML = `<img src="${esc(logo)}" alt="Logo nova" style="max-height:44px;max-width:120px;object-fit:contain">`;
      toast("Logo carregada. Clique em Salvar.");
    } catch (err) { alert("Não consegui carregar a logo: " + err.message); }
  });
  $("#logo-tirar")?.addEventListener("click", () => {
    logo = "";
    $("#logo-prev").innerHTML = `<span class="sub" style="font-weight:400">Sem logo (clique em Salvar)</span>`;
  });
  $("#f").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    await banco.salvarLoja({ nome: f.nome.value.trim(), whatsapp: f.whatsapp.value.trim(),
      endereco: f.endereco.value.trim(), tecnicos: f.tecnicos.value.trim(), termos: f.termos.value.trim(),
      cnpj: formatarCNPJ(f.cnpj.value), logo,
      pix_tipo: f.pix_tipo.value, pix_chave: f.pix_chave.value.trim(), pix_cidade: f.pix_cidade.value.trim() });
    loja = await banco.loja();
    toast("Dados da loja salvos");
    config();
  });
}

// ------------------------------------------------------------ caixa / relatório
const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

async function caixa() {
  const ordens = await banco.listarOS();
  const dataDe = (o) => new Date(o.pago_em || o.atualizado_em || o.criado_em);
  const soma = (arr) => arr.reduce((s, o) => s + total(o), 0);
  const pagas = ordens.filter((o) => o.pago);
  const agora = new Date();
  const hojeStr = agora.toDateString();
  const mesAtual = agora.getMonth();
  const anoAtual = agora.getFullYear();
  const ini = new Date(agora); ini.setDate(agora.getDate() - 6); ini.setHours(0, 0, 0, 0);

  const noDia = pagas.filter((o) => dataDe(o).toDateString() === hojeStr);
  const naSemana = pagas.filter((o) => dataDe(o) >= ini);
  const noMes = pagas.filter((o) => { const d = dataDe(o); return d.getMonth() === mesAtual && d.getFullYear() === anoAtual; });
  const noAno = pagas.filter((o) => dataDe(o).getFullYear() === anoAtual);
  const aReceber = ordens.filter((o) => !o.pago && !o.garantia && ["aprovacao", "conserto", "pronta"].includes(o.status));

  const porMes = MESES.map((_, m) => soma(pagas.filter((o) => { const d = dataDe(o); return d.getFullYear() === anoAtual && d.getMonth() === m; })));
  const maxMes = Math.max(1, ...porMes);
  const anos = [...new Set(pagas.map((o) => dataDe(o).getFullYear()))].sort((a, b) => b - a);

  const kpi = (titulo, arr) => `<div class="kpi" style="cursor:default">
      <span>${titulo}</span><b>${reais(soma(arr))}</b>
      <span style="font-size:12px">${arr.length} OS paga${arr.length === 1 ? "" : "s"}</span></div>`;

  casca("#/caixa", `
    <div class="topo"><div><h1>Caixa</h1><div class="sub">Somente OS marcadas como pagas entram aqui</div></div></div>
    <div class="kpis">
      ${kpi("Hoje", noDia)}
      ${kpi("Últimos 7 dias", naSemana)}
      ${kpi("Este mês (" + MESES[mesAtual] + ")", noMes)}
      ${kpi("Este ano (" + anoAtual + ")", noAno)}
    </div>
    <section class="card">
      <div class="topo" style="margin-bottom:10px"><h2 style="margin:0">Recebido por mês · ${anoAtual}</h2>
        <b>${reais(soma(noAno))}</b></div>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${MESES.map((nm, m) => `<div style="display:flex;align-items:center;gap:10px;font-size:13px">
          <span style="width:34px;color:var(--suave)">${nm}</span>
          <div style="flex:1;background:#eef0f4;border-radius:6px;height:18px;overflow:hidden">
            <div style="height:100%;width:${(porMes[m] / maxMes * 100).toFixed(1)}%;background:${m === mesAtual ? "var(--acento)" : "var(--marinho)"};border-radius:6px"></div></div>
          <span style="width:110px;text-align:right">${porMes[m] ? reais(porMes[m]) : "—"}</span>
        </div>`).join("")}
      </div>
    </section>
    <div class="grade">
      <section class="card"><h2>A receber</h2>
        <div style="font-size:26px;font-weight:700;color:#B45309">${reais(soma(aReceber))}</div>
        <div class="sub">${aReceber.length} OS aprovadas, em conserto ou prontas, ainda não pagas</div>
      </section>
      <section class="card"><h2>Total geral recebido</h2>
        <div style="font-size:26px;font-weight:700;color:var(--verde)">${reais(soma(pagas))}</div>
        <div class="sub">${pagas.length} OS pagas${anos.length ? " · desde " + anos[anos.length - 1] : ""}</div>
      </section>
    </div>
    ${anos.length > 1 ? `<section class="card"><h2>Por ano</h2><div class="tabela"><div style="min-width:280px">
      ${anos.map((a) => { const arr = pagas.filter((o) => dataDe(o).getFullYear() === a); return `<div class="lin" style="display:flex;justify-content:space-between;grid-template-columns:none;min-width:0"><span>${a}</span><b>${reais(soma(arr))}</b><span class="sub">${arr.length} OS</span></div>`; }).join("")}
    </div></div></section>` : ""}`);
}

// ------------------------------------------------------------ garantia / ficha do cliente
function dataEntrega(os) {
  const ev = (os.eventos || []).filter((e) => /entregue|conclu|pronta/i.test(e.texto || ""));
  if (ev.length) return new Date(ev[ev.length - 1].em);
  if (os.pago_em) return new Date(os.pago_em);
  return new Date(os.atualizado_em || os.criado_em);
}
function garantiaDaOS(os) {
  const dias = Number(os.garantia_dias) || 0;
  const entregue = ["entregue"].includes(os.status) || os.pago;
  if (!entregue || !dias) {
    if (["recusada"].includes(os.status)) return { texto: "Recusada", cor: "cinza" };
    return { texto: "Em andamento", cor: "azul", andamento: true };
  }
  const fim = new Date(dataEntrega(os));
  fim.setDate(fim.getDate() + dias);
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const d = String(fim.getDate()).padStart(2, "0") + "/" + String(fim.getMonth() + 1).padStart(2, "0") + "/" + fim.getFullYear();
  if (hoje <= fim) return { texto: "Em garantia até " + d, cor: "verde" };
  return { texto: "Garantia vencida em " + d, cor: "vermelho", vencida: true };
}

async function garantia(busca = "") {
  casca("#/garantia", `
    <div class="topo"><div><h1>Garantia / ficha do cliente</h1>
      <div class="sub">Busque por nome, nº da OS, CPF ou WhatsApp e veja o histórico e a garantia</div></div></div>
    <section class="card">
      <label class="sr" for="bg">Buscar</label>
      <input type="search" id="bg" placeholder="Nome, nº da OS, CPF ou WhatsApp..." value="${esc(busca)}" style="width:100%;max-width:520px" autofocus>
    </section>
    <div id="res"></div>`);

  const inp = $("#bg");
  const ordens = await banco.listarOS();

  const desenha = () => {
    const termo = inp.value.trim().toLowerCase();
    const td = soDigitos(termo);
    if (!termo) { $("#res").innerHTML = `<div class="vazio">Digite algo para buscar.</div>`; return; }
    const achou = ordens.filter((o) => {
      const campos = [o.cliente_nome, o.modelo, o.serie, o.defeito].map((x) => String(x || "").toLowerCase());
      const nums = [String(o.numero), soDigitos(o.cliente_whatsapp), soDigitos(o.cliente_cpf)];
      return campos.some((c) => c.includes(termo)) || (td && nums.some((n) => n && n.includes(td)));
    });
    if (!achou.length) { $("#res").innerHTML = `<div class="vazio">Nenhum resultado para "${esc(inp.value)}".</div>`; return; }

    // agrupa por cliente
    const porCliente = {};
    achou.forEach((o) => {
      const chave = soDigitos(o.cliente_whatsapp) || soDigitos(o.cliente_cpf) || (o.cliente_nome || "").toLowerCase() || o.id;
      (porCliente[chave] = porCliente[chave] || { nome: o.cliente_nome, cpf: o.cliente_cpf, whats: o.cliente_whatsapp, oss: [] }).oss.push(o);
    });

    $("#res").innerHTML = Object.values(porCliente).map((c) => {
      const emGar = c.oss.filter((o) => garantiaDaOS(o).cor === "verde").length;
      return `<section class="card" style="margin-bottom:14px">
        <div class="topo" style="margin-bottom:8px">
          <div><h2 style="margin:0">${esc(c.nome || "Sem nome")}</h2>
            <div class="sub">${[c.whats && "WhatsApp " + esc(c.whats), c.cpf && "CPF " + esc(c.cpf), c.oss.length + " OS no histórico"].filter(Boolean).join(" · ")}</div></div>
          ${emGar ? `<span class="tag verde">${emGar} em garantia</span>` : ""}
        </div>
        <div class="tabela"><div style="min-width:620px">
          ${c.oss.slice().sort((a, b) => b.numero - a.numero).map((o) => {
            const g = garantiaDaOS(o);
            const serv = (o.itens || []).map((i) => i.desc).filter(Boolean).join(", ") || o.defeito || "—";
            return `<a class="linha" href="#/os/${o.id}" style="grid-template-columns:70px 1.4fr 1.6fr 200px;min-width:0">
              <b>#${o.numero}</b>
              <span>${esc(o.modelo || o.tipo)}<br><span class="sub" style="font-size:12px">${data(o.criado_em)}</span></span>
              <span class="sub">${esc(serv)}</span>
              <span class="tag ${g.cor}" style="justify-self:start">${esc(g.texto)}</span>
            </a>`;
          }).join("")}
        </div></div>
      </section>`;
    }).join("");
  };
  desenha();
  inp.addEventListener("input", desenha);
}

// ------------------------------------------------------------ login (nuvem)
function telaLogin() {
  raiz.innerHTML = `
  <div class="login"><form class="card" id="f">
    <div><h1>OS 3D</h1><div class="sub">Ordens de serviço da assistência</div></div>
    <label class="campo">E-mail<input type="email" name="email" required autocomplete="username"></label>
    <label class="campo">Senha<input type="password" name="senha" required minlength="6" autocomplete="current-password"></label>
    <button class="bt prim" type="submit">Entrar</button>
    <button class="bt" type="button" id="criar">Criar conta</button>
    <div class="sub" id="info"></div>
  </form></div>`;
  const f = $("#f");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await banco.entrar(f.email.value, f.senha.value); rota(); }
    catch (err) { $("#info").textContent = "Não entrou: " + err.message; }
  });
  $("#criar").addEventListener("click", async () => {
    if (!f.reportValidity()) return;
    try {
      await banco.cadastrar(f.email.value, f.senha.value);
      $("#info").textContent = "Conta criada. Se pedir, confirme pelo e-mail e depois clique em Entrar.";
      if (await banco.sessao()) rota();
    } catch (err) { $("#info").textContent = "Erro: " + err.message; }
  });
}

// ------------------------------------------------------------ rotas
// Atualiza a tela sozinha quando algo muda (outra aba, celular, cliente pelo link).
let vigia = null;
function vigiar(checar) {
  vigia = checar;
}
async function verificar() {
  if (!vigia || document.hidden) return;
  if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
  try { await vigia(); } catch { /* sem rede: tenta depois */ }
}
setInterval(verificar, 15000);
window.addEventListener("focus", verificar);
window.addEventListener("storage", verificar);
document.addEventListener("visibilitychange", verificar);

async function rota() {
  vigia = null;
  try {
    if (!(await banco.sessao())) return telaLogin();
    loja = await banco.loja();
    if (!loja) {
      await banco.garantirLoja();
      loja = await banco.loja();
    }
    const h = location.hash || "#/";
    let m;
    if ((m = h.match(/^#\/os\/(.+)$/))) return await detalhe(m[1]);
    if ((m = h.match(/^#\/imprimir\/(.+)$/))) return await imprimir(m[1]);
    if ((m = h.match(/^#\/termo\/(.+)$/))) return await termo(m[1]);
    if (h === "#/nova") return await nova();
    if (h === "#/config") return await config();
    if (h === "#/caixa") return await caixa();
    if (h === "#/garantia") return await garantia();
    return await painel();
  } catch (err) {
    console.error(err);
    raiz.innerHTML = `<div class="vazio">Erro: ${esc(err.message)}<br><button class="bt" type="button" onclick="location.reload()">Tentar de novo</button></div>`;
  }
}

window.addEventListener("hashchange", () => { rota(); window.scrollTo(0, 0); });
banco = await criarBanco();
rota();
