"""
Lógica do Reset Epson (sem interface gráfica).

Usa a biblioteca aberta epson_print_conf (Ircama, licença EUPL-1.2) para falar
com a impressora por Wi-Fi/rede (SNMP) ou por cabo USB.
"""
from __future__ import annotations

import datetime as _dt
import json
import logging
import os
import re
import struct
import sys
from typing import Callable, Optional

import epson_print_conf as _epc

log = logging.getLogger("reset_epson")

WIFI = "wifi"
USB = "usb"


# --------------------------------------------------------------------------
# Pastas
# --------------------------------------------------------------------------
def pasta_app() -> str:
    """Pasta onde está o .exe (ou o script)."""
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))


def _documentos() -> str:
    """Pasta Documentos do usuário (respeita redirecionamento/OneDrive no Windows)."""
    if sys.platform == "win32":
        try:
            import ctypes
            from ctypes import wintypes
            buf = ctypes.create_unicode_buffer(wintypes.MAX_PATH)
            # CSIDL_PERSONAL = 5 (Documentos)
            if ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, buf) == 0 and buf.value:
                return buf.value
        except Exception:  # noqa: BLE001
            pass
    return os.path.join(os.path.expanduser("~"), "Documents")


def pasta_dados() -> str:
    """Onde ficam backups, fotos, histórico e os arquivos .json editáveis.

    - Programa instalado (.exe): Documentos\\Printer's 3D Utility
      (a pasta de instalação não é gravável e o técnico acha fácil).
    - Rodando pelo script: a própria pasta do script.
    - Variável P3D_DADOS sobrescreve as duas.
    """
    p = os.environ.get("P3D_DADOS")
    if not p:
        p = (os.path.join(_documentos(), "Printer's 3D Utility")
             if getattr(sys, "frozen", False) else pasta_app())
    os.makedirs(p, exist_ok=True)
    _semear(p)
    return p


def _semear(destino: str) -> None:
    """Na primeira execução, copia os .json padrão que vêm dentro do programa."""
    base = getattr(sys, "_MEIPASS", None)
    if not base:
        return
    import shutil
    for nome in ("modelos_extra.json", "diagnosticos.json"):
        alvo = os.path.join(destino, nome)
        orig = os.path.join(base, nome)
        if not os.path.exists(alvo) and os.path.exists(orig):
            try:
                shutil.copy2(orig, alvo)
            except OSError:
                pass


def pasta_backups() -> str:
    p = os.path.join(pasta_dados(), "backups")
    os.makedirs(p, exist_ok=True)
    return p


def arquivo_modelos_extra() -> str:
    return os.path.join(pasta_dados(), "modelos_extra.json")


# --------------------------------------------------------------------------
# Banco de modelos extra (editável pela assistência)
# --------------------------------------------------------------------------
def _converte_entrada(entrada: dict) -> dict:
    """JSON não guarda bytes nem chaves inteiras: converte para o formato
    que a biblioteca espera."""
    e = {k: v for k, v in entrada.items() if not k.startswith("_")}
    if isinstance(e.get("write_key"), str):
        e["write_key"] = e["write_key"].encode("latin-1")
    for campo in ("raw_waste_reset", "waste_reset_commit"):
        if isinstance(e.get(campo), dict):
            e[campo] = {int(k, 0): int(v) for k, v in e[campo].items()}
    for campo in ("serial_number",):
        v = e.get(campo)
        if isinstance(v, dict) and "de" in v and "ate" in v:
            e[campo] = range(int(v["de"]), int(v["ate"]))
    return e


def carregar_modelos_extra(caminho: Optional[str] = None) -> dict:
    caminho = caminho or arquivo_modelos_extra()
    if not os.path.exists(caminho):
        return modelos_embutidos()
    try:
        with open(caminho, encoding="utf-8") as f:
            dados = json.load(f)
    except (OSError, ValueError) as exc:
        log.error("Não consegui ler %s: %s", caminho, exc)
        return modelos_embutidos()
    modelos = dados.get("modelos", {}) if isinstance(dados, dict) else {}
    usuario = {
        nome: _converte_entrada(ent)
        for nome, ent in modelos.items()
        if isinstance(ent, dict) and not nome.startswith("_")
    }
    return {**modelos_embutidos(), **usuario}


