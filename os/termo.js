// Termo de garantia do serviço (A4, 1 página). Usado pela loja (app.js, rota #/termo/ID)
// e pelo cliente (termo.html?t=TOKEN). Gera o PDF com html2canvas + jsPDF (vendor/, MIT).

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (s) => Number(String(s ?? "").replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")) || 0;
const reais = (n) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (d) => (d ? d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "");
const dig = (s) => String(s ?? "").replace(/\D/g, "");
function fmtDoc(s) {
  const d = dig(s);
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  return s || "";
}
function fmtFone(s) {
  let d = dig(s);
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  if (d.length === 11) return d.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
  if (d.length === 10) return d.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3");
  return s || "";
}
const BRANCO = `<span class="tg-branco"></span>`;

// Data em que o aparelho foi entregue (pelo andamento da OS). Sem entrega: null (fica em branco).
export function dataEntregaTermo(os) {
  const ev = (os.eventos || []).filter((e) => /entreg/i.test(e.texto || ""));
  if (ev.length) return new Date(ev[ev.length - 1].em);
  return null;
}

function condicoes(tipo) {
  const t = (tipo || "").toLowerCase();
  const cobreBase = [
    "O serviço executado e as peças trocadas descritos neste termo",
    "Volta do mesmo defeito no componente reparado, em uso normal",
  ];
  const naoComum = [
    "Defeitos diferentes do que foi consertado",
    "Queda, quebra, mau uso ou transporte inadequado",
    "Contato com líquidos, oxidação, sujeira excessiva ou insetos",
    "Surtos ou quedas de energia, ligação em tomada/fonte inadequada",
    "Aparelho aberto ou mexido por terceiros, ou lacre/etiqueta removidos",
  ];
  if (t.includes("notebook") || t.includes("computador")) {
    return {
      cobre: cobreBase,
      nao: [...naoComum,
        "Vírus, programas instalados pelo cliente ou problemas de sistema após a entrega",
        "Perda de arquivos (faça sempre cópia de segurança)",
        "Desgaste natural de bateria, teclado e dobradiças"],
    };
  }
  if (!t || t.includes("impressora") || t.includes("multifuncional")) {
    return {
      cobre: cobreBase,
      nao: [...naoComum,
        "Tinta de má qualidade ou misturada, e uso com tanque/cartucho abaixo do nível mínimo",
        "Entupimento da cabeça de impressão por falta de uso",
        "Papel inadequado, clipes ou objetos estranhos dentro da impressora",
        "Consumíveis e desgaste por uso (tinta, cartuchos, almofadas que saturam com o uso)"],
    };
  }
  return { cobre: cobreBase, nao: naoComum };
}

// d = OS com os campos da tabela "ordens" (loja) ou de os_publica (cliente) + d.loja
export function termoHTML(d) {
  const loja = d.loja || {};
  const entregue = dataEntregaTermo(d);
  const dias = Number(d.garantia_dias) || 0;
  let fim = null;
  if (entregue && dias) { fim = new Date(entregue); fim.setDate(fim.getDate() + dias); }
  const itens = (d.itens || []).filter((i) => (i.desc || "").trim() || num(i.valor));
  const tot = itens.reduce((s, i) => s + num(i.valor), 0);
  const { cobre, nao } = condicoes(d.tipo);
  const fone = d.cliente_whatsapp ? fmtFone(d.cliente_whatsapp)
    : d.cliente_whats_final ? `final ${d.cliente_whats_final}` : "";
  const aparelho = [d.tipo, d.modelo].filter(Boolean).join(" · ");
  const pagamento = d.garantia ? "Atendimento em garantia, sem custo para o cliente"
    : tot > 0 ? (d.pago ? "Pago" : "") : "";
  const diasExt = dias ? `${dias} (${extenso(dias)}) dias` : "____ dias";

  return `<div class="termo">
  <div class="tg-faixa"><i></i><i></i><i></i></div>
  <header class="tg-cab">
    <div class="tg-marca">
      ${loja.logo ? `<img src="${esc(loja.logo)}" alt="" crossorigin="anonymous">` : ""}
      <div><b>${esc(loja.nome)}</b>${loja.cnpj ? `<span>CNPJ ${esc(loja.cnpj)}</span>` : ""}</div>
    </div>
    <div class="tg-contato">${loja.endereco ? `<div>${esc(loja.endereco)}</div>` : ""}${loja.whatsapp ? `<div>WhatsApp ${esc(loja.whatsapp)}</div>` : ""}</div>
  </header>

  <div class="tg-titulo">
    <h1>TERMO DE GARANTIA DE SERVIÇO</h1>
    <div class="tg-selos"><span>OS nº ${esc(d.numero)}</span><span class="tg-dest">GARANTIA: ${dias ? dias + " DIAS" : "____ DIAS"}</span></div>
  </div>

  <div class="tg-duas">
    <section><h2>Cliente</h2>
      <dl><dt>Nome</dt><dd>${esc(d.cliente_nome || d.cliente) || BRANCO}</dd>
      <dt>CPF/CNPJ</dt><dd>${esc(fmtDoc(d.cliente_cpf)) || BRANCO}</dd>
      <dt>Telefone</dt><dd>${esc(fone) || BRANCO}</dd></dl></section>
    <section><h2>Aparelho</h2>
      <dl><dt>Aparelho</dt><dd>${esc(aparelho) || BRANCO}</dd>
      <dt>Nº de série</dt><dd>${esc(d.serie) || BRANCO}</dd>
      <dt>Veio junto</dt><dd>${esc((d.acessorios || []).join(", ")) || "Nada"}</dd></dl></section>
  </div>

  <div class="tg-duas">
    <section><h2>Datas</h2>
      <dl><dt>Entrada</dt><dd>${d.criado_em ? dia(new Date(d.criado_em)) : BRANCO}</dd>
      <dt>Entrega</dt><dd>${entregue ? dia(entregue) : "____/____/______"}</dd>
      <dt>Garantia até</dt><dd>${fim ? `<b>${dia(fim)}</b>` : "____/____/______"}</dd></dl></section>
    <section><h2>Defeito relatado</h2><p>${esc(d.defeito) || BRANCO}</p></section>
  </div>

  <section><h2>Serviço realizado</h2>
    ${d.laudo ? `<p class="tg-laudo">${esc(d.laudo)}</p>` : ""}
    <table class="tg-itens"><thead><tr><th>Serviço / peça</th><th>Valor</th></tr></thead><tbody>
      ${itens.length ? itens.map((i) => `<tr><td>${esc(i.desc)}</td><td>${reais(num(i.valor))}</td></tr>`).join("")
        : `<tr><td>${BRANCO}</td><td></td></tr>`}
    </tbody><tfoot><tr><td>Total${pagamento ? ` <small>· ${esc(pagamento)}</small>` : ""}</td><td>${reais(d.garantia ? 0 : tot)}</td></tr></tfoot></table>
  </section>

  <div class="tg-texto">
    <b>Garantia da loja de ${diasExt}</b>, contados da data da entrega, sobre o serviço executado e as peças
    trocadas descritos acima. Constatado o defeito pela nossa assistência técnica, a loja refaz o serviço ou troca a
    peça sem custo. Para usar a garantia, traga o aparelho e este termo (ou o nº da OS) à loja.
    Esta garantia não exclui os direitos do consumidor previstos no Código de Defesa do Consumidor.
  </div>

  <div class="tg-duas">
    <section class="tg-sim"><h2>A garantia cobre</h2><ul>${cobre.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></section>
    <section class="tg-nao"><h2>A garantia não cobre</h2><ul>${nao.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></section>
  </div>

  <p class="tg-decl"><b>Declaração do cliente:</b> declaro que recebi o aparelho descrito acima, testado e funcionando,
  e que estou ciente das condições desta garantia.</p>

  <div class="tg-ass">
    <div>${esc(loja.nome)}<small>${d.tecnico ? esc(d.tecnico) + " · " : ""}Responsável técnico</small></div>
    <div>${esc(d.cliente_nome || d.cliente) || "&nbsp;"}<small>Cliente</small></div>
  </div>

  <footer class="tg-rod">${[loja.nome, loja.cnpj && "CNPJ " + loja.cnpj, loja.endereco, loja.whatsapp && "WhatsApp " + loja.whatsapp]
    .filter(Boolean).map(esc).join(" · ")}</footer>
</div>`;
}

function extenso(n) {
  const m = { 7: "sete", 15: "quinze", 30: "trinta", 60: "sessenta", 90: "noventa", 120: "cento e vinte", 180: "cento e oitenta", 365: "trezentos e sessenta e cinco" };
  return m[n] || String(n);
}

// ------------------------------------------------------------ PDF
const base = new URL(".", import.meta.url).href;
function script(src) {
  return new Promise((ok, erro) => {
    const s = document.createElement("script");
    s.src = base + src;
    s.onload = ok;
    s.onerror = () => erro(new Error("Não consegui carregar " + src));
    document.head.append(s);
  });
}
async function libs() {
  if (!window.html2canvas) await script("vendor/html2canvas.min.js");
  if (!window.jspdf) await script("vendor/jspdf.umd.min.js");
}

export function nomeArquivo(d) {
  const nome = (d.cliente_nome || d.cliente || "").trim().split(/\s+/)[0] || "cliente";
  return `Termo-de-garantia-OS-${d.numero}-${nome}.pdf`.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// Monta o termo fora da tela, sem zoom, e devolve um Blob PDF A4 de 1 página.
export async function gerarPDF(d) {
  await libs();
  const caixa = document.createElement("div");
  caixa.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;background:#fff";
  caixa.innerHTML = termoHTML(d);
  document.body.append(caixa);
  try {
    await document.fonts?.ready;
    await Promise.all([...caixa.querySelectorAll("img")].map((img) => img.complete ? null
      : new Promise((ok) => { img.onload = img.onerror = ok; })));
    const el = caixa.firstElementChild;
    const canvas = await window.html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false });
    const pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true });
    const larg = 210;
    let alt = (canvas.height * larg) / canvas.width;
    let l = larg;
    if (alt > 297) { l = (larg * 297) / alt; alt = 297; } // texto longo: encolhe para caber em 1 página
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", (210 - l) / 2, 0, l, alt);
    pdf.setProperties({ title: `Termo de garantia OS ${d.numero}` });
    return pdf.output("blob");
  } finally {
    caixa.remove();
  }
}

export function baixar(blob, nome) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// Compartilhar o arquivo (celular: escolhe o WhatsApp e o contato). false se o navegador não deixa.
export async function compartilharPDF(blob, nome, texto) {
  const arq = new File([blob], nome, { type: "application/pdf" });
  if (!navigator.canShare || !navigator.canShare({ files: [arq] })) return false;
  try { await navigator.share({ files: [arq], title: nome, text: texto }); }
  catch (e) { if (e.name !== "AbortError") throw e; }
  return true;
}
export function podeCompartilharArquivo() {
  try { return !!navigator.canShare?.({ files: [new File(["x"], "t.pdf", { type: "application/pdf" })] }); }
  catch { return false; }
}

// Encaixa o termo (794px) na largura da tela, sem mexer na impressão.
export function ajustarNaTela(wrap) {
  const el = wrap.querySelector(".termo");
  if (!el) return;
  const cs = getComputedStyle(wrap);
  const livre = wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const k = Math.min(1, livre / 794);
  el.style.zoom = k < 1 ? String(k) : "";
}
