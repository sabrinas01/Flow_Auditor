import json
import re
from pathlib import Path

import extract_and_audit as eaa


def test_construir_propiedades_foco_diario_usa_hecha_y_fallback_hecho():
    datos = {
        "fecha": "2026-12-01",
        "intencion": "Avanzar con foco",
        "fase_ciclo": "Folicular",
        "dia_ciclo": "3",
        "disponibilidad": "Alta Capacidad",
        "modo_focus": True,
        "prioridades": [
            {"texto": "Movilidad", "tag": "Meta física", "hecha": True},
            {"texto": "Sibemol", "tag": "Meta mental", "hecho": True},
            {"texto": "", "tag": "Meta social/espiritual", "hecha": True},
        ],
    }

    fecha, intencion, props = eaa._construir_propiedades_foco_diario(datos)

    assert fecha == "2026-12-01"
    assert intencion == "Avanzar con foco"
    assert props["Hecha 1"]["checkbox"] is True
    assert props["Hecha 2"]["checkbox"] is True
    assert props["Hecha 3"]["checkbox"] is False
    assert props["Etiqueta 1"]["select"] == {"name": "Meta física"}
    assert props["Etiqueta 3"]["select"] is None


def test_sincronizar_foco_diario_inyecta_historial_en_inicio(tmp_path, monkeypatch):
    inicio_src = Path(__file__).resolve().parent.parent / "inicio.html"
    tmp_inicio = tmp_path / "inicio.html"
    tmp_inicio.write_text(inicio_src.read_text(encoding="utf-8"), encoding="utf-8")

    monkeypatch.setattr(eaa, "BASE_DIR", tmp_path)
    monkeypatch.setattr(eaa, "DB_FOCO_DIARIO", "db-foco-test")
    monkeypatch.setattr(
        eaa,
        "_consultar_bd_salud",
        lambda db_id, etiqueta, paginar=True: (
            [
                {
                    "id": "page-1",
                    "properties": {
                        "Intención": {"title": [{"plain_text": "Elegir la calma"}]},
                        "Fecha": {"date": {"start": "2026-12-01"}},
                        "Fase ciclo": {"select": {"name": "Folicular"}},
                        "Día ciclo": {"number": 3},
                        "Disponibilidad": {"select": {"name": "Alta Capacidad"}},
                        "Modo Focus": {"checkbox": True},
                        "Prioridad 1": {"rich_text": [{"plain_text": "Entrenar movilidad"}]},
                        "Etiqueta 1": {"select": {"name": "Meta física"}},
                        "Hecha 1": {"checkbox": True},
                        "Prioridad 2": {"rich_text": []},
                        "Etiqueta 2": {"select": None},
                        "Hecha 2": {"checkbox": False},
                        "Prioridad 3": {"rich_text": []},
                        "Etiqueta 3": {"select": None},
                        "Hecha 3": {"checkbox": False},
                    },
                }
            ],
            {},
        ),
    )

    eaa.sincronizar_foco_diario()

    contenido = tmp_inicio.read_text(encoding="utf-8")
    match = re.search(r"const\s+inicioFocoHistorial\s*=\s*(\[.*?\])\s*;", contenido, flags=re.DOTALL)
    assert match is not None
    historial = json.loads(match.group(1))
    assert len(historial) == 1
    assert historial[0]["fecha"] == "2026-12-01"
    assert historial[0]["intencion"] == "Elegir la calma"
    assert historial[0]["prioridades"][0] == {
        "texto": "Entrenar movilidad",
        "tag": "Meta física",
        "hecha": True,
    }