# Modelos da América Latina que são a mesma impressora de um modelo do banco
# (mesma placa e firmware, só muda o nome). A biblioteca registra o comando de
# reset da L3250 junto com a família ET-2812 (firmware XF26).
EQUIVALENTES = {
    "L3250": "ET-2812",
    "L3251": "ET-2812",
    "L3210": "ET-2812",
    # single-function da mesma geração (mesma placa/firmware XF26). Confirmar
    # lendo os contadores antes do reset permanente.
    "L1250": "ET-2812",
    "L1210": "ET-2812",
    # geração anterior (família L3150/L4160, chave "Arantifo"). A L3110 é a
    # versão só-USB da L3150.
    "L3110": "L3150",
    # L375 é a versão brasileira da ET-2500 (mesma placa, chave "Gerbera*").
    "L375": "ET-2500",
    # L4260 / L4266 são a versão brasileira da ET-2850 (mesma placa, chave "Arantifo").
    "L4260": "ET-2850",
    "L4266": "ET-2850",
}
_cache_embutidos: Optional[dict] = None


def modelos_embutidos() -> dict:
    global _cache_embutidos
    if _cache_embutidos is None:
        import copy
        base = _epc.EpsonPrinter().PRINTER_CONFIG
        _cache_embutidos = {}
        for nome, igual in EQUIVALENTES.items():
            # segue o atalho "same-as" até achar a configuração de verdade
            cur, visto = igual, set()
            while isinstance(base.get(cur), dict) and base[cur].get("same-as") and cur not in visto:
                visto.add(cur)
                cur = base[cur]["same-as"]
            if cur in base and nome not in base:
                ent = copy.deepcopy(base[cur])
                ent.pop("alias", None)
                ent.pop("same-as", None)
                _cache_embutidos[nome] = ent
    return dict(_cache_embutidos)


# --------------------------------------------------------------------------
# Modelos
# --------------------------------------------------------------------------
def _base() -> _epc.EpsonPrinter:
    return _epc.EpsonPrinter(conf_dict=carregar_modelos_extra())


def lista_modelos() -> list[str]:
    def chave(n):
        m = re.match(r"([A-Za-z\- ]*?)(\d+)", n)
        return (m.group(1), int(m.group(2)), n) if m else (n, 0, n)
    modelos = set(_base().valid_printers) | set(EQUIVALENTES.keys())
    return sorted(modelos, key=chave)


def modelo_suportado(nome: str) -> bool:
    return nome in _base().valid_printers


def normaliza_nome_modelo(texto: str) -> Optional[str]:
    """'EPSON L3150 Series' -> 'L3150'. Devolve o nome se estiver no banco,
    senão o nome limpo (para mostrar ao usuário)."""
    if not texto:
        return None
    t = texto.upper().replace("EPSON", "").replace("SERIES", "")
    t = t.replace("ECOTANK", "").strip()
    validos = {v.upper(): v for v in _base().valid_printers}
    for parte in [t] + t.split():
        parte = parte.strip()
        if parte in validos:
            return validos[parte]
    return t.split()[0] if t.split() else None


# --------------------------------------------------------------------------
# Conexão
# --------------------------------------------------------------------------
def criar_impressora(modelo: Optional[str], conexao: str,
                     ip: Optional[str] = None,
                     timeout: float = 4.0, retries: int = 2,
                     **usb_kwargs):
    extra = carregar_modelos_extra()
    if conexao == USB:
        if "device" not in usb_kwargs and usb_escolhida.get("device"):
            # porta USB que respondeu no Detectar (Windows: MI_00/MI_01...)
            usb_kwargs["device"] = usb_escolhida["device"]
        import d4_ajustes
        d4_ajustes.aplicar()
        cls = _epc.enable_usb_transport()
        if not hasattr(cls, "usb_describe"):
            raise RuntimeError(
                "Suporte USB indisponível (falta a biblioteca epson-usb).")
        return cls(conf_dict=extra, model=modelo, **usb_kwargs)
    if not ip:
        raise ValueError("Informe o IP da impressora.")
    cls = getattr(_epc, "NetworkEpsonPrinter", None) or _epc.EpsonPrinter
    return cls(conf_dict=extra, model=modelo, hostname=ip,
               timeout=timeout, retries=retries)


def fechar(impressora) -> None:
    fechar_fn = getattr(impressora, "close", None)
    if callable(fechar_fn):
        try:
            fechar_fn()
        except Exception:  # noqa: BLE001
            pass


def procurar_na_rede(progresso: Optional[Callable[[str], None]] = None) -> list[dict]:
    from find_printers import PrinterScanner
    if progresso:
        progresso("Procurando impressoras na rede (pode levar ~30 s)...")
    achadas = PrinterScanner().get_all_printers()
    resultado = []
    for p in achadas:
        nome = p.get("name") or ""
        if nome and "EPSON" not in nome.upper():
            continue
        resultado.append({
            "ip": p["ip"],
            "nome": nome or "(sem resposta SNMP)",
            "modelo": normaliza_nome_modelo(nome),
        })
    return resultado


_RE_MODELO = re.compile(r"\b([A-Z]{1,3}-?\d{3,4}[A-Z]{0,3})\b")


