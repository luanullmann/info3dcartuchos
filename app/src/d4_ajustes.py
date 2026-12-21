"""
Ajustes na conversa D4 (IEEE 1284.4) da biblioteca epson-usb.

A biblioteca nunca fecha o canal EPSON-CTRL (socket 2) nem sai do modo D4:
ela só fecha a porta USB. A impressora continua achando que o canal está
aberto, e na próxima conexão o "OpenChannel" fica sem resposta
("D4 OpenChannel failed on socket 2: b''"). Foi o que aconteceu com uma
L3210 (firmware XH14L4) no Windows.

Aqui:
- ao fechar, manda CloseChannel + Exit antes de soltar a porta;
- se o OpenChannel falhar, fecha o canal que ficou aberto e tenta de novo,
  e por último tenta o formato da outra revisão do D4 (0x10 / 0x20);
- guarda os últimos pacotes trocados para mostrar no Registro.
"""
from __future__ import annotations

import logging
import os
import struct
import time
from collections import deque

log = logging.getLogger("reset_epson")

# Comandos D4 (canal 0)
_CLOSE_CHANNEL = 0x02
_EXIT = 0x08

# últimos pacotes da conversa (para o técnico mandar no print)
rastro: deque = deque(maxlen=200)
_t0 = [time.monotonic()]

# A L3210 (XH14L4) responde ao D4, mas devagar: no rastro da 3.17 a resposta
# do CloseChannel chegou depois de mais de 3 s, e o 1º Init passou dos 2,5 s
# que a biblioteca espera. Tempos maiores (ms), usados quando ninguém pediu outros.
TEMPOS = dict(drain_ms=300, enter_ms=5000, init_ms=8000, open_ms=10000,
              credit_ms=5000, credit_ack_ms=4000, reply_ms=6000)

_aplicado = False


def _hex(dados) -> str:
    try:
        b = bytes(dados)
    except Exception:  # noqa: BLE001
        return str(dados)[:80]
    return b[:64].hex(" ") + (" …" if len(b) > 64 else "")


def zera_rastro() -> None:
    rastro.clear()
    _t0[0] = time.monotonic()


def _guarda(direcao, evento) -> None:
    ms = int((time.monotonic() - _t0[0]) * 1000)
    direcao = f"{ms}ms {direcao}"
    payload = getattr(evento, "payload", evento)
    if isinstance(payload, (bytes, bytearray)):
        rastro.append(f"{direcao} {_hex(payload)}")
    elif evento is None:
        rastro.append(f"{direcao} (nada)")
    else:
        rastro.append(f"{direcao} {str(evento)[:80]}")


def resumo_rastro() -> str:
    return " | ".join(rastro)


def salvar_rastro(pasta: str) -> str:
    """Grava a conversa inteira em usb-rastro.txt e devolve o caminho."""
    caminho = os.path.join(pasta, "usb-rastro.txt")
    try:
        with open(caminho, "w", encoding="utf-8") as f:
            f.write("\n".join(rastro) + "\n")
    except OSError:
        return ""
    return caminho


def aplicar() -> None:
    global _aplicado
    if _aplicado:
        return
    try:
        from epson_usb import d4
        from epson_usb.errors import D4Error
    except Exception as exc:  # noqa: BLE001
        log.debug("epson-usb indisponível: %s", exc)
        return
    D4Session = d4.D4Session
    SOCK = d4.EPSON_CTRL_SOCKET
    REV10 = d4.REVISION_0X10

    orig_init = D4Session.__init__
    orig_open = D4Session._open_channel
    orig_close = D4Session.close

    def __init__(self, *args, **kwargs):
        pediu_tempos = kwargs.get("timeouts") is not None or len(args) > 1
        orig_init(self, *args, **kwargs)
        if not pediu_tempos:
            self.timeouts = d4.Timeouts(**TEMPOS)
        anterior = self.trace

        def trace(direcao, evento):
            _guarda(direcao, evento)
            if anterior is not None:
                anterior(direcao, evento)
        self.trace = trace

    def _fecha_canal(self, tempo_ms=800) -> None:
        try:
            self.send(0, 0, bytes([_CLOSE_CHANNEL, SOCK, SOCK]), credit=1)
            self.recv(tempo_ms)
        except Exception as exc:  # noqa: BLE001
            log.debug("CloseChannel: %s", exc)

    def _abre_formato(self, rev) -> bool:
        if rev == REV10:
            payload = struct.pack(">BBBHHHH", 0x01, SOCK, SOCK, 0x0100, 0x0100, 0, 0)
        else:
            payload = struct.pack(">BBBHHH", 0x01, SOCK, SOCK, 0x0100, 0x0100, 0)
        self.send(0, 0, payload, credit=1)
        for _ in range(3):
            reply = self.recv(self.timeouts.open_ms)
            if reply is None:
                return False
            p = reply.payload or b""
            if len(p) >= 2 and p[0] == 0x81:
                return p[1] == 0x00
            # pacote fora de hora (resto de conversa antiga): lê o próximo
        return False

    def _open_channel(self):
        try:
            return orig_open(self)
        except D4Error as primeiro:
            log.info("D4: OpenChannel sem resposta (revisão 0x%02x); "
                     "fechando o canal que ficou aberto e tentando de novo", self.rev)
            self.drain(400)
            _fecha_canal(self)
            self.drain(300)
            if _abre_formato(self, self.rev):
                log.info("D4: canal aberto na 2ª tentativa")
                return None
            outra = 0x20 if self.rev == REV10 else REV10
            if _abre_formato(self, outra):
                log.info("D4: canal aberto com o formato da revisão 0x%02x", outra)
                return None
            raise D4Error(f"{primeiro} | rastro: {resumo_rastro()}") from primeiro

    def close(self):
        if getattr(self, "connected", False):
            try:
                _fecha_canal(self, 500)
                self.send(0, 0, bytes([_EXIT]), credit=1)
                self.recv(500)
            except Exception as exc:  # noqa: BLE001
                log.debug("D4 Exit: %s", exc)
        return orig_close(self)


    def drain(self, ms=None):
        # igual ao original, mas anota o que foi jogado fora
        ms = self.timeouts.drain_ms if ms is None else ms
        while True:
            lixo = self.transport.read(self.timeouts.read_max, ms)
            if not lixo:
                break
            _guarda("descartado", lixo)
        self._buf = b""

    def _fill(self, timeout_ms):
        """Espera dados de verdade até o prazo.

        No Windows, o ReadFile do USBPRINT volta NA HORA com 0 bytes quando a
        impressora ainda não mandou nada (não fica esperando). A biblioteca
        tratava esse 0 como "acabou o tempo" e desistia em menos de 1 ms; a
        resposta chegava logo depois e era jogada fora. Aqui a gente tenta de
        novo até o prazo acabar."""
        prazo = time.monotonic() + max(timeout_ms, 1) / 1000.0
        while True:
            resta = int((prazo - time.monotonic()) * 1000)
            if resta <= 0:
                return False
            chunk = self.transport.read(self.timeouts.read_max, resta)
            if chunk:
                self._trace("<raw", chunk)
                self._buf += chunk
                return True
            time.sleep(0.01)

    D4Session.drain = drain
    D4Session._fill = _fill
    D4Session.__init__ = __init__
    D4Session._open_channel = _open_channel
    D4Session.close = close
    _aplicado = True
