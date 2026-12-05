import json

import extract_and_audit as eaa


def test_extraer_constante_json_html_lee_estructuras_anidadas_y_escapadas(tmp_path):
    html = tmp_path / "page.html"
    expected = {
        "items": [{"title": "cierre } en texto", "children": [{"id": "b1"}]}],
        "markup": "</script>",
    }
    serialized = json.dumps(expected, ensure_ascii=False).replace("</", "<\\/")
    html.write_text(f"const nestedData = {serialized};", encoding="utf-8")

    assert eaa._extraer_constante_json_html(html, "nestedData", None) == expected


def test_sincronizar_time_blocks_inyecta_datos_y_telemetria_en_planificador(tmp_path, monkeypatch):
    (tmp_path / "planificador.html").write_text(
        '\n'.join((
            'const timestampLocalStr = "old";',
            'const timestampNextStr = "old";',
            'const timestampServerStr = "old";',
            'const appVersionStr = "dev";',
            'const inicioFocoHistorial = [{"fecha":"2026-12-01","prioridades":[{"hecha":true}]}];',
            'const inicioTimeBlocks = [];',
            'const inicioTrayData = {};',
            '<strong id="footer-version">dev</strong>',
        )),
        encoding="utf-8",
    )
    (tmp_path / "recordatorios-diarios.html").write_text(
        'const tareasDiariasHoy = [{"id":"diario-1","estado":"Sin empezar"}];',
        encoding="utf-8",
    )
    (tmp_path / "recordatorios-varios.html").write_text(
        'const recordatoriosVariosHoy = [{"nombre":"pendiente"}];\n'
        'const recordatoriosVariosSinFecha = [];',
        encoding="utf-8",
    )
    (tmp_path / "agenda-personal.html").write_text(
        'const agendaEventosHoy = [{"id":"evento-1"}];\n'
        'const agendaEventosManana = [];',
        encoding="utf-8",
    )

    monkeypatch.setattr(eaa, "BASE_DIR", tmp_path)
    monkeypatch.setattr(eaa, "DB_TIME_BLOCKS", None)
    timestamps = {"local": "local", "proxima": "proxima", "servidor": "servidor"}

    eaa.sincronizar_time_blocks(timestamps, "v4.99")

    planificador = tmp_path / "planificador.html"
    contenido = planificador.read_text(encoding="utf-8")
    bandeja = eaa._extraer_constante_json_html(planificador, "inicioTrayData", {})
    assert eaa._extraer_constante_json_html(planificador, "inicioTimeBlocks", None) == []
    assert bandeja["diariosHoy"] == [{"id": "diario-1", "estado": "Sin empezar"}]
    assert bandeja["variosHoy"] == [{"nombre": "pendiente"}]
    assert bandeja["agendaHoy"] == [{"id": "evento-1"}]
    assert "const timestampLocalStr = \"local\";" in contenido
    assert "const timestampNextStr = \"proxima\";" in contenido
    assert "const timestampServerStr = \"servidor\";" in contenido
    assert "const appVersionStr = \"v4.99\";" in contenido
    assert '<strong id="footer-version">v4.99</strong>' in contenido