def modelo_do_texto(texto: Optional[str]) -> Optional[str]:
    """Extrai um modelo conhecido de um texto tipo 'EPSON L3210 Series'."""
    if not texto:
        return None
    t = texto.upper().replace("EPSON", " ").replace("SERIES", " ").replace("(", " ").replace(")", " ")
    conhecidos = {m.upper(): m for m in lista_modelos()}
    for tok in _RE_MODELO.findall(t):
        if tok in conhecidos:
            return conhecidos[tok]
    return None


def modelo_digitado(texto: Optional[str]) -> Optional[str]:
    """Aceita o modelo do jeito que o técnico digita: '3210', 'l3210',
    'Epson L3210 Series' -> 'L3210'. Se não reconhecer, devolve o texto limpo."""
    t = (texto or "").strip()
    if not t:
        return None
    conhecidos = {m.upper(): m for m in lista_modelos()}
    u = t.upper()
    if u in conhecidos:
        return conhecidos[u]
    m = modelo_do_texto(u)
    if m:
        return m
    if re.fullmatch(r"\d{3,4}", u):
        # só o número: a linha L (tanque de tinta) é a mais comum na loja
        if "L" + u in conhecidos:
            return conhecidos["L" + u]
        cands = [v for k, v in conhecidos.items() if re.fullmatch(r"[A-Z]{1,3}-?" + u, k)]
        if len(cands) == 1:
            return cands[0]
    return t


def nomes_epson_plugadas() -> list[str]:
    """Nome dos aparelhos Epson ligados no USB AGORA, pelo Gerenciador de
    Dispositivos do Windows (ex.: 'EPSON L3210 Series').

    Não usa a lista de impressoras do Windows: nela ficam as filas de toda
    impressora que já passou pela bancada (uma L4160 de ontem continua lá e o
    Windows nem sempre a marca como offline)."""
    if sys.platform != "win32":
        return []
    try:
        import impressao
        saida = impressao._powershell(
            "[Console]::OutputEncoding=[Text.Encoding]::UTF8\n"
            "try {\n"
            "  $d = Get-PnpDevice -PresentOnly -ErrorAction Stop\n"
            "  foreach ($i in $d) { Write-Output ('DEV|' + $i.InstanceId + '|' + $i.FriendlyName) }\n"
            "} catch {\n"
            "  foreach ($i in Get-CimInstance Win32_PnPEntity) {\n"
            "    Write-Output ('DEV|' + $i.PNPDeviceID + '|' + $i.Name) }\n"
            "}\n", timeout=30)
    except Exception as exc:  # noqa: BLE001
        log.debug("dispositivos USB do Windows: %s", exc)
        return []
    nomes = []
    for linha in (saida or "").splitlines():
        partes = linha.strip().split("|", 2)
        if len(partes) != 3 or partes[0] != "DEV":
            continue
        inst, nome = partes[1].upper(), partes[2]
        # só o que está pendurado no USB (USB\VID_04B8..., USBPRINT\EPSON...);
        # filas de impressão (SWD\PRINTENUM) ficam de fora
        if not (inst.startswith("USB\\") or inst.startswith("USBPRINT\\")):
            continue
        if "EPSON" in nome.upper() or "VID_04B8" in inst:
            nomes.append(nome)
    return nomes


def modelo_pelo_windows() -> Optional[str]:
    """Modelo da Epson plugada no USB, pelo nome do aparelho no Windows.
    Só responde se houver exatamente um modelo plugado; na dúvida devolve
    None e o programa pede para escolher na lista."""
    modelos = []
    for nome in nomes_epson_plugadas():
        m = modelo_do_texto(nome)
        if m and m not in modelos:
            modelos.append(m)
    if len(modelos) == 1:
        return modelos[0]
    if modelos:
        log.info("Mais de uma Epson no USB (%s): escolha na lista.", ", ".join(modelos))
    return None


# Último erro de comunicação pelo USB (para mostrar ao técnico).
ultimo_erro: dict = {"usb": None}
# Porta USB (caminho do Windows) que respondeu; usada nas leituras seguintes.
usb_escolhida: dict = {"device": None}


def _respondeu_usb() -> bool:
    return ultimo_erro.get("respondeu", False)


def _resumo_erro(exc: Exception) -> str:
    txt = str(exc) or repr(exc)
    return txt.splitlines()[0][:700]


def caminhos_usb() -> list[str]:
    """Portas USBPRINT da Epson no Windows (cada interface MI_00/MI_01 é uma).
    A biblioteca abre a primeira que o Windows deixa abrir, mas nem toda
    interface responde: na L3251/L3250 é só a MI_01. Aqui a gente testa uma a uma."""
    if sys.platform != "win32":
        return []
    try:
        from epson_usb.backends.usbprint_win import device_paths
        return list(device_paths())
    except Exception as exc:  # noqa: BLE001
        log.info("Não consegui listar as portas USB da Epson: %s", exc)
        return []


def _pergunta_modelo(imp, tentativas: int) -> Optional[str]:
    """Manda o comando 'di' e devolve o texto do modelo (ou None)."""
    for _ in range(tentativas):
        try:
            di = imp.get_device_identification()
            if di:
                ultimo_erro["respondeu"] = True
            if di and di.get("Model"):
                return di["Model"][0]
        except Exception as exc:  # noqa: BLE001
            log.debug("di falhou: %s", exc)
            ultimo_erro["usb"] = _resumo_erro(exc)
    return None


def detectar_modelo(conexao: str, ip: Optional[str] = None) -> Optional[str]:
    """Pergunta à impressora qual é o modelo."""
    nome = None
    if conexao == USB:
        ultimo_erro.update(usb=None, respondeu=False, portas=[], rastro_arquivo=None)
        try:
            import d4_ajustes
            d4_ajustes.zera_rastro()
        except Exception:  # noqa: BLE001
            pass
        usb_escolhida["device"] = None
        imp = criar_impressora(None, conexao, ip)
        try:
            nome = _pergunta_modelo(imp, 1)
        finally:
            fechar(imp)
        if not ultimo_erro["respondeu"]:
            # a porta automática não respondeu: testa cada interface USB
            for caminho in caminhos_usb():
                m = re.search(r"mi_0\d", caminho, re.I)
                curto = m.group(0).lower() if m else caminho[-40:]
                try:
                    imp = criar_impressora(None, conexao, ip, device=caminho)
                except Exception as exc:  # noqa: BLE001
                    ultimo_erro["portas"].append(f"{curto}: {_resumo_erro(exc)}")
                    continue
                antes = ultimo_erro.get("usb")
                try:
                    nome = _pergunta_modelo(imp, 1)
                finally:
                    fechar(imp)
                if ultimo_erro["respondeu"]:
                    usb_escolhida["device"] = caminho
                    ultimo_erro["usb"] = None
                    log.info("A impressora respondeu na porta USB %s", curto)
                    break
                ultimo_erro["portas"].append(f"{curto}: {ultimo_erro.get('usb') or antes or 'sem resposta'}")
            for linha in ultimo_erro["portas"]:
                log.info("  porta USB %s", linha)
            if not ultimo_erro["respondeu"]:
                try:
                    import d4_ajustes
                    ultimo_erro["rastro_arquivo"] = d4_ajustes.salvar_rastro(pasta_dados())
                except Exception as exc:  # noqa: BLE001
                    log.debug("rastro: %s", exc)
    else:
        imp = criar_impressora(None, conexao, ip)
        try:
            nome = _pergunta_modelo(imp, 1)
            if not nome:
                try:
                    nome = imp.get_snmp_info("Model").get("Model")
                except Exception as exc:  # noqa: BLE001
                    log.debug("snmp Model falhou: %s", exc)
        finally:
            fechar(imp)
    if nome:
        log.info("A impressora se identificou como %r", nome)
        return modelo_do_texto(nome) or normaliza_nome_modelo(nome)
    # di não respondeu (comum em EcoTank no USB): tenta pelo aparelho plugado no Windows
    if conexao == USB:
        return modelo_pelo_windows()
    return None


def _nome_arquivo(txt: str, padrao: str = "sem-nome") -> str:
    """Tira caracteres proibidos em nome de pasta no Windows."""
    txt = re.sub(r'[<>:"/\\|?*]', " ", (txt or "").strip())
    txt = re.sub(r"\s+", " ", txt).strip(" .")
    return (txt[:60] or padrao)


def pasta_cliente(dados: dict, sub: Optional[str] = None) -> str:
    """Cria e devolve a pasta organizada do serviço:
    Clientes / <Cliente> / OS <n> - <modelo> / [sub]
    """
    cliente = _nome_arquivo(dados.get("cliente"), "Sem nome")
    partes = []
    if dados.get("os"):
        partes.append("OS " + _nome_arquivo(str(dados["os"]), ""))
    if dados.get("modelo"):
        partes.append(_nome_arquivo(dados["modelo"], ""))
    servico = " - ".join(p for p in partes if p) or _dt.date.today().strftime("%Y-%m-%d")
    caminho = os.path.join(pasta_dados(), "Clientes", cliente, servico)
    if sub:
        caminho = os.path.join(caminho, _nome_arquivo(sub, "docs"))
    os.makedirs(caminho, exist_ok=True)
    return caminho


def usb_conectadas() -> list:
    """Epson ligadas no USB agora (rápido: só enumera, não abre a impressora)."""
    try:
        import epson_usb
        return list(epson_usb.find_devices())
    except Exception as exc:  # noqa: BLE001
        log.debug("enumeração USB: %s", exc)
        return []


def auto_detectar(progresso: Optional[Callable[[str], None]] = None) -> Optional[dict]:
    """Acha a impressora sozinho: primeiro no USB, depois na rede e no Wi-Fi Direct.

    Devolve {"conexao", "modelo", "ip", "nome", "outras": [...]} ou None.
    """
    def prog(m):
        if progresso:
            progresso(m)

    prog("Procurando impressora no USB...")
    # Vai direto perguntar o modelo pelo USB (igual ao Detectar antigo). NÃO
    # enumeramos antes: a enumeração do USB segura a porta e deixa a impressora
    # "ocupada", quebrando a leitura logo em seguida.
    modelo, erro = None, None
    try:
        modelo = detectar_modelo(USB)
    except Exception as exc:  # noqa: BLE001
        erro = str(exc) or repr(exc)
        log.info("USB: não consegui abrir a impressora: %s", erro)
    erro = erro or ultimo_erro.get("usb")
    try:
        plugadas = nomes_epson_plugadas()
    except Exception as exc:  # noqa: BLE001
        log.info("Não consegui listar os aparelhos USB do Windows: %s", exc)
        plugadas = []
    if not modelo and plugadas:
        modelo = modelo_pelo_windows()
    if erro:
        log.info("USB: a impressora não respondeu (%s)", erro)
    if plugadas:
        log.info("Windows vê no USB: %s", ", ".join(dict.fromkeys(plugadas)))
    # Achou se a impressora respondeu pelo USB OU se o Windows vê uma Epson plugada
    # (assim a impressora não some só porque outro programa está segurando a USB).
    if modelo or plugadas or not erro:
        return {"conexao": USB, "modelo": modelo, "ip": None,
                "nome": f"Epson {modelo or ''} no USB".replace("  ", " "), "outras": [],
                "sem_resposta": bool(erro) and not _respondeu_usb()}

    prog("Nenhuma no USB. Procurando na rede (até ~30 s)...")
    try:
        achadas = procurar_na_rede()
    except Exception as exc:  # noqa: BLE001
        log.debug("busca na rede: %s", exc)
        achadas = []
    if not achadas:
        # Wi-Fi Direct: o PC pode estar ligado direto na rede DIRECT-… da impressora
        import socket
        for porta in (9100, 80):
            try:
                with socket.create_connection(("192.168.223.1", porta), timeout=1.5):
                    achadas = [{"ip": "192.168.223.1", "nome": "Wi-Fi Direct", "modelo": None}]
                    break
            except OSError:
                continue
    if not achadas:
        return None
    if achadas[0]["nome"] == "Wi-Fi Direct":
        # porta aberta não basta: só aceita se a impressora responder o modelo
        try:
            achadas[0]["modelo"] = detectar_modelo(WIFI, "192.168.223.1")
        except Exception:  # noqa: BLE001
            achadas[0]["modelo"] = None
        if not achadas[0]["modelo"]:
            return None
    for p in achadas:
        if not p.get("modelo"):
            try:
                p["modelo"] = detectar_modelo(WIFI, p["ip"])
            except Exception as exc:  # noqa: BLE001
                log.debug("modelo em %s: %s", p["ip"], exc)
    p = achadas[0]
    return {"conexao": WIFI, "modelo": p.get("modelo"), "ip": p["ip"],
            "nome": p.get("nome") or p["ip"], "outras": achadas}


# --------------------------------------------------------------------------
# Leitura
# --------------------------------------------------------------------------
def numero_serie(imp) -> Optional[str]:
    try:
        s = imp.get_serial_number()
        if s and "?" not in s:
            return s
    except Exception:  # noqa: BLE001
        pass
    try:
        st = imp.get_printer_status() or {}
        return st.get("serial_number_info")
    except Exception:  # noqa: BLE001
        return None


def ler_informacoes(imp) -> dict:
    info: dict = {"modelo": imp.model}
    try:
        info["firmware"] = imp.get_firmware_version()
    except Exception:  # noqa: BLE001
        info["firmware"] = None
    info["serie"] = numero_serie(imp)
    try:
        info["almofadas"] = imp.get_waste_ink_levels()
    except Exception as exc:  # noqa: BLE001
        log.debug("leitura almofadas: %s", exc)
        info["almofadas"] = None
    try:
        st = imp.get_printer_status() or {}
        info["status"] = st.get("status")
        info["caixa_manutencao"] = {
            k: v for k, v in st.items()
            if k.startswith("maintenance_box") and not k.endswith("counter")
        } or None
        info["erros"] = st.get("errcode")
    except Exception:  # noqa: BLE001
        pass
    if not (info.get("firmware") or info.get("serie") or info.get("status")
            or info.get("almofadas")):
        if not getattr(imp, "hostname", None):  # USB (impressora de rede tem hostname)
            raise RuntimeError(
                "A impressora não respondeu pelo USB.\n\n"
                "• Feche o WIC Reset e qualquer programa da Epson (eles prendem a USB).\n"
                "• Troque a porta USB (de preferência uma traseira, direto no PC, sem hub) "
                "ou o cabo.\n"
                "• Desligue e ligue a impressora e tente de novo.\n"
                "• Se não ler de jeito nenhum, use a conexão Wi-Fi / rede.")
        raise RuntimeError(
            "A impressora não respondeu.\nConfira se ela está ligada, o IP "
            "e se o PC está na mesma rede.")
    # EEPROM liberada? (firmware novo bloqueia gravação pela rede)
    info["eeprom_acessivel"] = info.get("almofadas") is not None
    return info


NOMES_ALMOFADA = {
    "main_waste": "Almofada principal",
    "borderless_waste": "Almofada sem margem",
    "first_waste": "Almofada 1",
    "second_waste": "Almofada 2",
    "third_waste": "Almofada 3",
}


# --------------------------------------------------------------------------
# Backup / restauração
# --------------------------------------------------------------------------
def celulas_do_reset(imp) -> list[int]:
    p = imp.parm or {}
    cel: set[int] = set()
    cel.update(p.get("raw_waste_reset", {}).keys())
    for t in NOMES_ALMOFADA:
        cel.update(p.get(t, {}).get("oids", []))
    cel.update(p.get("waste_reset_commit", {}).keys())
    return sorted(cel)


def fazer_backup(imp, conexao: str, ip: Optional[str] = None,
                 serie: Optional[str] = None) -> str:
    celulas = celulas_do_reset(imp)
    if not celulas:
        raise RuntimeError("Modelo sem endereços de contador no banco.")
    valores = imp.read_eeprom_many(celulas, label="backup")
    if not valores or any(v is None for v in valores):
        raise RuntimeError(
            "Não consegui ler a EEPROM para o backup. Por segurança o reset "
            "permanente foi cancelado.\nSe for Wi-Fi, o firmware pode estar "
            "bloqueando: tente o reset temporário ou o cabo USB.")
    agora = _dt.datetime.now()
    dados = {
        "app": "Printers3DUtility",
        "data": agora.isoformat(timespec="seconds"),
        "modelo": imp.model,
        "serie": serie,
        "conexao": conexao,
        "ip": ip,
        "eeprom": {str(c): int(v, 16) for c, v in zip(celulas, valores)},
    }
    nome = f"{imp.model}_{serie or 'semserie'}_{agora:%Y%m%d_%H%M%S}.json"
    nome = re.sub(r"[^\w.\-]", "_", nome)
    caminho = os.path.join(pasta_backups(), nome)
    with open(caminho, "w", encoding="utf-8") as f:
        json.dump(dados, f, indent=2, ensure_ascii=False)
    return caminho


def restaurar_backup(imp, caminho: str) -> list:
    with open(caminho, encoding="utf-8") as f:
        dados = json.load(f)
    if dados.get("modelo") and imp.model and dados["modelo"] != imp.model:
        raise RuntimeError(
            f"Backup é da {dados['modelo']}, mas o modelo escolhido é "
            f"{imp.model}.")
    relatorio: list = []
    for cel, val in sorted(dados["eeprom"].items(), key=lambda kv: int(kv[0])):
        if not imp.write_eeprom(int(cel), int(val), label="restaurar",
                                report=relatorio):
            raise RuntimeError(f"Falha ao gravar o endereço {cel}.")
    return relatorio


# --------------------------------------------------------------------------
# Resets
# --------------------------------------------------------------------------
def reset_permanente(imp, conexao: str, ip: Optional[str] = None) -> dict:
    if not imp.parm or not celulas_do_reset(imp):
        raise RuntimeError(
            f"O modelo {imp.model} ainda não tem os endereços do contador no "
            "banco. Use o reset temporário ou cadastre o modelo em "
            "modelos_extra.json.")
    serie = numero_serie(imp)
    backup = fazer_backup(imp, conexao, ip, serie)
    relatorio: list = []
    ok = imp.reset_waste_ink_levels(report=relatorio)
    alterados = [r for r in relatorio if len(r) >= 4 and r[3]]
    return {
        "ok": bool(ok),
        "backup": backup,
        "celulas_gravadas": len(relatorio),
        "celulas_alteradas": len(alterados),
        "depois": _seguro(imp.get_waste_ink_levels),
    }


def reset_temporario(imp) -> bool:
    """Comando 'rw' da Epson: só precisa do nº de série (não usa chave), por
    isso funciona até nos modelos fora do banco e nos com EEPROM bloqueada."""
    import hashlib
    import struct
    serie = None
    try:
        serie = (imp.get_printer_status() or {}).get("serial_number_info")
    except Exception:  # noqa: BLE001
        pass
    if (not serie or "?" in serie) and imp.parm:
        serie = numero_serie(imp)
    if not serie or "?" in serie:
        raise RuntimeError("Não consegui ler o número de série da impressora.")
    log.info("Número de série: %s", serie)
    oid = imp.epctrl_snmp_oid(
        "rw", struct.pack("<H", 1) + hashlib.sha1(serie.encode()).digest())
    resposta = imp.fetch_oid_values(oid, label="temp_reset_waste")[0][1]
    return (isinstance(resposta, (bytes, bytearray))
            and b"rw:" in bytes(resposta) and b":OK;" in bytes(resposta))


def descobrir_chave(imp, progresso: Optional[Callable[[str], None]] = None):
    def prog(tentativa, total, chave):
        if progresso:
            progresso(f"Testando chave {chave} ({tentativa}/{total})...")
    return imp.brute_force_read_key(progress=prog)


def _seguro(fn):
    try:
        return fn()
    except Exception:  # noqa: BLE001
        return None


# ------------------------------------------------------------ ajustes do usuário
def _arquivo_ajustes() -> str:
    return os.path.join(pasta_dados(), "ajustes.json")


def ler_ajuste(chave: str, padrao=None):
    try:
        with open(_arquivo_ajustes(), encoding="utf-8") as f:
            return json.load(f).get(chave, padrao)
    except (OSError, ValueError):
        return padrao


def salvar_ajuste(chave: str, valor) -> None:
    try:
        with open(_arquivo_ajustes(), encoding="utf-8") as f:
            dados = json.load(f)
    except (OSError, ValueError):
        dados = {}
    dados[chave] = valor
    try:
        with open(_arquivo_ajustes(), "w", encoding="utf-8") as f:
            json.dump(dados, f, ensure_ascii=False, indent=2)
    except OSError:
        pass


# --------------------------------------------------------------------------
# Limpeza de fábrica e Ink charge (comando de manutenção da própria Epson)
# --------------------------------------------------------------------------
# Mesmo canal do reset (EPSON-CTRL "||", com a chave de leitura do modelo):
# ação 0x84 + 1 byte com o nível. Os bytes de cada modelo vêm de limpezas.json
# (base do Epson Waste Reset, Apache-2.0). Não precisa do driver instalado.
NOMES_NIVEL = {"gentle": "Suave", "normal": "Normal", "medium": "Média", "strong": "Forte"}
_limpezas_cache: Optional[dict] = None


def _tabela_limpezas() -> dict:
    global _limpezas_cache
    if _limpezas_cache is None:
        base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
        try:
            with open(os.path.join(base, "limpezas.json"), encoding="utf-8") as f:
                _limpezas_cache = json.load(f).get("modelos", {})
        except (OSError, ValueError):
            _limpezas_cache = {}
    return _limpezas_cache


def niveis_limpeza(modelo: Optional[str]) -> Optional[dict]:
    """{'clean': {'gentle': 1, ...}, 'charge': 4 ou None} do modelo, ou None."""
    if not modelo:
        return None
    tab = _tabela_limpezas()
    m = modelo.upper().strip()
    for nome in (m, EQUIVALENTES.get(modelo, ""), EQUIVALENTES.get(m, "")):
        if nome and nome.upper() in tab:
            return tab[nome.upper()]
    return None


def limpeza_fabrica(imp, nivel: int, reserva: Optional[bytes] = None) -> str:
    """Manda o comando de limpeza/carga da própria Epson (ação 0x84).

    reserva: trabalho de impressão para mandar pela USB se a impressora
    responder NA (como o WIC/EWR fazem). Devolve "OK", "SEM_RESPOSTA" ou
    "DADOS_USB" (foi pelo caminho de reserva)."""
    rk = (getattr(imp, "parm", None) or {}).get("read_key")
    if not rk:
        raise RuntimeError("Esse modelo não tem a chave de leitura no banco; "
                           "sem ela a impressora não aceita o comando.")
    acao = 0x84
    oid = imp.epctrl_snmp_oid("||", [rk[0], rk[1], acao, ~acao & 0xFF,
                                     ((acao >> 1) & 0x7F) | ((acao << 7) & 0x80), int(nivel)])
    resp = imp.fetch_oid_values(oid, label="limpeza_fabrica")
    txt = ""
    for _tipo, val in resp or []:
        if isinstance(val, (bytes, bytearray)):
            txt += val.decode("latin-1", "replace")
        elif isinstance(val, str):
            txt += val
    if ":84:OK" in txt:
        return "OK"
    if ":84:NA" in txt and reserva and not getattr(imp, "hostname", None):
        log.info("A impressora respondeu NA ao 0x84; mandando como dados de impressão (igual ao WIC).")
        fechar(imp)  # solta a sessão D4 antes de escrever na porta
        enviar_dados_usb(reserva)
        return "DADOS_USB"
    if ":84:NA" in txt:
        raise RuntimeError("A impressora recusou esse nível de limpeza (resposta NA). "
                           "Use outro nível ou a limpeza pelo driver.")
    if ":84:" in txt:
        raise RuntimeError(f"A impressora recusou o comando ({txt.strip()}). "
                           "Confira o modelo escolhido.")
    # Sem resposta clara: algumas impressoras executam mesmo assim.
    return "SEM_RESPOSTA"


# --------------------------------------------------------------------------
# Limpeza / Ink charge como "dados de impressão" (o caminho do WIC/EWR)
# --------------------------------------------------------------------------
# Quando a impressora responde NA ao comando de fábrica 0x84, ou o byte do
# Ink charge do modelo não é conhecido (a base do Epson Waste Reset lista
# 0xFF para a L3210/L3250 = "não usar"), o comando vai como trabalho de
# impressão direto na porta USBPRINT: modo remoto da Epson, comando "CH"
# (limpeza do cabeçote; bit 0x10 = power clean / Ink charge). Mesmo formato
# do Epson Waste Reset (src/protocol/remote_mode.cpp, Apache-2.0).
_SAIR_MODO_PACOTE = bytes([0x00, 0x00, 0x00, 0x1B, 0x01]) + b"@EJL 1284.4\n@EJL     \n"
_ENTRA_REMOTO = b"\x1b@\x1b(R\x08\x00\x00REMOTE1"
_SAI_REMOTO = b"\x1b\x00\x00\x00"


def _cmd_remoto(a: str, b: str, params: bytes) -> bytes:
    return a.encode() + b.encode() + struct.pack("<H", len(params)) + params


def _trabalho_remoto(*comandos: bytes) -> bytes:
    return (_SAIR_MODO_PACOTE + _ENTRA_REMOTO + b"".join(comandos) + _SAI_REMOTO
            + _ENTRA_REMOTO + _cmd_remoto("J", "E", b"\x00") + _SAI_REMOTO)


def trabalho_limpeza(power: bool = False) -> bytes:
    """Limpeza do próprio firmware (nível normal); power=True é o Ink charge."""
    return _trabalho_remoto(_cmd_remoto("C", "H", bytes([0x00, 0x10 if power else 0x00])))


def trabalho_fabrica(read_key, acao: int, payload: bytes) -> bytes:
    """O comando de fábrica (ex.: 0x84 + nível) dentro de um trabalho de impressão."""
    corpo = bytes([read_key[0], read_key[1], acao, ~acao & 0xFF,
                   ((acao >> 1) & 0x7F) | ((acao << 7) & 0x80)]) + bytes(payload)
    return _SAIR_MODO_PACOTE + b"\x1b@\x1b|\x00" + struct.pack("<H", len(corpo)) + corpo


def enviar_dados_usb(dados: bytes) -> str:
    """Escreve os bytes direto na porta USBPRINT da Epson (sem spooler).
    Devolve a porta usada."""
    if sys.platform != "win32":
        raise RuntimeError("Mandar dados direto pela USB só funciona no Windows.")
    from epson_usb.backends.usbprint_win import WindowsUsbPrintTransport
    caminhos = [c for c in [usb_escolhida.get("device")] + caminhos_usb() if c]
    erros = []
    for caminho in dict.fromkeys(caminhos):
        t = WindowsUsbPrintTransport(caminho)
        try:
            t.open()
        except Exception as exc:  # noqa: BLE001
            erros.append(_resumo_erro(exc))
            continue
        try:
            t.write(dados, 10000)
            try:
                t.read(1024, 300)  # algumas respondem à saída do modo pacote
            except Exception:  # noqa: BLE001
                pass
            log.info("Enviei %d bytes de dados de impressão pela porta %s", len(dados), caminho[-60:])
            return caminho
        finally:
            t.close()
    raise RuntimeError("Não consegui abrir a porta USB da impressora para mandar o comando.\n"
                       + "\n".join(erros[:3]))


def ink_charge_usb() -> str:
    return enviar_dados_usb(trabalho_limpeza(power=True))
